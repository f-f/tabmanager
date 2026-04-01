const GROUP_COLORS = ["blue", "green", "yellow", "orange", "red", "pink", "purple", "cyan", "grey"];

// Move tabs to targetWindowId if they're not already there
async function ensureSameWindow(tabIds, targetWindowId) {
  for (const tid of tabIds) {
    const tab = await browser.tabs.get(tid);
    if (tab.windowId !== targetWindowId) {
      await browser.tabs.move(tid, { windowId: targetWindowId, index: -1 });
    }
  }
}

let port = null;

function connect() {
  port = browser.runtime.connectNative("tab_manager");

  port.onMessage.addListener(async (msg) => {
    try {
      let response = { id: msg.id };

      switch (msg.command) {
        case "list": {
          const [tabs, windows] = await Promise.all([
            browser.tabs.query({}),
            browser.windows.getAll(),
          ]);

          // Build group lookup: id -> { title, color, collapsed }
          const groupMap = new Map();
          if (browser.tabGroups) {
            try {
              const groups = await browser.tabGroups.query({});
              for (const g of groups) {
                groupMap.set(g.id, {
                  title: g.title,
                  color: g.color,
                  collapsed: g.collapsed,
                });
              }
            } catch (e) {
              // tabGroups API not available, continue without
            }
          }

          response.windows = windows.map((w) => {
            const windowTabs = tabs
              .filter((t) => t.windowId === w.id)
              .map((t) => {
                const tab = {
                  id: t.id,
                  title: t.title,
                  url: t.url,
                  active: t.active,
                  pinned: t.pinned,
                };
                const group = groupMap.get(t.groupId);
                if (group) {
                  tab.group = `${group.title}:${t.groupId}`;
                  tab.groupColor = group.color;
                }
                return tab;
              });

            return {
              id: w.id,
              focused: w.focused,
              tabCount: windowTabs.length,
              tabs: windowTabs,
            };
          });

          response.tabCount = tabs.length;
          response.windowCount = windows.length;
          response.groupCount = groupMap.size;
          break;
        }

        case "close": {
          const tabIds = msg.tabIds;
          if (!Array.isArray(tabIds) || tabIds.length === 0) {
            response.error = "tabIds must be a non-empty array";
            break;
          }
          // Fetch tab info before closing
          const closingTabs = [];
          for (const tid of tabIds) {
            try {
              const t = await browser.tabs.get(tid);
              closingTabs.push({ id: t.id, title: t.title, url: t.url });
            } catch (e) {
              closingTabs.push({ id: tid, error: "tab not found" });
            }
          }
          await browser.tabs.remove(tabIds);
          response.status = "ok";
          response.closed = closingTabs;
          break;
        }

        case "close-group": {
          const groupId = msg.groupId;
          if (typeof groupId !== "number") {
            response.error = "groupId must be a number";
            break;
          }
          const groupTabs = await browser.tabs.query({ groupId });
          if (groupTabs.length === 0) {
            response.error = `no tabs found in group ${groupId}`;
            break;
          }
          const closed = groupTabs.map((t) => ({ id: t.id, title: t.title, url: t.url }));
          await browser.tabs.remove(groupTabs.map((t) => t.id));
          response.status = "ok";
          response.closed = closed;
          break;
        }

        case "open": {
          const { url } = msg;
          if (!url) {
            response.error = "url is required";
            break;
          }
          const newTab = await browser.tabs.create({ url });
          response.status = "ok";
          response.tab = { id: newTab.id, title: newTab.title, url: newTab.url };
          break;
        }

        case "create-group": {
          const { name, color, tabIds } = msg;
          if (!name) {
            response.error = "name is required";
            break;
          }
          if (!Array.isArray(tabIds) || tabIds.length === 0) {
            response.error = "at least one tab ID is required";
            break;
          }
          // Move all tabs to the first tab's window
          const firstTab = await browser.tabs.get(tabIds[0]);
          await ensureSameWindow(tabIds, firstTab.windowId);
          const newGroupId = await browser.tabs.group({ tabIds });
          const randomColor = GROUP_COLORS[Math.floor(Math.random() * GROUP_COLORS.length)];
          await browser.tabGroups.update(newGroupId, { title: name, color: randomColor });
          const groupInfo = await browser.tabGroups.get(newGroupId);
          response.status = "ok";
          response.group = {
            id: newGroupId,
            title: groupInfo.title,
            color: groupInfo.color,
          };
          response.tabIds = tabIds;
          break;
        }

        case "add-to-group": {
          const { groupId: targetGroupId, tabIds: addTabIds } = msg;
          if (typeof targetGroupId !== "number") {
            response.error = "groupId must be a number";
            break;
          }
          if (!Array.isArray(addTabIds) || addTabIds.length === 0) {
            response.error = "at least one tab ID is required";
            break;
          }
          // Move tabs to the group's window if needed
          const targetGroup = await browser.tabGroups.get(targetGroupId);
          await ensureSameWindow(addTabIds, targetGroup.windowId);
          await browser.tabs.group({ tabIds: addTabIds, groupId: targetGroupId });
          const updatedGroup = await browser.tabGroups.get(targetGroupId);
          response.status = "ok";
          response.group = {
            id: targetGroupId,
            title: updatedGroup.title,
            color: updatedGroup.color,
          };
          response.tabIds = addTabIds;
          break;
        }

        case "remove-from-group": {
          const { tabIds: removeTabIds } = msg;
          if (!Array.isArray(removeTabIds) || removeTabIds.length === 0) {
            response.error = "at least one tab ID is required";
            break;
          }
          await browser.tabs.ungroup(removeTabIds);
          response.status = "ok";
          response.tabIds = removeTabIds;
          break;
        }

        default:
          response.error = `unknown command: ${msg.command}`;
      }

      port.postMessage(response);
    } catch (e) {
      port.postMessage({ id: msg.id, error: e.message });
    }
  });

  port.onDisconnect.addListener((p) => {
    port = null;
    const err = p.error || browser.runtime.lastError;
    console.error("tab_manager native port disconnected:", err ? err.message : "no error details");
    // Retry connection after a delay
    setTimeout(connect, 5000);
  });

}

connect();

// --- Toolbar badge: total tab count ---

async function updateBadge() {
  try {
    const tabs = await browser.tabs.query({});
    await browser.action.setBadgeText({ text: String(tabs.length) });
  } catch (e) {
    await browser.action.setBadgeText({ text: "?" });
  }
}

// --- Toolbar tooltip: active tab ID ---

async function updateTitle() {
  try {
    const [activeTab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (activeTab) {
      await browser.action.setTitle({
        title: `Tab Manager — Active Tab ID: ${activeTab.id}`
      });
    } else {
      await browser.action.setTitle({ title: "Tab Manager" });
    }
  } catch (e) {
    await browser.action.setTitle({ title: "Tab Manager" });
  }
}

browser.tabs.onCreated.addListener(updateBadge);
browser.tabs.onRemoved.addListener(updateBadge);
browser.tabs.onActivated.addListener(updateTitle);
browser.windows.onFocusChanged.addListener((windowId) => {
  if (windowId !== browser.windows.WINDOW_ID_NONE) {
    updateTitle();
  }
});

browser.action.setBadgeBackgroundColor({ color: "#3B82F6" });
browser.action.setBadgeTextColor({ color: "#FFFFFF" });
updateBadge();
updateTitle();
