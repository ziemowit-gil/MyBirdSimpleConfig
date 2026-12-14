const field = document.getElementById("thingsAddress");
const status = document.getElementById("status");

async function load() {
  const { thingsAddress } = await browser.storage.local.get({ thingsAddress: null });
  if (thingsAddress !== null) {
    field.value = thingsAddress;
    return;
  }
  try {
    const res = await fetch(browser.runtime.getURL("things.local.json"));
    field.value = (await res.json()).thingsAddress || "";
  } catch (e) {
    field.value = "";
  }
}

field.addEventListener("change", async () => {
  const value = field.value.trim();
  if (value && !field.checkValidity()) {
    status.textContent = "To nie wygląda na adres e-mail.";
    return;
  }
  await browser.storage.local.set({ thingsAddress: value });
  status.textContent = "Zapisano.";
});

load();
