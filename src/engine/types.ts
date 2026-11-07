/** Shape of a web view as reported by `web.list` / `web.changed` (Navide 0.2.39). */
export interface WebViewInfo {
  viewId: string
  space: string
  owner: 'agent' | 'user'
  control: 'agent' | 'user'
  state: 'idle' | 'running' | 'need-action' | 'done'
  note?: string
  url: string
  title: string
  loading: boolean
  attached: boolean
  agentScriptSinceLoad?: boolean
  openerViewId?: string
}

/** What the engine needs from the host: the current view and a CDP channel to it. */
export interface CloudAgentHost {
  /** The view this plugin drives, or null when it is not open. */
  view(): Promise<WebViewInfo | null>
  /** `web.cdp` (C5): returns the CDP result object. Throws an error with a `code` on failure. */
  cdp(viewId: string, method: string, params?: Record<string, unknown>): Promise<unknown>
}

export type FailReason =
  | 'view-not-open'
  | 'user-in-control'
  | 'signed-out'
  | 'challenge'
  | 'busy'
  | 'selector-miss'
  | 'insert-failed'
  | 'submit-unconfirmed'
  | 'timeout'
  | 'thread-changed'
  | 'rate-limited'
  | 'too-long'
  | 'invalid-argument'
  | 'cdp-unavailable'
  | 'cdp-denied'
  | 'policy-denied'
  | 'off-site'
  | 'not-configured'
  | 'auth-failed'
  | 'rejected'
  | 'remote-error'
  | 'network-error'
  | 'reply-unavailable'
  | 'error'

export interface Failure {
  ok: false
  reason: FailReason
  /** Human-readable detail, e.g. which selector missed. Never contains page secrets. */
  detail?: string
}

export type AgentState = 'idle' | 'busy' | 'signed-out' | 'not-open' | 'user-in-control' | 'challenge' | 'not-configured' | 'unknown'

export interface StatusResult {
  ok: true
  state: AgentState
  /** Current page URL without query string or fragment. */
  url: string
  last_reply_at?: string
  detail?: string
  /** Webhook adapters: runs sent and not yet answered through <prefix>_deliver. */
  pending_runs?: number
}

export interface SendInput {
  text: string
  newThread?: boolean
  open?: boolean
}

export type SendResult = { ok: true; submitted: true; thread_url?: string; request_id?: string } | (Failure & { submitted: false })

export interface AskInput {
  text: string
  newThread?: boolean
  waitIfBusy?: boolean
  /** Seconds to wait for the reply. */
  timeoutS?: number
}

export type AskResult =
  | { ok: true; text: string; elapsed_ms: number; thread_url?: string; request_id?: string }
  | (Failure & { text?: string; partial?: boolean; elapsed_ms?: number; request_id?: string })

export type Activity =
  | { phase: 'idle'; lastReplyAt?: number }
  | { phase: 'sending' | 'waiting'; tool: 'send' | 'ask'; startedAt: number }

/** What the agent tools and the view shell need from a site, whatever drives it (CDP or webhook). */
export interface SiteDriver {
  /** True while a call holds the site (or, for webhooks, while runs await a reply). */
  readonly busy: boolean
  /** Reply text received so far by the running ask. */
  readonly partial: string
  status(): Promise<StatusResult>
  send(input: SendInput): Promise<SendResult>
  ask(input: AskInput): Promise<AskResult>
  onActivity(listener: (a: Activity) => void): () => void
  /** Webhook adapters only: hand back a reply that arrived out of band. */
  deliver?(requestId: string, text: string): { ok: boolean; reason?: string; waiting?: boolean }
}
