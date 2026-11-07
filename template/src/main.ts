import '@nt-neil/navide-cloud-agent-kit/styles.css'
import { mountCloudAgentView } from '@nt-neil/navide-cloud-agent-kit'
import adapter from '../adapter/site.json'
import manifest from '../manifest.json'

// Everything site-specific lives in manifest.json and adapter/site.json.
mountCloudAgentView({
  pluginId: manifest.id,
  adapter,
  disclosure: manifest.marketplace.description,
  tools: (manifest.contributes as { agentTools?: unknown[] }).agentTools !== undefined,
})
