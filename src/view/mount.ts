import { onAgentToolCall, viewReady } from '@navide/plugin-sdk'
import { createApp, h } from 'vue'
import { assertAdapterTable } from '../adapter/validate.js'
import { AdapterEngine } from '../engine/engine.js'
import { registerAgentTools } from '../tools/agentTools.js'
import { CloudAgentShell } from './CloudAgentShell.js'
import { createEngineHost, createWebClient } from './webClient.js'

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
  const engine = new AdapterEngine(adapter, host)
  const tools = config.tools !== false
  const disposeTools = tools
    ? registerAgentTools({ pluginId: config.pluginId, engine, onAgentToolCall: onAgentToolCall as never })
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
