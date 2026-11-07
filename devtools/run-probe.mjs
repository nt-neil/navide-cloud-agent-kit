#!/usr/bin/env node
// Launches the Electron probe harness. Electron is not a kit dependency (it is large);
// install it next to the kit (`npm i -D electron`) or point ELECTRON at a binary.
//
//   node devtools/run-probe.mjs --adapter <site.json> [--login] [--ping [text]] [--expect ok|loaded|composer|signed-out|busy|user-in-control]
//                               [--snapshot] [--url <override>] [--out <dir>] [--timeout 60] [--show]
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { join } from 'node:path'

// Look for electron in the current project (a plugin repo) first, then next to the kit.
let electron = process.env.ELECTRON
for (const base of [join(process.cwd(), 'package.json'), import.meta.url]) {
  if (electron) break
  try {
    electron = createRequire(base)('electron')
  } catch {}
}
if (!electron) {
  console.error('Electron not found. Run `npm i -D electron` in this project, or set ELECTRON=/path/to/electron.')
  process.exit(2)
}
const main = join(import.meta.dirname, 'probe', 'main.mjs')
const child = spawn(electron, [main, '--', ...process.argv.slice(2)], { stdio: 'inherit' })
console.log(`[probe] electron pid ${child.pid}`)
child.on('exit', (code) => process.exit(code ?? 1))
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig))
