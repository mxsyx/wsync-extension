const vscode = require("vscode");
const WebSocket = require("ws");
const fs = require("fs");
const p = require("path");

const clients = {};
const tasks = [];

/**
 * @param {string} fileName
 */
function getSyncParams(fileName) {
  for (const client of Object.values(clients)) {
    for (const [localPath, remotePath] of Object.entries(client.pathMap)) {
      if (fileName.startsWith(localPath)) {
        return { ws: client.ws, localPath, remotePath };
      }
    }
  }
}

/**
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
  const outputChannel = vscode.window.createOutputChannel("wsync");

  const statusBarItem = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    100
  );
  statusBarItem.text = "$(sync) wsync";
  statusBarItem.command = "wsync.showLog";
  statusBarItem.show();

  /**
   * @param {string} fileName
   * @param {Buffer} content
   */
  function sync(fileName, content) {
    if (/node_modules/.test(fileName) || /\.git/.test(fileName)) {
      return;
    }

    const params = getSyncParams(fileName);
    if (!params) {
      return;
    }
    const { ws, localPath, remotePath } = params;

    const action = Buffer.from([0x01]);

    const path = Buffer.from(fileName.replace(localPath, remotePath));
    const pathLen = Buffer.alloc(2);
    pathLen.writeUInt16LE(path.length);

    const contentLen = Buffer.alloc(4);
    contentLen.writeUInt32LE(content.length);

    const data = Buffer.concat([action, pathLen, path, contentLen, content]);

    tasks.push(path.toString());
    statusBarItem.text = `$(sync~spin) sync ${tasks
      .map((t) => p.basename(t))
      .join(", ")}...`;

    ws.send(data);
  }

  /**
   * @param {{host: string, port: number, pathMap: Record<string, string>}} site
   * @param {number} reconnectCount
   */
  function initClient(site, reconnectCount = 0) {
    const { host, port, pathMap } = site;

    for (const [folderName, remotePath] of Object.entries(pathMap)) {
      const folder = vscode.workspace.workspaceFolders.find(
        (f) => f.name === folderName
      );
      delete pathMap[folderName];
      if (folder) {
        pathMap[folder.uri.path] = remotePath;
      }
    }

    outputChannel.appendLine(
      `host: ${host} port: ${port}\npathMap: \n${Object.entries(pathMap)
        .map(([k, v]) => `${k} -> ${v}`)
        .join("\n")}`
    );

    outputChannel.appendLine(`connecting to ${host}:${port}...`);
    const ws = new WebSocket(`ws://${host}:${port}`);
    clients[`${host}:${port}`] = { ws, pathMap };

    ws.on("open", () => {
      outputChannel.appendLine(`connected to ${host}:${port}`);
    });

    ws.on("message", (data) => {
      const path = data.toString();
      outputChannel.appendLine(`sync ${path} finished`);
      tasks.splice(tasks.indexOf(path), 1);
      if (Object.keys(tasks).length === 0) {
        statusBarItem.text = `$(sync) wsync`;
      } else {
        statusBarItem.text = `$(sync~spin) sync ${tasks
          .map((t) => p.basename(t))
          .join(", ")}...`;
      }
    });

    ws.on("error", (e) => {
      if (/ECONNREFUSED/.test(e.message)) {
        if (reconnectCount < 3) {
          setTimeout(() => {
            initClient(site, reconnectCount + 1);
          }, 3000);
        } else {
          outputChannel.appendLine("reconnect more than 3 times");
        }
      }
      outputChannel.appendLine("error: ", e.message);
    });

    let pingAt = Date.now();
    let pongAt = pingAt;

    const interval = setInterval(() => {
      if (ws.readyState === ws.OPEN) {
        if (pongAt < pingAt) {
          outputChannel.appendLine(`${host}:${port} ping timeout`);
          ws.close();
          initClient(site);
          return;
        }
        ws.ping();
        pingAt = Date.now();
      } else {
        clearInterval(interval);
      }
    }, 5000);

    ws.on("pong", () => {
      pongAt = Date.now();
      outputChannel.appendLine(`received pong ${pongAt - pingAt}ms`);
    });
  }

  const showLog = vscode.commands.registerCommand("wsync.showLog", function () {
    outputChannel.show();
  });
  context.subscriptions.push(showLog);

  // Read config
  const configs = vscode.workspace.getConfiguration("wsync");
  const sites = configs.get("sites");
  if (!sites) {
    return;
  }
  for (const site of sites) {
    initClient(site);
  }

  vscode.workspace.onDidSaveTextDocument((e) => {
    sync(e.fileName, Buffer.from(e.getText()));
  });

  vscode.workspace.onDidDeleteFiles((e) => {
    const params = getSyncParams(e.files[0].path);
    if (!params) {
      return;
    }
    const { ws, localPath, remotePath } = params;

    const action = Buffer.from([0x03]);
    const count = Buffer.alloc(2);
    count.writeUInt16LE(e.files.length);

    const buffers = [action, count];

    for (const file of e.files) {
      const path = Buffer.from(file.path.replace(localPath, remotePath));
      const pathLen = Buffer.alloc(2);
      pathLen.writeUInt16LE(path.length);
      buffers.push(pathLen, path);
    }

    const data = Buffer.concat(buffers);
    ws.send(data);
  });

  const syncSelected = vscode.commands.registerCommand(
    "wsync.syncSelected",
    function (uri) {
      let paths = [uri.path];

      const stats = fs.statSync(uri.path);
      if (stats.isDirectory()) {
        paths = fs.readdirSync(uri.path, { recursive: true });
      }

      for (let path of paths) {
        path = `${uri.path}/${path}`;
        const stats = fs.statSync(path);
        if (stats.isFile()) {
          sync(path, fs.readFileSync(path));
        }
      }

      outputChannel.appendLine("selected: ", uri.path);
    }
  );
  context.subscriptions.push(syncSelected);
}

function deactivate() {
  for (const client of Object.values(clients)) {
    client.ws.close();
  }
}

module.exports = {
  activate,
  deactivate,
};
