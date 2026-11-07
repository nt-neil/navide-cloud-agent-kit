import type { WebhookConfig, WebhookConfigStore } from '../engine/webhook.js'

/**
 * Holds the pasted webhook URL/key in this view's memory only. They are never written to disk,
 * Host storage or anything that could sync off this machine: Navide 0.2.39 gives plugins no
 * encrypted secret store yet, and plain plugin storage is not acceptable for keys. Reloading or
 * closing the view forgets them, so the user pastes them again.
 *
 * Upgrade path: once the Host ships an encrypted `secrets` capability, replace this with a store
 * backed by it (same WebhookConfigStore interface); nothing else in the kit changes.
 */
export function createWebhookConfigStore(): WebhookConfigStore & { readonly persistent: false } {
  let value: WebhookConfig | null = null
  return {
    persistent: false,
    async load() {
      return value ? { ...value } : null
    },
    async save(c) {
      value = { url: c.url, key: c.key, ...(c.callbackUrl ? { callbackUrl: c.callbackUrl } : {}) }
    },
    async clear() {
      value = null
    },
  }
}
