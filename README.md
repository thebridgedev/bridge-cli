# The Bridge guides

This branch holds only guides: the text that developers and their coding agents read to integrate The Bridge. There is no code here. The Bridge CLI (`bridge guide …`) and The Bridge's MCP server (`get_integration_guide`) read these files live from GitHub, so a change here reaches every developer at once, with no package release.

## Layout

One folder per major version of the packages (`v1` is the 1.0 line):

- `v1/prompts/` — the shared guides: the master prompts, `mechanisms`, `orientation`, `fit-together`, `integration-success`, `mcp-and-cli`, the decision guides (`decisions/`), and `guide-coverage.json` (which framework guides exist).
- `v1/auth-core/mcp/` — the guides for any JavaScript app (`bridge guide javascript [server]`).
- `v1/auth-core/learning/` — auth-core's learning pages, such as [An MCP endpoint and a CLI](v1/auth-core/learning/mcp-and-cli/mcp-and-cli.md).
- `v1/bridge-svelte/mcp/`, `v1/bridge-nestjs/mcp/` — the SvelteKit and NestJS guides.

Live addresses: `https://raw.githubusercontent.com/thebridgedev/bridge-cli/guides/v1/<path>`.

## Publishing a guide fix

One small step: commit the fix to this branch and push it. It is live at once for the CLI and the MCP server (the MCP server keeps a guide for up to 5 minutes). No package is published and nothing is deployed. Add or rename a file only together with the CLI and MCP server code that names it, and update `v1/prompts/guide-coverage.json` when a framework guide is added or removed.
