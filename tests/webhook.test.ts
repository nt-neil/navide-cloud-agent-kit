import { validateAgentTools } from '@navide/plugin-contracts'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { WebhookAdapterTable } from '../src/adapter/types.js'
import { validateAdapterTable } from '../src/adapter/validate.js'
import { validateWebhookConfig, WebhookEngine, type WebhookConfig, type WebhookConfigStore } from '../src/engine/webhook.js'
import { agentToolDeclarations, registerAgentTools } from '../src/tools/agentTools.js'

const TABLE = JSON.parse(readFileSync(new URL('../examples/adapters/grok-bot.webhook.json', import.meta.url), 'utf8')) as WebhookAdapterTable
// Fake credentials are assembled at run time so no key-shaped literal ever lands in git.
const fakeKey = (prefix: string) => [prefix, 'fake', Math.random().toString(36).slice(2, 12)].join('_')
const CONFIG: WebhookConfig = {
  url: 'https://api2.cursor.sh/automations/webhook/rt_123',
  key: fakeKey(['cr', 'sr'].join('')),
  callbackUrl: 'https://tunnel.example.com/webhook/abc',
}

function memoryStore(initial: WebhookConfig | null = CONFIG): WebhookConfigStore & { value: WebhookConfig | null } {
  return {
    value: initial,
    async load() { return this.value },
    async save(c) { this.value = c },
    async clear() { this.value = null },
  }
}

function fakeFetch(status = 200) {
  const calls: Array<{ url: string; init: RequestInit }> = []
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return new Response('{}', { status })
  }) as unknown as typeof fetch
  return { fn, calls }
}

let seq = 0
const setup = (o: { status?: number; store?: ReturnType<typeof memoryStore>; table?: WebhookAdapterTable } = {}) => {
  const f = fakeFetch(o.status)
  const store = o.store ?? memoryStore()
  const engine = new WebhookEngine(o.table ?? TABLE, store, { fetch: f.fn, newId: () => `nv_${++seq}` })
  return { engine, store, calls: f.calls }
}

describe('webhook adapter table', () => {
  it('the Grok Bot example validates', () => {
    expect(validateAdapterTable(TABLE)).toEqual([])
  })
  it('rejects a non-https URL pattern and wildcard hosts', () => {
    expect(validateAdapterTable({ ...TABLE, webhook: { ...TABLE.webhook, urlPattern: '^http://x' } }).length).toBeGreaterThan(0)
    expect(validateAdapterTable({ ...TABLE, webhook: { ...TABLE.webhook, hosts: ['*.cursor.sh'] } }).length).toBeGreaterThan(0)
    expect(validateAdapterTable({ ...TABLE, composer: { selector: '#x', kind: 'textarea' } }).length).toBeGreaterThan(0)
  })
})

describe('validateWebhookConfig', () => {
  it('accepts a matching URL and key', () => {
    expect(validateWebhookConfig(TABLE, CONFIG)).toEqual([])
  })
  it('refuses other hosts, http, a malformed key, and never echoes the key', () => {
    const wrongKey = fakeKey(['s', 'k'].join(''))
    const errs = validateWebhookConfig(TABLE, { url: 'https://evil.example.com/automations/webhook/x', key: wrongKey })
    expect(errs.length).toBeGreaterThan(0)
    expect(JSON.stringify(errs)).not.toContain(wrongKey)
    expect(validateWebhookConfig(TABLE, { ...CONFIG, callbackUrl: 'http://insecure' }).length).toBeGreaterThan(0)
  })
})

describe('WebhookEngine', () => {
  it('posts text, request id and callback with the Bearer key, and never returns the key', async () => {
    const { engine, calls } = setup()
    const r = await engine.send({ text: 'hello' })
    expect(r).toMatchObject({ ok: true, submitted: true, request_id: expect.stringMatching(/^nv_/) })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe(CONFIG.url)
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${CONFIG.key}`)
    expect(calls[0]!.init.credentials).toBe('omit')
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ text: 'hello', navide_request_id: (r as { request_id: string }).request_id, callback: CONFIG.callbackUrl })
    expect(JSON.stringify(r)).not.toContain(CONFIG.key)
  })

  it.each([
    [401, 'auth-failed'],
    [403, 'auth-failed'],
    [400, 'rejected'],
    [404, 'rejected'],
    [429, 'rate-limited'],
    [503, 'remote-error'],
  ])('maps HTTP %i to %s without leaking the URL or key', async (status, reason) => {
    const { engine } = setup({ status })
    const r = await engine.send({ text: 'x' })
    expect(r).toMatchObject({ ok: false, submitted: false, reason })
    expect(JSON.stringify(r)).not.toContain(CONFIG.key)
    expect(JSON.stringify(r)).not.toContain('rt_123')
  })

  it('network-error, not-configured, too-long, rate-limited', async () => {
    const broken = new WebhookEngine(TABLE, memoryStore(), { fetch: (async () => { throw new TypeError('fail') }) as unknown as typeof fetch })
    expect(await broken.send({ text: 'x' })).toMatchObject({ reason: 'network-error' })
    expect(await setup({ store: memoryStore(null) }).engine.send({ text: 'x' })).toMatchObject({ reason: 'not-configured' })
    expect(await setup().engine.send({ text: 'x'.repeat(8001) })).toMatchObject({ reason: 'too-long' })
    const { engine } = setup({ table: { ...TABLE, limits: { perMinute: 1 } } })
    expect(await engine.send({ text: 'a' })).toMatchObject({ ok: true })
    expect(await engine.send({ text: 'b' })).toMatchObject({ reason: 'rate-limited' })
  })

  it('holds the rate limit under concurrent calls', async () => {
    const { engine, calls } = setup({ table: { ...TABLE, limits: { perMinute: 2 } } })
    const results = await Promise.all([1, 2, 3, 4, 5].map((i) => engine.send({ text: `m${i}` })))
    expect(results.filter((r) => r.ok)).toHaveLength(2)
    expect(results.filter((r) => !r.ok && r.reason === 'rate-limited')).toHaveLength(3)
    expect(calls).toHaveLength(2)
  })

  it('gives the slot back when nothing was sent', async () => {
    const store = memoryStore(null)
    const { engine } = setup({ store, table: { ...TABLE, limits: { perMinute: 1 } } })
    expect(await engine.send({ text: 'a' })).toMatchObject({ reason: 'not-configured' })
    store.value = CONFIG
    expect(await engine.send({ text: 'b' })).toMatchObject({ ok: true })
  })

  it('treats a saved config that no longer validates as not-configured', async () => {
    const { engine, calls } = setup({ store: memoryStore({ url: 'https://evil.example.com/x', key: CONFIG.key }) })
    expect(await engine.send({ text: 'x' })).toMatchObject({ reason: 'not-configured' })
    expect(calls).toHaveLength(0)
  })

  it('ask resolves when the reply is delivered with the same request id', async () => {
    const { engine } = setup()
    const asking = engine.ask({ text: 'q', timeoutS: 5 })
    await new Promise((r) => setTimeout(r, 20))
    expect((await engine.status()).state).toBe('busy')
    const id = `nv_${seq}`
    expect(engine.deliver('nv_unknown', 'x')).toEqual({ ok: false, reason: 'unknown-request' })
    expect(engine.deliver(id, 'the answer')).toEqual({ ok: true, waiting: true })
    expect(await asking).toMatchObject({ ok: true, text: 'the answer', request_id: id })
    expect(engine.deliver(id, 'again')).toEqual({ ok: false, reason: 'already-delivered' })
    expect(await engine.status()).toMatchObject({ state: 'idle', pending_runs: 0 })
  })

  it('ask times out with the request id when nothing is delivered', async () => {
    const { engine } = setup()
    expect(await engine.ask({ text: 'q', timeoutS: 1 })).toMatchObject({ ok: false, reason: 'timeout', request_id: expect.any(String) })
  })

  it('send-only tables refuse ask without posting', async () => {
    const { engine, calls } = setup({ table: { ...TABLE, reply: { mode: 'none' } } })
    expect(await engine.ask({ text: 'q' })).toMatchObject({ reason: 'reply-unavailable' })
    expect(calls).toHaveLength(0)
  })

  it('status reports not-configured', async () => {
    expect(await setup({ store: memoryStore(null) }).engine.status()).toMatchObject({ state: 'not-configured' })
  })
})

describe('webhook agent tools', () => {
  it('declares send/ask/status/deliver (or send/status) and passes the Host validator', () => {
    for (const replyMode of ['deliver', 'none'] as const) {
      const agentTools = agentToolDeclarations({ pluginId: 'nt-neil.grok-bot', view: 'main', siteName: 'Grok Bot', kind: 'webhook', replyMode })
      expect(agentTools.map((t) => t.name)).toEqual(
        replyMode === 'deliver' ? ['grokbot_send', 'grokbot_ask', 'grokbot_status', 'grokbot_deliver'] : ['grokbot_send', 'grokbot_status'],
      )
      const manifest = { id: 'nt-neil.grok-bot', contributes: { views: [{ id: 'main', kind: 'custom', location: 'left', title: 'x', entry: 'frontend/main/index.html' }], agentTools } }
      expect(validateAgentTools(manifest as never)).toEqual([])
    }
  })

  it('serves deliver end to end and registers only the declared names', async () => {
    const { engine } = setup()
    const handlers = new Map<string, (a: Record<string, unknown>) => unknown>()
    const names = agentToolDeclarations({ pluginId: 'nt-neil.grok-bot', view: 'main', siteName: 'Grok Bot', kind: 'webhook' }).map((d) => d.name)
    registerAgentTools({
      pluginId: 'nt-neil.grok-bot',
      engine,
      names,
      onAgentToolCall: ((n: string, h: (a: Record<string, unknown>) => unknown) => (handlers.set(n, h), { dispose() {} })) as never,
    })
    expect([...handlers.keys()].sort()).toEqual(['grokbot_ask', 'grokbot_deliver', 'grokbot_send', 'grokbot_status'])
    const asking = handlers.get('grokbot_ask')!({ text: 'q', timeout_s: 5 }) as Promise<Record<string, unknown>>
    await new Promise((r) => setTimeout(r, 20))
    expect(await handlers.get('grokbot_status')!({})).toMatchObject({ state: 'busy', pending_runs: 1 })
    expect(await handlers.get('grokbot_deliver')!({ request_id: `nv_${seq}`, text: 'done' })).toEqual({ ok: true, waiting: true })
    const r = await asking
    expect(r).toMatchObject({ ok: true, text: 'done' })
    expect(JSON.stringify(r)).not.toContain(CONFIG.key)
    expect(await handlers.get('grokbot_deliver')!({ request_id: 1, text: 'x' })).toMatchObject({ reason: 'invalid-argument' })
  })
})
