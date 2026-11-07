#!/usr/bin/env node
// Run the Registry's checks on dist/package: `navide-plugin validate` then `scan`;
// with --package also `package`. This plugin has no backend, so the target is universal.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = fileURLToPath(new URL('../', import.meta.url))
const packageRoot = join(projectRoot, 'dist', 'package')
const cli = join(projectRoot, 'node_modules', '@navide', 'plugin-sdk', 'bin', 'navide-plugin.mjs')
if (!existsSync(cli)) {
  console.error('@navide/plugin-sdk is not installed: run `npm install` first')
  process.exit(1)
}
const args = process.argv.slice(2)
const steps = ['validate', 'scan', ...(args.includes('--package') ? ['package'] : [])]
for (const step of steps) {
  const extra = step === 'package' ? ['--out', join(projectRoot, 'dist', `${process.env.npm_package_name ?? 'plugin'}.vsix`)] : []
  // --preserve-symlinks: resolve the CLI's own imports (@navide/plugin-contracts) from this plugin's
  // node_modules even when the SDK is a file: link into another checkout.
  const result = spawnSync(process.execPath, ['--preserve-symlinks', '--preserve-symlinks-main', cli, step, packageRoot, '--target', 'universal', ...extra], { stdio: 'inherit' })
  if (result.status !== 0) process.exit(result.status ?? 1)
}
