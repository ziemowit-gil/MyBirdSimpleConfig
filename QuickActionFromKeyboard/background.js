const TODOIST_ADDON = "betterbird-to-todoist@local";

browser.quickAction.onTask.addListener(async () => {
  try {
    await browser.runtime.sendMessage(TODOIST_ADDON, { cmd: "add-selected" });
  } catch (e) {
    console.error("QuickActionFromKeyboard:", e);
    browser.notifications.create({
      type: "basic",
      title: "QuickActionFromKeyboard",
      message: "Klawisz S wymaga dodatku Betterbird to Todoist, który przyjmuje polecenie „add-selected”.",
    });
  }
});

browser.quickAction.start();
