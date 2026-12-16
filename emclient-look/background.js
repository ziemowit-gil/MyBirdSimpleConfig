"use strict";

async function closeExtraTabs() {
  let closed = 0;
  for (const win of await browser.windows.getAll({ windowTypes: ["normal"] })) {
    const tabs = await browser.tabs.query({ windowId: win.id });
    const keep = tabs.find(t => t.mailTab) || tabs[0];
    const extra = tabs.filter(t => t.id != keep?.id).map(t => t.id);
    if (extra.length) {
      await browser.tabs.remove(extra);
      closed += extra.length;
    }
  }
  return closed;
}

browser.storage.local.get("opts").then(({ opts }) => {
  if (opts?.resultsInWindow !== false) {
    browser.emlook.setTabsToWindows(true);
  }
  if (opts?.junkOff !== false) {
    browser.emlook.setJunkFilterOff(true);
  }
  if (opts?.quietSend !== false) {
    browser.emlook.setQuietSend(true);
  }
  if (opts?.clickOpens !== false) {
    browser.emlook.setClickOpens(true);
  }
  if (opts) {
    const att = opts.emAttachments !== false;
    browser.emlook.setAttachmentsView(att);
    withIcons({ ...opts, emAttachments: att }).then(o => browser.emlook.applyStyle(o));
    const previewOnly = opts.doubleClick ? opts.doubleClick == "none" : !!opts.previewOnly;
    if (previewOnly) {
      browser.emlook.setPreviewOnly(true);
    }
    if (opts.shortcuts) {
      setShortcuts(true);
    }
    if (opts.closeTabs) {
      setTimeout(() => closeExtraTabs().catch(console.error), 3000);
    }
  }
});

browser.runtime.onMessage.addListener(msg => {
  if (msg?.cmd == "closeExtraTabs") {
    return closeExtraTabs();
  }
  if (msg?.cmd == "historyCurrent") {
    return currentAddr();
  }
  if (msg?.cmd == "historyClose") {
    return hideHistory();
  }
});

browser.compose.onAfterSend.addListener(async (tab, info) => {
  if (!info.error && info.mode != "sendNow") {
    return;
  }
  const { opts } = await browser.storage.local.get("opts");
  if (opts?.quietSend !== false) {
    browser.emlook.sendToast(!info.error).catch(console.error);
  }
});

browser.runtime.onInstalled.addListener(({ reason }) => {
  if (reason == "install") {
    browser.runtime.openOptionsPage();
  }
});

let myAddresses = null;
async function ownAddresses() {
  if (!myAddresses) {
    myAddresses = new Set();
    for (const acc of await browser.accounts.list()) {
      for (const id of acc.identities || []) {
        if (id.email) myAddresses.add(id.email.toLowerCase());
      }
    }
  }
  return myAddresses;
}

function parseAddr(s) {
  const m = /^\s*"?(.*?)"?\s*<([^>]+)>\s*$/.exec(s || "");
  return m ? { name: m[1].trim(), email: m[2].trim().toLowerCase() } : { name: "", email: String(s || "").trim().toLowerCase() };
}

async function otherParty(msg) {
  const mine = await ownAddresses();
  const from = parseAddr(msg.author);
  if (!mine.has(from.email)) return from;
  for (const r of [...(msg.recipients || []), ...(msg.ccList || [])]) {
    const a = parseAddr(r);
    if (!mine.has(a.email)) return a;
  }
  return from;
}

async function addrFromTab(tab) {
  let msg = null;
  try {
    msg = await browser.messageDisplay.getDisplayedMessage(tab.id);
    if (!msg && tab.mailTab) {
      msg = (await browser.mailTabs.getSelectedMessages(tab.id)).messages[0];
    }
  } catch (e) {}
  return msg ? otherParty(msg) : null;
}

async function currentAddr() {
  const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true, windowType: "normal" });
  return tab ? addrFromTab(tab) : null;
}

function pushPerson(addr, force = false) {
  if (!addr?.email) return;
  browser.runtime.sendMessage({ cmd: "historyPerson", email: addr.email, name: addr.name || "", force }).catch(() => {});
}

async function showHistory(addr) {
  let query = "panel=1";
  if (addr?.email) {
    query += `&email=${encodeURIComponent(addr.email)}`;
    if (addr.name) query += `&name=${encodeURIComponent(addr.name)}`;
  }
  const res = await browser.emlook.historyPanel("show", query);
  await browser.storage.local.set({ historyPanelOpen: true });
  if (!res.created) pushPerson(addr, true);
}

async function hideHistory() {
  await browser.emlook.historyPanel("hide", "");
  await browser.storage.local.set({ historyPanelOpen: false });
  return true;
}

async function toggleHistory(addr) {
  const { open } = await browser.emlook.historyPanel("state", "");
  return open ? hideHistory() : showHistory(addr);
}

browser.storage.local.get("historyPanelOpen").then(({ historyPanelOpen }) => {
  if (historyPanelOpen) {
    browser.emlook.historyPanel("show", "panel=1").catch(console.error);
  }
});

browser.messageDisplay.onMessageDisplayed.addListener(async (tab, msg) => {
  if (msg) pushPerson(await otherParty(msg));
});

browser.mailTabs.onSelectedMessagesChanged.addListener(async (tab, list) => {
  const msgs = list?.messages || [];
  if (msgs.length == 1) pushPerson(await otherParty(msgs[0]));
});

browser.browserAction.onClicked.addListener(async tab => {
  toggleHistory(await addrFromTab(tab)).catch(console.error);
});

browser.messageDisplayAction.onClicked.addListener(async tab => {
  toggleHistory(await addrFromTab(tab)).catch(console.error);
});

browser.menus.create({
  id: "emlook-history",
  title: "Historia z tą osobą",
  contexts: ["message_list"],
});

browser.menus.onClicked.addListener(async info => {
  if (info.menuItemId != "emlook-history") return;
  const msg = info.selectedMessages?.messages?.[0];
  showHistory(msg ? await otherParty(msg) : null).catch(console.error);
});

const EM_SHORTCUTS = {
  "em-forward": "Ctrl+F",
  "em-mark-read": "Ctrl+Q",
  "em-mark-unread": "Ctrl+U",
  "em-get-mail": "F9",
  "em-history": "Ctrl+Shift+H",
};
const COMMAND_TO_CMD = {
  "em-forward": "cmd_forward",
  "em-mark-read": "cmd_markAsRead",
  "em-mark-unread": "cmd_markAsUnread",
  "em-get-mail": "cmd_getMsgsForAuthAccounts",
};

async function setShortcuts(enabled) {
  for (const [name, key] of Object.entries(EM_SHORTCUTS)) {
    try {
      if (enabled) {
        await browser.commands.update({ name, shortcut: key });
      } else {
        await browser.commands.reset(name);
      }
    } catch (e) {
      console.error("skrót", name, e);
    }
  }
}

browser.commands.onCommand.addListener(async name => {
  if (name == "em-history") {
    return toggleHistory(await currentAddr());
  }
  const cmd = COMMAND_TO_CMD[name];
  if (cmd) {
    browser.emlook.doCommand(cmd).catch(console.error);
  }
});

const EM_THEME = {
  light: {
    colors: {
      frame: "#ffffff",
      frame_inactive: "#f5f5f5",
      tab_background_text: "#1b1b1b",
      tab_selected: "#ffffff",
      tab_text: "#1b1b1b",
      tab_line: "#f7941d",
      toolbar: "#ffffff",
      toolbar_text: "#1b1b1b",
      toolbar_field: "#ffffff",
      toolbar_field_text: "#1b1b1b",
      toolbar_field_border: "#c8c8c8",
      toolbar_field_focus: "#ffffff",
      toolbar_field_border_focus: "#0b74de",
      toolbar_top_separator: "#e3e3e3",
      toolbar_bottom_separator: "#e3e3e3",
      button_background_hover: "#eef3fb",
      button_background_active: "#dbe8fb",
      sidebar: "#f7f7f7",
      sidebar_text: "#1b1b1b",
      sidebar_border: "#e3e3e3",
      sidebar_highlight: "#dbe8fb",
      sidebar_highlight_text: "#1b1b1b",
      popup: "#ffffff",
      popup_text: "#1b1b1b",
      popup_border: "#d0d0d0",
      popup_highlight: "#dbe8fb",
      popup_highlight_text: "#1b1b1b",
      spaces_toolbar: "#f2f2f2",
      spaces_toolbar_text: "#3a3a3a",
    },
  },
  dark: {
    colors: {
      frame: "#1f1f1f",
      frame_inactive: "#1a1a1a",
      tab_background_text: "#f0f0f0",
      tab_selected: "#2b2b2b",
      tab_text: "#f0f0f0",
      tab_line: "#f7941d",
      toolbar: "#2b2b2b",
      toolbar_text: "#f0f0f0",
      toolbar_field: "#1f1f1f",
      toolbar_field_text: "#f0f0f0",
      toolbar_field_border: "#4a4a4a",
      toolbar_field_focus: "#1f1f1f",
      toolbar_field_border_focus: "#8ab4ff",
      toolbar_top_separator: "#3a3a3a",
      toolbar_bottom_separator: "#3a3a3a",
      button_background_hover: "#33394a",
      button_background_active: "#2f3d55",
      sidebar: "#242424",
      sidebar_text: "#f0f0f0",
      sidebar_border: "#3a3a3a",
      sidebar_highlight: "#2f3d55",
      sidebar_highlight_text: "#ffffff",
      popup: "#2b2b2b",
      popup_text: "#f0f0f0",
      popup_border: "#474747",
      popup_highlight: "#2f3d55",
      popup_highlight_text: "#ffffff",
      spaces_toolbar: "#1a1a1a",
      spaces_toolbar_text: "#d0d0d0",
    },
  },
};

let themeMode = "none";
const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");

async function applyTheme(mode) {
  themeMode = mode || "none";
  try {
    if (themeMode == "none") {
      await browser.theme.reset();
      return;
    }
    const variant = themeMode == "auto" ? (darkQuery.matches ? "dark" : "light") : themeMode;
    await browser.theme.update(EM_THEME[variant]);
  } catch (e) {
    console.error("motyw", e);
  }
}

darkQuery.addEventListener("change", () => {
  if (themeMode == "auto") {
    applyTheme("auto");
  }
});

browser.runtime.onMessage.addListener(msg => {
  if (msg?.cmd == "applyExtras") {
    return Promise.all([applyTheme(msg.themeMode), setShortcuts(!!msg.shortcuts)]).then(() => true);
  }
  if (msg?.cmd == "resetExtras") {
    return Promise.all([applyTheme("none"), setShortcuts(false)]).then(() => true);
  }
});

browser.storage.local.get("opts").then(({ opts }) => {
  if (opts) {
    applyTheme(opts.themeMode);
  }
});
