import { JSDOM } from 'jsdom'
import type { AdapterTable } from '../../src/adapter/types.js'
import type { CloudAgentHost, WebViewInfo } from '../../src/engine/types.js'

/**
 * A minimal chat site in jsdom plus a CloudAgentHost that serves the CDP calls
 * the engine uses (Runtime.evaluate, Input.insertText, Input.dispatchKeyEvent, Page.navigate).
 */
export interface FakeSiteOptions {
  signedOut?: boolean
  title?: string
  /** Reply chunks streamed one per `chunkMs`. */
  reply?: string[]
  chunkMs?: number
  /** Never finish streaming. */
  hang?: boolean
  /** Navigate to another thread after the first chunk. */
  switchThread?: boolean
  /** Send button ignores clicks. */
  deadButton?: boolean
  noComposer?: boolean
}

export const TABLE: AdapterTable = {
  version: 1,
  site: { name: 'Fake Chat', home: 'https://chat.example.com/', hosts: ['chat.example.com'] },
  signedOut: { urlPatterns: ['/auth/'], selectors: ['[data-testid="login-button"]'] },
  composer: { selector: ['#missing-first', '#prompt'], kind: 'contenteditable' },
  submit: { click: 'button[data-testid="send"]', key: 'Enter' },
  busy: { selectors: ['button[data-testid="stop"]'] },
  reply: { selector: '[data-role="assistant"]' },
  done: { quietMs: 200, pollMs: 50, submitConfirmMs: 600 },
  limits: { perMinute: 6, maxChars: 100 },
  newChat: { selector: 'a[data-testid="new-chat"]' },
}

export function createFakeSite(o: FakeSiteOptions = {}) {
  const body = o.signedOut
    ? '<button data-testid="login-button">Log in</button>'
    : `<a data-testid="new-chat" href="/">New</a><main id="log"></main>
       ${o.noComposer ? '' : '<div id="prompt" contenteditable="true" tabindex="0"></div>'}
       <button data-testid="send">Send</button>`
  const dom = new JSDOM(`<!doctype html><html><head><title>${o.title ?? 'Chat'}</title></head><body>${body}</body></html>`, {
    url: 'https://chat.example.com/',
    runScripts: 'outside-only',
  })
  const w = dom.window
  const d = w.document
  const timers: ReturnType<typeof setTimeout>[] = []
  const sent: string[] = []

  const doSend = () => {
    const p = d.getElementById('prompt')
    const text = p?.textContent ?? ''
    if (!text.trim()) return
    sent.push(text)
    p!.textContent = ''
    const log = d.getElementById('log')!
    const u = d.createElement('div')
    u.setAttribute('data-role', 'user')
    u.textContent = text
    log.appendChild(u)
    const stop = d.createElement('button')
    stop.setAttribute('data-testid', 'stop')
    d.body.appendChild(stop)
    const a = d.createElement('div')
    a.setAttribute('data-role', 'assistant')
    const chunks = o.reply ?? ['pong']
    let i = 0
    const step = () => {
      if (i === 0) {
        log.appendChild(a)
        if (w.location.pathname === '/') dom.reconfigure({ url: 'https://chat.example.com/c/abc' })
      }
      if (i < chunks.length) {
        a.textContent += chunks[i++]!
        if (o.switchThread && i === 2) dom.reconfigure({ url: 'https://chat.example.com/c/other' })
        timers.push(setTimeout(step, o.chunkMs ?? 60))
      } else if (!o.hang) {
        stop.remove()
      }
    }
    timers.push(setTimeout(step, o.chunkMs ?? 60))
  }

  d.querySelector('button[data-testid="send"]')?.addEventListener('click', () => {
    if (!o.deadButton) doSend()
  })
  d.querySelector('a[data-testid="new-chat"]')?.addEventListener('click', (e) => {
    e.preventDefault()
    d.getElementById('log')!.innerHTML = ''
    dom.reconfigure({ url: 'https://chat.example.com/' })
  })

  const view: WebViewInfo = {
    viewId: 'v1', space: 'main', owner: 'agent', control: 'agent', state: 'running',
    url: 'https://chat.example.com/', title: 'Chat', loading: false, attached: true,
  }
  const calls: string[] = []
  let viewOpen = true
  let cdpError: { code: string; message: string } | null = null

  const host: CloudAgentHost = {
    async view() {
      return viewOpen ? { ...view, url: w.location.href, title: d.title } : null
    },
    async cdp(_id, method, params = {}) {
      calls.push(method)
      if (cdpError) throw Object.assign(new Error(cdpError.message), { code: cdpError.code })
      switch (method) {
        case 'Runtime.evaluate':
          try {
            return { result: { type: 'object', value: w.eval(String(params.expression)) } }
          } catch (e) {
            return { exceptionDetails: { text: String(e) } }
          }
        case 'Input.insertText': {
          const el = d.activeElement as HTMLElement | null
          if (el && el.isContentEditable !== false && el.getAttribute('contenteditable') === 'true') el.textContent = String(params.text)
          return {}
        }
        case 'Input.dispatchKeyEvent':
          if (params.type === 'keyDown' && params.key === 'Enter' && !o.deadButton) doSend()
          return {}
        case 'Page.navigate':
          dom.reconfigure({ url: String(params.url) })
          return {}
        default:
          throw Object.assign(new Error('not allowed'), { code: 'CAPABILITY_DENIED' })
      }
    },
  }

  return {
    dom, host, view, sent, calls,
    setOwner(owner: 'agent' | 'user', control: 'agent' | 'user' = owner) { view.owner = owner; view.control = control },
    closeView() { viewOpen = false },
    failCdp(code: string, message = code) { cdpError = { code, message } },
    startBusy() { const b = d.createElement('button'); b.setAttribute('data-testid', 'stop'); d.body.appendChild(b); return () => b.remove() },
    dispose() { timers.forEach(clearTimeout); w.close() },
  }
}
