import { onAgentToolCall, viewReady } from '@navide/plugin-sdk'
import { createApp, h } from 'vue'
import { assertAdapterTable } from '../adapter/validate.js'
import { adapterKind, isCdpTable, isWebhookTable, kindServesTools } from '../adapter/types.js'
import { AdapterEngine } from '../engine/engine.js'
import type { SiteDriver } from '../engine/types.js'
import { WebhookEngine } from '../engine/webhook.js'
import { agentToolDeclarations, registerAgentTools } from '../tools/agentTools.js'
import { CloudAgentShell } from './CloudAgentShell.js'
import { createEngineHost, createWebClient } from './webClient.js'
import { createMemoryWebhookStore, type WebhookSecretStore } from './memoryStore.js'

export interface CloudAgentPluginConfig {
  /** Manifest id, e.g. "nt-neil.openai-dots". The tool prefix is derived from its last segment. */
  pluginId: string
  /** Adapter table (usually `import adapter from '../adapter/site.json'`). Validated at mount. */
  adapter: unknown
  /** Web view space name inside the plugin's partition. Default "main". */
  space?: string
  /** Short disclosure shown before the site is opened (unofficial, your own account, rate limit). */
  disclosure?: string
  /** "en" or "zh-TW"; defaults to navigator.language. */
  locale?: string
  /** Serve the three agent tools. false = display-only plugin (no agentTools in the manifest). Default true. */
  tools?: boolean
  /**
   * Webhook adapters: where the pasted URL/key live. Pass `webhookSecrets` from
   * "@nt-neil/navide-cloud-agent-kit/webhook" (Navide's encrypted secrets capability; the manifest must
   * declare "secrets"). Without it the key is kept in the view's memory only. Kept out of the main entry so
   * plugins that never store keys do not bundle secrets code (Navide's scan would flag it as undeclared).
   */
  webhookStore?: () => WebhookSecretStore
  /** Manifest view id that serves the tools. Default "main". */
  view?: string
  /** Mount target. Default "#app". */
  el?: string | Element
}

/**
 * One call wires a site plugin's view: validates the adapter table, builds the
 * engine over web.cdp, registers `<prefix>_send/_ask/_status`, mounts the shell
 * and reports ready to the Host (which must happen within 10 s of load).
 */
export function mountCloudAgentView(config: CloudAgentPluginConfig) {
  const adapter = assertAdapterTable(config.adapter)
  const space = config.space ?? 'main'
  const web = createWebClient()
  const host = createEngineHost(web, space)
  const webhookStore = isWebhookTable(adapter) ? (config.webhookStore ?? createMemoryWebhookStore)() : undefined
  const engine: SiteDriver = isWebhookTable(adapter)
    ? new WebhookEngine(adapter, webhookStore!)
    : isCdpTable(adapter)
      ? new AdapterEngine(adapter, host)
      : inertDriver()
  // display: never automates. api / mcp: interface only in this kit version, so no tools yet.
  const tools = config.tools !== false && kindServesTools(adapter)
  const names = agentToolDeclarations({
    pluginId: config.pluginId,
    view: config.view ?? 'main',
    siteName: adapter.site.name,
    kind: adapterKind(adapter) === 'webhook' ? 'webhook' : 'cdp',
    replyMode: isWebhookTable(adapter) ? adapter.reply?.mode : undefined,
  }).map((d) => d.name)
  const disposeTools = tools
    ? registerAgentTools({ pluginId: config.pluginId, engine, names, onAgentToolCall: onAgentToolCall as never })
    : () => undefined
  const app = createApp({
    render: () =>
      h(CloudAgentShell, {
        adapter,
        engine,
        web,
        host,
        space,
        pluginId: config.pluginId,
        disclosure: config.disclosure ?? '',
        locale: config.locale,
        tools,
        webhookStore,
      }),
  })
  app.mount(config.el ?? '#app')
  viewReady()
  return {
    app,
    engine,
    dispose() {
      disposeTools()
      app.unmount()
    },
  }
}

/** Driver for kinds that serve no tools (display, and api/mcp until they are implemented). */
function inertDriver(): SiteDriver {
  return {
    busy: false,
    partial: '',
    status: async () => ({ ok: true, state: 'unknown', url: '' }),
    send: async () => ({ ok: false, reason: 'error', detail: 'this plugin does not automate the site', submitted: false }),
    ask: async () => ({ ok: false, reason: 'error', detail: 'this plugin does not automate the site' }),
    onActivity: () => () => undefined,
  }
}
