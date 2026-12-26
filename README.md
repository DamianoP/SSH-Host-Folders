# SSH Host Folders

A lightweight, zero-dependency Visual Studio Code extension that organizes your `~/.ssh/config` hosts into collapsible folders in the sidebar, while preserving and alphabetically sorting your saved Remote - SSH workspace history.

## Why This Extension Exists

Microsoft's official **Remote - SSH** and **Remote Explorer** extensions display all SSH targets in a single flat list. When managing dozens of servers across multiple projects, clients, or environments, finding the right host quickly becomes difficult.

**SSH Host Folders** solves this without breaking standard SSH tooling and without patching Microsoft's extensions:

- **100% OpenSSH compatible**: folders are defined using standard `#FOLDER` and `#ENDFOLDER` comments inside `~/.ssh/config`, which `ssh`, `scp`, `rsync`, and `Remote - SSH` safely ignore.
- **Delegates all SSH work to Microsoft's Remote - SSH**: this extension only provides the folder tree UI. Connections, authentication, tunneling, and remote server management continue to be handled entirely by `ms-vscode-remote.remote-ssh`, so you keep receiving all official updates and security fixes.
- **Preserves your saved remote workspaces**: reads the existing per-host folder history from `ms-vscode-remote.remote-ssh` (`remote-internal.getSshFoldersHistory`) and displays them under each host in alphabetical order.
- **Minimal resource footprint**: zero external dependencies, lazy activation (`onView`), event-driven file watching, and zero background polling.

## Features

- Group SSH hosts into collapsible folders using `#FOLDER <Name>` and `#ENDFOLDER` comments (nested folders are also supported).
- Hosts outside any `#FOLDER` block remain visible at the root level.
- Automatically hides wildcard entries (such as `Host *`).
- Displays `user@hostname:port` metadata next to each host and full details on hover.
- Lists previously opened remote folders/workspaces under each host, sorted alphabetically.
- Inline actions to connect or open a remote workspace in the **current window** or a **new window**.
- Context menu actions to **reveal a host in `~/.ssh/config`** or **remove a folder from history**.
- Automatically refreshes when `~/.ssh/config` is saved or modified externally.
- Respects the `remote.SSH.configFile` setting if a custom SSH config path is configured.

## Usage

Add `#FOLDER <Name>` and `#ENDFOLDER` comments to your `~/.ssh/config` file:

```sshconfig
#FOLDER Project Alpha
Host alpha-web
    HostName 10.0.0.10
    User ubuntu

Host alpha-db
    HostName 10.0.0.11
    User admin
    Port 2222
#ENDFOLDER

#FOLDER Personal
Host home-server
    HostName 192.168.1.50
    User pi
#ENDFOLDER
```

Nested folders are supported as well:

```sshconfig
#FOLDER Clients
#FOLDER Client A
Host client-a-prod
    HostName prod.clienta.example
    User deploy
#ENDFOLDER
#ENDFOLDER
```

### Tip: Integrate Into Remote Explorer

If you prefer a single sidebar icon, drag the **SSH Hosts** view directly onto the **Remote Explorer** icon in the Activity Bar. VS Code remembers this layout across restarts and updates.

## Requirements

- Visual Studio Code `^1.74.0`
- [Remote - SSH](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-ssh) (`ms-vscode-remote.remote-ssh`)

## Installation

### Visual Studio Code Marketplace

Install directly from the [Visual Studio Code Marketplace](https://marketplace.visualstudio.com/items?itemName=DamianoP.ssh-host-folders), or via the command line:

```bash
code --install-extension DamianoP.ssh-host-folders
```

### Local Installation (No Build Step Required)

1. Clone this repository into your VS Code extensions directory:

   ```bash
   git clone https://github.com/DamianoP/SSH-Host-Folders.git ~/.vscode/extensions/damianop.ssh-host-folders-0.1.0
   ```

2. Reload VS Code (`Cmd+Shift+P` / `Ctrl+Shift+P` -> `Developer: Reload Window`).

### Packaging as a `.vsix`

If you have `@vscode/vsce` installed:

```bash
vsce package
code --install-extension ssh-host-folders-0.1.0.vsix
```

## License

This project is licensed under the GNU General Public License v3.0 or later. See [LICENSE](LICENSE) for the full text.
