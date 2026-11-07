// Probe harness (Electron main process). Opens one site in its own persistent partition,
// drives it through webContents.debugger with the SAME AdapterEngine the plugins use,
// and writes results.json + screenshots. It never types credentials: sign in yourself
// with --login (the window stays open until you close it), then run the probe.
//
// Launched by devtools/run-probe.mjs; see the kit README ("Probe harness") for flags.
import { app, BrowserWindow } from 'electron'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const argv = process.argv.slice(process.argv.indexOf('--') + 1)
const flag = (name, fallback) => {
  const i = argv.indexOf(`--${name}`)
  if (i < 0) return fallback
  const v = argv[i + 1]
  return v === undefined || v.startsWith('--') ? true : v
}

const kitRoot = resolve(import.meta.dirname, '..', '..')
// A fixed profile folder, so sign-ins survive between runs: <appData>/navide-cloud-agent-probe.
app.setName('navide-cloud-agent-probe')
app.setPath('userData', join(app.getPath('appData'), 'navide-cloud-agent-probe'))
// No top-level await in an Electron ESM main: it holds back the 'ready' event forever.
app.on('web-contents-created', (_e, wc) => wc.setWindowOpenHandler(() => ({ action: 'deny' })))
app.whenReady().then(run).catch((e) => {
  console.error('[probe] fatal', e)
  app.exit(1)
})

async function run() {
const { AdapterEngine, assertAdapterTable, pageProbe, expressionFor } = await import(pathToFileURL(join(kitRoot, 'dist', 'engine', 'index.js')).href)

const adapterPath = resolve(String(flag('adapter', '')))
const table = assertAdapterTable(JSON.parse(readFileSync(adapterPath, 'utf8')))
const siteId = String(flag('id', table.site.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')))
const url = String(flag('url', table.site.home))
// A local fixture (file://) has no hostname; let the engine's on-site check accept it.
if (url.startsWith('file:')) table.site.hosts = [...table.site.hosts, '']
const outDir = resolve(String(flag('out', join(process.cwd(), 'probe-out', siteId))))
const login = flag('login', false) === true
const ping = flag('ping', false)
const expect = String(flag('expect', ping ? 'ok' : 'loaded'))
const snapshot = flag('snapshot', false) === true
const timeoutS = Number(flag('timeout', 60))
const headless = flag('show', false) !== true && !login

mkdirSync(outDir, { recursive: true })

// Do not spoof the user agent: webpane-spike measured that Perplexity's Cloudflare blocks a spoofed Chrome UA.
const win = new BrowserWindow({
  width: 1280, height: 900, show: !headless,
  webPreferences: { partition: `persist:navide-probe:${siteId}`, contextIsolation: true, sandbox: true },
})

if (login) {
  await win.loadURL(url).catch(() => undefined)
  console.log(`[probe] sign in to ${table.site.name} in the window, then close it. Nothing is typed for you.`)
  win.on('closed', () => app.quit())
} else {
  const wc = win.webContents
  const result = { site: siteId, adapter: adapterPath, url, startedAt: new Date().toISOString(), steps: [], ok: false }
  const step = (name, data) => {
    result.steps.push({ name, at: new Date().toISOString(), ...data })
    console.log(`[probe] ${name}`, JSON.stringify(data).slice(0, 300))
  }
  try {
    wc.debugger.attach('1.3')
    await wc.loadURL(url).catch((e) => step('load-error', { message: String(e.message ?? e) }))
    await new Promise((r) => setTimeout(r, Number(flag('settle', 4000))))
    const host = {
      async view() {
        return { viewId: 'probe', space: 'probe', owner: 'agent', control: 'agent', state: 'running', url: wc.getURL(), title: wc.getTitle(), loading: wc.isLoading(), attached: true }
      },
      cdp: (_id, method, params) => wc.debugger.sendCommand(method, params ?? {}),
    }
    const engine = new AdapterEngine(table, host)
    const evalProbe = async () => (await host.cdp('probe', 'Runtime.evaluate', { expression: expressionFor(pageProbe, engine['probeArgs']()), returnByValue: true })).result.value
    const probe = await evalProbe()
    step('probe', { ...probe, lastReply: probe.lastReply.slice(0, 200) })
    const status = await engine.status()
    step('status', status)

    if (snapshot) {
      const ax = await host.cdp('probe', 'Accessibility.getFullAXTree', {})
      writeFileSync(join(outDir, 'ax-tree.json'), JSON.stringify(ax))
      const dom = await host.cdp('probe', 'DOMSnapshot.captureSnapshot', { computedStyles: [] })
      writeFileSync(join(outDir, 'dom-snapshot.json'), JSON.stringify(dom))
      step('snapshot', { files: ['ax-tree.json', 'dom-snapshot.json'] })
    }

    if (ping) {
      const text = ping === true ? 'ping — reply with one word: pong' : String(ping)
      const r = await engine.ask({ text, timeoutS })
      step('ask', { ...r, text: typeof r.text === 'string' ? r.text.slice(0, 500) : undefined })
      result.ask = r
    }

    const shot = await host.cdp('probe', 'Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(outDir, 'screenshot.png'), Buffer.from(shot.data, 'base64'))

    // Assertions
    if (expect === 'ok') result.ok = result.ask?.ok === true && result.ask.text.length > 0 && result.ask.elapsed_ms < timeoutS * 1000
    else if (expect === 'loaded') result.ok = probe.composerFound || status.state === 'signed-out'
    else if (expect === 'composer') result.ok = probe.composerFound && probe.badSelectors.length === 0
    else result.ok = status.state === expect || result.ask?.reason === expect
    result.expect = expect
  } catch (e) {
    step('error', { message: String(e?.message ?? e) })
  }
  result.finishedAt = new Date().toISOString()
  writeFileSync(join(outDir, 'results.json'), `${JSON.stringify(result, null, 2)}\n`)
  console.log(`[probe] ${result.ok ? 'PASS' : 'FAIL'} (expect ${expect}) → ${join(outDir, 'results.json')}`)
  app.exit(result.ok ? 0 : 1)
}
}
