/**
 * Selector table ("adapter") for one cloud agent website.
 *
 * Every selector list is tried in order; the first match wins. Fallbacks must be
 * written into the table explicitly — the engine never guesses a selector.
 */
export type SelectorList = string | string[]

/** Fields every adapter kind shares: the site shown in the view and how to tell it is signed out. */
export interface SiteInfo {
  /** Display name, e.g. "OpenAI dots". */
  name: string
  /** Entry URL, loaded when the view opens. */
  home: string
  /** Hostnames that belong to the site (incl. its auth host). */
  hosts: string[]
}

/** Drives the site's page over web.cdp (the default kind). */
export interface CdpAdapterTable {
  $schema?: string
  /** Table format version. */
  version: 1
  kind?: 'cdp'
  site: {
    /** Display name, e.g. "OpenAI dots". */
    name: string
    /** Entry URL, loaded when the view opens and by `<prefix>_send {open:true}`. */
    home: string
    /** Hostnames that belong to the site (incl. its auth host). Used to tell "on site" from "elsewhere". */
    hosts: string[]
  }
  /** Signed-out detection: any URL regex or selector hit means signed out. */
  signedOut: {
    urlPatterns?: string[]
    selectors?: string[]
  }
  /** Bot challenge (e.g. Cloudflare) detection. Defaults cover Cloudflare's interstitial. */
  challenge?: {
    selectors?: string[]
    titlePatterns?: string[]
  }
  composer: {
    selector: SelectorList
    kind: 'contenteditable' | 'textarea'
  }
  /** How to submit. `click` is tried first; `key` is used only when no click selector is given or matches. */
  submit: {
    click?: SelectorList
    key?: 'Enter' | 'Meta+Enter' | 'Control+Enter'
  }
  /** Busy indicators: any selector present means the site is generating. */
  busy: {
    selectors: string[]
  }
  reply: {
    /** Matches every assistant message node; the last one is the reply. */
    selector: string
    /** Optional selector inside the message node holding the text. */
    textSelector?: string
    extract?: 'innerText' | 'textContent'
  }
  done?: {
    /** Reply text must stay unchanged this long (ms). Default 1500. */
    quietMs?: number
    /** Poll interval (ms). Default 500. */
    pollMs?: number
    /** How long to wait for the submit to be confirmed (ms). Default 3000. */
    submitConfirmMs?: number
  }
  limits?: {
    /** Max messages sent per rolling minute. Default 6. */
    perMinute?: number
    /** Max characters per message. Default 8000. */
    maxChars?: number
  }
  /** Optional: how to start a new conversation (`new_thread: true`). */
  newChat?: {
    selector?: SelectorList
    url?: string
  }
}

/**
 * Talks to the service through its official inbound webhook (e.g. a Grok Bot routine trigger).
 * The user pastes the webhook URL and key into the plugin view; replies, when the service can
 * call back, arrive through `<prefix>_deliver` (callback → Navide webhook listener → pipeline → a pane
 * that calls the tool). The page in the view is only for the user to watch.
 */
export interface WebhookAdapterTable {
  $schema?: string
  version: 1
  kind: 'webhook'
  site: SiteInfo
  signedOut?: { urlPatterns?: string[]; selectors?: string[] }
  challenge?: { selectors?: string[]; titlePatterns?: string[] }
  webhook: {
    /** Regex the pasted webhook URL must match (must start with https://). */
    urlPattern: string
    /** Hosts the view POSTs to; declared as permissions.network.hosts. */
    hosts: string[]
    /** Optional regex the pasted key must match (sanity check, e.g. a vendor prefix). */
    keyPattern?: string
    /** JSON body field names. Defaults: text, navide_request_id, callback. */
    body?: { textField?: string; requestIdField?: string; callbackField?: string }
  }
  /** "deliver": replies come back through `<prefix>_deliver`; "none": send-only (no _ask). Default "deliver". */
  reply?: { mode: 'deliver' | 'none' }
  limits?: {
    perMinute?: number
    perHour?: number
    maxChars?: number
  }
}

/**
 * Talks to the service's official REST API with the user's own API key (e.g. Manus API v2).
 * Interface only in this kit version: no engine yet, so a plugin with this kind ships no agent tools.
 */
export interface ApiAdapterTable {
  $schema?: string
  version: 1
  kind: 'api'
  site: SiteInfo
  signedOut?: { urlPatterns?: string[]; selectors?: string[] }
  challenge?: { selectors?: string[]; titlePatterns?: string[] }
  api: {
    /** e.g. https://api.manus.ai */
    baseUrl: string
    /** Hosts the view calls; declared as permissions.network.hosts once enabled. */
    hosts: string[]
    /** How the key is sent, e.g. {header: "x-manus-api-key", scheme: "none"} or {header: "Authorization", scheme: "Bearer"}. */
    auth: { header: string; scheme?: 'Bearer' | 'none'; keyPattern?: string }
    operations: {
      /** Start a task with a message. */
      create: ApiOperation
      /** Continue a task (thread). */
      followUp?: ApiOperation
      /** Read a task's state. */
      status?: ApiOperation
      /** Read a task's messages (reply text). */
      messages?: ApiOperation
    }
    /** Optional outbound notification the service offers (e.g. Manus task_stopped, RSA-SHA256 signed). */
    callback?: { register?: ApiOperation; signature: 'rsa-sha256' | 'hmac-sha256' | 'none'; doneEvents?: string[] }
  }
  limits?: { perMinute?: number; perHour?: number; maxChars?: number }
}

export interface ApiOperation {
  method: 'GET' | 'POST'
  /** Path under baseUrl, e.g. /v2/task.create */
  path: string
  /** Body field carrying the message text. */
  textField?: string
  /** Body field carrying the task/thread id. */
  threadField?: string
}

/**
 * Acts as an MCP client of the service's official MCP server (e.g. Perplexity Computer, OAuth with the
 * user's account). Interface only in this kit version: no engine yet, so no agent tools.
 */
export interface McpAdapterTable {
  $schema?: string
  version: 1
  kind: 'mcp'
  site: SiteInfo
  signedOut?: { urlPatterns?: string[]; selectors?: string[] }
  challenge?: { selectors?: string[]; titlePatterns?: string[] }
  mcp: {
    url: string
    hosts: string[]
    transport?: 'http'
    auth: 'oauth' | 'none'
    /** Remote tool names that back <prefix>_send/_ask (send) and _status (status). */
    tools: { send: string; status?: string; cancel?: string }
    /** Argument names for the message text and the thread to continue. */
    textArg?: string
    threadArg?: string
  }
  limits?: { perMinute?: number; perHour?: number; maxChars?: number }
}

/** Shows the site in the view only: no automation and no agent tools. */
export interface DisplayAdapterTable {
  $schema?: string
  version: 1
  kind: 'display'
  site: SiteInfo
  signedOut?: { urlPatterns?: string[]; selectors?: string[] }
  challenge?: { selectors?: string[]; titlePatterns?: string[] }
}

export type AdapterTable = CdpAdapterTable | WebhookAdapterTable | ApiAdapterTable | McpAdapterTable | DisplayAdapterTable

export const ADAPTER_KINDS = ['cdp', 'webhook', 'api', 'mcp', 'display'] as const
export type AdapterKind = (typeof ADAPTER_KINDS)[number]

export const adapterKind = (t: AdapterTable): AdapterKind => t.kind ?? 'cdp'
export const isWebhookTable = (t: AdapterTable): t is WebhookAdapterTable => t.kind === 'webhook'
export const isCdpTable = (t: AdapterTable): t is CdpAdapterTable => (t.kind ?? 'cdp') === 'cdp'
/** Kinds this kit version can serve agent tools for. api and mcp are declared but not enabled yet. */
export const ENABLED_TOOL_KINDS: readonly AdapterKind[] = ['cdp', 'webhook']
export const kindServesTools = (t: AdapterTable): boolean => ENABLED_TOOL_KINDS.includes(adapterKind(t))

export const ADAPTER_DEFAULTS = {
  quietMs: 1500,
  pollMs: 500,
  submitConfirmMs: 3000,
  perMinute: 6,
  maxChars: 8000,
  challengeTitlePatterns: ['just a moment', 'verify you are human', 'checking your browser', 'attention required'],
  challengeSelectors: ['#challenge-form', '#cf-challenge-running', 'iframe[src*="challenges.cloudflare.com"]'],
} as const
