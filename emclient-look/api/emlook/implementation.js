"use strict";

var { ExtensionCommon } = ChromeUtils.importESModule("resource://gre/modules/ExtensionCommon.sys.mjs");
var { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");

const MAIN_DOC = "chrome://messenger/content/messenger.xhtml";
const IS_MAC = Services.appinfo.OS == "Darwin";
const VIEW_THREADED = 0x1;
const VIEW_GROUP_BY_SORT = 0x40;
const SORT_BY_DATE = 18;
const SORT_DESC = 2;
const MSG_VIEW_FLAG_DUMMY = 0x20000000;

var { ExtensionSupport } = ChromeUtils.importESModule("resource:///modules/ExtensionSupport.sys.mjs");

let registeredSheet = null;
let previewOnly = false;
let clickOpens = false;
let windowHookRegistered = false;

const HP_ID = "emlookHistoryPanel";
const HP_SPLITTER_ID = "emlookHistorySplitter";
const HP_LISTENER = "emlookHistoryPanel";
const HP_NON_MAIL = new Set(["calendar", "tasks", "chat", "addressBookTab", "preferencesTab", "contentTab", "calendarEvent", "calendarTask"]);
let historyExtension = null;
let historyWanted = false;
let historyListenerRegistered = false;

function syncHistoryVisibility(win) {
  const doc = win.document;
  const panel = doc.getElementById(HP_ID);
  if (!panel) {
    return;
  }
  const mode = doc.getElementById("tabmail")?.currentTabInfo?.mode?.name;
  const hide = HP_NON_MAIL.has(mode);
  panel.hidden = hide;
  const splitter = doc.getElementById(HP_SPLITTER_ID);
  if (splitter) {
    splitter.hidden = hide;
  }
}

function openHistoryPanel(win, query) {
  const doc = win.document;
  const tabmail = doc.getElementById("tabmail");
  const extension = historyExtension;
  if (!tabmail || !extension) {
    return false;
  }
  if (doc.getElementById(HP_ID)) {
    syncHistoryVisibility(win);
    return false;
  }
  const { ExtensionParent } = ChromeUtils.importESModule("resource://gre/modules/ExtensionParent.sys.mjs");

  const splitter = doc.createXULElement("splitter");
  splitter.id = HP_SPLITTER_ID;
  splitter.setAttribute("resizebefore", "closest");
  splitter.setAttribute("resizeafter", "closest");
  splitter.style.cssText =
    "appearance:none;width:5px;min-width:5px;border:none;background:transparent;cursor:ew-resize;" +
    "border-inline-start:1px solid color-mix(in srgb, currentColor 22%, transparent);";

  const panel = doc.createXULElement("vbox");
  panel.id = HP_ID;
  const stored = parseInt(Services.xulStore.getValue(MAIN_DOC, HP_ID, "width"), 10);
  const width = Math.min(900, Math.max(260, stored || 380));
  panel.style.width = `${width}px`;
  panel.style.minWidth = "260px";
  panel.style.maxWidth = "60vw";

  const browser = doc.createXULElement("browser");
  browser.id = "emlookHistoryBrowser";
  browser.setAttribute("type", "content");
  browser.setAttribute("flex", "1");
  browser.setAttribute("disableglobalhistory", "true");
  browser.setAttribute("messagemanagergroup", "webext-browsers");
  browser.setAttribute("webextension-view-type", "sidebar");
  browser.setAttribute("tooltip", "aHTMLTooltip");
  browser.setAttribute("context", "browserContext");
  browser.setAttribute("autocompletepopup", "PopupAutoComplete");
  browser.setAttribute("selectmenulist", "ContentSelectDropdown");
  browser.setAttribute("datetimepicker", "DateTimePickerPanel");
  browser.toggleAttribute("nodefaultsrc", true);
  browser.setAttribute("maychangeremoteness", "true");
  browser.setAttribute("initialBrowsingContextGroupId", extension.policy.browsingContextGroupId);
  if (extension.remote) {
    browser.toggleAttribute("remote", true);
    browser.setAttribute("remoteType", extension.remoteType);
  }

  const url = extension.baseURI.resolve("history.html") + (query ? `?${query}` : "");
  // Ładowanie musi iść po zakończeniu wstawiania elementu (jak w ExtensionPopups);
  // wywołane wprost ze zdarzenia XULFrameLoaderCreated potrafi rzucić wyjątek i panel zostaje pusty.
  let loaded = false;
  let tries = 0;
  const load = () => {
    if (loaded || !browser.isConnected) {
      return;
    }
    try {
      ExtensionParent.apiManager.emit("extension-browser-inserted", browser);
      browser.fixupAndLoadURIString(url, { triggeringPrincipal: extension.principal });
      loaded = true;
    } catch (e) {
      console.error("emlook historia: ładowanie panelu", e);
      if (++tries < 10) {
        win.setTimeout(load, 300);
      }
    }
  };
  if (extension.remote) {
    browser.addEventListener("XULFrameLoaderCreated", () => win.setTimeout(load, 0), { once: true });
  }

  panel.appendChild(browser);
  tabmail.after(splitter, panel);

  if (extension.remote) {
    win.setTimeout(load, 500);
  } else {
    browser.contentWindow;
    win.setTimeout(load, 0);
  }
  win.setTimeout(() => {
    if (browser.isConnected && (browser.currentURI?.spec || "about:blank") == "about:blank") {
      console.error("emlook historia: panel nadal pusty, ponawiam ładowanie");
      loaded = false;
      tries = 0;
      load();
    }
  }, 3000);

  splitter.addEventListener("command", () => {
    const w = Math.round(panel.getBoundingClientRect().width);
    if (w > 0) {
      Services.xulStore.setValue(MAIN_DOC, HP_ID, "width", String(w));
    }
  });

  if (!tabmail._emlookHistoryMonitor) {
    tabmail._emlookHistoryMonitor = {
      monitorName: "emlookHistoryPanel",
      onTabTitleChanged() {},
      onTabClosing() {},
      onTabPersist() {},
      onTabRestored() {},
      onTabOpened() {},
      onTabSwitched() {
        syncHistoryVisibility(win);
      },
    };
    try {
      tabmail.registerTabMonitor(tabmail._emlookHistoryMonitor);
    } catch (e) {
      console.error("emlook historia: monitor kart", e);
    }
  }
  syncHistoryVisibility(win);
  return true;
}

function closeHistoryPanel(win) {
  const doc = win.document;
  const tabmail = doc.getElementById("tabmail");
  if (tabmail?._emlookHistoryMonitor) {
    try {
      tabmail.unregisterTabMonitor(tabmail._emlookHistoryMonitor);
    } catch (e) {}
    delete tabmail._emlookHistoryMonitor;
  }
  doc.getElementById(HP_ID)?.remove();
  doc.getElementById(HP_SPLITTER_ID)?.remove();
}

function historyPanelOpen() {
  return mailWindows().some(w => w.document.getElementById(HP_ID));
}

function unregisterHistoryListener() {
  if (historyListenerRegistered) {
    ExtensionSupport.unregisterWindowListener(HP_LISTENER);
    historyListenerRegistered = false;
  }
}

function historyPanel(action, query) {
  if (action == "state") {
    return { open: historyPanelOpen(), created: false };
  }
  if (action == "hide") {
    historyWanted = false;
    unregisterHistoryListener();
    for (const win of mailWindows()) {
      closeHistoryPanel(win);
    }
    return { open: false, created: false };
  }
  historyWanted = true;
  let created = false;
  for (const win of mailWindows()) {
    if (win.document.readyState == "complete") {
      created = openHistoryPanel(win, query) || created;
    }
  }
  if (!historyListenerRegistered) {
    historyListenerRegistered = true;
    ExtensionSupport.registerWindowListener(HP_LISTENER, {
      chromeURLs: [MAIN_DOC],
      onLoadWindow(win) {
        if (historyWanted) {
          openHistoryPanel(win, "panel=1");
        }
      },
    });
  }
  return { open: historyPanelOpen(), created };
}

function openSelectedInWindow(a3) {
  const tree = a3.threadTree;
  const index = tree.selectedIndex;
  if (index < 0 || tree.selectedIndices?.length != 1 || a3.gDBView.getFlagsAt(index) & MSG_VIEW_FLAG_DUMMY) {
    return false;
  }
  const hdr = a3.gDBView.hdrForFirstSelectedMessage;
  const F = Ci.nsMsgFolderFlags;
  if (!hdr || hdr.folder?.isSpecialFolder(F.Drafts, true) || hdr.folder?.isSpecialFolder(F.Templates, true)) {
    return false;
  }
  try {
    const { MailUtils } = ChromeUtils.importESModule("resource:///modules/MailUtils.sys.mjs");
    MailUtils.openMessageInNewWindow(hdr, a3.gViewWrapper);
    return true;
  } catch (e) {
    console.error("emlook: otwieranie wiadomości w oknie", e);
    return false;
  }
}

function patchAbout3Pane(a3) {
  const tp = a3?.threadPane;
  if (!tp || tp._emlookPatched) {
    return !!tp;
  }
  const original = tp._onItemActivate;
  tp._onItemActivate = function (event) {
    if (clickOpens && event?.key == "Enter" && openSelectedInWindow(a3)) {
      return undefined;
    }
    if (previewOnly) {
      const folder = a3.gFolder || a3.gDBView?.hdrForFirstSelectedMessage?.folder;
      const F = Ci.nsMsgFolderFlags;
      const editable =
        folder?.isSpecialFolder(F.Drafts, true) || folder?.isSpecialFolder(F.Templates, true);
      if (!editable) {
        return undefined;
      }
    }
    return original.call(this, event);
  };
  a3.threadTree?.addEventListener("click", event => {
    if (!clickOpens || event.button != 0 || event.detail != 1) {
      return;
    }
    if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (!event.target.closest("tbody") || event.target.closest("button, input, menupopup")) {
      return;
    }
    if (!a3.paneLayout?.messagePaneSplitter?.isCollapsed) {
      return;
    }
    openSelectedInWindow(a3);
  });
  tp._emlookPatched = true;
  return true;
}

function patchTab(tab) {
  if (tab?.mode?.name != "mail3PaneTab") {
    return;
  }
  const browser = tab.chromeBrowser;
  const tryPatch = () => patchAbout3Pane(browser?.contentWindow);
  if (!tryPatch()) {
    browser?.addEventListener("load", () => setTimeout(tryPatch, 0), { capture: true, once: true });
  }
}

const tabMonitor = {
  monitorName: "emlookPreviewOnly",
  onTabTitleChanged() {},
  onTabClosing() {},
  onTabPersist() {},
  onTabRestored(tab) {
    patchTab(tab);
  },
  onTabOpened(tab) {
    patchTab(tab);
  },
  onTabSwitched(tab) {
    patchTab(tab);
  },
};

function hookWindow(win) {
  const tabmail = win.document.getElementById("tabmail");
  if (!tabmail) {
    return;
  }
  if (!tabmail._emlookMonitor) {
    try {
      tabmail.registerTabMonitor(tabMonitor);
      tabmail._emlookMonitor = true;
    } catch (e) {}
  }
  for (const tab of tabmail.tabInfo || []) {
    patchTab(tab);
  }
}

function ensureWindowHook() {
  if (windowHookRegistered) {
    return;
  }
  ExtensionSupport.registerWindowListener("emlookPreviewOnly", {
    chromeURLs: [MAIN_DOC],
    onLoadWindow(win) {
      hookWindow(win);
      win.setTimeout(() => hookWindow(win), 1500);
    },
  });
  windowHookRegistered = true;
}

function setPreviewOnly(enabled) {
  previewOnly = !!enabled;
  if (previewOnly) {
    ensureWindowHook();
  }
  for (const win of mailWindows()) {
    hookWindow(win);
  }
  return previewOnly ? "podwójne kliknięcie i Enter nie otwierają karty" : "wyłączone";
}

function mailWindows() {
  return [...Services.wm.getEnumerator("mail:3pane")];
}

function about3Panes(win) {
  const out = [];
  const tabmail = win.document.getElementById("tabmail");
  for (const tab of tabmail?.tabInfo ?? []) {
    const w = tab.chromeBrowser?.contentWindow;
    if (tab.mode?.name == "mail3PaneTab" && w?.folderPane) {
      out.push(w);
    }
  }
  return out;
}

function step(report, key, fn) {
  try {
    const note = fn();
    report.push({ key, ok: true, note: note || "" });
  } catch (e) {
    console.error(`emlook ${key}`, e);
    report.push({ key, ok: false, note: String(e?.message || e) });
  }
}

function setViewFlags(info, grouping) {
  let flags = info.viewFlags & ~(VIEW_THREADED | VIEW_GROUP_BY_SORT);
  flags |= grouping == "date" ? VIEW_GROUP_BY_SORT : VIEW_THREADED;
  info.viewFlags = flags;
  info.sortType = SORT_BY_DATE;
  info.sortOrder = SORT_DESC;
}

function applyGroupingToAllFolders(grouping) {
  const openUris = new Set();
  for (const win of mailWindows()) {
    for (const a3 of about3Panes(win)) {
      if (a3.gFolder) {
        openUris.add(a3.gFolder.URI);
      }
    }
  }
  let count = 0;
  for (const folder of MailServices.accounts.allFolders) {
    if (folder.isServer) {
      continue;
    }
    try {
      const db = folder.msgDatabase;
      if (!db) {
        continue;
      }
      setViewFlags(db.dBFolderInfo, grouping);
      db.commit(Ci.nsMsgDBCommitType.kLargeCommit);
      if (!openUris.has(folder.URI)) {
        folder.msgDatabase = null;
      }
      count++;
    } catch (e) {
      // Folder without a local database (e.g. never opened IMAP folder).
    }
  }
  return count;
}

function hex(c) {
  const m = /^#?([0-9a-f]{6})$/i.exec(c || "");
  return m ? "#" + m[1].toLowerCase() : null;
}

function luminance(c) {
  const n = parseInt(c.slice(1), 16);
  const ch = [n >> 16, (n >> 8) & 255, n & 255].map(v => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

function textOn(bg) {
  const l = luminance(bg);
  const onWhite = 1.05 / (l + 0.05);
  const onBlack = (l + 0.05) / 0.05;
  return onWhite >= onBlack ? "#ffffff" : "#1b1b1b";
}

function buildCss(accent) {
  const fg = textOn(accent);
  return `
@-moz-document url("${MAIN_DOC}") {
  #unifiedToolbarContent li[item-id="write-message"] button {
    background-color: ${accent} !important;
    color: ${fg} !important;
    border-color: ${accent} !important;
    border-radius: 4px !important;
    font-weight: 600 !important;
    fill: ${fg} !important;
  }
  #unifiedToolbarContent li[item-id="write-message"] button:hover {
    filter: brightness(0.92);
  }
  #unifiedToolbarContent li[item-id="write-message"] button:focus-visible {
    outline: 2px solid ${accent} !important;
    outline-offset: 2px !important;
  }
}
@-moz-document url("chrome://messenger/content/messengercompose/messengercompose.xhtml") {
  #button-send {
    background-color: ${accent} !important;
    color: ${fg} !important;
    fill: ${fg} !important;
    border-radius: 4px !important;
    font-weight: 600 !important;
    padding-inline: 12px !important;
  }
  #button-send:hover { filter: brightness(0.92); }
  #button-send:focus-visible { outline: 2px solid ${accent} !important; outline-offset: 2px !important; }
  .address-container, #msgSubject {
    border-radius: 6px !important;
  }
}
`;
}

const LIST_CSS = `
@-moz-document url("about:3pane") {
  #threadTree {
    --tree-card-border: transparent !important;
    --tree-card-background-selected: light-dark(#dbe8fb, #2f3d55) !important;
    --tree-card-background-selected-current: light-dark(#cde0fa, #35486d) !important;
    --tree-card-background-selected-unfocused: light-dark(#e6edf8, #2c3443) !important;
    --tree-card-background-selected-current-unfocused: light-dark(#dde7f6, #313b4d) !important;
    --tree-card-border-selected: light-dark(#a9c6f2, #4a6290) !important;
    --tree-card-border-selected-unfocused: light-dark(#c8d8ef, #3d4a60) !important;
  }
  #threadTree tr.selected .card-container,
  #threadTree tr.selected .card-container :is(.sender, .subject, .date, .thread-replies) {
    color: light-dark(#1b1b1b, #f0f0f0) !important;
  }
  #threadTree .card-container .sender { font-weight: 600 !important; }
  #threadTree .card-container .date { margin-inline-start: auto; opacity: 0.85; }
  #threadTree tr[data-properties~="dummy"] .card-container {
    font-weight: 600 !important;
    opacity: 0.85;
    border: none !important;
    background: transparent !important;
  }
}
`;

const COMPOSE_CSS = `
@-moz-document url("chrome://messenger/content/messengercompose/messengercompose.xhtml") {
  .address-container, #msgSubject, #identityLabel-box {
    border-radius: 6px !important;
  }
  #msgSubject { padding-block: 5px !important; }
  #addr_ccShowAddressRowButton, #addr_bccShowAddressRowButton, #extraAddressRowsMenuButton {
    background: none !important;
    border: none !important;
    box-shadow: none !important;
    color: light-dark(#0b5bd3, #8ab4ff) !important;
    font-weight: 500 !important;
  }
  #addr_ccShowAddressRowButton:hover, #addr_bccShowAddressRowButton:hover { text-decoration: underline !important; }
  #FormatToolbar, #FormatToolbox {
    background: light-dark(#f7f7f7, #262626) !important;
    border-block: 1px solid light-dark(#e3e3e3, #3c3c3c) !important;
    box-shadow: none !important;
  }
}
`;

const CAL_CSS = `
@-moz-document url("${MAIN_DOC}") {
  :root {
    --viewTodayLabelBackground: #0b74de !important;
    --viewTodayLabelColor: #ffffff !important;
    --viewTodayBackground: transparent !important;
    --viewTodayDayLabelBackground: transparent !important;
  }
  calendar-event-box.calendar-color-box,
  calendar-editable-item.calendar-color-box,
  calendar-month-day-box-item.calendar-color-box {
    border-radius: 3px !important;
    border: none !important;
    box-shadow: none !important;
  }
  calendar-event-box .event-name-label, calendar-event-box .calendar-item-container {
    font-weight: 600;
  }
  .calendar-month-day-box-date-label[relation="today"] { border-radius: 50% !important; }
}
`;

const MONO_CSS = `
@-moz-document url("about:3pane") {
  :root {
    --folder-color-inbox: var(--color-text-secondary) !important;
    --folder-color-draft: var(--color-text-secondary) !important;
    --folder-color-sent: var(--color-text-secondary) !important;
    --folder-color-archive: var(--color-text-secondary) !important;
    --folder-color-spam: var(--color-text-secondary) !important;
    --folder-color-trash: var(--color-text-secondary) !important;
    --folder-color-template: var(--color-text-secondary) !important;
    --folder-color-newsletter: var(--color-text-secondary) !important;
    --folder-color-rss: var(--color-text-secondary) !important;
    --folder-color-outbox: var(--color-text-secondary) !important;
    --folder-color-folder: var(--color-text-secondary) !important;
    --folder-color-folder-filter: var(--color-text-secondary) !important;
    --folder-color-folder-rss: var(--color-text-secondary) !important;
  }
  #folderTree .icon { opacity: 0.85; }
  #folderTree li.selected > .container .icon { opacity: 1; }
}
@-moz-document url("${MAIN_DOC}") {
  #unifiedToolbarContent .unified-toolbar-button,
  #spacesToolbar .spaces-toolbar-button { opacity: 0.9; }
}
`;

const EM_VIEW_CSS = `
@-moz-document url("about:message") {
  :root {
    --em-card: light-dark(#f3f3f3, #2b2b2b);
    --em-line: light-dark(#dcdcdc, #474747);
    --em-link: light-dark(#0b5bd3, #8ab4ff);
  }
  #msgHeaderView {
    background-color: var(--em-card) !important;
    border: 1px solid var(--em-line) !important;
    border-radius: 6px !important;
    margin: 10px 12px 8px !important;
    padding: 6px 8px !important;
  }
  #messageHeader { background: transparent !important; }
  #expandedfromBox, #expandedfromBox * {
    color: var(--em-link) !important;
    font-weight: 600 !important;
    font-size: 1.05rem !important;
  }
  #expandedsubjectBox, #expandedsubjectBox * {
    font-size: 1.3rem !important;
    font-weight: 600 !important;
  }
  #dateLabel { opacity: 0.8; }
  #mail-notification-top notification-message {
    --message-bar-background-color: var(--em-card) !important;
    --message-bar-text-color: inherit !important;
    border: 1px solid var(--em-line) !important;
    border-radius: 6px !important;
    margin: 0 12px 8px !important;
    box-shadow: none !important;
  }
  #messagepane {
    margin: 0 12px 12px !important;
    border: 1px solid var(--em-line) !important;
    border-radius: 6px !important;
  }
}
`;

const ATTACH_PREFS = {
  "mailnews.attachments.display.top": true,
  "mailnews.attachments.display.start_expanded": true,
};

function setAttachmentsView(enabled) {
  for (const [k, v] of Object.entries(ATTACH_PREFS)) {
    if (enabled) {
      Services.prefs.setBoolPref(k, v);
    } else {
      Services.prefs.clearUserPref(k);
    }
  }
  return enabled ? "nad treścią, rozwinięte, jako kafelki" : "zwykłe Betterbirda";
}

const ATTACH_CSS = `
@-moz-document url("about:message") {
  #attachmentView {
    --att-card: light-dark(#f3f3f3, #2b2b2b);
    --att-tile: light-dark(#ffffff, #1f1f1f);
    --att-line: light-dark(#dcdcdc, #474747);
    --att-link: light-dark(#0b5bd3, #8ab4ff);
    --att-muted: light-dark(#555555, #b5b5b5);
    --att-sel: light-dark(#dbe8fb, #2f3d55);
    --att-sel-text: light-dark(#1b1b1b, #f0f0f0);
    background: var(--att-card) !important;
    color: inherit !important;
    border: 1px solid var(--att-line) !important;
    border-radius: 6px !important;
    margin: 0 12px 8px !important;
    min-block-size: 0 !important;
  }
  #attachmentView.list-expanded { max-block-size: min(var(--preferred-height, 220px), 40%) !important; }
  #attachment-splitter { border-color: transparent !important; }
  #attachmentBar {
    background: transparent !important;
    color: inherit !important;
    padding: 4px 6px !important;
    border: none !important;
  }
  #attachmentCount { font-weight: 600 !important; }
  #attachmentView.list-expanded :is(#attachmentNameSep, #attachmentName, #attachmentSize) { display: none !important; }
  #attachmentSize { opacity: 1 !important; color: var(--att-muted) !important; }
  #attachmentList {
    background: transparent !important;
    color: inherit !important;
    border: none !important;
    padding: 2px 8px 8px !important;
    gap: 6px !important;
    overflow-y: auto !important;
  }
  #attachmentList .attachmentItem {
    display: grid !important;
    grid-template-columns: 24px minmax(0, max-content) 1fr;
    grid-template-areas: "icon name ext" "icon size size";
    align-items: center !important;
    column-gap: 0 !important;
    row-gap: 1px !important;
    inline-size: 230px !important;
    min-inline-size: 0 !important;
    max-inline-size: 100% !important;
    box-sizing: border-box !important;
    padding: 6px 10px 6px 8px !important;
    background: var(--att-tile) !important;
    color: inherit !important;
    border: 1px solid var(--att-line) !important;
    border-radius: 6px !important;
  }
  #attachmentList .attachmentItem:hover { border-color: var(--att-link) !important; }
  #attachmentList .attachmentItem[selected="true"],
  #attachmentList:focus .attachmentItem[selected="true"] {
    background: var(--att-sel) !important;
    color: var(--att-sel-text) !important;
    border-color: var(--att-link) !important;
  }
  #attachmentList:focus-visible .attachmentItem[current="true"] {
    outline: 2px solid var(--att-link) !important;
    outline-offset: 1px !important;
  }
  #attachmentList .attachmentItem > .attachmentcell-icon {
    grid-area: icon;
    inline-size: 20px !important;
    block-size: 20px !important;
    margin: 0 !important;
  }
  #attachmentList .attachmentItem > .attachmentcell-name {
    grid-area: name;
    margin: 0 0 0 6px !important;
    font-weight: 600;
  }
  #attachmentList .attachmentItem > .attachmentcell-extension {
    grid-area: ext;
    margin: 0 !important;
    font-weight: 600;
    white-space: nowrap;
  }
  #attachmentList .attachmentItem > .attachmentcell-size {
    grid-area: size;
    margin: 0 0 0 6px !important;
    opacity: 1 !important;
    color: var(--att-muted) !important;
    font-size: 0.9em;
  }
  #attachmentList .attachmentItem[selected="true"] > .attachmentcell-size { color: inherit !important; }
}
`;

function applyStyle(opts) {
  const sss = Cc["@mozilla.org/content/style-sheet-service;1"].getService(Ci.nsIStyleSheetService);
  if (registeredSheet && sss.sheetRegistered(registeredSheet, sss.USER_SHEET)) {
    sss.unregisterSheet(registeredSheet, sss.USER_SHEET);
  }
  registeredSheet = null;
  const accent = hex(opts?.accent);
  let css = "";
  const notes = [];
  if (opts?.style && accent) {
    css += buildCss(accent);
    notes.push(`kolor ${accent}`);
  }
  if (opts?.emView) {
    css += EM_VIEW_CSS;
    notes.push("widok wiadomości jak w eM Client");
  }
  if (opts?.emAttachments) {
    css += ATTACH_CSS;
    notes.push("załączniki jako kafelki");
  }
  if (opts?.emList) {
    css += LIST_CSS;
    notes.push("lista jak w eM Client");
  }
  if (opts?.emCompose) {
    css += COMPOSE_CSS;
    notes.push("okno pisania");
  }
  if (opts?.emCalendar) {
    css += CAL_CSS;
    notes.push("kalendarz");
  }
  if (opts?.fluentIcons && typeof opts.iconsCss == "string" && opts.iconsCss.startsWith("@-moz-document")) {
    css += opts.iconsCss;
    notes.push("ikony Fluent");
  }
  if (opts?.monoIcons) {
    css += MONO_CSS;
    notes.push("ikony jednokolorowe");
  }
  if (!css) {
    return "wyłączony";
  }
  registeredSheet = Services.io.newURI("data:text/css;charset=utf-8," + encodeURIComponent(css));
  sss.loadAndRegisterSheet(registeredSheet, sss.USER_SHEET);
  return notes.join(", ");
}

function openUnifiedInbox() {
  const { SmartMailboxUtils } = ChromeUtils.importESModule("resource:///modules/SmartMailboxUtils.sys.mjs");
  const inbox = SmartMailboxUtils.getSmartMailbox().getSmartFolder("Inbox");
  if (!inbox) {
    throw new Error("brak wspólnej skrzynki");
  }
  let n = 0;
  for (const win of mailWindows()) {
    const a3 = win.document.getElementById("tabmail")?.currentAbout3Pane;
    if (a3?.displayFolder) {
      a3.displayFolder(inbox.URI);
      n++;
    }
  }
  return n ? "otwarta wspólna Odebrane" : "ustawione, otworzy się przy starcie";
}

async function setSystemTheme() {
  const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
  const theme = await AddonManager.getAddonByID("default-theme@mozilla.org");
  if (!theme) {
    throw new Error("brak motywu systemowego");
  }
  await theme.enable();
}

const LIGHT_BOOLS = {
  "mail.chat.enabled": false,
  "mailnews.start_page.enabled": false,
  "general.smoothScroll": false,
  "browser.preferences.animateFadeIn": false,
  "mail.shell.checkDefaultClient": false,
  "extensions.getAddons.cache.enabled": false,
  "datareporting.healthreport.uploadEnabled": false,
  "datareporting.policy.dataSubmissionEnabled": false,
  "toolkit.telemetry.enabled": false,
  "toolkit.telemetry.unified": false,
  "mail.biff.animate_dock_icon": false,
};
const WEEKDAY_PREFS = ["d0sundaysoff", "d1mondaysoff", "d2tuesdaysoff", "d3wednesdaysoff", "d4thursdaysoff", "d5fridaysoff", "d6saturdaysoff"];
const TOUCHED_PREFS = [
  "mail.pane_config.dynamic",
  "mailnews.attachments.display.top",
  "mailnews.attachments.display.start_expanded",
  "mail.threadpane.listview",
  "mail.threadpane.cardsview.rowcount",
  "mail.threadpane.use_correspondents",
  "mailnews.default_view_flags",
  "mailnews.default_sort_type",
  "mailnews.default_sort_order",
  "mail.thread.conversation.enabled",
  "mail.uidensity",
  "mail.openMessageBehavior",
  "mail.tabs.loadInBackground",
  "calendar.week.start",
  ...WEEKDAY_PREFS.map(d => `calendar.week.${d}`),
  "calendar.view.daystarthour",
  "calendar.view.dayendhour",
  "calendar.view.visiblehours",
  "mail.identity.default.reply_on_top",
  "mail.biff.play_sound",
  "mail.biff.show_alert",
  "mail.biff.use_system_alert",
  "toolbar.unifiedtoolbar.buttonstyle",
  "ui.prefersReducedMotion",
  ...Object.keys(LIGHT_BOOLS),
];
const DEFAULT_HEADER = {
  showAvatar: true,
  showBigAvatar: false,
  showFullAddress: true,
  hideLabels: true,
  subjectLarge: true,
  buttonStyle: "default",
};
const EM_HEADER = {
  showAvatar: true,
  showBigAvatar: true,
  showFullAddress: false,
  hideLabels: true,
  subjectLarge: true,
  buttonStyle: "only-icons",
};
const FOLDER_HEADER_BUTTONS = ["folderPaneWriteMessage", "folderPaneGetMessages"];

function setHeaderLayout(wins, layout) {
  Services.xulStore.setValue(MAIN_DOC, "messageHeader", "layout", JSON.stringify(layout));
  for (const win of wins) {
    for (const a3 of about3Panes(win)) {
      const mh = a3.messageBrowser?.contentWindow?.gMessageHeader;
      if (mh) {
        mh.customizeData = { ...layout };
        mh.updateLayout();
      }
    }
  }
}

function setFolderHeaderButtons(wins, hidden) {
  for (const id of FOLDER_HEADER_BUTTONS) {
    Services.xulStore.setValue(MAIN_DOC, id, "hidden", String(hidden));
  }
  Services.xulStore.setValue(MAIN_DOC, "folderPaneHeaderBar", "hidden", String(hidden));
  for (const win of wins) {
    for (const a3 of about3Panes(win)) {
      for (const id of FOLDER_HEADER_BUTTONS) {
        const b = a3.document.getElementById(id);
        if (b) {
          b.hidden = hidden;
        }
      }
      if (a3.folderPane?.toggleHeader) {
        a3.folderPane.toggleHeader(hidden);
      } else {
        const bar = a3.document.getElementById("folderPaneHeaderBar");
        if (bar) {
          bar.hidden = hidden;
        }
      }
    }
  }
}

function setFolderModes(wins, modes, compact) {
  for (const win of wins) {
    for (const a3 of about3Panes(win)) {
      a3.folderPane.activeModes = modes;
      a3.folderPane.isCompact = compact;
    }
  }
  Services.xulStore.setValue(MAIN_DOC, "folderTree", "mode", modes.join(","));
  Services.xulStore.setValue(MAIN_DOC, "folderTree", "compact", String(compact));
}

function setMenubarHidden(wins, hidden) {
  if (IS_MAC) {
    return "pominięte: na macOS menu jest systemowe";
  }
  for (const win of wins) {
    const bar = win.document.getElementById("toolbar-menubar");
    if (bar) {
      bar.toggleAttribute("autohide", hidden);
      win.document.getElementById("menuBarToggleVisible")?.toggleAttribute("checked", !hidden);
      Services.xulStore.persist(bar, "autohide");
    }
  }
  return hidden ? "ukryty (Alt go pokazuje)" : "widoczny";
}

function setStatusbarHidden(wins, hidden) {
  for (const win of wins) {
    const sb = win.document.getElementById("status-bar");
    if (sb) {
      sb.hidden = hidden;
      try {
        Services.xulStore.persist(sb, "hidden");
      } catch (e) {}
      win.document.getElementById("menu_showTaskbar")?.toggleAttribute("checked", !hidden);
    }
  }
  return hidden ? "ukryty" : "widoczny";
}

function setSpacesHidden(wins, hidden) {
  for (const win of wins) {
    win.gSpacesToolbar?.toggleToolbar(hidden);
  }
  Services.xulStore.setValue(MAIN_DOC, "spacesToolbar", "hidden", String(hidden));
  return hidden ? "zwinięty" : "widoczny";
}

function setTodayPane(wins, mode) {
  for (const win of wins) {
    const tp = win.TodayPane;
    if (!tp) {
      continue;
    }
    const want = mode != "hidden";
    if (tp.isVisible != want) {
      tp.toggleVisibility();
    }
    const header = win.document.getElementById("today-pane-header");
    if (want && header && tp.paneViews) {
      header.setAttribute("index", mode == "events" ? "2" : "0");
      tp.cyclePaneView(0);
      try {
        Services.xulStore.persist(header, "index");
      } catch (e) {}
    }
  }
  return { hidden: "zwinięte (F11 je pokazuje)", events: "same wydarzenia", both: "wydarzenia i zadania" }[mode];
}

function setCalendar(wins, s) {
  const start = Math.min(23, Math.max(0, Number(s.dayStart) || 8));
  const end = Math.min(24, Math.max(start + 1, Number(s.dayEnd) || 16));
  Services.prefs.setIntPref("calendar.week.start", s.weekStartMonday ? 1 : 0);
  WEEKDAY_PREFS.forEach((d, i) => {
    Services.prefs.setBoolPref(`calendar.week.${d}`, !(s.workdays || [1, 2, 3, 4, 5]).includes(i));
  });
  Services.prefs.setIntPref("calendar.view.daystarthour", start);
  Services.prefs.setIntPref("calendar.view.dayendhour", end);
  Services.prefs.setIntPref("calendar.view.visiblehours", end - start);
  for (const win of wins) {
    const doc = win.document;
    if (s.calendarView) {
      win.gLastShownCalendarView?.set(s.calendarView);
    }
    const cmd = doc.getElementById("calendar_toggle_workdays_only_command");
    if (cmd && cmd.hasAttribute("checked") != !!s.workdaysOnly) {
      cmd.toggleAttribute("checked", !!s.workdaysOnly);
      Services.xulStore.persist(cmd, "checked");
      for (const view of doc.getElementById("view-box")?.children ?? []) {
        view.workdaysOnly = !!s.workdaysOnly;
      }
    }
    if (win.gCurrentMode == "calendar" && s.calendarView) {
      win.switchCalendarView(s.calendarView);
      win.currentView?.()?.goToDay();
    }
  }
  return `${start}:00–${end}:00`;
}

function setToolbars(s) {
  const { getState, storeState } = ChromeUtils.importESModule("resource:///modules/CustomizationState.mjs");
  const state = getState();
  if (Array.isArray(s.toolbarItems) && s.toolbarItems.length) {
    state.mail = s.toolbarItems;
  }
  state.calendar = ["new-event", "synchronize", "spacer", "edit-event", "delete-event", "spacer", "search-bar"];
  state.addressbook = ["create-contact", "create-list", "spacer", "search-bar"];
  storeState(state);
  Services.prefs.setIntPref("toolbar.unifiedtoolbar.buttonstyle", Number(s.toolbarStyle) || 0);
  return (s.toolbarItems || []).filter(i => i != "spacer").length + " przycisków";
}

async function apply(s) {
  const report = [];
  const wins = mailWindows();

  step(report, "Układ okna", () => {
    Services.prefs.setIntPref("mail.pane_config.dynamic", Number(s.layout ?? 2));
    return ["klasyczny", "szeroki", "pionowy (3 kolumny)"][Number(s.layout ?? 2)];
  });

  step(report, "Lista wiadomości", () => {
    Services.prefs.setIntPref("mail.threadpane.listview", s.listView == "table" ? 1 : 0);
    Services.prefs.setIntPref("mail.threadpane.cardsview.rowcount", s.cardRows == 2 ? 2 : 3);
    Services.prefs.setBoolPref("mail.threadpane.use_correspondents", true);
    return s.listView == "table" ? "tabela" : `karty, ${s.cardRows == 2 ? 2 : 3} wiersze`;
  });

  step(report, "Grupowanie", () => {
    const g = s.grouping || "threads";
    const flags = g == "date" ? VIEW_GROUP_BY_SORT : g == "threads" ? VIEW_THREADED : 0;
    Services.prefs.setIntPref("mailnews.default_view_flags", flags);
    Services.prefs.setIntPref("mailnews.default_sort_type", SORT_BY_DATE);
    Services.prefs.setIntPref("mailnews.default_sort_order", SORT_DESC);
    const n = s.allFolders ? applyGroupingToAllFolders(g) : 0;
    for (const win of wins) {
      for (const a3 of about3Panes(win)) {
        const vw = a3.gViewWrapper;
        if (!vw) {
          continue;
        }
        if (g == "date") {
          vw.showGroupedBySort = true;
        } else if (g == "threads") {
          vw.showThreaded = true;
        } else {
          vw.showUnthreaded = true;
        }
      }
    }
    const label = { threads: "wątki", date: "według daty", none: "bez grupowania" }[g];
    return s.allFolders ? `${label}, ${n} folderów` : label;
  });

  step(report, "Widok rozmowy z boku", () => {
    Services.prefs.setBoolPref("mail.thread.conversation.enabled", !!s.conversationView);
    return s.conversationView ? "włączony" : "wyłączony";
  });

  step(report, "Gęstość", () => {
    const d = Math.min(2, Math.max(0, Number(s.density ?? 1)));
    Services.prefs.setIntPref("mail.uidensity", d);
    return ["kompaktowa", "domyślna", "luźna"][d];
  });

  step(report, "Wyniki wyszukiwania", () => setTabsToWindows(s.resultsInWindow !== false));
  step(report, "Kliknięcie na liście", () => setClickOpens(s.clickOpens !== false));

  step(report, "Filtr niechcianej poczty", () => setJunkFilterOff(s.junkOff !== false));
  step(report, "Wysyłanie", () => setQuietSend(s.quietSend !== false));
  step(report, "Podwójne kliknięcie na wiadomości", () => {
    const dc = s.doubleClick || "none";
    setPreviewOnly(dc == "none");
    Services.prefs.setIntPref("mail.openMessageBehavior", dc == "window" ? 0 : 2);
    Services.prefs.setBoolPref("mail.tabs.loadInBackground", false);
    return { none: "nic, tylko panel z boku", tab: "otwiera kartę", window: "otwiera okno" }[dc];
  });

  step(report, "Załączniki", () => setAttachmentsView(!!s.emAttachments));

  step(report, "Nagłówek wiadomości", () => {
    setHeaderLayout(wins, s.emHeader ? EM_HEADER : DEFAULT_HEADER);
    return s.emHeader ? "jak w eM Client" : "zwykły Betterbirda";
  });

  step(report, "Foldery", () => {
    const modes = { all: ["all"], smart: ["smart"], both: ["smart", "all"] }[s.folderMode || "all"];
    setFolderModes(wins, modes, !!s.compactFolders);
    return { all: "tylko konta", smart: "tylko zjednoczone", both: "zjednoczone i konta" }[s.folderMode || "all"];
  });

  step(report, "Przyciski nad folderami", () => {
    setFolderHeaderButtons(wins, !!s.cleanFolderHeader);
    return s.cleanFolderHeader ? "belka nad folderami ukryta (tryby folderów: Widok → Foldery)" : "widoczne";
  });

  step(report, "Pasek przestrzeni", () => setSpacesHidden(wins, !!s.spacesHidden));
  step(report, "Okienko dnia", () => setTodayPane(wins, s.todayPane || "hidden"));
  step(report, "Pasek menu", () => setMenubarHidden(wins, !!s.hideMenubar));
  step(report, "Pasek stanu", () => setStatusbarHidden(wins, !!s.hideStatusbar));
  step(report, "Paski narzędzi", () => setToolbars(s));
  step(report, "Kalendarz", () => setCalendar(wins, s));

  if (s.systemTheme) {
    try {
      await setSystemTheme();
      report.push({ key: "Motyw systemowy", ok: true, note: "" });
    } catch (e) {
      report.push({ key: "Motyw systemowy", ok: false, note: String(e?.message || e) });
    }
  }

  step(report, "Odpowiedź", () => {
    const v = s.replyOnTop ? 1 : 0;
    Services.prefs.setIntPref("mail.identity.default.reply_on_top", v);
    let n = 0;
    for (const id of MailServices.accounts.allIdentities) {
      id.replyOnTop = v;
      n++;
    }
    return `${s.replyOnTop ? "nad cytatem" : "pod cytatem"}, ${n} tożsamości`;
  });

  step(report, "Powiadomienia", () => {
    Services.prefs.setBoolPref("mail.biff.play_sound", !!s.notifySound);
    Services.prefs.setBoolPref("mail.biff.show_alert", !!s.notifyAlert);
    Services.prefs.setBoolPref("mail.biff.use_system_alert", true);
    return `${s.notifyAlert ? "systemowe" : "bez okienek"}, ${s.notifySound ? "z dźwiękiem" : "bez dźwięku"}`;
  });

  step(report, "Tryb lekki", () => {
    for (const [k, v] of Object.entries(LIGHT_BOOLS)) {
      if (s.light) {
        Services.prefs.setBoolPref(k, v);
      } else {
        Services.prefs.clearUserPref(k);
      }
    }
    if (s.light) {
      Services.prefs.setIntPref("ui.prefersReducedMotion", 1);
    } else {
      Services.prefs.clearUserPref("ui.prefersReducedMotion");
    }
    return s.light ? "włączony" : "wyłączony";
  });

  step(report, "Styl", () => applyStyle(s));

  Services.prefs.savePrefFile(null);
  return report;
}

async function resetAll() {
  const report = [];
  const wins = mailWindows();
  step(report, "Ustawienia programu", () => {
    for (const p of TOUCHED_PREFS) {
      Services.prefs.clearUserPref(p);
    }
    return `${TOUCHED_PREFS.length} ustawień`;
  });
  step(report, "Styl dodatku", () => applyStyle({}));
  step(report, "Panel z boku", () => setPreviewOnly(false));
  step(report, "Wysyłanie", () => setQuietSend(false));
  step(report, "Nagłówek wiadomości", () => {
    Services.xulStore.removeValue(MAIN_DOC, "messageHeader", "layout");
    setHeaderLayout(wins, DEFAULT_HEADER);
    Services.xulStore.removeValue(MAIN_DOC, "messageHeader", "layout");
  });
  step(report, "Foldery", () => setFolderModes(wins, ["all"], false));
  step(report, "Przyciski nad folderami", () => setFolderHeaderButtons(wins, false));
  step(report, "Pasek przestrzeni", () => setSpacesHidden(wins, false));
  step(report, "Pasek menu", () => setMenubarHidden(wins, false));
  step(report, "Pasek stanu", () => setStatusbarHidden(wins, false));
  step(report, "Paski narzędzi", () => {
    const { storeState } = ChromeUtils.importESModule("resource:///modules/CustomizationState.mjs");
    storeState({});
  });
  Services.prefs.savePrefFile(null);
  return report;
}


// Wyniki wyszukiwania i rozmowy (karty z widokiem syntetycznym) otwierane w osobnym oknie zamiast w karcie.
let tabsToWindows = false;
let tabsToWindowsHook = false;

function patchOpenTab(win) {
  const doc = win.document;
  const tabmail = doc.getElementById("tabmail");
  if (!tabmail) {
    return;
  }
  let extra = win.arguments?.[1];
  if (extra?.wrappedJSObject) {
    extra = extra.wrappedJSObject;
  }
  if (extra?.emlookResults) {
    doc.getElementById("tabs-toolbar")?.style.setProperty("display", "none", "important");
  }
  if (tabmail._emlookOpenTab) {
    return;
  }
  const original = tabmail.openTab;
  tabmail._emlookOpenTab = original;
  tabmail.openTab = function (type, args) {
    if (tabsToWindows && type == "mail3PaneTab" && args?.syntheticView && !args.emlookInWindow) {
      try {
        win.openDialog(MAIN_DOC, "_blank", "chrome,dialog=no,all,status,toolbar", null, {
          action: "open",
          emlookResults: true,
          tabs: [{ tabType: type, tabParams: { ...args, emlookInWindow: true, background: false } }],
        });
        return null;
      } catch (e) {
        console.error("emlook: otwieranie wyników w oknie", e);
      }
    }
    return original.apply(this, arguments);
  };
}

function unpatchOpenTab(win) {
  const tabmail = win.document.getElementById("tabmail");
  if (tabmail?._emlookOpenTab) {
    delete tabmail.openTab;
    delete tabmail._emlookOpenTab;
  }
}

function setTabsToWindows(enabled) {
  tabsToWindows = !!enabled;
  if (tabsToWindows && !tabsToWindowsHook) {
    ExtensionSupport.registerWindowListener("emlookTabsToWindows", {
      chromeURLs: [MAIN_DOC],
      onLoadWindow(win) {
        patchOpenTab(win);
      },
    });
    tabsToWindowsHook = true;
  }
  if (tabsToWindows) {
    for (const win of mailWindows()) {
      patchOpenTab(win);
    }
  }
  return tabsToWindows ? "wyniki wyszukiwania i rozmowy otwierają się w osobnym oknie" : "otwierają się w karcie";
}

// Adaptacyjny filtr niechcianej poczty: poziom 0 wyłącza ocenianie nowych wiadomości na każdym koncie.
function setJunkFilterOff(off) {
  let count = 0;
  for (const server of MailServices.accounts.allServers) {
    try {
      server.setIntValue("spamLevel", off ? 0 : 100);
      server.spamSettings.initialize(server);
      count++;
    } catch (e) {
      console.error("emlook: filtr niechcianych", server.prettyName, e);
    }
  }
  return `${off ? "wyłączony" : "włączony"} na ${count} kontach`;
}

// Wysyłanie bez okna postępu: zamiast niego krótki dymek „Wysłano” albo „Wystąpił błąd”.
const SEND_PROGRESS_PREF = "mailnews.show_send_progress";
const SEND_TOAST_ID = "emlookSendToast";

function setQuietSend(enabled) {
  if (enabled) {
    Services.prefs.setBoolPref(SEND_PROGRESS_PREF, false);
  } else {
    Services.prefs.clearUserPref(SEND_PROGRESS_PREF);
  }
  return enabled ? "bez okna postępu, sam komunikat o wyniku" : "standardowe okno postępu";
}

function sendToast(ok) {
  const win = Services.wm.getMostRecentWindow("mail:3pane");
  if (!win) {
    return false;
  }
  const doc = win.document;
  doc.getElementById(SEND_TOAST_ID)?.remove();
  const toast = doc.createElementNS("http://www.w3.org/1999/xhtml", "div");
  toast.id = SEND_TOAST_ID;
  toast.setAttribute("role", ok ? "status" : "alert");
  toast.textContent = ok ? "Wysłano" : "Wystąpił błąd";
  toast.style.cssText = `position: fixed; bottom: 32px; left: 50%; transform: translateX(-50%); z-index: 2147483647;
    padding: 10px 24px; border-radius: 8px; font-size: 1.1rem; font-weight: 600; color: #fff;
    background: ${ok ? "#1a7f37" : "#cf222e"}; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.3); pointer-events: none;`;
  (doc.body || doc.documentElement).append(toast);
  win.setTimeout(() => toast.remove(), ok ? 2500 : 6000);
  return true;
}

function setClickOpens(enabled) {
  clickOpens = !!enabled;
  if (clickOpens) {
    ensureWindowHook();
    for (const win of mailWindows()) {
      hookWindow(win);
    }
  }
  return clickOpens ? "kliknięcie otwiera wiadomość w oknie, gdy podgląd jest ukryty" : "wyłączone";
}

function doCommand(cmd) {
  const allowed = new Set([
    "cmd_forward", "cmd_markAsRead", "cmd_markAsUnread", "cmd_getMsgsForAuthAccounts",
    "cmd_reply", "cmd_replyall", "cmd_delete", "cmd_archive", "cmd_newMessage",
  ]);
  if (!allowed.has(cmd)) {
    throw new Error("niedozwolone polecenie");
  }
  const win = Services.wm.getMostRecentWindow("mail:3pane");
  if (!win) {
    return false;
  }
  const tabmail = win.document.getElementById("tabmail");
  const targets = [tabmail?.currentAbout3Pane, tabmail?.currentAboutMessage].filter(Boolean);
  for (const t of targets) {
    const cc = t.commandController;
    if (cc?.isCommandEnabled?.(cmd)) {
      cc.doCommand(cmd);
      return true;
    }
  }
  win.goDoCommand(cmd);
  return true;
}

var emlook = class extends ExtensionCommon.ExtensionAPI {
  onShutdown(isAppShutdown) {
    if (isAppShutdown) {
      return;
    }
    previewOnly = false;
    if (windowHookRegistered) {
      ExtensionSupport.unregisterWindowListener("emlookPreviewOnly");
      windowHookRegistered = false;
    }
    clickOpens = false;
    tabsToWindows = false;
    if (tabsToWindowsHook) {
      ExtensionSupport.unregisterWindowListener("emlookTabsToWindows");
      tabsToWindowsHook = false;
    }
    for (const win of mailWindows()) {
      unpatchOpenTab(win);
    }
    applyStyle({ style: false });
    Services.prefs.clearUserPref(SEND_PROGRESS_PREF);
    for (const win of mailWindows()) {
      win.document.getElementById(SEND_TOAST_ID)?.remove();
    }
    historyWanted = false;
    unregisterHistoryListener();
    for (const win of mailWindows()) {
      closeHistoryPanel(win);
    }
    historyExtension = null;
  }

  getAPI(context) {
    historyExtension = context.extension;
    return {
      emlook: {
        apply: opts => apply(opts || {}),
        reset: () => resetAll(),
        doCommand: async cmd => doCommand(cmd),
        applyStyle: async opts => applyStyle(opts || {}),
        info: async () => ({ isMac: IS_MAC, version: Services.appinfo.version }),
        openUnifiedInbox: async () => openUnifiedInbox(),
        setPreviewOnly: async enabled => setPreviewOnly(enabled),
        setTabsToWindows: async enabled => setTabsToWindows(enabled),
        setClickOpens: async enabled => setClickOpens(enabled),
        setAttachmentsView: async enabled => setAttachmentsView(enabled),
        setJunkFilterOff: async off => setJunkFilterOff(off),
        setQuietSend: async enabled => setQuietSend(enabled),
        sendToast: async ok => sendToast(ok),
        historyPanel: async (action, query) => historyPanel(action, query),
      },
    };
  }
};
