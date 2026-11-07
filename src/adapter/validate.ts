import { ADAPTER_KINDS, type AdapterTable } from './types.js'

type Obj = Record<string, any>

const HOST_RE = /^(\*\.)?[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/
const STRICT_HOST_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/

function checker(errors: string[]) {
  const fail = (path: string, msg: string) => errors.push(`${path}: ${msg}`)
  const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
  const str = (v: unknown, path: string, max = 512) => {
    if (typeof v !== 'string' || v.length === 0 || v.length > max) fail(path, `must be a non-empty string of at most ${max} chars`)
  }
  const strArr = (v: unknown, path: string, min = 0, max = 8, itemMax = 512) => {
    if (v === undefined && min === 0) return
    if (!Array.isArray(v) || v.length < min || v.length > max) return fail(path, `must be an array of ${min}..${max} strings`)
    v.forEach((s, i) => str(s, `${path}[${i}]`, itemMax))
  }
  const selList = (v: unknown, path: string) => (Array.isArray(v) ? strArr(v, path, 1) : str(v, path))
  const regexes = (v: unknown, path: string) => {
    strArr(v, path, 0, 8, 256)
    if (Array.isArray(v)) v.forEach((p, i) => { try { new RegExp(p, 'i') } catch { fail(`${path}[${i}]`, 'is not a valid regular expression') } })
  }
  const regex = (v: unknown, path: string) => {
    str(v, path, 256)
    if (typeof v === 'string') try { new RegExp(v) } catch { fail(path, 'is not a valid regular expression') }
  }
  const known = (o: Obj, path: string, keys: string[]) => {
    for (const k of Object.keys(o)) if (!keys.includes(k)) fail(`${path}.${k}`, 'is not a known property')
  }
  const int = (v: unknown, path: string, min: number, max: number) => {
    if (v === undefined) return
    if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) fail(path, `must be an integer in ${min}..${max}`)
  }
  const https = (v: unknown, path: string) => {
    if (typeof v !== 'string' || !v.startsWith('https://')) fail(path, 'must be an https:// URL')
  }
  const hosts = (v: unknown, path: string, strict: boolean, max = 32) => {
    strArr(v, path, 1, max, 253)
    if (Array.isArray(v)) v.forEach((h: unknown, i: number) => {
      if (typeof h === 'string' && !(strict ? STRICT_HOST_RE : HOST_RE).test(h)) fail(`${path}[${i}]`, strict ? 'must be a bare hostname without wildcard' : 'must be a bare hostname')
    })
  }
  const obj = (v: unknown, path: string, required: boolean): v is Obj => {
    if (isObj(v)) return true
    if (required || v !== undefined) fail(path, required ? 'is required' : 'must be an object')
    return false
  }
  const limits = (v: unknown, keys: Array<[string, number, number]>) => {
    if (!obj(v, 'limits', false)) return
    known(v, 'limits', keys.map((k) => k[0]))
    for (const [k, lo, hi] of keys) int(v[k], `limits.${k}`, lo, hi)
  }
  return { fail, isObj, str, strArr, selList, regexes, regex, known, int, https, hosts, obj, limits }
}

type Check = ReturnType<typeof checker>

const COMMON = ['$schema', 'version', 'kind', 'site', 'signedOut', 'challenge']

/** Shared parts: version, site, signedOut, challenge. */
function validateCommon(t: Obj, c: Check, signedOutRequired: boolean) {
  if (t.version !== 1) c.fail('version', 'must be 1')
  if (c.obj(t.site, 'site', true)) {
    c.known(t.site, 'site', ['name', 'home', 'hosts'])
    c.str(t.site.name, 'site.name', 80)
    c.https(t.site.home, 'site.home')
    c.hosts(t.site.hosts, 'site.hosts', false)
  }
  if (c.obj(t.signedOut, 'signedOut', signedOutRequired)) {
    c.known(t.signedOut, 'signedOut', ['urlPatterns', 'selectors'])
    c.regexes(t.signedOut.urlPatterns, 'signedOut.urlPatterns')
    c.strArr(t.signedOut.selectors, 'signedOut.selectors')
  }
  if (c.obj(t.challenge, 'challenge', false)) {
    c.known(t.challenge, 'challenge', ['selectors', 'titlePatterns'])
    c.strArr(t.challenge.selectors, 'challenge.selectors')
    c.regexes(t.challenge.titlePatterns, 'challenge.titlePatterns')
  }
}

function validateCdp(t: Obj, c: Check) {
  c.known(t, 'table', [...COMMON, 'composer', 'submit', 'busy', 'reply', 'done', 'limits', 'newChat'])
  validateCommon(t, c, true)
  if (c.obj(t.composer, 'composer', true)) {
    c.known(t.composer, 'composer', ['selector', 'kind'])
    c.selList(t.composer.selector, 'composer.selector')
    if (t.composer.kind !== 'contenteditable' && t.composer.kind !== 'textarea') c.fail('composer.kind', 'must be contenteditable or textarea')
  }
  if (!c.isObj(t.submit) || Object.keys(t.submit).length === 0) c.fail('submit', 'needs click and/or key')
  else {
    c.known(t.submit, 'submit', ['click', 'key'])
    if (t.submit.click !== undefined) c.selList(t.submit.click, 'submit.click')
    if (t.submit.key !== undefined && !['Enter', 'Meta+Enter', 'Control+Enter'].includes(t.submit.key)) c.fail('submit.key', 'must be Enter, Meta+Enter or Control+Enter')
  }
  if (c.obj(t.busy, 'busy', true)) {
    c.known(t.busy, 'busy', ['selectors'])
    c.strArr(t.busy.selectors, 'busy.selectors', 1)
  }
  if (c.obj(t.reply, 'reply', true)) {
    c.known(t.reply, 'reply', ['selector', 'textSelector', 'extract'])
    c.str(t.reply.selector, 'reply.selector')
    if (t.reply.textSelector !== undefined) c.str(t.reply.textSelector, 'reply.textSelector')
    if (t.reply.extract !== undefined && t.reply.extract !== 'innerText' && t.reply.extract !== 'textContent') c.fail('reply.extract', 'must be innerText or textContent')
  }
  if (c.obj(t.done, 'done', false)) {
    c.known(t.done, 'done', ['quietMs', 'pollMs', 'submitConfirmMs'])
    c.int(t.done.quietMs, 'done.quietMs', 200, 30000)
    c.int(t.done.pollMs, 'done.pollMs', 100, 5000)
    c.int(t.done.submitConfirmMs, 'done.submitConfirmMs', 500, 30000)
  }
  c.limits(t.limits, [['perMinute', 1, 60], ['maxChars', 1, 100000]])
  if (t.newChat !== undefined) {
    if (!c.isObj(t.newChat) || Object.keys(t.newChat).length === 0) c.fail('newChat', 'needs selector and/or url')
    else {
      c.known(t.newChat, 'newChat', ['selector', 'url'])
      if (t.newChat.selector !== undefined) c.selList(t.newChat.selector, 'newChat.selector')
      if (t.newChat.url !== undefined) c.https(t.newChat.url, 'newChat.url')
    }
  }
}

function validateWebhook(t: Obj, c: Check) {
  c.known(t, 'table', [...COMMON, 'webhook', 'reply', 'limits'])
  validateCommon(t, c, false)
  const w = t.webhook
  if (c.obj(w, 'webhook', true)) {
    c.known(w, 'webhook', ['urlPattern', 'hosts', 'keyPattern', 'body'])
    c.regex(w.urlPattern, 'webhook.urlPattern')
    if (typeof w.urlPattern === 'string' && !w.urlPattern.startsWith('^https://')) c.fail('webhook.urlPattern', 'must start with ^https://')
    c.hosts(w.hosts, 'webhook.hosts', true, 8)
    if (w.keyPattern !== undefined) c.regex(w.keyPattern, 'webhook.keyPattern')
    if (c.obj(w.body, 'webhook.body', false)) {
      c.known(w.body, 'webhook.body', ['textField', 'requestIdField', 'callbackField'])
      for (const k of ['textField', 'requestIdField', 'callbackField']) if (w.body[k] !== undefined) c.str(w.body[k], `webhook.body.${k}`, 64)
    }
  }
  if (t.reply !== undefined) {
    if (!c.isObj(t.reply) || (t.reply.mode !== 'deliver' && t.reply.mode !== 'none')) c.fail('reply.mode', 'must be deliver or none')
    else c.known(t.reply, 'reply', ['mode'])
  }
  c.limits(t.limits, [['perMinute', 1, 60], ['perHour', 1, 3600], ['maxChars', 1, 100000]])
}

const HTTP_METHODS = ['GET', 'POST']

function validateApi(t: Obj, c: Check) {
  c.known(t, 'table', [...COMMON, 'api', 'limits'])
  validateCommon(t, c, false)
  const a = t.api
  if (!c.obj(a, 'api', true)) return
  c.known(a, 'api', ['baseUrl', 'hosts', 'auth', 'operations', 'callback'])
  c.https(a.baseUrl, 'api.baseUrl')
  c.hosts(a.hosts, 'api.hosts', true, 8)
  if (c.obj(a.auth, 'api.auth', true)) {
    c.known(a.auth, 'api.auth', ['header', 'scheme', 'keyPattern'])
    c.str(a.auth.header, 'api.auth.header', 64)
    if (typeof a.auth.header === 'string' && !/^[A-Za-z0-9-]+$/.test(a.auth.header)) c.fail('api.auth.header', 'must be an HTTP header name')
    if (a.auth.scheme !== undefined && a.auth.scheme !== 'Bearer' && a.auth.scheme !== 'none') c.fail('api.auth.scheme', 'must be Bearer or none')
    if (a.auth.keyPattern !== undefined) c.regex(a.auth.keyPattern, 'api.auth.keyPattern')
  }
  const op = (v: unknown, path: string, required: boolean) => {
    if (!c.obj(v, path, required)) return
    c.known(v, path, ['method', 'path', 'textField', 'threadField'])
    if (!HTTP_METHODS.includes(v.method)) c.fail(`${path}.method`, 'must be GET or POST')
    c.str(v.path, `${path}.path`, 256)
    if (typeof v.path === 'string' && !v.path.startsWith('/')) c.fail(`${path}.path`, 'must start with /')
    if (v.textField !== undefined) c.str(v.textField, `${path}.textField`, 64)
    if (v.threadField !== undefined) c.str(v.threadField, `${path}.threadField`, 64)
  }
  if (c.obj(a.operations, 'api.operations', true)) {
    c.known(a.operations, 'api.operations', ['create', 'followUp', 'status', 'messages'])
    op(a.operations.create, 'api.operations.create', true)
    op(a.operations.followUp, 'api.operations.followUp', false)
    op(a.operations.status, 'api.operations.status', false)
    op(a.operations.messages, 'api.operations.messages', false)
  }
  if (c.obj(a.callback, 'api.callback', false)) {
    c.known(a.callback, 'api.callback', ['register', 'signature', 'doneEvents'])
    op(a.callback.register, 'api.callback.register', false)
    if (!['rsa-sha256', 'hmac-sha256', 'none'].includes(a.callback.signature)) c.fail('api.callback.signature', 'must be rsa-sha256, hmac-sha256 or none')
    c.strArr(a.callback.doneEvents, 'api.callback.doneEvents', 0, 8, 64)
  }
  c.limits(t.limits, [['perMinute', 1, 60], ['perHour', 1, 3600], ['maxChars', 1, 100000]])
}

function validateMcp(t: Obj, c: Check) {
  c.known(t, 'table', [...COMMON, 'mcp', 'limits'])
  validateCommon(t, c, false)
  const m = t.mcp
  if (!c.obj(m, 'mcp', true)) return
  c.known(m, 'mcp', ['url', 'hosts', 'transport', 'auth', 'tools', 'threadArg', 'textArg'])
  c.https(m.url, 'mcp.url')
  c.hosts(m.hosts, 'mcp.hosts', true, 8)
  if (m.transport !== undefined && m.transport !== 'http') c.fail('mcp.transport', 'must be http')
  if (m.auth !== 'oauth' && m.auth !== 'none') c.fail('mcp.auth', 'must be oauth or none')
  if (c.obj(m.tools, 'mcp.tools', true)) {
    c.known(m.tools, 'mcp.tools', ['send', 'status', 'cancel'])
    c.str(m.tools.send, 'mcp.tools.send', 64)
    if (m.tools.status !== undefined) c.str(m.tools.status, 'mcp.tools.status', 64)
    if (m.tools.cancel !== undefined) c.str(m.tools.cancel, 'mcp.tools.cancel', 64)
  }
  if (m.threadArg !== undefined) c.str(m.threadArg, 'mcp.threadArg', 64)
  if (m.textArg !== undefined) c.str(m.textArg, 'mcp.textArg', 64)
  c.limits(t.limits, [['perMinute', 1, 60], ['perHour', 1, 3600], ['maxChars', 1, 100000]])
}

function validateDisplay(t: Obj, c: Check) {
  c.known(t, 'table', COMMON)
  validateCommon(t, c, false)
}

/**
 * Runtime validation of an adapter table. Mirrors schema/adapter.schema.json
 * (kept in sync by tests) so a plugin view can refuse a broken table at load
 * instead of failing on the first tool call. Returns a list of problems; empty means valid.
 */
export function validateAdapterTable(input: unknown): string[] {
  const errors: string[] = []
  const c = checker(errors)
  if (!c.isObj(input)) return ['table: must be an object']
  const t = input
  const kind = t.kind ?? 'cdp'
  if (!ADAPTER_KINDS.includes(kind)) return [`kind: must be one of ${ADAPTER_KINDS.join(', ')}`]
  ;({ cdp: validateCdp, webhook: validateWebhook, api: validateApi, mcp: validateMcp, display: validateDisplay })[kind as (typeof ADAPTER_KINDS)[number]](t, c)
  return errors
}

export function assertAdapterTable(input: unknown): AdapterTable {
  const errors = validateAdapterTable(input)
  if (errors.length) throw new Error(`Invalid adapter table:\n  ${errors.join('\n  ')}`)
  return input as AdapterTable
}
