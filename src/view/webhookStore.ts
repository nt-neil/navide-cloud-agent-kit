import { createPluginCapabilityClient, createPluginSecretStore } from '@navide/plugin-sdk'
import type { WebhookConfig, WebhookConfigStore } from '../engine/webhook.js'

/** Secret name inside the plugin's own namespace (^[A-Za-z0-9_.-]{1,128}$). */
export const WEBHOOK_SECRET_NAME = 'cloud-agent-kit.webhook'

/** Minimal slice of the SDK's PluginSecretStore the kit uses (Navide 0.2.39 `secrets` capability). */
export interface SecretBackend {
  set(name: string, value: string): Promise<unknown>
  get(name: string): Promise<unknown>
  delete(name: string): Promise<unknown>
}

export type SecretMode = 'encrypted' | 'memory'

export interface WebhookSecretStore extends WebhookConfigStore {
  /** "encrypted": Navide's secrets capability (encrypted on this machine). "memory": this view only. */
  mode(): SecretMode
}

const unavailable = (r: unknown) => typeof r === 'object' && r !== null && (r as { ok?: unknown }).ok === false

/**
 * Keeps the pasted webhook URL/key in Navide's encrypted per-plugin `secrets` store (declare
 * "secrets" in permissions.system). When the machine has no secure storage (SECRETS_UNAVAILABLE),
 * or the Host lacks the capability or refuses it, the config is kept in this view's memory only —
 * never in plain-text storage, files or localStorage. Values never appear in logs, errors or tool results.
 */
export function createWebhookConfigStore(
  backend: SecretBackend = createPluginSecretStore(createPluginCapabilityClient()),
): WebhookSecretStore {
  let memoryOnly = false
  let memory: WebhookConfig | null = null
  const toMemory = () => {
    memoryOnly = true
  }
  return {
    mode: () => (memoryOnly ? 'memory' : 'encrypted'),
    async load() {
      if (memoryOnly) return memory ? { ...memory } : null
      let r: unknown
      try {
        r = await backend.get(WEBHOOK_SECRET_NAME)
      } catch {
        toMemory()
        return memory ? { ...memory } : null
      }
      if (unavailable(r)) {
        toMemory()
        return memory ? { ...memory } : null
      }
      const got = r as { present?: boolean; value?: unknown }
      if (!got.present || typeof got.value !== 'string') return null
      return parseConfig(got.value)
    },
    async save(c) {
      const value: WebhookConfig = { url: c.url, key: c.key, ...(c.callbackUrl ? { callbackUrl: c.callbackUrl } : {}) }
      memory = value
      if (memoryOnly) return
      try {
        const r = await backend.set(WEBHOOK_SECRET_NAME, JSON.stringify(value))
        if (unavailable(r)) toMemory()
        else memory = null // persisted encrypted; do not keep a second copy around
      } catch {
        toMemory()
      }
    },
    async clear() {
      memory = null
      if (memoryOnly) return
      try {
        await backend.delete(WEBHOOK_SECRET_NAME)
      } catch {
        toMemory()
      }
    },
  }
}

function parseConfig(raw: string): WebhookConfig | null {
  try {
    const v = JSON.parse(raw) as Partial<WebhookConfig>
    if (typeof v.url !== 'string' || typeof v.key !== 'string') return null
    return { url: v.url, key: v.key, ...(typeof v.callbackUrl === 'string' && v.callbackUrl ? { callbackUrl: v.callbackUrl } : {}) }
  } catch {
    return null
  }
}
