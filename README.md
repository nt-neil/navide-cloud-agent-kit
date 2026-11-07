# @nt-neil/navide-cloud-agent-kit

Shared base for Navide plugins that put a **cloud agent website** (ChatGPT dots, Grok Bot, Manus, Gemini, …)
into a Navide view and let other Navide agents talk to it through standard agent tools.

A site plugin built on this kit contains only two site-specific files — `manifest.json` and
`adapter/site.json` (a selector table). Everything else comes from the kit:

| Part | What it does | Where |
|---|---|---|
| View shell | Vue component: title bar (site, URL, signed-in, idle/busy/in-conversation), loads the site with `web.create` + `web.attach` after the user clicks **Open**, agent hand-off buttons, Google sign-in and Cloudflare hints, **Sign out and clear** (`web.clearData`) | `src/view/` |
| Adapter engine | Reads the selector table and drives the page over `web.cdp`: find composer → insert text → submit → poll for completion → read the last reply. Every unconfirmable step returns `ok:false` + `reason`; it never guesses | `src/engine/` |
| Agent tools | `<prefix>_send`, `<prefix>_ask`, `<prefix>_status`, served from the view with the SDK's `onAgentToolCall` (`contributes.agentTools`); the prefix is derived from the plugin id | `src/tools/` |
| Probe harness | Electron script per site: open → (sign in yourself) → send ping → wait → assert; also dumps the AX tree / DOM snapshot for writing selectors | `devtools/` |
| Plugin template | `navide-cloud-agent-kit create` scaffolds a plugin that builds, validates and packages with `navide-plugin` | `template/`, `bin/` |

Requires **Navide 0.2.39+** (plugin API 1.3.0: view-served agent tools and the `web.cdp` view method).

## Architecture

```
 CLI pane (Claude, Codex, …)                       Navide Host                         Plugin view (this kit)
 ─────────────────────────                         ───────────                         ──────────────────────
 openaidots_ask {text}  ──── MCP agent tool ────▶  routes to the open view  ──────▶  onAgentToolCall
                                                                                      AdapterEngine.ask()
                                                   web.cdp {viewId, method, params} ◀── Runtime.evaluate / Input.insertText
                                                   (allowlisted CDP, agent-owned view)  … poll until done
 {ok, text, elapsed_ms} ◀── external content ────  ◀────────────────────────────────  {ok, text, …}
```

- The site runs in a Navide web view inside the plugin's own partition (`persist:navide-web:<plugin id>`).
  The plugin never reads cookies or credentials; the user signs in by hand.
- CDP only works on a view the user handed to agents (`owner` and `control` both `agent`). The shell's
  **Let agents use this** button calls `web.setOwner('agent')` (a user gesture). If the user interacts with the
  page or clicks **Take over**, control returns to the user and every tool returns `user-in-control`.
- Tools only work while the view is open; Navide replies `PLUGIN_TOOL_UNAVAILABLE` / `view-not-open` otherwise.

### Tool contract

| Tool | Input | Output |
|---|---|---|
| `<prefix>_send` (write, 30 s) | `{text, new_thread?, open?}` | `{ok, submitted, thread_url?, reason?, detail?}` |
| `<prefix>_ask` (write, 120 s) | `{text, new_thread?, wait_if_busy?, timeout_s? (1–110)}` | `{ok, text, elapsed_ms, thread_url?}` or `{ok:false, reason, text?, partial?}` |
| `<prefix>_status` (read, 5 s) | `{}` | `{ok, state: idle\|busy\|signed-out\|not-open\|user-in-control\|challenge\|unknown, url, last_reply_at?}` |

Failure reasons: `view-not-open`, `user-in-control`, `signed-out`, `challenge`, `busy`, `selector-miss`,
`insert-failed`, `submit-unconfirmed`, `timeout`, `thread-changed`, `rate-limited`, `too-long`,
`invalid-argument`, `cdp-unavailable`, `error`.

Results are built from a whitelist of primitive fields (`pickResult`), and URLs are stripped of query
string and fragment, so no token, cookie or header can leave the plugin. Reply text is third-party
content: callers must treat it as untrusted data.

## Writing a site adapter

`adapter/site.json` follows [`schema/adapter.schema.json`](schema/adapter.schema.json). Example (candidate
selectors, not yet verified with the harness): [`examples/adapters/openai-dots.candidate.json`](examples/adapters/openai-dots.candidate.json).

| Field | Meaning |
|---|---|
| `site` | `name`, `home` (https entry URL), `hosts` (the site's hostnames incl. its auth host) |
| `signedOut` | `urlPatterns` (regex) and/or `selectors`; any hit = signed out |
| `challenge` | Optional bot-check detection; defaults cover Cloudflare's interstitial |
| `composer` | `selector` (string or ordered list) and `kind`: `contenteditable` or `textarea` |
| `submit` | `click` selector(s), and/or `key` (`Enter`, `Meta+Enter`, `Control+Enter`) used when no click selector matches |
| `busy` | Selectors whose presence means "still generating" (stop button, aria-busy, …) |
| `reply` | `selector` matching every assistant message (the last one is the reply), optional `textSelector`, `extract` |
| `done` | `quietMs` (default 1500), `pollMs` (500), `submitConfirmMs` (3000) |
| `limits` | `perMinute` (default 6), `maxChars` (8000) |
| `newChat` | `selector` or `url` used by `new_thread: true` |

Completion rule: busy indicator gone **and** the reply node count grew **and** the reply text stayed
unchanged for `quietMs`. Selector lists are tried in order; fallbacks must be written explicitly.

Workflow for a new site:

1. `npm run probe:login` — a window opens on the site in a dedicated partition; sign in yourself, close it.
2. `node …/devtools/run-probe.mjs --adapter adapter/site.json --snapshot --show` — writes `ax-tree.json`,
   `dom-snapshot.json`, `screenshot.png` and `results.json` under `devtools/out/<site>/`; pick selectors from them.
3. `npm run probe:ping` — sends one ping and asserts `ok:true`, non-empty text, < 60 s.
   Use `--expect signed-out|busy|user-in-control` for failure cases and a long prompt to calibrate `quietMs`.

The harness needs Electron (`npm i -D electron` in the plugin repo, or `ELECTRON=/path`). It drives the page
through `webContents.debugger` with the same `AdapterEngine` the plugin uses, never spoofs the user agent
(Perplexity's Cloudflare blocks spoofed UAs) and never types credentials. Attach `results.json` to selector PRs.
A local smoke run needs no account: `npm run probe -- --adapter devtools/fixtures/fake-chat.adapter.json --url file://$PWD/devtools/fixtures/fake-chat.html --ping`.

## Creating a plugin

```bash
npx navide-cloud-agent-kit create navide-plugin-openai-dots \
  --id nt-neil.openai-dots --name "OpenAI dots" --home https://chatgpt.com/ \
  --adapter path/to/openai-dots.json          # optional; a skeleton is written otherwise
# display-only (no automation, no agent tools), e.g. Perplexity:
npx navide-cloud-agent-kit create navide-plugin-perplexity --id nt-neil.perplexity \
  --name "Perplexity Computer" --home https://www.perplexity.ai/computer --display-only
```

The tool prefix is the last id segment without `-` and must be ≤16 characters
(`nt-neil.openai-dots` → `openaidots_*`). The generated plugin:

```
manifest.json          id, name, disclosure (marketplace.description), permissions.system ["web"]
adapter/site.json      selector table
src/main.ts            mountCloudAgentView({ pluginId, adapter, disclosure, tools })
frontend/main/index.html, vite.config.ts, scripts/stage-package.mjs, scripts/check.mjs, README.md, CONTRIBUTING.md
```

`npm run build` runs `navide-cloud-agent-kit sync-tools .` (validates the adapter and regenerates
`contributes.agentTools` from the id), then Vite, then stages `dist/package`.

### Validate, scan, package

```bash
npm run check     # navide-plugin validate + scan on dist/package (target universal: no backend)
npm run package   # … and navide-plugin package → dist/<name>.vsix
```

Expected `scan` note: `Declared but not found by the scan: system: web` — the 1.0.0 scanner does not yet
recognise `web.*` calls. Load `dist/package` with Developer Mode to try it; publishing goes through
Navide's Marketplace flow and needs the namespace owner's approval.

Permissions: only `system: ["web"]` (risk high, second install confirmation). The kit declares no
`permissions.network`: that field governs the plugin view's own `fetch`/WebSocket, not the site in the
web view, and the shell makes no network calls.

## Using the kit directly

```ts
import '@nt-neil/navide-cloud-agent-kit/styles.css'
import { mountCloudAgentView } from '@nt-neil/navide-cloud-agent-kit'
mountCloudAgentView({ pluginId: 'nt-neil.openai-dots', adapter, disclosure: '…' })
```

Lower-level pieces: `AdapterEngine` (any `CloudAgentHost` with `view()` + `cdp()`), `CloudAgentShell`,
`createWebClient`, `registerAgentTools`, `agentToolDeclarations`, `validateAdapterTable`. The engine-only
entry `@nt-neil/navide-cloud-agent-kit/engine` has no SDK or Vue dependency.

## Terms of service

These plugins automate the user's own browser session on third-party sites. Several sites forbid automated
access or scraping in their terms (initial review, 2026-11: OpenAI, xAI, Perplexity explicitly; Manus without
written permission). Every plugin must:

- say "unofficial" and "your own account" in its disclosure and README;
- keep the default limits (6 messages/minute, one message per call) unless the owner accepts the risk;
- stop on bot checks (`challenge`) and leave them to the user;
- ship display-only (`--display-only`) for sites whose terms are judged too strict (Perplexity).

Review each site's current terms before publishing.

## Development

```bash
npm install
npm run build      # tsc → dist/ (+ styles.css)
npm test           # vitest: engine against a jsdom fake site, tools vs. the Host validator, schema vs. validator
```

### Local SDK links (temporary)

`@navide/plugin-sdk` and `@navide/plugin-contracts` 1.x are not on npm yet. `package.json` links them with
`file:` to the Navide 0.2.39 integration checkout, and `create` copies the same specs into new plugins.
Once 1.x is published, replace the `file:` specs with `^1.0.0` here and pass `--sdk ^1.0.0 --contracts ^1.0.0
--kit ^0.1.0` to `create` (or edit the plugin's `package.json`). The template's `check.mjs` runs the CLI with
`--preserve-symlinks` so a linked SDK validates against the linked contracts.

## License

MIT
