'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const os = require('os');

function resolveConfigPath() {
  const configured = vscode.workspace.getConfiguration('remote.SSH').get('configFile');
  if (configured && typeof configured === 'string' && configured.trim().length > 0) {
    const trimmed = configured.trim();
    if (trimmed.startsWith('~/') || trimmed === '~') {
      return path.join(os.homedir(), trimmed.slice(1));
    }
    return trimmed;
  }
  return path.join(os.homedir(), '.ssh', 'config');
}

/**
 * Parses ~/.ssh/config into a tree of folder nodes and host nodes using:
 *   #FOLDER <Name>
 *   ...
 *   #ENDFOLDER
 * Supports nested folders and ungrouped hosts at root level.
 */
function parseSshConfig(filePath) {
  const root = { type: 'root', children: [] };
  if (!fs.existsSync(filePath)) {
    return root;
  }

  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split(/\r?\n/);

  const stack = [root];
  let currentHosts = [];

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      continue;
    }

    // Check #FOLDER <name>
    const folderMatch = trimmed.match(/^#\s*FOLDER\s+(.+?)\s*$/i);
    if (folderMatch) {
      currentHosts = [];
      const folderNode = {
        type: 'folder',
        name: folderMatch[1].trim(),
        line: i,
        children: []
      };
      stack[stack.length - 1].children.push(folderNode);
      stack.push(folderNode);
      continue;
    }

    // Check #ENDFOLDER
    if (/^#\s*ENDFOLDER\b/i.test(trimmed)) {
      currentHosts = [];
      if (stack.length > 1) {
        stack.pop();
      }
      continue;
    }

    // Ignore other comments
    if (trimmed.startsWith('#')) {
      continue;
    }

    // Strip inline comments for directive parsing
    const withoutComment = trimmed.replace(/\s+#.*$/, '').trim();

    // Check Match block (ends current Host metadata attachment)
    if (/^Match\b/i.test(withoutComment)) {
      currentHosts = [];
      continue;
    }

    // Check Host directive
    const hostMatch = withoutComment.match(/^Host\s+(.+)$/i);
    if (hostMatch) {
      const aliases = hostMatch[1]
        .split(/\s+/)
        .map(a => a.replace(/^["']|["']$/g, ''))
        .filter(a => a && !a.includes('*') && !a.includes('?') && !a.startsWith('!'));

      currentHosts = [];
      for (const alias of aliases) {
        const hostNode = {
          type: 'host',
          alias,
          hostName: '',
          user: '',
          port: '',
          line: i
        };
        stack[stack.length - 1].children.push(hostNode);
        currentHosts.push(hostNode);
      }
      continue;
    }

    // Attach HostName / User / Port metadata to the active Host block(s)
    if (currentHosts.length > 0) {
      const propMatch = withoutComment.match(/^([A-Za-z]+)(?:\s*=|\s+)(.+)$/);
      if (propMatch) {
        const key = propMatch[1].toLowerCase();
        const value = propMatch[2].trim().replace(/^["']|["']$/g, '');
        for (const h of currentHosts) {
          if (key === 'hostname' && !h.hostName) {
            h.hostName = value;
          } else if (key === 'user' && !h.user) {
            h.user = value;
          } else if (key === 'port' && !h.port) {
            h.port = value;
          }
        }
      }
    }
  }

  return root;
}

async function fetchFolderHistory(hostAlias) {
  try {
    const folders = await vscode.commands.executeCommand('remote-internal.getSshFoldersHistory', hostAlias);
    if (Array.isArray(folders)) {
      return folders;
    }
  } catch (_) {
    // Remote-SSH extension may not be installed or activated yet
  }
  return [];
}

function buildRemoteFolderUri(folderDescriptor) {
  if (folderDescriptor && typeof folderDescriptor.toUri === 'function') {
    return folderDescriptor.toUri();
  }
  const remote = folderDescriptor.remote || '';
  const folderPath = folderDescriptor.folder || '/';
  return vscode.Uri.parse(`vscode-remote://ssh-remote+${remote}${folderPath}`);
}

class FolderTreeItem extends vscode.TreeItem {
  constructor(node) {
    super(node.name, vscode.TreeItemCollapsibleState.Collapsed);
    this.node = node;
    this.contextValue = 'sshFolderGroup';
    this.iconPath = new vscode.ThemeIcon('folder');

    const hostCount = countHosts(node);
    this.description = `${hostCount}`;
    this.tooltip = `${node.name} (${hostCount} host${hostCount === 1 ? '' : 's'})`;
  }
}

function countHosts(node) {
  let count = 0;
  for (const child of node.children || []) {
    if (child.type === 'host') {
      count += 1;
    } else if (child.type === 'folder') {
      count += countHosts(child);
    }
  }
  return count;
}

class HostTreeItem extends vscode.TreeItem {
  constructor(node, historyFolders) {
    const hasHistory = Array.isArray(historyFolders) && historyFolders.length > 0;
    super(
      node.alias,
      hasHistory ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None
    );
    this.node = node;
    this.historyFolders = historyFolders || [];
    this.contextValue = 'sshHost';
    this.iconPath = new vscode.ThemeIcon('vm');

    const targetParts = [];
    if (node.user && node.hostName) {
      targetParts.push(`${node.user}@${node.hostName}`);
    } else if (node.hostName && node.hostName !== node.alias) {
      targetParts.push(node.hostName);
    } else if (node.user) {
      targetParts.push(node.user);
    }
    if (node.port && node.port !== '22') {
      targetParts.push(`:${node.port}`);
    }

    const detail = targetParts.join('');
    if (detail) {
      this.description = detail;
    }

    const tooltipLines = [`Host: ${node.alias}`];
    if (node.hostName) tooltipLines.push(`HostName: ${node.hostName}`);
    if (node.user) tooltipLines.push(`User: ${node.user}`);
    if (node.port) tooltipLines.push(`Port: ${node.port}`);
    this.tooltip = tooltipLines.join('\n');
  }
}

class RemoteFolderTreeItem extends vscode.TreeItem {
  constructor(hostAlias, folderDescriptor) {
    const remotePath = folderDescriptor.folder || '/';
    const cleaned = remotePath.length > 1 ? remotePath.replace(/\/+$/, '') : remotePath;
    const baseName = path.posix.basename(cleaned) || cleaned;

    super(baseName, vscode.TreeItemCollapsibleState.None);
    this.hostAlias = hostAlias;
    this.folderDescriptor = folderDescriptor;
    this.remoteUri = buildRemoteFolderUri(folderDescriptor);
    this.contextValue = 'sshRemoteFolder';
    this.description = remotePath;
    this.tooltip = `${hostAlias}:${remotePath}`;
  }
}

class SshFoldersProvider {
  constructor() {
    this._onDidChangeTreeData = new vscode.EventEmitter();
    this.onDidChangeTreeData = this._onDidChangeTreeData.event;
    this._root = { type: 'root', children: [] };
    this.reload();
  }

  reload() {
    this._configPath = resolveConfigPath();
    this._root = parseSshConfig(this._configPath);
    this._onDidChangeTreeData.fire();
  }

  get configPath() {
    return this._configPath;
  }

  getTreeItem(element) {
    return element;
  }

  async getChildren(element) {
    if (!element) {
      return this._buildItems(this._root.children);
    }

    if (element instanceof FolderTreeItem) {
      return this._buildItems(element.node.children);
    }

    if (element instanceof HostTreeItem) {
      const history = element.historyFolders;
      return history
        .map(fd => new RemoteFolderTreeItem(element.node.alias, fd))
        .sort((a, b) => {
          const cmp = String(a.label).localeCompare(String(b.label), undefined, {
            sensitivity: 'base',
            numeric: true
          });
          if (cmp !== 0) return cmp;
          return String(a.description || '').localeCompare(String(b.description || ''), undefined, {
            sensitivity: 'base',
            numeric: true
          });
        });
    }

    return [];
  }

  async _buildItems(nodes) {
    const items = await Promise.all(
      nodes.map(async node => {
        if (node.type === 'folder') {
          return new FolderTreeItem(node);
        }
        if (node.type === 'host') {
          const history = await fetchFolderHistory(node.alias);
          return new HostTreeItem(node, history);
        }
        return null;
      })
    );
    return items.filter(Boolean);
  }
}

function activate(context) {
  const provider = new SshFoldersProvider();

  const treeView = vscode.window.createTreeView('sshFoldersView', {
    treeDataProvider: provider,
    showCollapseAll: true
  });
  context.subscriptions.push(treeView);

  // Refresh command
  context.subscriptions.push(
    vscode.commands.registerCommand('sshFolders.refresh', () => {
      provider.reload();
    })
  );

  // Open ~/.ssh/config
  context.subscriptions.push(
    vscode.commands.registerCommand('sshFolders.openConfig', async () => {
      const configPath = provider.configPath;
      const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(configPath));
      await vscode.window.showTextDocument(doc);
    })
  );

  // Jump to Host line in ~/.ssh/config
  context.subscriptions.push(
    vscode.commands.registerCommand('sshFolders.goToConfigLine', async item => {
      if (!item || !item.node) return;
      const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(provider.configPath));
      const editor = await vscode.window.showTextDocument(doc);
      const pos = new vscode.Position(item.node.line, 0);
      editor.selection = new vscode.Selection(pos, pos);
      editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
    })
  );

  // Connect to Host (current window)
  context.subscriptions.push(
    vscode.commands.registerCommand('sshFolders.connectCurrentWindow', async item => {
      if (!item || !item.node) return;
      await vscode.commands.executeCommand('opensshremotes.openEmptyWindowInCurrentWindow', {
        host: item.node.alias
      });
    })
  );

  // Connect to Host (new window)
  context.subscriptions.push(
    vscode.commands.registerCommand('sshFolders.connectNewWindow', async item => {
      if (!item || !item.node) return;
      await vscode.commands.executeCommand('opensshremotes.openEmptyWindow', {
        host: item.node.alias
      });
    })
  );

  // Open saved remote folder (current window)
  context.subscriptions.push(
    vscode.commands.registerCommand('sshFolders.openFolderCurrentWindow', async item => {
      if (!item || !item.remoteUri) return;
      await vscode.commands.executeCommand('vscode.openFolder', item.remoteUri, {
        forceReuseWindow: true
      });
    })
  );

  // Open saved remote folder (new window)
  context.subscriptions.push(
    vscode.commands.registerCommand('sshFolders.openFolderNewWindow', async item => {
      if (!item || !item.remoteUri) return;
      await vscode.commands.executeCommand('vscode.openFolder', item.remoteUri, {
        forceNewWindow: true
      });
    })
  );

  // Remove saved remote folder from Remote-SSH history
  context.subscriptions.push(
    vscode.commands.registerCommand('sshFolders.deleteFolderFromHistory', async item => {
      if (!item || !item.folderDescriptor) return;
      await vscode.commands.executeCommand(
        'remote-internal.deleteSshFolderFromHistory',
        item.folderDescriptor
      );
      provider.reload();
    })
  );

  // Refresh when ~/.ssh/config is saved in VS Code
  context.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument(doc => {
      if (path.resolve(doc.uri.fsPath) === path.resolve(provider.configPath)) {
        provider.reload();
      }
    })
  );

  // Also watch the .ssh directory for external edits
  let fsWatcher = null;
  let debounceTimer = null;
  const setupWatcher = () => {
    if (fsWatcher) {
      fsWatcher.close();
      fsWatcher = null;
    }
    const configPath = provider.configPath;
    const dir = path.dirname(configPath);
    const base = path.basename(configPath);
    if (fs.existsSync(dir)) {
      try {
        fsWatcher = fs.watch(dir, (_eventType, filename) => {
          if (!filename || filename === base) {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => provider.reload(), 250);
          }
        });
      } catch (_) {
        // Ignore watch errors
      }
    }
  };
  setupWatcher();

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('remote.SSH.configFile')) {
        provider.reload();
        setupWatcher();
      }
    })
  );

  context.subscriptions.push({
    dispose() {
      clearTimeout(debounceTimer);
      if (fsWatcher) fsWatcher.close();
    }
  });
}

function deactivate() {}

module.exports = {
  activate,
  deactivate
};
