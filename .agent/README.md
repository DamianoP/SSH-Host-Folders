# Agent Context: SSH Host Folders

This document provides a concise technical reference for future AI agents working on this repository.

## 1. Project Philosophy & Constraints

- **UI-only wrapper over Microsoft Remote - SSH**: this extension never implements SSH networking, authentication, or remote server management. It strictly renders a folder-grouped `TreeView` from `~/.ssh/config` and delegates all connections and workspace history to `ms-vscode-remote.remote-ssh`.
- **Zero runtime dependencies, no build step**: pure CommonJS (`extension.js`) using only VS Code APIs and Node built-ins (`fs`, `path`, `os`). Keep it dependency-free unless there is a compelling reason.
- **Lazy activation**: activated only via `"onView:sshFoldersView"` in `package.json`. No background polling or timers (event-driven file watching only).
- **Documentation style**: keep `README.md` free of emojis.
- **License**: `GPL-3.0-or-later` (full text in `LICENSE`).

## 2. Repository Layout

- `package.json` — Extension manifest: Activity Bar container (`ssh-folders`), TreeView (`sshFoldersView`), commands, and inline/context menus.
- `extension.js` — Entire extension implementation (config resolution, parser, TreeDataProvider, command handlers, file watchers).
- `resources/icon.svg` — Monochrome Activity Bar icon (`stroke="currentColor"`).
- `README.md` — User-facing documentation.
- `LICENSE` — Official verbatim GNU GPL v3.0 text.
- `.gitignore` — Excludes OS files, `node_modules/`, `*.vsix`, editor configs, and `.env*`.

## 3. Architecture & Key Functions (`extension.js`)

### Config Resolution (`resolveConfigPath`)
1. Reads `remote.SSH.configFile` from VS Code settings.
2. Expands leading `~` / `~/`.
3. Falls back to `path.join(os.homedir(), '.ssh', 'config')`.

### Parser (`parseSshConfig`)
Line-by-line stack-based parser returning `{ type: 'root', children: [...] }`:
- `#FOLDER <Name>` (regex `/^#\s*FOLDER\s+(.+?)\s*$/i`): pushes a `folder` node onto the stack (supports arbitrary nesting).
- `#ENDFOLDER` (regex `/^#\s*ENDFOLDER\b/i`): pops the stack (guarded so root is never popped). Unclosed folders at EOF degrade gracefully.
- `Host <aliases...>`: splits whitespace-separated aliases, strips quotes, skips wildcard/negation patterns (`*`, `?`, leading `!`). Records 0-based `line` for `sshFolders.goToConfigLine`.
- `Match ...`: resets `currentHosts` so subsequent directives do not attach to the previous `Host`.
- `HostName`, `User`, `Port`: attached to active `currentHosts` for item description (`user@hostname:port`) and hover tooltip.
- Note: `Include` directives are not currently expanded (potential future enhancement).

### Tree View (`SshFoldersProvider`)
- `FolderTreeItem` (`contextValue: 'sshFolderGroup'`): collapsible folder showing recursive host count in `description`.
- `HostTreeItem` (`contextValue: 'sshHost'`): collapsible (`Collapsed`) only if `historyFolders.length > 0`, otherwise `None`.
- `RemoteFolderTreeItem` (`contextValue: 'sshRemoteFolder'`): displays `path.posix.basename(folder)` as `label` and full remote path as `description`.
- **Sorting**: workspace history items under each host are sorted alphabetically (case-insensitive, natural numeric order via `localeCompare(..., undefined, { sensitivity: 'base', numeric: true })`), with full path as tie-breaker.

### Auto-Refresh
- `vscode.workspace.onDidSaveTextDocument`: reloads when the active SSH config file is saved in VS Code.
- `fs.watch` on `path.dirname(configPath)` with 250 ms debounce: handles external edits and macOS atomic saves (save-via-rename).
- `vscode.workspace.onDidChangeConfiguration`: reloads and re-attaches watcher if `remote.SSH.configFile` changes.

## 4. Integration with `ms-vscode-remote.remote-ssh`

This extension relies on the following commands exposed by `ms-vscode-remote.remote-ssh`:

| Command | Arguments | Purpose |
| --- | --- | --- |
| `remote-internal.getSshFoldersHistory` | `hostAlias: string` | Returns `FolderDescriptor[]` (`{ remote, folder, toUri() }`). Listed in `remote-ssh`'s `activationEvents`, so calling it auto-activates `remote-ssh`. |
| `remote-internal.deleteSshFolderFromHistory` | `folderDescriptor` | Removes a saved remote folder from `remote-ssh`'s `globalState`. |
| `opensshremotes.openEmptyWindowInCurrentWindow` | `{ host: string }` | Connects to an SSH host in the current window. |
| `opensshremotes.openEmptyWindow` | `{ host: string }` | Connects to an SSH host in a new window. |
| `vscode.openFolder` | `uri, { forceReuseWindow \| forceNewWindow }` | Opens a remote folder URI (`vscode-remote://ssh-remote+<remote><folder>`). |

**Why a separate Activity Bar container (`ssh-folders`)?**
Contributing a view directly into VS Code's built-in `remote` container (Remote Explorer) requires the `contribViewsRemote` proposed API, which is restricted to Microsoft first-party extensions. Users can instead drag the `SSH Hosts` view into Remote Explorer via the VS Code UI.

## 5. Development, Testing & Deployment

- **Syntax check**:
  ```bash
  node --check extension.js
  ```
- **Local testing in VS Code**:
  Copy or symlink this repository into `~/.vscode/extensions/damianop.ssh-host-folders-0.1.0` (note: do not keep two copies with conflicting command IDs active at the same time in `~/.vscode/extensions/`), then run `Developer: Reload Window`.
- **Packaging**:
  ```bash
  vsce package
  ```
  Note: Publishing to the Visual Studio Marketplace requires a PNG icon (`"icon"` in `package.json`, 128x128); `resources/icon.svg` is for the Activity Bar container only.
