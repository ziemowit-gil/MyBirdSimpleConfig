"use strict";

const TOOLBAR = [
  ["write-message", "Napisz"],
  ["get-messages", "Pobierz"],
  ["reply", "Odpowiedz"],
  ["reply-all", "Odpowiedz wszystkim"],
  ["forward-inline", "Przekaż"],
  ["mark-as", "Oznacz"],
  ["archive", "Archiwizuj"],
  ["delete", "Usuń"],
  ["junk", "Śmieci"],
  ["tag-message", "Etykieta"],
  ["move-to", "Przenieś do"],
  ["quick-filter-bar", "Szybki filtr"],
  ["search-bar", "Wyszukiwanie"],
];
const FIRST_GROUP = new Set(["write-message", "get-messages"]);
const DAYS = ["Nd", "Pn", "Wt", "Śr", "Cz", "Pt", "So"];

const PRESET = {
  themeMode: "auto",
  systemTheme: true,
  style: true,
  accent: "#f7941d",
  fluentIcons: true,
  monoIcons: true,
  emList: true,
  emView: true,
  emAttachments: true,
  emCompose: true,
  emCalendar: true,
  density: "1",
  layout: "2",
  listView: "cards",
  cardRows: "3",
  grouping: "threads",
  allFolders: true,
  conversationView: true,
  doubleClick: "none",
  resultsInWindow: true,
  clickOpens: true,
  junkOff: true,
  quietSend: true,
  emHeader: true,
  folderMode: "all",
  compactFolders: false,
  cleanFolderHeader: true,
  spacesHidden: true,
  todayPane: "hidden",
  hideMenubar: true,
  hideStatusbar: true,
  toolbarStyle: "0",
  tbSelected: ["write-message", "get-messages", "reply", "reply-all", "forward-inline", "mark-as", "archive", "delete", "search-bar"],
  calendarView: "week",
  workdaysOnly: true,
  weekStartMonday: true,
  workdays: [1, 2, 3, 4, 5],
  dayStart: "8",
  dayEnd: "16",
  replyOnTop: true,
  notifyAlert: true,
  notifySound: false,
  shortcuts: true,
  light: true,
  closeTabs: true,
};

const $ = id => document.getElementById(id);
const form = $("settings");
const statusBox = $("status");
let isMac = false;

for (const [id, label] of TOOLBAR) {
  const li = document.createElement("li");
  const lab = document.createElement("label");
  const cb = document.createElement("input");
  cb.type = "checkbox";
  cb.name = "tb";
  cb.value = id;
  lab.append(cb, " " + label);
  li.append(lab);
  $("toolbarItems").append(li);
}

DAYS.forEach((d, i) => {
  const lab = document.createElement("label");
  const cb = document.createElement("input");
  cb.type = "checkbox";
  cb.name = "wd";
  cb.value = String(i);
  lab.append(cb, " " + d);
  $("workdays").append(lab);
});

for (const [id, from, to] of [["dayStart", 0, 23], ["dayEnd", 1, 24]]) {
  for (let h = from; h <= to; h++) {
    $(id).add(new Option(`${h}:00`, String(h)));
  }
}

// Zakładki
const tabs = [...document.querySelectorAll('[role="tab"]')];
function selectTab(tab, focus) {
  for (const t of tabs) {
    const on = t == tab;
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
    $(t.getAttribute("aria-controls")).hidden = !on;
  }
  $("savebar").hidden = tab.id == "t-start";
  if (focus) tab.focus();
  history.replaceState(null, "", "#" + tab.id.slice(2));
}
tabs.forEach((t, i) => {
  t.addEventListener("click", () => selectTab(t));
  t.addEventListener("keydown", e => {
    const map = { ArrowDown: 1, ArrowUp: -1, Home: -i, End: tabs.length - 1 - i };
    if (e.key in map) {
      e.preventDefault();
      selectTab(tabs[(i + map[e.key] + tabs.length) % tabs.length], true);
    }
  });
});

function toolbarOrder(selected) {
  const first = selected.filter(i => FIRST_GROUP.has(i));
  const actions = selected.filter(i => !FIRST_GROUP.has(i) && i != "search-bar");
  const out = [...first, "spacer", ...actions, "spacer"];
  if (selected.includes("search-bar")) out.push("search-bar");
  return out;
}

function fill(o) {
  for (const el of form.elements) {
    if (el.name == "tb") {
      el.checked = (o.tbSelected || []).includes(el.value);
    } else if (el.name == "wd") {
      el.checked = (o.workdays || []).includes(Number(el.value));
    } else if (el.name && el.name in o) {
      if (el.type == "checkbox") el.checked = !!o[el.name];
      else el.value = String(o[el.name]);
    }
  }
}

function read() {
  const o = {};
  for (const el of form.elements) {
    if (!el.name || el.name == "tb" || el.name == "wd") continue;
    o[el.name] = el.type == "checkbox" ? el.checked : el.value;
  }
  o.tbSelected = [...form.querySelectorAll('input[name="tb"]:checked')].map(c => c.value);
  o.toolbarItems = toolbarOrder(o.tbSelected);
  o.workdays = [...form.querySelectorAll('input[name="wd"]:checked')].map(c => Number(c.value));
  o.cardRows = Number(o.cardRows);
  if (isMac) o.hideMenubar = false;
  return o;
}

function showReport(title, rows) {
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

async function applyAll(o) {
  await browser.storage.local.set({ opts: o });
  const report = await browser.emlook.apply(await withIcons(o));
  try {
    await browser.runtime.sendMessage({ cmd: "applyExtras", themeMode: o.themeMode, shortcuts: o.shortcuts });
    report.push({ key: "Kolory okna i skróty", ok: true, note: o.themeMode == "none" ? "kolory Betterbirda" : "kolory eM Client" });
  } catch (e) {
    report.push({ key: "Kolory okna i skróty", ok: false, note: e.message });
  }
  if (o.closeTabs) {
    try {
      const n = await browser.runtime.sendMessage({ cmd: "closeExtraTabs" });
      report.push({ key: "Zamknięte dodatkowe karty", ok: true, note: String(n ?? 0) });
    } catch (e) {
      report.push({ key: "Zamknięte dodatkowe karty", ok: false, note: e.message });
    }
  }
  const bad = report.filter(r => !r.ok).length;
  showReport(bad ? `Zapisane, ale ${bad} ${bad == 1 ? "rzecz się nie udała" : "rzeczy się nie udały"}.` : "Zapisane i zastosowane. Najlepiej uruchom Betterbirda ponownie.", report);
}

form.addEventListener("submit", e => {
  e.preventDefault();
  applyAll(read()).catch(err => showReport("Nie udało się", [{ key: "Zapis ustawień", ok: false, note: err.message }]));
});

$("preset").addEventListener("click", async () => {
  const o = { ...PRESET, toolbarItems: toolbarOrder(PRESET.tbSelected), cardRows: 3 };
  if (isMac) o.hideMenubar = false;
  fill(o);
  applyAll(o).catch(err => showReport("Nie udało się", [{ key: "Ustawienie wyglądu", ok: false, note: err.message }]));
});

$("reset").addEventListener("click", async () => {
  if (!confirm("Przywrócić wygląd Betterbirda? Ustawienia dodatku zostaną cofnięte.")) return;
  try {
    const report = await browser.emlook.reset();
    await browser.runtime.sendMessage({ cmd: "resetExtras" });
    await browser.storage.local.remove("opts");
    fill(PRESET);
    showReport("Przywrócono wygląd Betterbirda. Uruchom program ponownie.", report);
  } catch (err) {
    showReport("Nie udało się", [{ key: "Przywracanie", ok: false, note: err.message }]);
  }
});

(async () => {
  const info = await browser.emlook.info();
  isMac = info.isMac;
  if (isMac) $("menubarLabel").hidden = true;
  const { opts } = await browser.storage.local.get("opts");
  const o = { ...PRESET, ...(opts || {}) };
  if (opts && !opts.doubleClick) o.doubleClick = opts.previewOnly === false ? "tab" : "none";
  if (opts && !opts.folderMode && opts.accountsOnly) o.folderMode = "all";
  fill(o);
  const start = tabs.find(t => t.id == "t-" + location.hash.slice(1)) || tabs[0];
  selectTab(start);
})();
