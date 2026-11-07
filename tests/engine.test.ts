import { afterEach, describe, expect, it } from 'vitest'
import { AdapterEngine } from '../src/engine/engine.js'
import { createFakeSite, TABLE } from './fixtures/fakeSite.js'

let site: ReturnType<typeof createFakeSite> | undefined
afterEach(() => site?.dispose())
const setup = (o: Parameters<typeof createFakeSite>[0] = {}, table = TABLE) => {
  site = createFakeSite(o)
  return { site, engine: new AdapterEngine(table, site.host) }
}

describe('AdapterEngine.ask', () => {
  it('sends, waits for streaming to finish and returns the full reply', async () => {
    const { site, engine } = setup({ reply: ['Hel', 'lo ', 'there'] })
    const r = await engine.ask({ text: 'ping', timeoutS: 10 })
    expect(r).toMatchObject({ ok: true, text: 'Hello there', thread_url: 'https://chat.example.com/c/abc' })
    expect(site.sent).toEqual(['ping'])
    expect(site.calls).toContain('Input.insertText')
  })

  it('returns timeout with partial text when the reply never finishes', async () => {
    const { engine } = setup({ reply: ['part'], hang: true })
    const r = await engine.ask({ text: 'ping', timeoutS: 1 })
    expect(r).toMatchObject({ ok: false, reason: 'timeout', partial: true, text: 'part' })
  })

  it('reports thread-changed when the page moves to another conversation mid-reply', async () => {
    const { engine } = setup({ reply: ['a', 'b', 'c'], switchThread: true, chunkMs: 150 })
    const r = await engine.ask({ text: 'ping', timeoutS: 5 })
    expect(r).toMatchObject({ ok: false, reason: 'thread-changed', partial: true })
  })

  it('waits for an in-progress reply when wait_if_busy is set', async () => {
    const { site, engine } = setup()
    const stop = site.startBusy()
    setTimeout(stop, 300)
    const r = await engine.ask({ text: 'ping', waitIfBusy: true, timeoutS: 5 })
    expect(r).toMatchObject({ ok: true, text: 'pong' })
  })
})

describe('AdapterEngine.send failures (never guesses)', () => {
  it('submits and returns the thread url', async () => {
    const { engine } = setup()
    expect(await engine.send({ text: 'hi' })).toMatchObject({ ok: true, submitted: true })
  })
  it('view-not-open', async () => {
    const { site, engine } = setup()
    site.closeView()
    expect(await engine.send({ text: 'hi' })).toMatchObject({ ok: false, submitted: false, reason: 'view-not-open' })
  })
  it('user-in-control when not handed to agents or taken back', async () => {
    const { site, engine } = setup()
    site.setOwner('user')
    expect(await engine.send({ text: 'hi' })).toMatchObject({ reason: 'user-in-control' })
    site.setOwner('agent', 'user')
    expect(await engine.send({ text: 'hi' })).toMatchObject({ reason: 'user-in-control' })
  })
  it('signed-out by selector', async () => {
    const { engine } = setup({ signedOut: true })
    expect(await engine.send({ text: 'hi' })).toMatchObject({ reason: 'signed-out' })
  })
  it('busy', async () => {
    const { site, engine } = setup()
    site.startBusy()
    expect(await engine.send({ text: 'hi' })).toMatchObject({ reason: 'busy' })
  })
  it('selector-miss when the composer is absent', async () => {
    const { engine } = setup({ noComposer: true })
    expect(await engine.send({ text: 'hi' })).toMatchObject({ reason: 'selector-miss', detail: 'composer' })
  })
  it('submit-unconfirmed when nothing happens after submit', async () => {
    const { engine } = setup({ deadButton: true })
    expect(await engine.send({ text: 'hi' })).toMatchObject({ reason: 'submit-unconfirmed' })
  })
  it('challenge from the page title', async () => {
    const { engine } = setup({ title: 'Just a moment...' })
    expect(await engine.send({ text: 'hi' })).toMatchObject({ reason: 'challenge' })
  })
  it('too-long and invalid-argument', async () => {
    const { engine } = setup()
    expect(await engine.send({ text: 'x'.repeat(101) })).toMatchObject({ reason: 'too-long' })
    expect(await engine.send({ text: '  ' })).toMatchObject({ reason: 'invalid-argument' })
  })
  it('rate-limited after perMinute messages', async () => {
    const { engine } = setup({}, { ...TABLE, limits: { perMinute: 1, maxChars: 100 } })
    expect(await engine.send({ text: 'one' })).toMatchObject({ ok: true })
    await new Promise((r) => setTimeout(r, 300))
    expect(await engine.send({ text: 'two' })).toMatchObject({ reason: 'rate-limited' })
  })
  // Messages as Navide 0.2.39 (integration@845a6b240) answers them on the view side.
  it.each([
    ['CAPABILITY_DENIED', 'the user is in control of this web view (manual_takeover)', 'user-in-control'],
    ['CAPABILITY_DENIED', 'the user is in control of this web view (user-owned)', 'user-in-control'],
    ['CAPABILITY_DENIED', 'agent execution policy denied the operation', 'policy-denied'],
    ['CAPABILITY_DENIED', 'web view request denied', 'cdp-denied'],
    ['INVALID_ARGUMENT', 'invalid web view request', 'view-not-open'],
    ['UNKNOWN', "no handler for 'web.cdp'", 'cdp-unavailable'],
    ['USER_IN_CONTROL', 'USER_IN_CONTROL', 'user-in-control'],
    ['INTERNAL_ERROR', 'boom', 'error'],
  ])('maps host %s "%s" to %s', async (code, message, reason) => {
    const { site, engine } = setup()
    site.failCdp(code, message)
    expect(await engine.send({ text: 'hi' })).toMatchObject({ ok: false, reason })
  })
  it('refuses to type when the view is off the site', async () => {
    const { site, engine } = setup()
    site.dom.reconfigure({ url: 'https://evil.example.net/' })
    expect(await engine.send({ text: 'hi' })).toMatchObject({ reason: 'off-site' })
    expect(site.sent).toEqual([])
  })
  it('navigates home with open:true when off the site', async () => {
    const { site, engine } = setup()
    site.dom.reconfigure({ url: 'https://evil.example.net/' })
    expect(await engine.send({ text: 'hi', open: true })).toMatchObject({ ok: true })
  })
  it('rejects a concurrent call with busy', async () => {
    const { engine } = setup({ reply: ['slow'], chunkMs: 200 })
    const first = engine.ask({ text: 'one', timeoutS: 5 })
    expect(await engine.send({ text: 'two' })).toMatchObject({ reason: 'busy' })
    expect(await first).toMatchObject({ ok: true })
  })
  it('starts a new thread via newChat', async () => {
    const { site, engine } = setup()
    await engine.ask({ text: 'one', timeoutS: 5 })
    const r = await engine.ask({ text: 'two', newThread: true, timeoutS: 5 })
    expect(r).toMatchObject({ ok: true, text: 'pong' })
    expect(site.dom.window.document.querySelectorAll('[data-role="assistant"]').length).toBe(1)
  })
})

describe('AdapterEngine.status', () => {
  it('reports idle, busy, signed-out, not-open, user-in-control', async () => {
    const { site, engine } = setup()
    expect(await engine.status()).toMatchObject({ state: 'idle', url: 'https://chat.example.com/' })
    const stop = site.startBusy()
    expect(await engine.status()).toMatchObject({ state: 'busy' })
    stop()
    site.setOwner('user')
    expect(await engine.status()).toMatchObject({ state: 'user-in-control' })
    site.closeView()
    expect(await engine.status()).toMatchObject({ state: 'not-open' })
  })
  it('strips query string and fragment from URLs', async () => {
    const { site, engine } = setup()
    site.dom.reconfigure({ url: 'https://chat.example.com/c/1?token=secret#x' })
    const s = await engine.status()
    expect(s.url).toBe('https://chat.example.com/c/1')
    expect(JSON.stringify(s)).not.toContain('secret')
  })
})
