#!/usr/bin/env node
// Assemble dist/package: the built view (vite), the static entry, the view icon, the
// manifest and the README. Writes artifact-files.json (the exact package contents) and, last,
// .navide-build-complete, which tells a Developer Mode folder load the build is whole.
import { cpSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = fileURLToPath(new URL('../', import.meta.url))
const packageRoot = join(projectRoot, 'dist', 'package')

mkdirSync(join(packageRoot, 'frontend', 'main'), { recursive: true })
cpSync(join(projectRoot, 'manifest.json'), join(packageRoot, 'manifest.json'))
cpSync(join(projectRoot, 'README.md'), join(packageRoot, 'README.md'))
cpSync(join(projectRoot, 'frontend', 'main', 'index.html'), join(packageRoot, 'frontend', 'main', 'index.html'))
cpSync(join(projectRoot, 'assets'), join(packageRoot, 'assets'), { recursive: true })

function walk(dir) {
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walk(path))
    else if (statSync(path).isFile() && entry.name !== 'artifact-files.json' && entry.name !== '.navide-build-complete') {
      out.push(relative(packageRoot, path).split('\\').join('/'))
    }
  }
  return out
}
writeFileSync(join(packageRoot, 'artifact-files.json'), `${JSON.stringify({ files: walk(packageRoot).sort() }, null, 2)}\n`)
writeFileSync(join(packageRoot, '.navide-build-complete'), `${new Date().toISOString()}\n`)
