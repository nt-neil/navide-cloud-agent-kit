import type { AdapterTable } from './types.js'

/**
 * Runtime validation of an adapter table. Mirrors schema/adapter.schema.json
 * (kept in sync by tests) so a plugin view can refuse a broken table at load
 * instead of failing on the first tool call. Returns a list of problems; empty means valid.
 */
export function validateAdapterTable(input: unknown): string[] {
  const errors: string[] = []
  const t = input as Record<string, any>
  const fail = (path: string, msg: string) => errors.push(`${path}: ${msg}`)
  const isObj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v)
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
  const known = (obj: Record<string, any>, path: string, keys: string[]) => {
    for (const k of Object.keys(obj)) if (!keys.includes(k)) fail(`${path}.${k}`, 'is not a known property')
  }
  const int = (v: unknown, path: string, min: number, max: number) => {
    if (v === undefined) return
    if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) fail(path, `must be an integer in ${min}..${max}`)
  }

  if (!isObj(t)) return ['table: must be an object']
  if (t.kind !== undefined && t.kind !== 'cdp' && t.kind !== 'webhook') return ['kind: must be "cdp" or "webhook"']
  const webhook = t.kind === 'webhook'
  known(
    t,
    'table',
    webhook
      ? ['$schema', 'version', 'kind', 'site', 'signedOut', 'challenge', 'webhook', 'reply', 'limits']
      : ['$schema', 'version', 'kind', 'site', 'signedOut', 'challenge', 'composer', 'submit', 'busy', 'reply', 'done', 'limits', 'newChat'],
  )
  if (t.version !== 1) fail('version', 'must be 1')

  if (!isObj(t.site)) fail('site', 'is required')
  else {
    known(t.site, 'site', ['name', 'home', 'hosts'])
    str(t.site.name, 'site.name', 80)
    if (typeof t.site.home !== 'string' || !t.site.home.startsWith('https://')) fail('site.home', 'must be an https:// URL')
    strArr(t.site.hosts, 'site.hosts', 1, 32, 253)
    if (Array.isArray(t.site.hosts)) t.site.hosts.forEach((h: unknown, i: number) => {
      if (typeof h === 'string' && !/^(\*\.)?[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/.test(h)) fail(`site.hosts[${i}]`, 'must be a bare hostname')
    })
  }
  if (!isObj(t.signedOut)) {
    if (!webhook || t.signedOut !== undefined) fail('signedOut', webhook ? 'must be an object' : 'is required')
  } else { known(t.signedOut, 'signedOut', ['urlPatterns', 'selectors']); regexes(t.signedOut.urlPatterns, 'signedOut.urlPatterns'); strArr(t.signedOut.selectors, 'signedOut.selectors') }
  if (t.challenge !== undefined) {
    if (!isObj(t.challenge)) fail('challenge', 'must be an object')
    else { known(t.challenge, 'challenge', ['selectors', 'titlePatterns']); strArr(t.challenge.selectors, 'challenge.selectors'); regexes(t.challenge.titlePatterns, 'challenge.titlePatterns') }
  }
  if (webhook) {
    validateWebhookPart(t, fail, isObj, known, strArr, str, int, regexes)
    return errors
  }
  if (!isObj(t.composer)) fail('composer', 'is required')
  else {
    known(t.composer, 'composer', ['selector', 'kind'])
    selList(t.composer.selector, 'composer.selector')
    if (t.composer.kind !== 'contenteditable' && t.composer.kind !== 'textarea') fail('composer.kind', 'must be contenteditable or textarea')
  }
  if (!isObj(t.submit) || Object.keys(t.submit).length === 0) fail('submit', 'needs click and/or key')
  else {
    known(t.submit, 'submit', ['click', 'key'])
    if (t.submit.click !== undefined) selList(t.submit.click, 'submit.click')
    if (t.submit.key !== undefined && !['Enter', 'Meta+Enter', 'Control+Enter'].includes(t.submit.key)) fail('submit.key', 'must be Enter, Meta+Enter or Control+Enter')
  }
  if (!isObj(t.busy)) fail('busy', 'is required')
  else { known(t.busy, 'busy', ['selectors']); strArr(t.busy.selectors, 'busy.selectors', 1) }
  if (!isObj(t.reply)) fail('reply', 'is required')
  else {
    known(t.reply, 'reply', ['selector', 'textSelector', 'extract'])
    str(t.reply.selector, 'reply.selector')
    if (t.reply.textSelector !== undefined) str(t.reply.textSelector, 'reply.textSelector')
    if (t.reply.extract !== undefined && t.reply.extract !== 'innerText' && t.reply.extract !== 'textContent') fail('reply.extract', 'must be innerText or textContent')
  }
  if (t.done !== undefined) {
    if (!isObj(t.done)) fail('done', 'must be an object')
    else { known(t.done, 'done', ['quietMs', 'pollMs', 'submitConfirmMs']); int(t.done.quietMs, 'done.quietMs', 200, 30000); int(t.done.pollMs, 'done.pollMs', 100, 5000); int(t.done.submitConfirmMs, 'done.submitConfirmMs', 500, 30000) }
  }
  if (t.limits !== undefined) {
    if (!isObj(t.limits)) fail('limits', 'must be an object')
    else { known(t.limits, 'limits', ['perMinute', 'maxChars']); int(t.limits.perMinute, 'limits.perMinute', 1, 60); int(t.limits.maxChars, 'limits.maxChars', 1, 100000) }
  }
  if (t.newChat !== undefined) {
    if (!isObj(t.newChat) || Object.keys(t.newChat).length === 0) fail('newChat', 'needs selector and/or url')
    else {
      known(t.newChat, 'newChat', ['selector', 'url'])
      if (t.newChat.selector !== undefined) selList(t.newChat.selector, 'newChat.selector')
      if (t.newChat.url !== undefined && (typeof t.newChat.url !== 'string' || !t.newChat.url.startsWith('https://'))) fail('newChat.url', 'must be an https:// URL')
    }
  }
  return errors
}

type Fail = (path: string, msg: string) => void
function validateWebhookPart(
  t: Record<string, any>,
  fail: Fail,
  isObj: (v: unknown) => v is Record<string, any>,
  known: (o: Record<string, any>, path: string, keys: string[]) => void,
  strArr: (v: unknown, path: string, min?: number, max?: number, itemMax?: number) => void,
  str: (v: unknown, path: string, max?: number) => void,
  int: (v: unknown, path: string, min: number, max: number) => void,
  regexes: (v: unknown, path: string) => void,
) {
  const w = t.webhook
  if (!isObj(w)) fail('webhook', 'is required')
  else {
    known(w, 'webhook', ['urlPattern', 'hosts', 'keyPattern', 'body'])
    regexes([w.urlPattern], 'webhook.urlPattern')
    if (typeof w.urlPattern === 'string' && !w.urlPattern.startsWith('^https://')) fail('webhook.urlPattern', 'must start with ^https://')
    strArr(w.hosts, 'webhook.hosts', 1, 8, 253)
    if (Array.isArray(w.hosts)) w.hosts.forEach((h: unknown, i: number) => {
      if (typeof h === 'string' && !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(h)) fail(`webhook.hosts[${i}]`, 'must be a bare hostname without wildcard')
    })
    if (w.keyPattern !== undefined) regexes([w.keyPattern], 'webhook.keyPattern')
    if (w.body !== undefined) {
      if (!isObj(w.body)) fail('webhook.body', 'must be an object')
      else {
        known(w.body, 'webhook.body', ['textField', 'requestIdField', 'callbackField'])
        for (const k of ['textField', 'requestIdField', 'callbackField']) if (w.body[k] !== undefined) str(w.body[k], `webhook.body.${k}`, 64)
      }
    }
  }
  if (t.reply !== undefined) {
    if (!isObj(t.reply) || (t.reply.mode !== 'deliver' && t.reply.mode !== 'none')) fail('reply.mode', 'must be deliver or none')
    else known(t.reply, 'reply', ['mode'])
  }
  if (t.limits !== undefined) {
    if (!isObj(t.limits)) fail('limits', 'must be an object')
    else {
      known(t.limits, 'limits', ['perMinute', 'perHour', 'maxChars'])
      int(t.limits.perMinute, 'limits.perMinute', 1, 60)
      int(t.limits.perHour, 'limits.perHour', 1, 3600)
      int(t.limits.maxChars, 'limits.maxChars', 1, 100000)
    }
  }
}

export function assertAdapterTable(input: unknown): AdapterTable {
  const errors = validateAdapterTable(input)
  if (errors.length) throw new Error(`Invalid adapter table:\n  ${errors.join('\n  ')}`)
  return input as AdapterTable
}
