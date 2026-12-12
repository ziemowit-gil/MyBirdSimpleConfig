/* global ExtensionCommon, Services */
"use strict";

var { ExtensionSupport } = ChromeUtils.importESModule("resource:///modules/ExtensionSupport.sys.mjs");

const LISTENER_ID = "quickActionFromKeyboard";
const WINDOW_URLS = [
  "chrome://messenger/content/messenger.xhtml",
  "chrome://messenger/content/messageWindow.xhtml",
];
const COMMANDS = {
  a: "cmd_archive",
  d: "cmd_deleteMessage",
  f: "cmd_forward",
};
const taskListeners = new Set();
let started = false;

// Okno about:3pane albo about:message, do którego należy element z fokusem.
function mailContext(target) {
  let win = target?.ownerGlobal;
  for (let i = 0; win && i < 4; i++) {
    const url = win.document.documentURI;
    if (url == "about:message") {
      return win;
    }
    if (url == "about:3pane") {
      // Tylko lista wiadomości. W drzewie folderów litery służą do wyszukiwania folderu.
      return target.ownerGlobal == win && !target.closest?.("#threadPane") ? null : win;
    }
    const holder = win.docShell?.chromeEventHandler;
    if (!holder || !["messagepane", "multiMessageBrowser", "messageBrowser"].includes(holder.id)) {
      return null;
    }
    win = holder.ownerGlobal;
  }
  return null;
}

function isTyping(target) {
  const name = target?.localName;
  return (
    name == "input" ||
    name == "textarea" ||
    name == "select" ||
    name == "search-textbox" ||
    target?.isContentEditable ||
    !!target?.closest?.("[contenteditable='true'], input, textarea")
  );
}

function onKeyDown(event) {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.repeat) {
    return;
  }
  const key = event.key?.toLowerCase();
  if (key != "s" && !(key in COMMANDS)) {
    return;
  }
  const target = event.originalTarget || event.target;
  if (isTyping(target)) {
    return;
  }
  const ctx = mailContext(target);
  const controller = ctx?.commandController;
  if (!controller) {
    return;
  }
  if (key == "s") {
    const hasMessage =
      ctx.document.documentURI == "about:message" ? !!ctx.gMessage : ctx.gDBView?.numSelected > 0;
    if (!hasMessage) {
      return;
    }
    for (const fire of taskListeners) {
      fire.async();
    }
  } else {
    const cmd = COMMANDS[key];
    if (!controller.isCommandEnabled(cmd)) {
      return;
    }
    controller.doCommand(cmd, event);
  }
  // Blokuje wbudowane skróty pod tymi samymi literami (S gwiazdka, F następna wiadomość).
  event.preventDefault();
  event.stopPropagation();
}

function hook(win) {
  if (!win._quickActionFromKeyboard) {
    win._quickActionFromKeyboard = true;
    win.addEventListener("keydown", onKeyDown, true);
  }
}

function unhook(win) {
  if (win._quickActionFromKeyboard) {
    win.removeEventListener("keydown", onKeyDown, true);
    delete win._quickActionFromKeyboard;
  }
}

function mailWindows() {
  return [
    ...Services.wm.getEnumerator("mail:3pane"),
    ...Services.wm.getEnumerator("mail:messageWindow"),
  ];
}

var quickAction = class extends ExtensionCommon.ExtensionAPI {
  getAPI(context) {
    return {
      quickAction: {
        async start() {
          if (started) {
            return;
          }
          started = true;
          ExtensionSupport.registerWindowListener(LISTENER_ID, {
            chromeURLs: WINDOW_URLS,
            onLoadWindow: hook,
          });
          mailWindows().forEach(hook);
        },
        onTask: new ExtensionCommon.EventManager({
          context,
          name: "quickAction.onTask",
          register(fire) {
            taskListeners.add(fire);
            return () => taskListeners.delete(fire);
          },
        }).api(),
      },
    };
  }

  onShutdown(isAppShutdown) {
    if (isAppShutdown || !started) {
      return;
    }
    started = false;
    ExtensionSupport.unregisterWindowListener(LISTENER_ID);
    mailWindows().forEach(unhook);
  }
};
