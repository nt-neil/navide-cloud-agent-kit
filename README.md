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
| `<prefix>_ask` (write, 120 s) | `{text, new_thread?, wait_if_busy?, timeout_s? (1–300, default 110)}` | `{ok, text, elapsed_ms, thread_url?}`, `{ok:false, reason, text?, partial?}`, or `{ok:true, pending:true, ticket}` |
| `<prefix>_status` (read, 5 s) | `{ticket?}` | `{ok, state: idle\|busy\|signed-out\|not-open\|user-in-control\|challenge\|unknown, url, last_reply_at?, pending?}` |

**Long waits.** The Host cuts every tool call at 120 s. `_ask` answers inline for up to 100 s; if the reply is
still streaming (only possible with `timeout_s` over 100) it returns `{ok:true, pending:true, ticket}` and keeps
waiting in the view. Poll `<prefix>_status {ticket}`: `pending` is `{ticket, done:false, text (so far), elapsed_ms}`
until it becomes `{ticket, done:true, ok, text, …}` (the final `_ask` result, handed out once, kept 10 minutes).
While a ticket runs, other `_send`/`_ask` calls get `busy`.

Failure reasons: `view-not-open`, `user-in-control`, `signed-out`, `challenge`, `busy`, `off-site` (the view is on a
host outside `site.hosts`; the engine never types into or reads from another site), `selector-miss`,
`insert-failed`, `submit-unconfirmed`, `timeout`, `thread-changed`, `rate-limited`, `too-long`,
`invalid-argument`, `policy-denied` (Navide's agent execution policy refused web access; allowlist the plugin in
Settings), `cdp-denied`, `cdp-unavailable` (Navide older than 0.2.39), `error`.

Host error mapping (Navide 0.2.39 view-side `web.cdp`): `CAPABILITY_DENIED` "the user is in control of this web view
(user-owned | manual_takeover | agent_handoff)" → `user-in-control`; `CAPABILITY_DENIED` "agent execution policy …" →
`policy-denied`; other `CAPABILITY_DENIED` (method off the allowlist, CDP error) → `cdp-denied`; `INVALID_ARGUMENT`
(unknown or destroyed view) → `view-not-open`; `UNKNOWN` "no handler for 'web.cdp'" → `cdp-unavailable`.

Results are built from a whitelist of primitive fields (`pickResult`), and URLs are stripped of query
string and fragment, so no token, cookie or header can leave the plugin. Reply text is third-party
content: callers must treat it as untrusted data.

## Adapter kinds

`adapter/site.json` declares how the plugin reaches the site:

| `kind` | How | Agent tools | Status |
|---|---|---|---|
| `cdp` (default) | Drives the page in the web view over `web.cdp` | `_send`, `_ask`, `_status` | Enabled |
| `webhook` | Official inbound webhook (e.g. Grok Bot routines) | `_send`, `_ask`, `_status`, `_deliver` | Enabled |
| `api` | Official REST API with the user's own API key (e.g. Manus API v2) | — | Interface only (types + schema), no engine yet |
| `mcp` | MCP client of the service's official MCP server (e.g. Perplexity Computer, OAuth) | — | Interface only, no engine yet |
| `display` | Shows the site; no automation | — | Enabled |

`sync-tools` declares tools only for `cdp` and `webhook`; for `api`/`mcp` it warns and declares none, and the view
shows the site for manual use. Examples: [`manus.api.json`](examples/adapters/manus.api.json),
[`perplexity.mcp.json`](examples/adapters/perplexity.mcp.json), [`display.json`](examples/adapters/display.json).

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

### Webhook adapters (`"kind": "webhook"`)

Some services expose an **official inbound webhook** (e.g. a Grok Bot routine trigger: `POST <url>` with
`Authorization: Bearer <key>` and a JSON body). For those, the adapter table says `"kind": "webhook"` and the
plugin talks to the webhook instead of the page; the web view stays for the user to watch the site.
Example: [`examples/adapters/grok-bot.webhook.json`](examples/adapters/grok-bot.webhook.json). Grok Bot runs on cursor.com
(`cursor.com/dashboard/bot`, help at `cursor.com/help/grok-bot/`), so its site host is cursor.com. The official docs
(docs.x.ai/grok-bot/skills-routines-and-automations, cursor.com/help/grok-bot/routines) show the webhook URL only in the
routine's "POST to" field and state neither its hostname nor a key format; `api2.cursor.sh` comes from a second-hand
source (hookdeck) and is **unverified**, and no key pattern is enforced. If the URL a user pastes has another host, the
view refuses it ("webhook host … is not one of …") and nothing is sent; correct `webhook.hosts` and `urlPattern` then.

| Field | Meaning |
|---|---|
| `webhook.urlPattern` | Regex the pasted webhook URL must match (`^https://…`) |
| `webhook.hosts` | Hosts the view POSTs to; `sync-tools` declares these, plus the host of `site.home` (Navide's scan counts every literal URL in the bundle once hosts are declared), as `permissions.network.hosts` (risk "highest") |
| `webhook.keyPattern` | Optional regex for the key (vendor prefix sanity check) |
| `webhook.body` | JSON field names: `textField` (`text`), `requestIdField` (`navide_request_id`), `callbackField` (`callback`) |
| `reply.mode` | `deliver` (default): replies come back through `<prefix>_deliver`; `none`: send-only |
| `limits` | `perMinute` (6), `perHour` (200), `maxChars` (8000) |

Tools for a webhook plugin: `<prefix>_send {text}` → `{ok, submitted, request_id}`; `<prefix>_ask {text, timeout_s?}`;
`<prefix>_status {ticket?}` → `not-configured | busy | idle` plus `pending_runs`; `<prefix>_deliver {request_id, text}`.
Webhook failures: `not-configured`, `auth-failed` (401/403), `rejected` (other 4xx), `rate-limited` (429 or local limit),
`remote-error` (5xx), `network-error`, `reply-unavailable` (`reply.mode: none`), `timeout`.

How a reply gets back: these services have no outbound webhook, so the run itself must POST its answer somewhere.
The body carries `navide_request_id` and, if the user saved one, `callback` (e.g. a tunnel to Navide's webhook
listener, Settings ▸ Webhooks). That listener starts a pipeline; the pipeline's agent calls
`<prefix>_deliver {request_id, text}`, which resolves the waiting `_ask`. "Busy" means "runs started and not yet
delivered" (dropped after 30 minutes). Unverified end to end: it needs a real routine and its key.

Key handling: the user pastes the URL and key into the plugin view (a password field). They are stored with Navide's
encrypted per-plugin **`secrets`** capability (0.2.39, `permissions.system` includes `"secrets"`, risk high — `sync-tools`
adds it for webhook plugins), under the name `cloud-agent-kit.webhook`. If the machine has no secure storage
(`SECRETS_UNAVAILABLE`) or the Host lacks or refuses the capability, the kit keeps them **in the view's memory only**
and says so in the view — it never falls back to plain-text storage, files or `localStorage`. They are never rendered
back, logged or returned by a tool; results and error details exclude the URL and key. The key leaves the machine
only as the `Authorization` header of the POST to the service's own webhook. The request uses `credentials: 'omit'`
and `redirect: 'error'`. Anyone holding the key can start runs on the user's account. See "Keys and secrets".

### Probe harness: signing in and running a probe (for the site owner)

The harness opens the site in a separate Electron window with its **own** saved profile
(`persist:navide-probe:<site>`), independent of Navide and of your normal browser. You sign in by hand once;
nothing is typed for you and no password is stored by the harness — only the site's own cookies, in that profile.

One-time setup, in the plugin folder (e.g. `navide-plugins/navide-plugin-openai-dots`):

```bash
npm install
npm i -D electron            # the harness needs Electron; it is not bundled with the kit
```

1. **Sign in** — `npm run probe:login`. A window opens on the site. Sign in exactly as you normally would
   (Google sign-in may refuse embedded browsers; use email/password if it does). When the site shows its normal
   chat screen, close the window. The sign-in stays in that profile for later runs.
2. **Capture the page for selectors** — `npm run probe -- --snapshot --show`. The window opens, loads the site,
   then closes by itself. Output goes to `probe-out/<site>/` in the current folder (git-ignored):
   `screenshot.png`, `ax-tree.json` (accessibility tree), `dom-snapshot.json`, `results.json`.
   Hand these to the developer who edits `adapter/site.json`. They show your conversation list, so share them only
   with that developer and do not commit them.
3. **Ping test** — `npm run probe:ping`. Sends one message ("ping — reply with one word: pong") in a new turn on
   your account, waits for the reply and prints `PASS` or `FAIL`; `results.json` records each step.
   Expect `FAIL` until the selectors are correct — that is what the run is for.

Other checks: `--expect signed-out` (run before signing in), `--expect busy` (run while a reply is generating),
`--ping "Write 500 words about …" --timeout 120` (long reply, to tune `done.quietMs`). Each run sends at most one
message. To sign out of the probe profile, delete its folder under
`~/Library/Application Support/navide-cloud-agent-probe/Partitions/` (macOS).

The harness drives the page through `webContents.debugger` with the same `AdapterEngine` the plugin uses, never
spoofs the user agent (Perplexity's Cloudflare blocks spoofed UAs) and never types credentials. Attach
`results.json` (not screenshots with account data) to selector PRs. A local smoke run needs no account:
`npm run probe -- --adapter devtools/fixtures/fake-chat.adapter.json --url file://$PWD/devtools/fixtures/fake-chat.html --ping` (in the kit).

## Creating a plugin

```bash
npx navide-cloud-agent-kit create navide-plugin-openai-dots \
  --id nt-neil.openai-dots --name "OpenAI dots" --home https://chatgpt.com/ \
  --adapter path/to/openai-dots.json          # optional; a skeleton is written otherwise
# display-only (kind "display": no automation, no agent tools), e.g. Muse or Gemini:
npx navide-cloud-agent-kit create navide-plugin-perplexity --id nt-neil.perplexity \
  --name "Perplexity Computer" --home https://www.perplexity.ai/computer --display-only
```

The tool prefix is the last id segment without `-` and must be ≤16 characters
(`nt-neil.openai-dots` → `openaidots_*`). The generated plugin:

```
manifest.json          id, name, disclosure (marketplace.description), permissions.system ["web"]
adapter/site.json      selector table
src/main.ts            generated by sync-tools: mountCloudAgentView({ pluginId, adapter, disclosure, tools[, webhookStore] })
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

// webhook plugins only: store the pasted key with Navide's encrypted secrets capability
import { webhookSecrets } from '@nt-neil/navide-cloud-agent-kit/webhook'
mountCloudAgentView({ pluginId: 'nt-neil.grok-bot', adapter, disclosure: '…', webhookStore: webhookSecrets })
```

The secrets code lives in the separate `/webhook` entry so plugins that never store keys do not bundle it (Navide's
scan would report an undeclared `secrets` use). `sync-tools` writes `src/main.ts` accordingly from the adapter kind.

Lower-level pieces: `AdapterEngine` (any `CloudAgentHost` with `view()` + `cdp()`), `CloudAgentShell`,
`createWebClient`, `registerAgentTools`, `agentToolDeclarations`, `validateAdapterTable`. The engine-only
entry `@nt-neil/navide-cloud-agent-kit/engine` has no SDK or Vue dependency.

## Keys and secrets

API keys, tokens, passwords and signing keys — the user's or a service's — **never go to the cloud and never enter
git** (no commit, branch, PR, issue, changelog, fixture, log, screenshot or chat message):

- Plugins keep keys only on this machine: in Navide's encrypted `secrets` capability, or — when the machine has no
  secure storage — in the view's memory for the session. Never plain-text persistence (Host storage, files, `localStorage`).
- Tools never return keys; error details never echo them; URLs in results are stripped of query and fragment.
- Tests build fake keys at run time (string concatenation); no key-shaped literal is committed.
- `.gitignore` (kit and template) excludes `probe-out/`, `*.key`, `*.pem`, `*.p12`, `.env*`, `secrets*`,
  `credentials*` and `*.secret(s)`. Probe screenshots and DOM dumps can show account data: keep them out of git.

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

`@navide/plugin-sdk` and `@navide/plugin-contracts` 1.x are not on npm yet. `package.json` links them with `file:` to
a local build of the Navide 0.2.39 integration branch at `5536fa09e` (the first commit with the `secrets` capability),
exported with `git archive` to `~/Desktop/navide-sdk-snapshots/0239-5536fa09e/` and built with `tsc` — outside every
repo, so the shared integration worktree's own (stale) `dist/` is not touched. `create` copies the same specs into new
plugins. To refresh: export the two packages at a newer commit to a new snapshot folder, run
`tsc -p packages/plugin-contracts/tsconfig.json && tsc -p packages/plugin-sdk/tsconfig.build.json` there, and point the specs at it.
Once 1.x is published, replace the `file:` specs with `^1.0.0` here and pass `--sdk ^1.0.0 --contracts ^1.0.0
--kit ^0.1.0` to `create` (or edit the plugin's `package.json`). The template's `check.mjs` runs the CLI with
`--preserve-symlinks` so a linked SDK validates against the linked contracts.

## License

MIT
