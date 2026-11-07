import type { WebhookConfig, WebhookConfigStore } from '../engine/webhook.js'

export type SecretMode = 'encrypted' | 'memory'

export interface WebhookSecretStore extends WebhookConfigStore {
  /** "encrypted": Navide's secrets capability (encrypted on this machine). "memory": this view only. */
  mode(): SecretMode
}

/** Keeps the webhook config in this view's memory only (no persistence of any kind). */
export function createMemoryWebhookStore(): WebhookSecretStore {
  let value: WebhookConfig | null = null
  return {
    mode: () => 'memory',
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
