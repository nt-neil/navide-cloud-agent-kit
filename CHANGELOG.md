# Changelog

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
