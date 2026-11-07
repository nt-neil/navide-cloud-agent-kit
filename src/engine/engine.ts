import { ADAPTER_DEFAULTS, type CdpAdapterTable, type SelectorList } from '../adapter/types.js'
import { expressionFor, pageClick, pageFocusComposer, pageProbe, type ProbeArgs, type ProbeResult } from './pageScripts.js'
import type {
  Activity,
  AskInput,
  AskResult,
  CloudAgentHost,
  FailReason,
  Failure,
  SendInput,
  SendResult,
  StatusResult,
  WebViewInfo,
  SiteDriver,
} from './types.js'
import { isOnSite, safeUrl, urlSignedOut } from './urls.js'

export interface EngineOptions {
  /** Injected for tests. */
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

/** Thrown internally to abort a step with a typed reason. */
class StepFailure extends Error {
  constructor(
    readonly reason: FailReason,
    readonly detail?: string,
  ) {
    super(detail ?? reason)
  }
}

const list = (s: SelectorList | undefined): string[] => (s === undefined ? [] : Array.isArray(s) ? s : [s])

const KEY_MODIFIERS: Record<string, number> = { Enter: 0, 'Meta+Enter': 4, 'Control+Enter': 2 }

/**
 * Drives one cloud agent site through `web.cdp`: find composer → insert text →
 * submit → poll for completion → read the last reply. Every step that cannot be
 * confirmed returns `{ ok: false, reason }`; nothing is guessed.
 */
export class AdapterEngine implements SiteDriver {
  private readonly now: () => number
  private readonly sleep: (ms: number) => Promise<void>
  private readonly sentAt: number[] = []
  private inFlight = false
  private partialText = ''
  private lastReplyAt: number | undefined
  private listeners = new Set<(a: Activity) => void>()

  constructor(
    readonly table: CdpAdapterTable,
    private readonly host: CloudAgentHost,
    options: EngineOptions = {},
  ) {
    this.now = options.now ?? (() => Date.now())
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
  }

  get quietMs(): number {
    return this.table.done?.quietMs ?? ADAPTER_DEFAULTS.quietMs
  }
  get pollMs(): number {
    return this.table.done?.pollMs ?? ADAPTER_DEFAULTS.pollMs
  }
  get submitConfirmMs(): number {
    return this.table.done?.submitConfirmMs ?? ADAPTER_DEFAULTS.submitConfirmMs
  }
  get perMinute(): number {
    return this.table.limits?.perMinute ?? ADAPTER_DEFAULTS.perMinute
  }
  get maxChars(): number {
    return this.table.limits?.maxChars ?? ADAPTER_DEFAULTS.maxChars
  }

  /** True while a send/ask holds the site. */
  get busy(): boolean {
    return this.inFlight
  }

  /** Reply text received so far by the running ask (empty when none). */
  get partial(): string {
    return this.partialText
  }

  /** Subscribe to activity changes (drives the view's title bar). */
  onActivity(listener: (a: Activity) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(a: Activity): void {
    for (const l of this.listeners) l(a)
  }

  // ---------------------------------------------------------------- status

  async status(): Promise<StatusResult> {
    const view = await this.host.view()
    const last = this.lastReplyAt ? { last_reply_at: new Date(this.lastReplyAt).toISOString() } : {}
    if (!view) return { ok: true, state: 'not-open', url: '', ...last }
    const url = safeUrl(view.url)
    if (urlSignedOut(view.url, this.table.signedOut.urlPatterns)) return { ok: true, state: 'signed-out', url, ...last }
    if (!agentInControl(view)) return { ok: true, state: 'user-in-control', url, ...last }
    try {
      const p = await this.probe(view)
      if (p.challengeHit) return { ok: true, state: 'challenge', url: safeUrl(p.url), ...last }
      if (urlSignedOut(p.url, this.table.signedOut.urlPatterns) || p.signedOutHit) return { ok: true, state: 'signed-out', url: safeUrl(p.url), ...last }
      return { ok: true, state: p.busy || this.inFlight ? 'busy' : 'idle', url: safeUrl(p.url), ...last }
    } catch (e) {
      const f = toFailure(e)
      if (f.reason === 'user-in-control') return { ok: true, state: 'user-in-control', url, ...last }
      if (f.reason === 'view-not-open') return { ok: true, state: 'not-open', url: '', ...last }
      return { ok: true, state: 'unknown', url, detail: f.reason, ...last }
    }
  }

  // ---------------------------------------------------------------- send / ask

  async send(input: SendInput): Promise<SendResult> {
    const r = await this.exclusive('send', async () => {
      const { view } = await this.prepare(input.text, { open: input.open, newThread: input.newThread, waitIfBusy: false })
      const sent = await this.submit(view, input.text)
      return { ok: true as const, submitted: true as const, thread_url: safeUrl(sent.after.url) }
    })
    return r.ok ? r : { ...r, submitted: false }
  }

  async ask(input: AskInput): Promise<AskResult> {
    const started = this.now()
    const timeoutMs = Math.round(clamp(input.timeoutS ?? 110, 1, 300) * 1000)
    const deadline = started + timeoutMs
    let partial = ''
    const r = await this.exclusive('ask', async () => {
      const { view } = await this.prepare(input.text, {
        newThread: input.newThread,
        waitIfBusy: input.waitIfBusy,
        deadline,
      })
      const sent = await this.submit(view, input.text)
      this.emit({ phase: 'waiting', tool: 'ask', startedAt: started })
      const before = sent.before
      let threadUrl = safeUrl(sent.after.url)
      // A brand-new chat may move once (e.g. "/" → "/c/<id>") on the same origin; a second move means the user switched threads.
      let moveAllowed = true
      let lastText = ''
      let stableSince = this.now()
      while (this.now() < deadline) {
        await this.sleep(this.pollMs)
        const p = await this.probe(view)
        if (p.challengeHit) throw new StepFailure('challenge', 'a bot check appeared while waiting')
        if (p.signedOutHit || urlSignedOut(p.url, this.table.signedOut.urlPatterns)) throw new StepFailure('signed-out')
        const grown = p.replyCount > before.replyCount
        const current = safeUrl(p.url)
        if (current !== threadUrl) {
          if (!moveAllowed || !sameOrigin(current, threadUrl)) throw new StepFailure('thread-changed', 'the page moved to another conversation')
          moveAllowed = false
          threadUrl = current
        }
        if (!isOnSite(p.url, this.table.site.hosts)) throw new StepFailure('off-site', 'the view left the site while waiting')
        const text = grown ? p.lastReply : ''
        if (text !== lastText) {
          lastText = text
          partial = text
          this.partialText = text
          stableSince = this.now()
        }
        if (grown && !p.busy && text.length > 0 && this.now() - stableSince >= this.quietMs) {
          this.lastReplyAt = this.now()
          return { ok: true as const, text, elapsed_ms: this.now() - started, thread_url: threadUrl }
        }
      }
      throw new StepFailure('timeout', `no complete reply within ${Math.round(timeoutMs / 1000)} s`)
    })
    if (r.ok) return r
    if (r.reason === 'timeout' || r.reason === 'thread-changed') {
      return { ...r, text: partial, partial: true, elapsed_ms: this.now() - started }
    }
    return { ...r, elapsed_ms: this.now() - started }
  }

  // ---------------------------------------------------------------- steps

  private async exclusive<T extends { ok: true }>(tool: 'send' | 'ask', fn: () => Promise<T>): Promise<T | Failure> {
    if (this.inFlight) return { ok: false, reason: 'busy', detail: 'another tool call is in progress on this site' }
    this.inFlight = true
    this.partialText = ''
    this.emit({ phase: 'sending', tool, startedAt: this.now() })
    try {
      return await fn()
    } catch (e) {
      return toFailure(e)
    } finally {
      this.inFlight = false
      this.emit({ phase: 'idle', lastReplyAt: this.lastReplyAt })
    }
  }

  /** Steps ①–③ of the plan: view open, agent in control, signed in, not busy; plus limits and new thread. */
  private async prepare(
    text: string,
    o: { open?: boolean; newThread?: boolean; waitIfBusy?: boolean; deadline?: number },
  ): Promise<{ view: WebViewInfo }> {
    if (typeof text !== 'string' || text.trim().length === 0) throw new StepFailure('invalid-argument', 'text must be a non-empty string')
    if (text.length > this.maxChars) throw new StepFailure('too-long', `text exceeds ${this.maxChars} characters`)
    const minuteAgo = this.now() - 60_000
    while (this.sentAt.length && this.sentAt[0]! < minuteAgo) this.sentAt.shift()
    if (this.sentAt.length >= this.perMinute) throw new StepFailure('rate-limited', `at most ${this.perMinute} messages per minute`)

    const view = await this.host.view()
    if (!view) throw new StepFailure('view-not-open', 'ask the user to open the plugin view and click Open')
    if (!agentInControl(view)) throw new StepFailure('user-in-control', 'the user has not handed this view to agents, or took it back')

    if (o.open && !isOnSite(view.url, this.table.site.hosts)) {
      await this.cdp(view, 'Page.navigate', { url: this.table.site.home })
      await this.waitFor(view, (p) => p.composerFound || p.signedOutHit || p.challengeHit, 15_000)
    }

    let p = await this.probe(view)
    // Never type into, or read from, a page outside the site's hosts (the user may have followed a link).
    if (!isOnSite(p.url, this.table.site.hosts)) throw new StepFailure('off-site', 'the view is not on the site; use open:true or navigate back')
    if (p.challengeHit) throw new StepFailure('challenge', 'a bot check is showing; the user must solve it in the view')
    if (p.signedOutHit || urlSignedOut(p.url, this.table.signedOut.urlPatterns)) throw new StepFailure('signed-out', 'sign in to the site in the plugin view first')
    if (p.busy) {
      if (!o.waitIfBusy) throw new StepFailure('busy', 'the site is still generating a reply')
      p = await this.waitFor(view, (q) => !q.busy, Math.max(0, (o.deadline ?? this.now()) - this.now()), 'busy')
    }

    if (o.newThread) {
      const sel = list(this.table.newChat?.selector)
      if (sel.length) {
        const c = (await this.evaluate(view, expressionFor(pageClick, { selectors: sel }))) as { found: boolean; disabled: boolean }
        if (!c.found) throw new StepFailure('selector-miss', 'newChat')
      } else if (this.table.newChat?.url) {
        await this.cdp(view, 'Page.navigate', { url: this.table.newChat.url })
      } else {
        throw new StepFailure('invalid-argument', 'this site has no newChat entry in its adapter table')
      }
      await this.waitFor(view, (q) => q.composerFound && q.replyCount === 0, 10_000, 'selector-miss')
    }
    return { view }
  }

  /** Steps ④–⑥: remember reply count, insert text, submit, confirm. */
  private async submit(view: WebViewInfo, text: string): Promise<{ before: ProbeResult; after: ProbeResult }> {
    const before = await this.probe(view)
    if (!isOnSite(before.url, this.table.site.hosts)) throw new StepFailure('off-site', 'the view left the site before typing')
    if (!before.composerFound) throw new StepFailure('selector-miss', `composer${badDetail(before)}`)
    const focus = (await this.evaluate(
      view,
      expressionFor(pageFocusComposer, { composer: list(this.table.composer.selector), kind: this.table.composer.kind }),
    )) as { found: boolean }
    if (!focus.found) throw new StepFailure('selector-miss', 'composer')
    await this.cdp(view, 'Input.insertText', { text })
    const inserted = await this.probe(view)
    const head = text.trim().slice(0, 24)
    if (!normalise(inserted.composerText).includes(normalise(head))) throw new StepFailure('insert-failed', 'the composer did not take the text')

    const click = list(this.table.submit.click)
    let clicked = false
    if (click.length) {
      const c = (await this.evaluate(view, expressionFor(pageClick, { selectors: click }))) as { found: boolean; disabled: boolean }
      if (c.found && c.disabled) throw new StepFailure('submit-unconfirmed', 'the send button is disabled')
      clicked = c.found
    }
    if (!clicked) {
      if (!this.table.submit.key) throw new StepFailure('selector-miss', 'submit')
      await this.pressKey(view, this.table.submit.key)
    }
    this.sentAt.push(this.now())

    const confirmBy = this.now() + this.submitConfirmMs
    for (;;) {
      await this.sleep(Math.min(this.pollMs, 500))
      const after = await this.probe(view)
      const cleared = !normalise(after.composerText).includes(normalise(head))
      if (cleared || after.busy || after.replyCount > before.replyCount) return { before, after }
      if (this.now() >= confirmBy) throw new StepFailure('submit-unconfirmed', 'composer not cleared and no busy indicator after submit')
    }
  }

  private async pressKey(view: WebViewInfo, key: string): Promise<void> {
    const modifiers = KEY_MODIFIERS[key] ?? 0
    const base = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, modifiers }
    await this.cdp(view, 'Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...base })
    await this.cdp(view, 'Input.dispatchKeyEvent', { type: 'keyUp', ...base })
  }

  // ---------------------------------------------------------------- low level

  private probeArgs(): ProbeArgs {
    return {
      composer: list(this.table.composer.selector),
      busy: this.table.busy.selectors,
      reply: this.table.reply.selector,
      textSelector: this.table.reply.textSelector,
      extract: this.table.reply.extract ?? 'innerText',
      signedOutSelectors: this.table.signedOut.selectors ?? [],
      challengeSelectors: this.table.challenge?.selectors ?? [...ADAPTER_DEFAULTS.challengeSelectors],
    }
  }

  async probe(view: WebViewInfo): Promise<ProbeResult> {
    const p = (await this.evaluate(view, expressionFor(pageProbe, this.probeArgs()))) as ProbeResult
    const titles = this.table.challenge?.titlePatterns ?? [...ADAPTER_DEFAULTS.challengeTitlePatterns]
    if (!p.challengeHit && titles.some((t) => new RegExp(t, 'i').test(p.title))) p.challengeHit = true
    return p
  }

  private async waitFor(
    view: WebViewInfo,
    cond: (p: ProbeResult) => boolean,
    ms: number,
    reason: FailReason = 'timeout',
  ): Promise<ProbeResult> {
    const until = this.now() + ms
    for (;;) {
      const p = await this.probe(view)
      if (cond(p)) return p
      if (this.now() >= until) throw new StepFailure(reason, reason === 'busy' ? 'the site stayed busy' : undefined)
      await this.sleep(this.pollMs)
    }
  }

  private async evaluate(view: WebViewInfo, expression: string): Promise<unknown> {
    const r = (await this.cdp(view, 'Runtime.evaluate', { expression, returnByValue: true })) as {
      result?: { value?: unknown }
      exceptionDetails?: { text?: string }
    }
    if (r?.exceptionDetails) throw new StepFailure('error', `page script failed: ${r.exceptionDetails.text ?? 'exception'}`)
    return r?.result?.value
  }

  private cdp(view: WebViewInfo, method: string, params?: Record<string, unknown>): Promise<unknown> {
    return this.host.cdp(view.viewId, method, params)
  }
}

function agentInControl(v: WebViewInfo): boolean {
  return v.owner === 'agent' && v.control === 'agent'
}

function clamp(n: number, lo: number, hi: number): number {
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : hi
}

function normalise(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}

function sameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin
  } catch {
    return false
  }
}

function badDetail(p: ProbeResult): string {
  return p.badSelectors.length ? ` (invalid selectors: ${p.badSelectors.join(', ')})` : ''
}

/**
 * Maps any thrown error to a typed failure. Codes follow Navide 0.2.39's view-side web.* contract:
 * USER_IN_CONTROL arrives as CAPABILITY_DENIED "the user is in control of this web view (<reason>)",
 * the execution policy as CAPABILITY_DENIED "agent execution policy denied …", an unknown or destroyed
 * view as INVALID_ARGUMENT, and a Navide without web.cdp as UNKNOWN "no handler for 'web.cdp'".
 * Host messages are not forwarded except the short, Host-authored CAPABILITY_DENIED text.
 */
export function toFailure(e: unknown): Failure {
  if (e instanceof StepFailure) return { ok: false, reason: e.reason, ...(e.detail ? { detail: e.detail } : {}) }
  const code = (e as { code?: unknown })?.code
  const message = String((e as { message?: unknown })?.message ?? e)
  if (code === 'USER_IN_CONTROL') return { ok: false, reason: 'user-in-control' }
  if (code === 'CAPABILITY_DENIED') {
    if (/user is in control|user-owned|manual_takeover|agent_handoff/.test(message)) return { ok: false, reason: 'user-in-control' }
    if (/execution policy/i.test(message)) {
      return { ok: false, reason: 'policy-denied', detail: "agent execution policy denied web access; add this plugin to the allowlist in Settings" }
    }
    return { ok: false, reason: 'cdp-denied', detail: message.replace(/[\r\n]+/g, ' ').slice(0, 160) }
  }
  if (code === 'METHOD_NOT_FOUND' || ((code === 'UNKNOWN' || code === undefined) && /web\.cdp/.test(message))) {
    return { ok: false, reason: 'cdp-unavailable', detail: 'this Navide has no web.cdp (needs 0.2.39 or later)' }
  }
  if (code === 'INVALID_ARGUMENT') return { ok: false, reason: 'view-not-open', detail: 'the web view is gone or refused the request' }
  return { ok: false, reason: 'error', detail: typeof code === 'string' ? code : 'unexpected error' }
}
