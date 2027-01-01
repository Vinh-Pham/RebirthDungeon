# Rebirth Dungeon

A 3D dungeon crawling game built with Wails v3, React, TypeScript, and Babylon.js.

## Getting Started

### Development

```sh
wails3 dev
# or
wails3 task dev
```

### Production Build

```sh
wails3 build
```

## Wails MCP Service (LLM Control)

This project is configured to use the built-in [Wails v3 MCP service](https://wails.io/guides/mcp-service/), which lets MCP clients inspect and drive the running desktop app over Streamable HTTP.

The MCP server is compiled in **only** when the `mcp` build tag is enabled (`WAILS_MCP=1`). Standard `wails3 build` production builds omit all MCP server code.

### Run with MCP enabled

```sh
# Development mode with MCP enabled
wails3 task dev:mcp
# or directly:
WAILS_MCP=1 wails3 dev

# Local dev build with MCP enabled
wails3 task build:mcp
# or directly:
WAILS_MCP=1 wails3 build DEV=true
```

When running, the app starts the MCP server on `http://127.0.0.1:9099/mcp` by default (targeting the main window named `"main"`).

### Connect an MCP client

A project-level [.mcp.json](.mcp.json) is already configured for `http://127.0.0.1:9099/mcp`. You can also register it manually:

```sh
claude mcp add --transport http rebirth-dungeon http://127.0.0.1:9099/mcp
```

### Environment variables

| Variable | Default | Description |
| --- | --- | --- |
| `WAILS_MCP` | (unset) | Set to `1` to add the `mcp` build tag via Wails CLI |
| `WAILS_MCP_HOST` | `127.0.0.1` | Bind address (non-loopback requires `WAILS_MCP_TOKEN`) |
| `WAILS_MCP_PORT` | `9099` | Port to listen on (`0` for a random free port) |
| `WAILS_MCP_TOKEN` | (unset) | Optional bearer token for `/mcp` requests |
| `WAILS_MCP_TIMEOUT` | `30000` | JS evaluation timeout in milliseconds |
| `WAILS_MCP_HIDE_CURSOR` | (unset) | Set to `1` to disable the animated cursor overlay |
