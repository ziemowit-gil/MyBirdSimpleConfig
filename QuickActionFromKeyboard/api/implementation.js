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
  r: "cmd_reply",
  g: "cmd_replyall",
};
const taskListeners = new Set();
let started = false;

const MAIL_TABS = ["mail3PaneTab", "mailMessageTab"];
const KEYS = ["a", "s", "d", "f", "r", "g"];

// Okno about:3pane albo about:message, którego dotyczy klawisz.
function mailContext(target, topWin) {
  let win = target?.ownerGlobal;
  for (let i = 0; win && win != topWin && i < 5; i++) {
    const url = win.document.documentURI;
    if (url == "about:message" || url == "about:3pane") {
      return win;
    }
    win = win.docShell?.chromeEventHandler?.ownerGlobal;
  }
  // Fokus poza listą i wiadomością (np. na przycisku paska): bierzemy bieżącą kartę poczty.
  const tabmail = topWin.document.getElementById("tabmail");
  if (tabmail) {
    if (!MAIL_TABS.includes(tabmail.currentTabInfo?.mode?.name)) {
      return null;
    }
    return tabmail.currentAboutMessage || tabmail.currentAbout3Pane || null;
  }
  return topWin.document.getElementById("messageBrowser")?.contentWindow || null;
}

// Wbudowane skróty Betterbirda pod tymi samymi literami (bez modyfikatorów) są wyłączane,
// zanim wtyczka zacznie nasłuchiwać klawiszy. Przy wyłączeniu wtyczki wracają.
function disableBuiltInKeys(win) {
  for (const key of win.document.querySelectorAll("key[key]")) {
    if (key.getAttribute("modifiers") || key.hasAttribute("disabled")) {
      continue;
    }
    if (KEYS.includes(key.getAttribute("key").toLowerCase())) {
      key.setAttribute("disabled", "true");
      key.setAttribute("data-quickaction-disabled", "true");
    }
  }
}

function restoreBuiltInKeys(win) {
  for (const key of win.document.querySelectorAll("key[data-quickaction-disabled]")) {
    key.removeAttribute("disabled");
    key.removeAttribute("data-quickaction-disabled");
  }
}

function isTyping(target) {
  const name = target?.localName;
  return (
    name == "input" ||
    name == "textarea" ||
    name == "select" ||
    name == "search-textbox" ||
    name == "moz-input-search" ||
    target?.isContentEditable ||
    !!target?.closest?.("[contenteditable='true'], input, textarea")
  );
}

function onKeyDown(event) {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.repeat) {
    return;
  }
  const key = event.key?.toLowerCase();
  if (!KEYS.includes(key)) {
    return;
  }
  const target = event.originalTarget || event.target;
  if (isTyping(target)) {
    return;
  }
  const ctx = mailContext(target, event.currentTarget);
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
  event.preventDefault();
  event.stopPropagation();
}

function hook(win) {
  if (!win._quickActionFromKeyboard) {
    win._quickActionFromKeyboard = true;
    disableBuiltInKeys(win);
    win.addEventListener("keydown", onKeyDown, true);
  }
}

function unhook(win) {
  if (win._quickActionFromKeyboard) {
    win.removeEventListener("keydown", onKeyDown, true);
    restoreBuiltInKeys(win);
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
