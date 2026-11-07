import { deriveAgentToolPrefix, validateAgentTools } from '@navide/plugin-contracts'
import { afterEach, describe, expect, it } from 'vitest'
import { AdapterEngine } from '../src/engine/engine.js'
import { agentToolDeclarations, deriveToolPrefix, pickResult, registerAgentTools } from '../src/tools/agentTools.js'
import { createFakeSite, TABLE } from './fixtures/fakeSite.js'

const IDS = ['nt-neil.openai-dots', 'nt-neil.grok-bot', 'nt-neil.meta-muse', 'nt-neil.manus', 'nt-neil.gemini-tasks', 'nt-neil.perplexity']

describe('tool prefix', () => {
  it('matches @navide/plugin-contracts for the six plugin ids', () => {
    for (const id of IDS) expect(deriveToolPrefix(id)).toBe(deriveAgentToolPrefix(id))
    expect(deriveToolPrefix('nt-neil.openai-dots')).toBe('openaidots')
  })
  it('refuses ids whose prefix would exceed 16 chars', () => {
    expect(() => deriveToolPrefix('nt-neil.perplexity-computer')).toThrow(/prefix/)
  })
})

describe('agentToolDeclarations', () => {
  it('passes the Host validator for every plugin id', () => {
    for (const id of IDS) {
      const manifest = {
        id,
        contributes: { views: [{ id: 'main', kind: 'custom', location: 'left', title: 'x', entry: 'frontend/main/index.html' }], agentTools: agentToolDeclarations({ pluginId: id, view: 'main', siteName: 'Site' }) },
      }
      expect(validateAgentTools(manifest as never)).toEqual([])
    }
  })
})

describe('registerAgentTools', () => {
  let site: ReturnType<typeof createFakeSite> | undefined
  afterEach(() => site?.dispose())

  const harness = () => {
    site = createFakeSite()
    const handlers = new Map<string, (a: Record<string, unknown>) => unknown>()
    const dispose = registerAgentTools({
      pluginId: 'nt-neil.openai-dots',
      engine: new AdapterEngine(TABLE, site.host),
      onAgentToolCall: ((name: string, h: (a: Record<string, unknown>) => unknown) => {
        handlers.set(name, h)
        return { dispose: () => handlers.delete(name) }
      }) as never,
    })
    return { handlers, dispose }
  }

  it('registers send/ask/status under the derived prefix and disposes them', async () => {
    const { handlers, dispose } = harness()
    expect([...handlers.keys()].sort()).toEqual(['openaidots_ask', 'openaidots_send', 'openaidots_status'])
    expect(await handlers.get('openaidots_ask')!({ text: 'ping', timeout_s: 5 })).toMatchObject({ ok: true, text: 'pong' })
    expect(await handlers.get('openaidots_status')!({})).toMatchObject({ ok: true, state: 'idle' })
    dispose()
    expect(handlers.size).toBe(0)
  })

  it('validates arguments', async () => {
    const { handlers } = harness()
    expect(await handlers.get('openaidots_send')!({ text: 1 })).toMatchObject({ ok: false, reason: 'invalid-argument' })
    expect(await handlers.get('openaidots_ask')!({ text: 'x', timeout_s: 999 })).toMatchObject({ ok: false, reason: 'invalid-argument' })
  })
})

describe('pickResult', () => {
  it('drops keys outside the whitelist and non-primitive values', () => {
    const out = pickResult({ ok: true, text: 'a', cookies: 'sid=1', headers: { authorization: 'x' }, detail: { nested: 1 } }, ['ok', 'text', 'detail'])
    expect(out).toEqual({ ok: true, text: 'a' })
  })
})
