const radios = [...document.querySelectorAll('input[name="place"]')];
const openAtStart = document.getElementById("openAtStart");
const saved = () => (document.getElementById("saved").textContent = "Zapisano.");

messenger.storage.local.get({ place: "both", openAtStart: true }).then((s) => {
  for (const r of radios) r.checked = r.value === s.place;
  openAtStart.checked = s.openAtStart;
});

for (const r of radios) {
  r.addEventListener("change", async () => {
    await messenger.storage.local.set({ place: r.value });
    saved();
  });
}

openAtStart.addEventListener("change", async () => {
  await messenger.storage.local.set({ openAtStart: openAtStart.checked });
  saved();
});
