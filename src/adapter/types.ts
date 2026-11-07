/**
 * Selector table ("adapter") for one cloud agent website.
 *
 * Every selector list is tried in order; the first match wins. Fallbacks must be
 * written into the table explicitly — the engine never guesses a selector.
 */
export type SelectorList = string | string[]

export interface AdapterTable {
  $schema?: string
  /** Table format version. */
  version: 1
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

export const ADAPTER_DEFAULTS = {
  quietMs: 1500,
  pollMs: 500,
  submitConfirmMs: 3000,
  perMinute: 6,
  maxChars: 8000,
  challengeTitlePatterns: ['just a moment', 'verify you are human', 'checking your browser', 'attention required'],
  challengeSelectors: ['#challenge-form', '#cf-challenge-running', 'iframe[src*="challenges.cloudflare.com"]'],
} as const
