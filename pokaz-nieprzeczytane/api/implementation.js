/* global ChromeUtils, Services, Cc, Ci */
var { ExtensionCommon } = ChromeUtils.importESModule("resource://gre/modules/ExtensionCommon.sys.mjs");
var { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
var { setInterval, clearInterval } = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");
var { VirtualFolderHelper } = ChromeUtils.importESModule("resource:///modules/VirtualFolderWrapper.sys.mjs");

const FOLDER_NAME = "Nieprzeczytane";
const URI_PREF = "extensions.pokaz-nieprzeczytane.folderURI";
const BAR_ID = "nieprzeczytane-pane-bar";
const STATE_TOPIC = "unified-toolbar-state-change";
const F = Ci.nsMsgFolderFlags;
const SKIPPED = F.Trash | F.Junk | F.Drafts | F.SentMail | F.Templates | F.Queue;

let itemId = null;
let current = { place: "both", count: 0 };
let stateObserver = null;
let startupTimer = null;

// --- skrzynka „Nieprzeczytane” (folder wyszukiwania) ---

function mailServers() {
  const out = [];
  for (const account of MailServices.accounts.accounts) {
    const server = account.incomingServer;
    if (server && !server.hidden && ["imap", "pop3", "none", "ews"].includes(server.type)) {
      out.push(server);
    }
  }
  return out;
}

function sourceFolders() {
  const out = [];
  for (const server of mailServers()) {
    const all = server.rootFolder.descendants;
    // Gmail: „Wszystkie” zawiera już całą pocztę, pozostałe foldery dałyby duplikaty.
    const allMail = all.find((f) => f.getFlag(F.AllMail));
    if (allMail) {
      out.push(allMail);
      continue;
    }
    for (const f of all) {
      if (f.getFlag(F.Virtual) || f.isSpecialFolder(SKIPPED, true) || f.noSelect) {
        continue;
      }
      out.push(f);
    }
  }
  return out;
}

function unreadTerm() {
  const session = Cc["@mozilla.org/messenger/searchSession;1"].createInstance(Ci.nsIMsgSearchSession);
  const term = session.createTerm();
  term.attrib = Ci.nsMsgSearchAttrib.MsgStatus;
  term.op = Ci.nsMsgSearchOp.Isnt;
  const value = term.value;
  value.attrib = Ci.nsMsgSearchAttrib.MsgStatus;
  value.status = Ci.nsMsgMessageFlags.Read;
  term.value = value;
  term.booleanAnd = true;
  return term;
}

function findFolder() {
  const uri = Services.prefs.getStringPref(URI_PREF, "");
  const folder = uri ? MailServices.folderLookup.getFolderForURL(uri) : null;
  return folder?.getFlag(F.Virtual) && folder.parent ? folder : null;
}

function parentFolder() {
  const servers = mailServers();
  const remote = servers.find((s) => s.type != "none");
  return (remote || servers[0] || MailServices.accounts.localFoldersServer).rootFolder;
}

function syncFolder() {
  const sources = sourceFolders();
  let folder = findFolder();
  if (!folder) {
    const parent = parentFolder();
    if (parent.containsChildNamed(FOLDER_NAME)) {
      const existing = parent.getChildNamed(FOLDER_NAME);
      if (!existing.getFlag(F.Virtual)) {
        throw new Error(`Folder „${FOLDER_NAME}” już istnieje i nie jest folderem wyszukiwania.`);
      }
      folder = existing;
    } else {
      folder = VirtualFolderHelper.createNewVirtualFolder(
        FOLDER_NAME,
        parent,
        sources,
        [unreadTerm()],
        false
      ).virtualFolder;
    }
    Services.prefs.setStringPref(URI_PREF, folder.URI);
  }
  const wrapper = VirtualFolderHelper.wrapVirtualFolder(folder);
  const have = wrapper.searchFolders.map((f) => f.URI).sort().join("|");
  const want = sources.map((f) => f.URI).sort().join("|");
  if (have != want) {
    wrapper.searchFolders = sources;
    wrapper.cleanUpMessageDatabase();
    MailServices.accounts.saveVirtualFolders();
  }
  let count = 0;
  for (const f of sources) {
    count += Math.max(0, f.getNumUnread(false));
  }
  return count;
}

// Folder wyszukiwania widzi tylko nagłówki pobrane na dysk, a Betterbird sam odświeża
// zwykle tylko Odebrane. Dlatego prosimy serwer o nagłówki wszystkich folderów źródłowych.
function fetchHeaders() {
  let n = 0;
  for (const f of sourceFolders()) {
    if (f.server.type != "imap") {
      continue;
    }
    try {
      f.updateFolder(null);
      n++;
    } catch (e) {
      console.error(e);
    }
  }
  return n;
}

function report() {
  return sourceFolders().map((f) => ({
    account: f.server.prettyName,
    folder: f.prettyName,
    unread: f.getNumUnread(false),
    total: f.getTotalMessages(false),
    offline: f.getFlag(F.Offline),
  }));
}

function openFolder() {
  const folder = findFolder();
  const win = Services.wm.getMostRecentWindow("mail:3pane");
  const tabmail = win?.document.getElementById("tabmail");
  if (!folder || !tabmail) {
    return false;
  }
  if (!tabmail.currentAbout3Pane) {
    const tab = tabmail.tabInfo.find((t) => t.mode?.name == "mail3PaneTab");
    if (!tab) {
      return false;
    }
    tabmail.switchToTab(tab);
  }
  const a3 = tabmail.currentAbout3Pane;
  if (!a3?.displayFolder || !a3.folderPane?.getRowForFolder(folder.URI)) {
    return false;
  }
  a3.displayFolder(folder.URI);
  win.focus();
  return true;
}

// Betterbird sam wybiera folder chwilę po starcie (zwykle stronę konta), więc przez pierwsze
// sekundy pilnujemy wyboru, aż skrzynka „Nieprzeczytane” utrzyma się na ekranie.
function openAtStartup() {
  if (startupTimer) {
    return;
  }
  let ticks = 0;
  let stable = 0;
  startupTimer = setInterval(() => {
    try {
      const folder = findFolder();
      const tabmail = Services.wm.getMostRecentWindow("mail:3pane")?.document.getElementById("tabmail");
      const a3 = tabmail?.currentAbout3Pane;
      if (folder && a3?.gFolder?.URI == folder.URI) {
        stable++;
      } else {
        stable = 0;
        if (folder) {
          openFolder();
        }
      }
      applyAll();
    } catch (e) {
      console.error(e);
    }
    if (++ticks >= 40 || stable >= 4) {
      clearInterval(startupTimer);
      startupTimer = null;
    }
  }, 500);
}

// --- wpis nad listą skrzynek ---

function about3Panes() {
  const out = [];
  for (const win of Services.wm.getEnumerator("mail:3pane")) {
    const tabmail = win.document.getElementById("tabmail");
    for (const tab of tabmail?.tabInfo ?? []) {
      const w = tab.chromeBrowser?.contentWindow;
      if (tab.mode?.name == "mail3PaneTab" && w?.document?.getElementById("folderTree")) {
        out.push(w);
      }
    }
  }
  return out;
}

function removeBars() {
  for (const a3 of about3Panes()) {
    a3.document.getElementById(BAR_ID)?.remove();
  }
}

function ensureBar(a3, count) {
  const doc = a3.document;
  let bar = doc.getElementById(BAR_ID);
  if (!bar) {
    bar = doc.createElement("div");
    bar.id = BAR_ID;
    bar.style.cssText = "flex: 0 0 auto; display: flex; padding: 6px 8px;";

    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "button button-flat";
    btn.title = "Pokaż wszystkie nieprzeczytane";
    btn.style.cssText =
      "flex: 1; display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0; min-width: 0;";

    const label = doc.createElement("span");
    label.textContent = FOLDER_NAME;
    label.style.cssText = "overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600;";

    const badge = doc.createElement("span");
    badge.className = "nieprzeczytane-badge";
    badge.style.cssText =
      "flex: 0 0 auto; padding: 0 7px; border-radius: 10px; background: #e5484d; color: #fff; font-size: 0.85em; font-weight: 600;";

    btn.append(label, badge);
    btn.addEventListener("click", () => {
      try {
        openFolder();
      } catch (e) {
        console.error(e);
      }
    });
    bar.append(btn);
    doc.getElementById("folderTree").before(bar);
  }
  const badge = bar.querySelector(".nieprzeczytane-badge");
  badge.textContent = count ? String(count) : "";
  badge.hidden = !count;
}

// --- przycisk na górnym pasku ---

function syncToolbar() {
  const { getState, storeState } = ChromeUtils.importESModule("resource:///modules/CustomizationState.mjs");
  const state = getState();
  if (!Array.isArray(state.mail)) {
    return;
  }
  const has = state.mail.includes(itemId);
  if (current.place != "pane" && !has) {
    let idx = state.mail.indexOf("search-bar");
    if (idx < 0) {
      idx = state.mail.length;
    } else if (state.mail[idx - 1] == "spacer") {
      idx--;
    }
    state.mail.splice(idx, 0, itemId);
    storeState(state);
  } else if (current.place == "pane" && has) {
    state.mail = state.mail.filter((i) => i != itemId);
    storeState(state);
  }
}

function applyAll() {
  syncToolbar();
  if (current.place != "toolbar") {
    for (const a3 of about3Panes()) {
      ensureBar(a3, current.count);
    }
  } else {
    removeBars();
  }
}

var nieprzeczytaneUi = class extends ExtensionCommon.ExtensionAPI {
  onShutdown(isAppShutdown) {
    if (stateObserver) {
      Services.obs.removeObserver(stateObserver, STATE_TOPIC);
      stateObserver = null;
    }
    if (startupTimer) {
      clearInterval(startupTimer);
      startupTimer = null;
    }
    if (isAppShutdown) {
      return;
    }
    removeBars();
    Services.obs.notifyObservers(null, "startupcache-invalidate");
  }

  getAPI(context) {
    itemId = `ext-${context.extension.id}`;
    if (!stateObserver) {
      // Inny dodatek może nadpisać układ górnego paska: przywróć wtedy wybrane miejsce.
      stateObserver = {
        observe() {
          try {
            syncToolbar();
          } catch (e) {
            console.error(e);
          }
        },
      };
      Services.obs.addObserver(stateObserver, STATE_TOPIC);
    }
    return {
      nieprzeczytaneUi: {
        async sync() {
          return syncFolder();
        },
        async open() {
          return openFolder();
        },
        async fetchHeaders() {
          return fetchHeaders();
        },
        async report() {
          return report();
        },
        async openAtStartup() {
          openAtStartup();
        },
        async apply(opts) {
          current = { place: opts.place || "both", count: opts.count || 0 };
          applyAll();
        },
      },
    };
  }
};
