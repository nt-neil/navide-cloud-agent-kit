import Ajv2020 from 'ajv/dist/2020.js'
import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { kindServesTools } from '../src/adapter/types.js'
import { validateAdapterTable } from '../src/adapter/validate.js'
import { TABLE } from './fixtures/fakeSite.js'

const schema = JSON.parse(readFileSync(new URL('../schema/adapter.schema.json', import.meta.url), 'utf8'))
const ajv = new (Ajv2020 as unknown as typeof Ajv2020.default)({ allErrors: true, strict: false })
const schemaValid = ajv.compile(schema)

const examples = readdirSync(new URL('../examples/adapters/', import.meta.url)).filter((f) => f.endsWith('.json'))

// TABLE (tests/fixtures) polls faster than the schema allows on purpose; the cases below fix that first.
const BASE = { ...TABLE, done: { quietMs: 200, pollMs: 100 } }
const invalid: Array<[string, unknown]> = [
  ['missing composer', { ...BASE, composer: undefined }],
  ['bad kind', { ...BASE, composer: { selector: '#a', kind: 'input' } }],
  ['empty submit', { ...BASE, submit: {} }],
  ['http home', { ...BASE, site: { ...BASE.site, home: 'http://x.com' } }],
  ['host with scheme', { ...BASE, site: { ...BASE.site, hosts: ['https://x.com'] } }],
  ['unknown key', { ...BASE, extra: 1 }],
  ['busy empty', { ...BASE, busy: { selectors: [] } }],
  ['quietMs too small', { ...BASE, done: { quietMs: 10 } }],
  ['version 2', { ...BASE, version: 2 }],
]

const read = (f: string) => JSON.parse(readFileSync(new URL(`../examples/adapters/${f}`, import.meta.url), 'utf8'))
const API = read('manus.api.json')
const MCP = read('perplexity.mcp.json')
const DISPLAY = read('display.json')
const kindInvalid: Array<[string, unknown]> = [
  ['unknown kind', { ...DISPLAY, kind: 'scrape' }],
  ['display with a composer', { ...DISPLAY, composer: { selector: '#a', kind: 'textarea' } }],
  ['api over http', { ...API, api: { ...API.api, baseUrl: 'http://api.manus.ai' } }],
  ['api without create', { ...API, api: { ...API.api, operations: { status: API.api.operations.status } } }],
  ['api bad header', { ...API, api: { ...API.api, auth: { header: 'x key' } } }],
  ['api path without slash', { ...API, api: { ...API.api, operations: { create: { method: 'POST', path: 'v2/task.create' } } } }],
  ['mcp basic auth', { ...MCP, mcp: { ...MCP.mcp, auth: 'basic' } }],
  ['mcp without send tool', { ...MCP, mcp: { ...MCP.mcp, tools: {} } }],
]

describe('adapter kinds', () => {
  it.each(kindInvalid)('rejects %s in both validators', (_n, t) => {
    const clean = JSON.parse(JSON.stringify(t))
    expect(validateAdapterTable(clean).length).toBeGreaterThan(0)
    expect(schemaValid(clean)).toBe(false)
  })
  it('serves tools only for cdp and webhook', () => {
    expect([TABLE, read('grok-bot.webhook.json'), API, MCP, DISPLAY].map((t) => kindServesTools(t))).toEqual([true, true, false, false, false])
  })
})

describe('adapter table validation', () => {
  it('accepts every example table and the harness fixture in both validators', () => {
    const read = (rel: string) => JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'))
    const tables = [...examples.map((f) => read(`../examples/adapters/${f}`)), read('../devtools/fixtures/fake-chat.adapter.json')]
    for (const t of tables) {
      expect(validateAdapterTable(t)).toEqual([])
      expect(schemaValid(t), JSON.stringify(schemaValid.errors)).toBe(true)
    }
  })
  it.each(invalid)('rejects %s in both validators', (_name, t) => {
    const clean = JSON.parse(JSON.stringify(t))
    expect(validateAdapterTable(clean).length).toBeGreaterThan(0)
    expect(schemaValid(clean)).toBe(false)
  })
})
