#!/usr/bin/env node
// navide-cloud-agent-kit: scaffold and maintain a cloud agent site plugin.
//
//   navide-cloud-agent-kit create <dir> --id <namespace.name> --name <display name> --home <https url>
//                                 [--hosts a.com,b.com] [--display-only] [--disclosure <text>] [--adapter <file.json>]
//                                 (--display-only writes a kind "display" table; otherwise the adapter's kind decides)
//                                 [--kit <npm spec>] [--sdk <npm spec>] [--contracts <npm spec>]
//   navide-cloud-agent-kit sync-tools <dir>
//
// `create` copies the template and fills manifest.json, package.json and adapter/site.json.
// `sync-tools` (run by the plugin's `npm run build`) validates adapter/site.json and rewrites
// contributes.agentTools in manifest.json from the id and the adapter,
// so the six plugins never hand-edit tool declarations.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const kitRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const distTools = join(kitRoot, 'dist', 'tools', 'agentTools.js')
const distValidate = join(kitRoot, 'dist', 'adapter', 'validate.js')

function die(msg) {
  console.error(`navide-cloud-agent-kit: ${msg}`)
  process.exit(1)
}

function parseArgs(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const key = a.slice(2)
      const next = argv[i + 1]
      if (next === undefined || next.startsWith('--')) out[key] = true
      else {
        out[key] = next
        i++
      }
    } else out._.push(a)
  }
  return out
}

async function loadKit() {
  if (!existsSync(distTools)) die('the kit is not built (run `npm run build` in the kit first)')
  const tools = await import(pathToFileURL(distTools).href)
  const validate = await import(pathToFileURL(distValidate).href)
  return { ...tools, ...validate }
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`)
}

/** Dependency specs: explicit flag, else whatever the kit itself builds against (vendored tarballs until npm 1.x ships). */
function depSpecs(args) {
  const kitPkg = readJson(join(kitRoot, 'package.json'))
  const dev = kitPkg.devDependencies ?? {}
  return {
    kit: args.kit ?? `file:${kitRoot}`,
    sdk: args.sdk ?? dev['@navide/plugin-sdk'] ?? '^1.0.0',
    contracts: args.contracts ?? dev['@navide/plugin-contracts'] ?? '^1.0.0',
  }
}

async function create(args) {
  const dir = args._[1]
  if (!dir) die('usage: create <dir> --id <namespace.name> --name <display name> --home <https url>')
  const { id, name, home } = args
  if (!id || !name || !home) die('--id, --name and --home are required')
  if (!/^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/.test(id)) die(`--id "${id}" must look like namespace.name (lowercase, digits, "-")`)
  if (!/^https:\/\//.test(home)) die('--home must be an https:// URL')
  if (/[<>\r\n"]/.test(name) || name.length > 80) die('--name must be ≤80 chars without <, >, quotes or newlines')
  const kit = await loadKit()
  const displayOnly = args['display-only'] === true
  if (!displayOnly) kit.deriveToolPrefix(id) // throws with a clear message when the prefix is too long

  const target = resolve(dir)
  if (existsSync(target) && readdirSync(target).length > 0) die(`${target} is not empty`)
  mkdirSync(target, { recursive: true })
  cpSync(join(kitRoot, 'template'), target, { recursive: true })
  renameSync(join(target, 'gitignore'), join(target, '.gitignore'))

  const homeHost = new URL(home).hostname
  const hosts = typeof args.hosts === 'string' ? args.hosts.split(',').map((h) => h.trim()).filter(Boolean) : [homeHost]
  const disclosure =
    typeof args.disclosure === 'string'
      ? args.disclosure
      : displayOnly
        ? `Unofficial ${name} viewer for Navide: opens the site in a Navide view with your own account. No automation.`
        : `Unofficial ${name} client for Navide: you use the site with your own account in a Navide view; agent tools send at most 6 messages a minute.`
  if (disclosure.length > 280 || /[<>\r\n]/.test(disclosure)) die('--disclosure must be one line, ≤280 chars, without < or >')

  const deps = depSpecs(args)
  // The SDK is not on npm yet: the kit builds against tarballs in vendor/, so a
  // plugin that inherits those `file:vendor/…` specs needs the same tarballs.
  if ([deps.sdk, deps.contracts].some((s) => s.startsWith('file:vendor/'))) {
    cpSync(join(kitRoot, 'vendor'), join(target, 'vendor'), { recursive: true })
  }
  const slug = id.split('.').slice(1).join('-')
  const fill = (text) =>
    text
      .replaceAll('{{ID}}', id)
      .replaceAll('{{NAME}}', name.replaceAll('"', ''))
      .replaceAll('{{PUBLISHER}}', id.split('.')[0])
      .replaceAll('{{SLUG}}', slug)
      .replaceAll('{{DISCLOSURE}}', disclosure.replaceAll('"', '\\"'))
      .replaceAll('{{KIT_DEP}}', deps.kit)
      .replaceAll('{{SDK_DEP}}', deps.sdk)
      .replaceAll('{{CONTRACTS_DEP}}', deps.contracts)
      .replaceAll('{{HOME}}', home)
      .replaceAll('{{MODE}}', displayOnly ? 'display-only (no agent tools)' : 'agent tools enabled')
  for (const file of ['manifest.json', 'package.json', 'frontend/main/index.html', 'README.md', 'CONTRIBUTING.md']) {
    const p = join(target, file)
    writeFileSync(p, fill(readFileSync(p, 'utf8')))
  }

  const pkg = readJson(join(target, 'package.json'))
  pkg.navideCloudAgent = { view: 'main' }
  writeJson(join(target, 'package.json'), pkg)

  mkdirSync(join(target, 'adapter'), { recursive: true })
  let adapter
  if (typeof args.adapter === 'string') adapter = readJson(resolve(args.adapter))
  else {
    adapter = readJson(join(kitRoot, 'examples', 'adapters', displayOnly ? 'display.json' : 'skeleton.json'))
    adapter.site = { name, home, hosts }
  }
  if (displayOnly && adapter.kind !== 'display') {
    adapter = { version: 1, kind: 'display', site: adapter.site, ...(adapter.signedOut ? { signedOut: adapter.signedOut } : {}), ...(adapter.challenge ? { challenge: adapter.challenge } : {}) }
  }
  adapter.$schema = './node_modules/@nt-neil/navide-cloud-agent-kit/schema/adapter.schema.json'
  writeJson(join(target, 'adapter', 'site.json'), adapter)

  await syncTools(target, kit)
  console.log(`Created ${id} in ${target} (${displayOnly ? 'display-only' : 'agent tools enabled'}).`)
  console.log('Next: cd into it, npm install, edit adapter/site.json, npm run build && npm run package')
}

async function syncTools(dir, kit) {
  kit ??= await loadKit()
  const root = resolve(dir)
  const manifestPath = join(root, 'manifest.json')
  const adapterPath = join(root, 'adapter', 'site.json')
  if (!existsSync(manifestPath) || !existsSync(adapterPath)) die(`${root} needs manifest.json and adapter/site.json`)
  const manifest = readJson(manifestPath)
  const adapter = readJson(adapterPath)
  const errors = kit.validateAdapterTable(adapter)
  if (errors.length) die(`adapter/site.json is invalid:\n  ${errors.join('\n  ')}`)
  const pkgPath = join(root, 'package.json')
  const cfg = (existsSync(pkgPath) ? readJson(pkgPath).navideCloudAgent : undefined) ?? {}
  const view = cfg.view ?? 'main'
  const kind = adapter.kind ?? 'cdp'
  // display never automates; api and mcp are interface-only in this kit version.
  const serves = (kind === 'cdp' || kind === 'webhook') && cfg.tools !== false
  if (kind === 'api' || kind === 'mcp') console.warn(`sync-tools: kind "${kind}" is not enabled in this kit version; no agent tools are declared`)
  const webhook = kind === 'webhook'
  if (!serves) delete manifest.contributes.agentTools
  else {
    manifest.contributes.agentTools = kit.agentToolDeclarations({
      pluginId: manifest.id,
      view,
      siteName: adapter.site.name,
      kind: webhook ? 'webhook' : 'cdp',
      replyMode: webhook ? adapter.reply?.mode : undefined,
    })
  }
  // permissions.network governs the plugin view's own fetch/WebSocket (risk "highest"), not the site in
  // the web view. A CDP or display plugin makes no requests of its own, so it declares none; a webhook
  // plugin's view POSTs to the service's webhook hosts, so those are declared. Once a package declares
  // hosts, Navide's scan also flags every literal URL in the bundle, including the site's entry URL that
  // the view only hands to web.create, so that host is declared too to keep the listing honest.
  if (webhook && serves) {
    const homeHost = new URL(adapter.site.home).hostname
    manifest.permissions.network = { hosts: [...new Set([...adapter.webhook.hosts, homeHost])] }
  } else delete manifest.permissions.network
  // A webhook plugin keeps the pasted key in Navide's encrypted per-plugin secrets store (risk high).
  const system = new Set(manifest.permissions.system ?? [])
  if (webhook && serves) system.add('secrets')
  else system.delete('secrets')
  manifest.permissions.system = [...system]
  writeJson(manifestPath, manifest)
  writeFileSync(join(root, 'src', 'main.ts'), mainTs(webhook && serves))
  console.log(`sync-tools (${kind}): ${serves ? manifest.contributes.agentTools.map((t) => t.name).join(', ') : 'no agent tools'}`)
}

/** src/main.ts is generated: only webhook plugins import the secrets entry (others must not bundle it). */
function mainTs(webhook) {
  return [
    '// Generated by `navide-cloud-agent-kit sync-tools` from adapter/site.json; edits are overwritten on build.',
    "import '@nt-neil/navide-cloud-agent-kit/styles.css'",
    "import { mountCloudAgentView } from '@nt-neil/navide-cloud-agent-kit'",
    ...(webhook ? ["import { webhookSecrets } from '@nt-neil/navide-cloud-agent-kit/webhook'"] : []),
    "import adapter from '../adapter/site.json'",
    "import manifest from '../manifest.json'",
    '',
    'mountCloudAgentView({',
    '  pluginId: manifest.id,',
    '  adapter,',
    '  disclosure: manifest.marketplace.description,',
    '  tools: (manifest.contributes as { agentTools?: unknown[] }).agentTools !== undefined,',
    ...(webhook ? ['  webhookStore: webhookSecrets,'] : []),
    '})',
    '',
  ].join('\n')
}

const args = parseArgs(process.argv.slice(2))
const cmd = args._[0]
if (cmd === 'create') await create(args)
else if (cmd === 'sync-tools') await syncTools(args._[1] ?? '.')
else {
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 6).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'))
  process.exit(cmd ? 1 : 0)
}
