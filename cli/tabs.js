#!/usr/bin/env node

const net = require("net");
const crypto = require("crypto");

const SOCKET_PATH = "/tmp/firefox-tabmanager.sock";

function usage() {
  console.error("Usage:");
  console.error("  tabs list                              List all tabs (JSON)");
  console.error("  tabs open <url>                        Open a URL in a new tab");
  console.error("  tabs close <id>                        Close a tab by ID");
  console.error("  tabs close-group <id>                  Close all tabs in a group");
  console.error("  tabs create-group <name> <id,...>      Create a group with tabs");
  console.error("  tabs add-to-group <groupId> <id,...>   Add tabs to an existing group");
  console.error("  tabs remove-from-group <id,...>        Remove tabs from their group");
  process.exit(1);
}

const args = process.argv.slice(2);
if (args.length === 0) usage();

const command = args[0];
let msg;

switch (command) {
  case "list":
    msg = { command: "list" };
    break;

  case "open":
    if (!args[1]) {
      console.error("Error: provide a URL, e.g. tabs open https://example.com");
      process.exit(1);
    }
    msg = { command: "open", url: args[1] };
    break;

  case "close":
    if (!args[1]) {
      console.error("Error: provide tab ID(s), e.g. tabs close 42 or tabs close 42,43");
      process.exit(1);
    }
    const tabId = parseInt(args[1], 10);
    if (isNaN(tabId)) {
      console.error(`Error: invalid tab ID "${args[1]}"`);
      process.exit(1);
    }
    msg = { command: "close", tabIds: [tabId] };
    break;

  case "close-group":
    if (!args[1]) {
      console.error("Error: provide a group ID, e.g. tabs close-group 5");
      process.exit(1);
    }
    msg = {
      command: "close-group",
      groupId: parseInt(args[1], 10),
    };
    if (isNaN(msg.groupId)) {
      console.error(`Error: invalid group ID "${args[1]}"`);
      process.exit(1);
    }
    break;

  case "create-group": {
    if (!args[1] || !args[2]) {
      console.error("Error: provide a name and tab IDs, e.g. tabs create-group work 42,43");
      process.exit(1);
    }
    const cgTabIds = args[2].split(",").map((s) => {
      const n = parseInt(s.trim(), 10);
      if (isNaN(n)) {
        console.error(`Error: invalid tab ID "${s.trim()}"`);
        process.exit(1);
      }
      return n;
    });
    msg = { command: "create-group", name: args[1], tabIds: cgTabIds };
    break;
  }

  case "add-to-group": {
    if (!args[1] || !args[2]) {
      console.error("Error: provide a group ID and tab IDs, e.g. tabs add-to-group 123 42,43");
      process.exit(1);
    }
    const agGroupId = parseInt(args[1], 10);
    if (isNaN(agGroupId)) {
      console.error(`Error: invalid group ID "${args[1]}"`);
      process.exit(1);
    }
    const agTabIds = args[2].split(",").map((s) => {
      const n = parseInt(s.trim(), 10);
      if (isNaN(n)) {
        console.error(`Error: invalid tab ID "${s.trim()}"`);
        process.exit(1);
      }
      return n;
    });
    msg = { command: "add-to-group", groupId: agGroupId, tabIds: agTabIds };
    break;
  }

  case "remove-from-group": {
    if (!args[1]) {
      console.error("Error: provide tab IDs, e.g. tabs remove-from-group 42,43");
      process.exit(1);
    }
    const rgTabIds = args[1].split(",").map((s) => {
      const n = parseInt(s.trim(), 10);
      if (isNaN(n)) {
        console.error(`Error: invalid tab ID "${s.trim()}"`);
        process.exit(1);
      }
      return n;
    });
    msg = { command: "remove-from-group", tabIds: rgTabIds };
    break;
  }

  default:
    console.error(`Unknown command: ${command}`);
    usage();
}

msg.id = crypto.randomUUID();

const client = net.createConnection(SOCKET_PATH, () => {
  client.write(JSON.stringify(msg) + "\n");
});

let buf = "";
client.on("data", (chunk) => {
  buf += chunk.toString();
  const newlineIdx = buf.indexOf("\n");
  if (newlineIdx !== -1) {
    const line = buf.slice(0, newlineIdx);
    try {
      const response = JSON.parse(line);
      delete response.id;
      console.log(JSON.stringify(response, null, 2));
    } catch (e) {
      console.error("Error parsing response:", e.message);
      process.exit(1);
    }
    clearTimeout(timeout);
    client.end();
  }
});

client.on("error", (e) => {
  clearTimeout(timeout);
  if (e.code === "ENOENT" || e.code === "ECONNREFUSED") {
    console.error(
      "Error: cannot connect to native host. Is the Firefox extension loaded?"
    );
  } else {
    console.error(`Error: ${e.message}`);
  }
  process.exit(1);
});

const timeout = setTimeout(() => {
  console.error("Error: timed out waiting for response");
  client.end();
  process.exit(1);
}, 5000);
