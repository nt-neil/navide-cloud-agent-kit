import type { WebhookAdapterTable } from '../adapter/types.js'
import type { Activity, AskInput, AskResult, Failure, SendInput, SendResult, SiteDriver, StatusResult } from './types.js'

/** What the user pastes into the view. Kept in the plugin's Host-managed storage, never returned by a tool. */
export interface WebhookConfig {
  url: string
  key: string
  /** Optional URL the service should POST its reply to (e.g. a tunnel to Navide's webhook listener). */
  callbackUrl?: string
}

export interface WebhookConfigStore {
  load(): Promise<WebhookConfig | null>
  save(config: WebhookConfig): Promise<void>
  clear(): Promise<void>
}

export interface WebhookEngineOptions {
  fetch?: typeof fetch
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  newId?: () => string
  /** A run with no reply after this long no longer counts as pending. Default 30 min. */
  runTtlMs?: number
}

interface Run {
  sentAt: number
  delivered?: { text: string; at: number }
  waiter?: (text: string) => void
}

const DEFAULTS = { perMinute: 6, perHour: 200, maxChars: 8000, runTtlMs: 30 * 60_000 }

/** Checks a pasted config against the adapter table. Returns problems; never echoes the key. */
export function validateWebhookConfig(table: WebhookAdapterTable, c: WebhookConfig): string[] {
  const errors: string[] = []
  // Keeps the stored secret well under the Host's 16 KiB value limit.
  if (c.url.length > 2048 || c.key.length > 4096 || (c.callbackUrl?.length ?? 0) > 2048) errors.push('URL or key is too long')
  let host = ''
  try {
    const u = new URL(c.url)
    host = u.hostname
    if (u.protocol !== 'https:') errors.push('webhook URL must use https')
  } catch {
    errors.push('webhook URL is not a valid URL')
  }
  if (!new RegExp(table.webhook.urlPattern).test(c.url)) errors.push('webhook URL does not look like this service\'s webhook URL')
  if (host && !table.webhook.hosts.includes(host)) errors.push(`webhook host ${host} is not one of ${table.webhook.hosts.join(', ')}`)
  if (!c.key || /\s/.test(c.key)) errors.push('key is empty or contains spaces')
  else if (table.webhook.keyPattern && !new RegExp(table.webhook.keyPattern).test(c.key)) errors.push('key does not match the expected format')
  if (c.callbackUrl) {
    try {
      if (new URL(c.callbackUrl).protocol !== 'https:') errors.push('callback URL must use https')
    } catch {
      errors.push('callback URL is not a valid URL')
    }
  }
  return errors
}

/**
 * Sends messages through a service's official inbound webhook and matches replies that come back
 * through `deliver(requestId, text)`. There is no outbound webhook from these services, so "busy"
 * means "runs sent and not yet answered".
 */
export class WebhookEngine implements SiteDriver {
  private readonly fetchFn: typeof fetch
  private readonly now: () => number
  private readonly sleep: (ms: number) => Promise<void>
  private readonly newId: () => string
  private readonly runTtlMs: number
  private readonly runs = new Map<string, Run>()
  private readonly sentAt: number[] = []
  private lastReplyAt: number | undefined
  private listeners = new Set<(a: Activity) => void>()

  constructor(
    readonly table: WebhookAdapterTable,
    private readonly store: WebhookConfigStore,
    o: WebhookEngineOptions = {},
  ) {
    this.fetchFn = o.fetch ?? ((...a) => globalThis.fetch(...a))
    this.now = o.now ?? (() => Date.now())
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
    this.newId = o.newId ?? randomId
    this.runTtlMs = o.runTtlMs ?? DEFAULTS.runTtlMs
  }

  get replyMode(): 'deliver' | 'none' {
    return this.table.reply?.mode ?? 'deliver'
  }

  get pendingRuns(): number {
    this.prune()
    let n = 0
    for (const r of this.runs.values()) if (!r.delivered) n++
    return n
  }

  get busy(): boolean {
    return this.pendingRuns > 0
  }

  get partial(): string {
    return ''
  }

  onActivity(listener: (a: Activity) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(a: Activity) {
    for (const l of this.listeners) l(a)
  }

  async status(): Promise<StatusResult> {
    const config = await this.store.load()
    const last = this.lastReplyAt ? { last_reply_at: new Date(this.lastReplyAt).toISOString() } : {}
    if (!config) return { ok: true, state: 'not-configured', url: '', pending_runs: 0, ...last }
    const pending = this.pendingRuns
    return { ok: true, state: pending > 0 ? 'busy' : 'idle', url: '', pending_runs: pending, ...last }
  }

  async send(input: SendInput): Promise<SendResult> {
    const startedAt = this.now()
    this.emit({ phase: 'sending', tool: 'send', startedAt })
    try {
      const r = await this.post(input.text)
      return r.ok ? { ok: true, submitted: true, request_id: r.id } : { ...r, submitted: false }
    } finally {
      this.emit({ phase: 'idle', lastReplyAt: this.lastReplyAt })
    }
  }

  async ask(input: AskInput): Promise<AskResult> {
    const started = this.now()
    if (this.replyMode !== 'deliver') {
      return { ok: false, reason: 'reply-unavailable', detail: 'this service cannot return replies; use send', elapsed_ms: 0 }
    }
    const timeoutMs = Math.round(Math.min(300, Math.max(1, input.timeoutS ?? 110)) * 1000)
    this.emit({ phase: 'sending', tool: 'ask', startedAt: started })
    try {
      const r = await this.post(input.text)
      if (!r.ok) return { ...r, elapsed_ms: this.now() - started }
      this.emit({ phase: 'waiting', tool: 'ask', startedAt: started })
      const run = this.runs.get(r.id)!
      const text = await new Promise<string | null>((resolve) => {
        run.waiter = resolve
        void this.sleep(timeoutMs).then(() => resolve(null))
      })
      run.waiter = undefined
      if (text === null) {
        return { ok: false, reason: 'timeout', detail: `no reply delivered within ${Math.round(timeoutMs / 1000)} s`, request_id: r.id, elapsed_ms: this.now() - started }
      }
      return { ok: true, text, request_id: r.id, elapsed_ms: this.now() - started }
    } finally {
      this.emit({ phase: 'idle', lastReplyAt: this.lastReplyAt })
    }
  }

  /** A reply for `requestId` arrived (callback → listener → pipeline → pane → `<prefix>_deliver`). */
  deliver(requestId: string, text: string): { ok: boolean; reason?: string; waiting?: boolean } {
    this.prune()
    const run = this.runs.get(requestId)
    if (!run) return { ok: false, reason: 'unknown-request' }
    if (run.delivered) return { ok: false, reason: 'already-delivered' }
    run.delivered = { text, at: this.now() }
    this.lastReplyAt = this.now()
    const waiting = !!run.waiter
    run.waiter?.(text)
    return { ok: true, waiting }
  }

  private async post(text: string): Promise<({ ok: true; id: string }) | Failure> {
    const maxChars = this.table.limits?.maxChars ?? DEFAULTS.maxChars
    if (typeof text !== 'string' || !text.trim()) return { ok: false, reason: 'invalid-argument', detail: 'text must be a non-empty string' }
    if (text.length > maxChars) return { ok: false, reason: 'too-long', detail: `text exceeds ${maxChars} characters` }
    const now = this.now()
    while (this.sentAt.length && this.sentAt[0]! < now - 3_600_000) this.sentAt.shift()
    const lastMinute = this.sentAt.filter((t) => t >= now - 60_000).length
    if (lastMinute >= (this.table.limits?.perMinute ?? DEFAULTS.perMinute)) return { ok: false, reason: 'rate-limited', detail: 'per-minute limit reached' }
    if (this.sentAt.length >= (this.table.limits?.perHour ?? DEFAULTS.perHour)) return { ok: false, reason: 'rate-limited', detail: 'per-hour limit reached' }
    // Reserve the slot before the first await, so concurrent calls cannot all pass the check.
    // It is released only when the request never reaches the network; a sent request keeps it
    // whatever the answer, since the service may have counted it.
    const slot = now
    this.sentAt.push(slot)
    const release = () => {
      const i = this.sentAt.indexOf(slot)
      if (i >= 0) this.sentAt.splice(i, 1)
    }

    const config = await this.store.load()
    if (!config) {
      release()
      return { ok: false, reason: 'not-configured', detail: 'paste the webhook URL and key in the plugin view first' }
    }
    if (validateWebhookConfig(this.table, config).length) {
      release()
      return { ok: false, reason: 'not-configured', detail: 'the saved webhook settings are invalid; re-enter them in the plugin view' }
    }

    const id = this.newId()
    const f = { text: 'text', requestId: 'navide_request_id', callback: 'callback', ...stripUndefined(this.table.webhook.body) }
    const body: Record<string, string> = { [f.text]: text, [f.requestId]: id }
    if (config.callbackUrl) body[f.callback] = config.callbackUrl
    let res: Response
    try {
      res = await this.fetchFn(config.url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        credentials: 'omit',
        redirect: 'error',
      })
    } catch {
      return { ok: false, reason: 'network-error', detail: 'the webhook could not be reached' }
    }
    if (res.status >= 200 && res.status < 300) {
      this.runs.set(id, { sentAt: this.now() })
      return { ok: true, id }
    }
    const detail = `HTTP ${res.status}`
    if (res.status === 401 || res.status === 403) return { ok: false, reason: 'auth-failed', detail: `${detail}: the key was refused` }
    if (res.status === 429) return { ok: false, reason: 'rate-limited', detail: `${detail}: the service's limit was reached` }
    if (res.status >= 500) return { ok: false, reason: 'remote-error', detail }
    return { ok: false, reason: 'rejected', detail: `${detail}: the service refused the run (disabled or unknown routine?)` }
  }

  private prune() {
    const cutoff = this.now() - this.runTtlMs
    for (const [id, r] of this.runs) if (!r.waiter && (r.delivered ? r.delivered.at : r.sentAt) < cutoff) this.runs.delete(id)
  }
}

function stripUndefined<T extends object>(o: T | undefined): Partial<T> {
  if (!o) return {}
  return Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === 'string' && v.length > 0)) as Partial<T>
}

function randomId(): string {
  const b = new Uint8Array(12)
  globalThis.crypto.getRandomValues(b)
  return `nv_${Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')}`
}
