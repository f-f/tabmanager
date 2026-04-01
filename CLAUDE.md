# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Firefox Tab Manager — a CLI tool (`tabs`) to manage Firefox tabs from the terminal. Three-component architecture:

```
CLI (cli/tabs.js) --unix socket--> Native Host (host/native-host.js) --native messaging--> Extension (extension/background.js) --browser.tabs API--> Firefox
```

Communication flows over a Unix socket at `/tmp/firefox-tabmanager.sock` using JSON messages correlated by UUID.

## Architecture

- **cli/tabs.js** — Node.js CLI entry point. Parses commands (`list`, `open`, `close`, `close-group`, `create-group`, `add-to-group`, `remove-from-group`), sends JSON over Unix socket, waits for response (5s timeout).
- **host/native-host.js** — Bridge process launched by Firefox as a native messaging host. Runs a Unix socket server and translates between socket JSON lines and Firefox's native messaging wire format (4-byte LE length-prefixed JSON). Tracks in-flight requests by UUID in a `pending` Map.
- **extension/background.js** — Firefox WebExtension (Manifest V3). Connects to the native host via `browser.runtime.connectNative("tab_manager")`, executes commands against `browser.tabs`/`browser.windows`/`browser.tabGroups` APIs, auto-reconnects on disconnect. Also maintains a toolbar badge showing total tab count and a tooltip showing the active tab's ID.
- **host/tab_manager.json** — Native messaging manifest template; `install.sh` substitutes `__NATIVE_HOST_PATH__` with the actual path.

## Setup & Installation

```bash
./install.sh
```

This makes scripts executable, installs the native messaging manifest to `~/Library/Application Support/Mozilla/NativeMessagingHosts/`, and symlinks `cli/tabs.js` to `~/bin/tabs`. macOS-only.

The extension must be loaded in Firefox via `about:debugging` (temporary) or signed with `web-ext sign` and installed as an `.xpi` (permanent).

## Development

- **No build step** — all plain JavaScript using only Node.js built-in modules (`net`, `crypto`, `fs`, `path`).
- **No dependencies** — no package.json, no node_modules.
- **No test suite or linter** configured.
- **Node.js requirement**: `crypto.randomUUID()` requires Node >= 19.0 (or 14.17+ with crypto module).
- **Firefox requirement**: >= 109.0 (per manifest.json). Extension ID: `tabmanager@fabrizio`.

## CLI Usage

```bash
tabs list                              # List all tabs (JSON)
tabs open <url>                        # Open a URL in a new tab
tabs close <tabId>                     # Close a single tab by ID
tabs close-group <groupId>             # Close all tabs in a group
tabs create-group <name> <id,...>      # Create a named group with tabs
tabs add-to-group <groupId> <id,...>   # Add tabs to an existing group
tabs remove-from-group <id,...>        # Remove tabs from their group
```

## Response Format

`tabs list` returns JSON with `tabCount`, `windowCount`, `groupCount` at the top level. Each window has `id`, `focused`, `tabCount`, and `tabs`. Each tab has `id`, `title`, `url`, `active`, `pinned`, and optionally `group` (format: `"title:id"`) and `groupColor`.
