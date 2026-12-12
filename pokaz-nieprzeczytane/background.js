const ui = messenger.nieprzeczytaneUi;

async function refresh() {
  try {
    const { place } = await messenger.storage.local.get({ place: "both" });
    const count = await ui.sync();
    await messenger.browserAction.setBadgeText({ text: count ? String(count) : "" });
    await messenger.browserAction.setBadgeBackgroundColor({ color: "#e5484d" });
    await ui.apply({ place, count });
  } catch (e) {
    console.error("Nieprzeczytane:", e);
  }
}

let refreshTimer;
function scheduleRefresh(delay = 400) {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(refresh, delay);
}

async function openWithRetry(attempts) {
  for (let i = 0; i < attempts; i++) {
    await refresh();
    if (await ui.open().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 1500));
  }
}

messenger.browserAction.onClicked.addListener(() => openWithRetry(1));
messenger.folders.onFolderInfoChanged.addListener(() => scheduleRefresh());
messenger.folders.onCreated.addListener(() => scheduleRefresh());
messenger.folders.onDeleted.addListener(() => scheduleRefresh());
messenger.storage.onChanged.addListener((changes) => {
  if (changes.place || changes.openAtStart) refresh();
});
messenger.tabs.onCreated.addListener(() => scheduleRefresh(1000));
messenger.windows.onCreated.addListener(() => scheduleRefresh(1500));

refresh();
for (const delay of [5000, 15000]) setTimeout(refresh, delay);

(async () => {
  const { openAtStart } = await messenger.storage.local.get({ openAtStart: true });
  if (!openAtStart) return;
  await refresh();
  await ui.openAtStartup();
})();

async function fetchHeaders() {
  try {
    await ui.fetchHeaders();
    setTimeout(async () => {
      await refresh();
      await messenger.storage.local.set({ report: { at: new Date().toISOString(), folders: await ui.report() } });
    }, 45000);
  } catch (e) {
    console.error("Nieprzeczytane:", e);
  }
}

setTimeout(fetchHeaders, 4000);
setInterval(fetchHeaders, 10 * 60 * 1000);
