const API = "https://api.todoist.com/api/v1";
const DEFAULTS = { token: "", projectId: "", dueString: "", includeBody: true };

function plainText(part) {
  if (part.contentType === "text/plain" && part.body) return part.body;
  for (const p of part.parts || []) {
    const text = plainText(p);
    if (text) return text;
  }
  return "";
}

async function snippet(messageId) {
  try {
    const text = plainText(await messenger.messages.getFull(messageId));
    return text.replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 1500);
  } catch (e) {
    return "";
  }
}

async function addTask(msg, settings) {
  const lines = [`Od: ${msg.author}`, `Data: ${new Date(msg.date).toLocaleString("pl-PL")}`];
  if (settings.includeBody) {
    const text = await snippet(msg.id);
    if (text) lines.push("", text);
  }
  const task = { content: msg.subject || "(bez tematu)", description: lines.join("\n") };
  if (settings.projectId) task.project_id = settings.projectId;
  if (settings.dueString) {
    task.due_string = settings.dueString;
    task.due_lang = "pl";
  }
  const res = await fetch(`${API}/tasks`, {
    method: "POST",
    headers: { Authorization: `Bearer ${settings.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(task),
  });
  if (!res.ok) {
    throw new Error(`Todoist odpowiedział ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
}

function notify(title, message) {
  messenger.notifications.create({ type: "basic", iconUrl: "icon.svg", title, message });
}

async function addMessages(messages) {
  if (!messages.length) {
    notify("Betterbird to Todoist", "Nie zaznaczono żadnej wiadomości.");
    return;
  }
  const settings = await messenger.storage.local.get(DEFAULTS);
  if (!settings.token) {
    notify("Betterbird to Todoist", "Najpierw wpisz token API Todoist w opcjach dodatku.");
    messenger.runtime.openOptionsPage();
    return;
  }
  let added = 0;
  try {
    for (const msg of messages) {
      await addTask(msg, settings);
      added++;
    }
    notify(
      "Dodano do Todoist",
      added === 1 ? messages[0].subject || "(bez tematu)" : `Liczba zadań: ${added}`
    );
  } catch (e) {
    console.error("Betterbird to Todoist:", e);
    notify("Nie udało się dodać do Todoist", `${e.message}${added ? ` (dodano ${added})` : ""}`);
  }
}

const asArray = (list) => (Array.isArray(list) ? list : list?.messages || []);

async function currentMessages(tab) {
  try {
    const selected = asArray(await messenger.mailTabs.getSelectedMessages(tab?.id));
    if (selected.length) return selected;
  } catch (e) {
    // karta nie jest kartą poczty
  }
  return asArray(await messenger.messageDisplay.getDisplayedMessages(tab?.id));
}

messenger.menus.create({
  id: "add-to-todoist",
  title: "Dodaj do Todoist",
  contexts: ["message_list"],
});

messenger.menus.onClicked.addListener((info) => {
  if (info.menuItemId === "add-to-todoist") addMessages(asArray(info.selectedMessages));
});

messenger.messageDisplayAction.onClicked.addListener(async (tab) => {
  addMessages(asArray(await messenger.messageDisplay.getDisplayedMessages(tab.id)));
});

messenger.commands.onCommand.addListener(async (command, tab) => {
  if (command === "add-to-todoist") addMessages(await currentMessages(tab));
});

// Polecenie z wtyczki QuickActionFromKeyboard (klawisz S na wiadomości).
messenger.runtime.onMessageExternal.addListener(async (msg, sender) => {
  if (sender.id !== "quickactionfromkeyboard@zg.local" || msg?.cmd !== "add-selected") {
    return false;
  }
  const [tab] = await messenger.tabs.query({ active: true, lastFocusedWindow: true });
  await addMessages(await currentMessages(tab));
  return true;
});
