# Changelog

## 1.0.1 (2026-12-11)

- Template: the view gets an icon (`assets/icon.png`, a single-colour glyph Navide paints in the theme's text
  colour), so its left-sidebar tab is recognisable instead of a letter.
- Template: no status bar item. A command cannot open a left view that is not open yet, so the item only showed
  an error; the left-sidebar tab is the way in. `stage-package` copies `assets/`.
- Template README says where the view is: the tab row at the top of the left sidebar.

## 1.0.0 (2026-11-18)

First public release.

- View shell for a cloud agent website in a Navide view: open on click, sign-in and Cloudflare hints, agent hand-off
  (cdp kind), **Sign out and clear**.
- Adapter kinds: `cdp` (selector table over `web.cdp`), `webhook` (official inbound webhook, key kept in Navide's
  encrypted `secrets`), `display` (no automation); `api` and `mcp` are types and schema only.
- Standard agent tools `<prefix>_send`, `_ask`, `_status` (and `_deliver` for webhooks), served from the view.
- Probe harness, plugin template and `navide-cloud-agent-kit create` / `sync-tools`.
- Builds against vendored `@navide/plugin-sdk` and `@navide/plugin-contracts` 1.0.0 tarballs (Navide main
  `699326820`) until they are published to npm.
