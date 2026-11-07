import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'

// Vue's production build embeds https://vuejs.org/error-reference/ links in console messages.
// The view never fetches them, but Navide's scan would report vuejs.org as an undeclared host.
const stripVueDocLinks: Plugin = {
  name: 'strip-vue-doc-links',
  renderChunk: (code) => code.replaceAll('https://vuejs.org/error-reference/', 'vue-error-reference:'),
}

// Library build: one self-contained main.js (+ style.css) next to the static index.html,
// so the packaged view loads from the package directory with no server.
export default defineConfig({
  plugins: [stripVueDocLinks],
  resolve: { dedupe: ['vue', '@navide/plugin-sdk'] },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: resolve(import.meta.dirname, 'dist/package/frontend/main'),
    emptyOutDir: true,
    cssCodeSplit: false,
    lib: { entry: resolve(import.meta.dirname, 'src/main.ts'), formats: ['es'], fileName: () => 'main.js' },
    rollupOptions: { output: { inlineDynamicImports: true, assetFileNames: 'style[extname]' } },
  },
})
