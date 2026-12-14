const TODOIST_ADDON = "betterbird-to-todoist@local";
const NAME = "QuickActionFromKeyboard";

const asArray = (list) => (Array.isArray(list) ? list : list?.messages || []);

function notify(title, message) {
  browser.notifications.create({ type: "basic", iconUrl: "logo-icon.svg", title, message });
}

// Adres Mail to Things: z opcji wtyczki, a gdy ich nie ma, z pliku things.local.json w paczce.
async function thingsAddress() {
  const { thingsAddress: saved } = await browser.storage.local.get({ thingsAddress: null });
  if (saved !== null) {
    return saved;
  }
  try {
    const res = await fetch(browser.runtime.getURL("things.local.json"));
    return ((await res.json()).thingsAddress || "").trim();
  } catch (e) {
    return "";
  }
}

async function currentMessages() {
  const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
  try {
    const selected = asArray(await browser.mailTabs.getSelectedMessages(tab?.id));
    if (selected.length) {
      return selected;
    }
  } catch (e) {
    // karta nie jest kartą poczty
  }
  return asArray(await browser.messageDisplay.getDisplayedMessages(tab?.id));
}

async function identityFor(msg) {
  try {
    const account = await browser.accounts.get(msg.folder.accountId);
    return account?.identities?.[0]?.id || null;
  } catch (e) {
    return null;
  }
}

async function forwardToThings(msg, address) {
  const details = { to: [address], subject: msg.subject || "(bez tematu)" };
  const identityId = await identityFor(msg);
  if (identityId) {
    details.identityId = identityId;
  }
  const tab = await browser.compose.beginForward(msg.id, "forwardInline", details);
  try {
    // Bez kopii w „Wysłanych”.
    await browser.compose.setComposeDetails(tab.id, { overrideDefaultFccFolder: "" });
  } catch (e) {
    console.warn(`${NAME}: kopia w Wysłanych zostaje`, e);
  }
  await browser.compose.sendMessage(tab.id, { mode: "sendNow" });
}

async function sendToThings(address) {
  const messages = await currentMessages();
  if (!messages.length) {
    return;
  }
  let sent = 0;
  try {
    for (const msg of messages) {
      await forwardToThings(msg, address);
      sent++;
    }
    notify(
      "Przekazano do Things",
      sent === 1 ? messages[0].subject || "(bez tematu)" : `Liczba wiadomości: ${sent}`
    );
  } catch (e) {
    console.error(`${NAME}:`, e);
    notify("Nie udało się przekazać do Things", `${e.message}${sent ? ` (wysłano ${sent})` : ""}`);
  }
}

async function sendToTodoist() {
  try {
    await browser.runtime.sendMessage(TODOIST_ADDON, { cmd: "add-selected" });
  } catch (e) {
    console.error(`${NAME}:`, e);
    notify(NAME, "Klawisz S: wpisz adres Mail to Things w opcjach wtyczki albo zainstaluj dodatek Betterbird to Todoist.");
    browser.runtime.openOptionsPage();
  }
}

browser.quickAction.onTask.addListener(async () => {
  const address = await thingsAddress();
  if (address) {
    await sendToThings(address);
  } else {
    await sendToTodoist();
  }
});

browser.quickAction.start();
