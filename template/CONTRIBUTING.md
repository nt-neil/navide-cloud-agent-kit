# Contributing

1. `npm install` (the kit and SDK are linked from local paths until they are published to npm).
2. Site-specific behaviour lives in two files only:
   - `manifest.json` — id, name, disclosure (`marketplace.description`), view.
   - `adapter/site.json` — the selector table (schema: `node_modules/@nt-neil/navide-cloud-agent-kit/schema/adapter.schema.json`).
3. `npm run build` re-generates `contributes.agentTools` and `permissions.network` from those files, then builds `dist/package`.
4. `npm run check` runs `navide-plugin validate` and `scan`; `npm run package` also produces the `.vsix`.
5. When a selector changes, run the kit's probe harness against the site (see the kit README, "Probe harness")
   and attach its `results.json` to the PR.

Keys never go to the cloud and never enter git: no API key, token, password or signing key in a commit, branch,
PR, issue, changelog, test fixture, log, screenshot or chat message. Tests build fake keys at run time. Do not
commit cookies, `probe-out/` output or screenshots that show account data.
