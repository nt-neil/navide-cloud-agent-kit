import { createPluginCapabilityClient, createPluginSettingsStore } from '@navide/plugin-sdk'
import type { WebhookConfig, WebhookConfigStore } from '../engine/webhook.js'

const KEY = 'cloud-agent-kit.webhook'

/**
 * Keeps the pasted webhook URL/key in the plugin's Host-managed storage (scope "plugin").
 * Navide 0.2.39 offers plugins no encrypted secret store, so this is plain Host storage, readable
 * only by this plugin; the view never renders the key back and no tool returns it.
 */
export function createWebhookConfigStore(ctx = createPluginCapabilityClient()): WebhookConfigStore {
  const store = createPluginSettingsStore(ctx as never, 'plugin')
  return {
    async load() {
      const v = (await store.get(KEY)) as Partial<WebhookConfig> | undefined
      if (!v || typeof v.url !== 'string' || typeof v.key !== 'string') return null
      return { url: v.url, key: v.key, ...(typeof v.callbackUrl === 'string' && v.callbackUrl ? { callbackUrl: v.callbackUrl } : {}) }
    },
    async save(c) {
      await store.set(KEY, { url: c.url, key: c.key, ...(c.callbackUrl ? { callbackUrl: c.callbackUrl } : {}) })
    },
    async clear() {
      await store.delete(KEY)
    },
  }
}
