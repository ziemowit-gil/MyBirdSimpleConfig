"use strict";

const $ = id => document.getElementById(id);
const statusBox = $("status");

function report(title, rows) {
  statusBox.replaceChildren();
  const h = document.createElement("h2");
  h.textContent = title;
  h.tabIndex = -1;
  const ul = document.createElement("ul");
  for (const r of rows) {
    const li = document.createElement("li");
    li.className = r.ok ? "ok" : "bad";
    li.textContent = `${r.ok ? "Zrobione" : "Błąd"}: ${r.key}${r.note ? ` (${r.note})` : ""}`;
    ul.append(li);
  }
  statusBox.append(h, ul);
  h.focus();
}

function fieldError(errEl, input, msg) {
  errEl.textContent = msg;
  errEl.hidden = !msg;
  for (const el of errEl.parentElement.querySelectorAll("[aria-invalid]")) el.removeAttribute("aria-invalid");
  if (msg && input) {
    input.setAttribute("aria-invalid", "true");
    input.focus();
  }
}

async function busy(btn, fn) {
  btn.disabled = true;
  try {
    await fn();
  } finally {
    btn.disabled = false;
  }
}

async function refreshDpoczta() {
  try {
    const list = await browser.feercloud.listDpoczta();
    $("dp-list").textContent = list.length ? `Konta dPoczty w Betterbirdzie: ${list.join(", ")}` : "Nie masz jeszcze konta dPoczty w Betterbirdzie.";
  } catch (e) {
    $("dp-list").textContent = "";
  }
}

$("dp-add").addEventListener("click", () => busy($("dp-add"), async () => {
  const email = $("dp-email").value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return fieldError($("dp-err"), $("dp-email"), "Wpisz pełny adres e-mail, np. jan.kowalski@feer.org.pl.");
  }
  fieldError($("dp-err"), null, "");
  try {
    const r = await browser.feercloud.createDpoczta({ email, name: $("dp-name").value });
    report("Konto dPoczty", [{ key: r.message, ok: true }]);
    refreshDpoczta();
  } catch (e) {
    report("Konto dPoczty", [{ key: "Dodanie konta", ok: false, note: e.message }]);
  }
}));

$("nc-save").addEventListener("click", () => busy($("nc-save"), async () => {
  const c = {
    server: DEFAULT_SERVER,
    username: $("nc-user").value.trim(),
    password: $("nc-pass").value,
  };
  if (!c.username) return fieldError($("nc-err"), $("nc-user"), "Wpisz login do chmury.");
  if (!c.password) {
    const saved = await getCloud();
    if (!saved.password) return fieldError($("nc-err"), $("nc-pass"), "Wpisz hasło aplikacji z chmury.");
    c.password = saved.password;
  }
  fieldError($("nc-err"), null, "");
  statusBox.textContent = "Sprawdzam połączenie…";
  try {
    const who = await testCloud(c);
    await setCloud(c);
    $("nc-pass").value = "";
    $("nc-pass").placeholder = "zapisane";
    report("Chmura FEER", [{ key: "Połączenie", ok: true, note: `zalogowano jako ${who}` }]);
  } catch (e) {
    report("Chmura FEER", [{ key: "Połączenie", ok: false, note: e.message }]);
  }
}));

$("nc-forget").addEventListener("click", async () => {
  await setCloud({ username: "", password: "" });
  $("nc-user").value = "";
  $("nc-pass").value = "";
  $("nc-pass").placeholder = "";
  report("Chmura FEER", [{ key: "Usunięto zapisany login i hasło aplikacji", ok: true }]);
});

$("dav-add").addEventListener("click", () => busy($("dav-add"), async () => {
  const c = await getCloud();
  if (!c.username || !c.password) {
    return report("Kontakty i kalendarze", [{ key: "Najpierw zapisz login i hasło aplikacji w punkcie 2", ok: false }]);
  }
  statusBox.textContent = "Szukam książek adresowych i kalendarzy…";
  try {
    const r = await browser.feercloud.connectCloud({
      server: c.server,
      username: c.username,
      password: c.password,
      contacts: $("dav-contacts").checked,
      calendars: $("dav-calendars").checked,
    });
    report("Kontakty i kalendarze", [
      { key: "Książki adresowe", ok: true, note: r.books.length ? r.books.join(", ") : "nic nowego" },
      { key: "Kalendarze", ok: true, note: r.calendars.length ? r.calendars.join(", ") : "nic nowego" },
      ...r.errors.map(e => ({ key: e, ok: false })),
    ]);
  } catch (e) {
    report("Kontakty i kalendarze", [{ key: "Podłączenie", ok: false, note: e.message }]);
  }
}));

$("fl-save").addEventListener("click", async () => {
  const folder = $("fl-folder").value.trim().replace(/^\/+|\/+$/g, "") || DEFAULT_FOLDER;
  await setCloud({ folder, expiryDays: Number($("fl-expiry").value) });
  $("fl-folder").value = folder;
  report("Duże załączniki", [{ key: "Zapisano", ok: true, note: `folder „${folder}”` }]);
});

(async () => {
  const c = await getCloud();
  $("nc-user").value = c.username;
  $("nc-pass").placeholder = c.password ? "zapisane" : "";
  $("fl-folder").value = c.folder;
  $("fl-expiry").value = String(c.expiryDays);
  refreshDpoczta();
  if (new URLSearchParams(location.search).has("accountId")) {
    $("fl-h").scrollIntoView();
  }
})();

function parseCode(raw) {
  const txt = String(raw || "").replace(/\s+/g, "");
  if (!txt.startsWith("FEERTB1.")) throw new Error("To nie jest kod z poczty FEER. Skopiuj go jeszcze raz z Ustawień poczty, część „Thunderbird”.");
  let cfg;
  try {
    const b64 = txt.slice(8).replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
    cfg = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, ch => ch.charCodeAt(0))));
  } catch (e) {
    throw new Error("Kod jest niepełny. Skopiuj go jeszcze raz w całości.");
  }
  if (cfg?.v != 1 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cfg.email || "")) throw new Error("Kod jest nieprawidłowy.");
  if (cfg.cloud) {
    let host = "";
    try { host = new URL(cfg.cloud.server).hostname; } catch (e) {}
    if (!/^https:/.test(cfg.cloud.server) || !(host == "feer.org.pl" || host.endsWith(".feer.org.pl"))) {
      throw new Error("Kod wskazuje chmurę spoza feer.org.pl. Nie użyję go.");
    }
  }
  return cfg;
}

$("code-apply").addEventListener("click", () => busy($("code-apply"), async () => {
  let cfg;
  try {
    cfg = parseCode($("code").value);
  } catch (e) {
    return fieldError($("code-err"), $("code"), e.message);
  }
  fieldError($("code-err"), null, "");
  statusBox.textContent = "Konfiguruję…";
  const rows = [];
  const run = async (key, fn) => {
    try {
      rows.push({ key, ok: true, note: await fn() });
    } catch (e) {
      rows.push({ key, ok: false, note: e.message });
    }
  };
  await run("Konto dPoczty", async () => (await browser.feercloud.createDpoczta({ email: cfg.email, name: cfg.name })).message);
  if (cfg.signature) {
    await run("Stopka", async () => {
      const n = await browser.feercloud.setSignature({ email: cfg.email, html: cfg.signature });
      if (!n) throw new Error("nie znalazłem tożsamości " + cfg.email);
      return "ustawiona";
    });
  }
  if (cfg.cloud) {
    await run("Chmura", async () => {
      const c = { server: cleanServer(cfg.cloud.server), username: cfg.cloud.login, password: cfg.cloud.password };
      const who = await testCloud(c);
      await setCloud(c);
      return `zalogowano jako ${who}`;
    });
    if (rows.at(-1).ok) {
      await run("Kontakty i kalendarze", async () => {
        const c = await getCloud();
        const r = await browser.feercloud.connectCloud({ server: c.server, username: c.username, password: c.password, contacts: true, calendars: true });
        if (r.errors.length) throw new Error(r.errors.join("; "));
        return [...r.books, ...r.calendars].join(", ") || "nic nowego";
      });
      rows.push({ key: "Duże załączniki", ok: true, note: "włącz w Ustawienia → Tworzenie → Załączniki → Dodaj → Chmura FEER" });
    }
  }
  $("code").value = "";
  report("Konfiguracja z kodu", rows);
  refreshDpoczta();
}));
