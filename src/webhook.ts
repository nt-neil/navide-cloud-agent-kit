/**
 * Webhook-plugin extras, kept out of the main entry so plugins that never store keys do not bundle
 * secrets code. Usage: mountCloudAgentView({ ..., webhookStore: webhookSecrets }).
 */
import { createWebhookConfigStore } from './view/webhookStore.js'
export { createWebhookConfigStore, WEBHOOK_SECRET_NAME, type SecretBackend } from './view/webhookStore.js'

/** Factory for mountCloudAgentView's `webhookStore`: Navide's encrypted secrets capability, memory fallback. */
export const webhookSecrets = () => createWebhookConfigStore()
