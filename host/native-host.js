#!/etc/profiles/per-user/fabrizio/bin/node

const net = require("net");
const fs = require("fs");
const path = require("path");

const SOCKET_PATH = "/tmp/firefox-tabmanager.sock";

// --- Native messaging (stdin/stdout) ---

function readNativeMessage(callback) {
  let buf = Buffer.alloc(0);
  let messageLength = null;

  process.stdin.on("data", (chunk) => {
    buf = Buffer.concat([buf, chunk]);

    while (true) {
      if (messageLength === null) {
        if (buf.length < 4) return;
        messageLength = buf.readUInt32LE(0);
        buf = buf.slice(4);
      }

      if (buf.length < messageLength) return;

      const messageData = buf.slice(0, messageLength);
      buf = buf.slice(messageLength);
      messageLength = null;

      try {
        callback(JSON.parse(messageData.toString("utf-8")));
      } catch (e) {
        process.stderr.write(`Error parsing native message: ${e.message}\n`);
      }
    }
  });
}

function writeNativeMessage(obj) {
  const data = Buffer.from(JSON.stringify(obj), "utf-8");
  const header = Buffer.alloc(4);
  header.writeUInt32LE(data.length, 0);
  process.stdout.write(header);
  process.stdout.write(data);
}

// --- Request routing ---

// Map of request id -> socket client
const pending = new Map();

// Handle responses from the extension
readNativeMessage((msg) => {
  const id = msg.id;
  if (id && pending.has(id)) {
    const client = pending.get(id);
    pending.delete(id);
    try {
      client.write(JSON.stringify(msg) + "\n");
    } catch (e) {
      // Client may have disconnected
    }
  }
});

// --- Unix socket server ---

// Clean up stale socket
try {
  fs.unlinkSync(SOCKET_PATH);
} catch (e) {
  // Doesn't exist, fine
}

const server = net.createServer((client) => {
  let buf = "";

  client.on("data", (chunk) => {
    buf += chunk.toString();
    let newlineIdx;

    while ((newlineIdx = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, newlineIdx);
      buf = buf.slice(newlineIdx + 1);

      try {
        const msg = JSON.parse(line);
        if (msg.id) {
          pending.set(msg.id, client);
        }
        // Forward to extension via native messaging
        writeNativeMessage(msg);
      } catch (e) {
        client.write(
          JSON.stringify({ error: `invalid JSON: ${e.message}` }) + "\n"
        );
      }
    }
  });

  client.on("error", () => {
    // Remove any pending requests for this client
    for (const [id, c] of pending) {
      if (c === client) pending.delete(id);
    }
  });
});

server.listen(SOCKET_PATH, () => {
  process.stderr.write(`tab_manager native host listening on ${SOCKET_PATH}\n`);
});

// --- Cleanup ---

function cleanup() {
  try {
    fs.unlinkSync(SOCKET_PATH);
  } catch (e) {
    // best effort
  }
  process.exit(0);
}

process.on("SIGTERM", cleanup);
process.on("SIGINT", cleanup);
process.on("exit", () => {
  try {
    fs.unlinkSync(SOCKET_PATH);
  } catch (e) {
    // best effort
  }
});

// Keep alive — stdin EOF means Firefox closed the connection
process.stdin.on("end", () => {
  cleanup();
});
