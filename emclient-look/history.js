"use strict";

const PAGE = 50;
const CAP = 600;
const SKIP_FOLDERS = new Set(["trash", "junk", "drafts", "templates", "outbox"]);

const $ = id => document.getElementById(id);
const who = $("who");
const suggest = $("suggest");
const list = $("list");
const state = $("state");
const filter = $("filter");
const dir = $("dir");
const more = $("more");

const dateFmt = new Intl.DateTimeFormat("pl-PL", { weekday: "short", day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });

let person = null;
let all = [];
let shown = [];
let rendered = 0;
let withAttachments = new Set();
let bodyHits = null;
let photoUrl = null;
const snippets = new Map();
const params = new URLSearchParams(location.search);
const PANEL = params.has("panel");
let loadGen = 0;
let holdUntil = 0;

function parseAddr(s) {
  const m = /^\s*"?(.*?)"?\s*<([^>]+)>\s*$/.exec(s || "");
  return m ? { name: m[1].trim(), email: m[2].trim().toLowerCase() } : { name: "", email: String(s || "").trim().toLowerCase() };
}

function initials(name, email) {
  const src = (name || email.split("@")[0] || "?").replace(/[^\p{L}\p{N} ._-]/gu, "");
  const parts = src.split(/[ ._-]+/).filter(Boolean);
  return ((parts[0]?.[0] || "?") + (parts.length > 1 ? parts.at(-1)[0] : "")).toUpperCase();
}

function hue(s) {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.codePointAt(0)) % 360;
  return h;
}

function avatar(el, name, email, url) {
  el.textContent = "";
  el.style.backgroundImage = "";
  if (url) {
    el.style.backgroundImage = `url("${url}")`;
    el.style.backgroundColor = "transparent";
  } else {
    el.textContent = initials(name, email);
    el.style.backgroundColor = `hsl(${hue(email || name)} 55% 33%)`;
  }
}

function contactInfo(c) {
  const p = c.properties || {};
  let email = p.PrimaryEmail || p.SecondEmail || "";
  if (!email && c.vCard) {
    email = (/^EMAIL[^:]*:(.+)$/im.exec(c.vCard) || [])[1] || "";
  }
  const name = p.DisplayName || [p.FirstName, p.LastName].filter(Boolean).join(" ") || "";
  return { id: c.id, name: name.trim(), email: email.trim().toLowerCase() };
}

async function findContact(email) {
  try {
    const res = await browser.contacts.quickSearch(email);
    return res.map(contactInfo).find(c => c.email == email) || null;
  } catch (e) {
    return null;
  }
}

async function contactPhoto(id) {
  try {
    const file = await browser.contacts.getPhoto(id);
    return file ? URL.createObjectURL(file) : null;
  } catch (e) {
    return null;
  }
}

async function queryAll(info, cap = CAP) {
  let page = await browser.messages.query({ ...info, messagesPerPage: 100 });
  const out = [...(page?.messages || [])];
  while (page?.id && out.length < cap) {
    page = await browser.messages.continueList(page.id);
    out.push(...(page?.messages || []));
  }
  if (page?.id && browser.messages.abortList) {
    browser.messages.abortList(page.id).catch(() => {});
  }
  return out;
}

function keep(m) {
  const t = m.folder?.type || (m.folder?.specialUse || [])[0];
  return !m.junk && !SKIP_FOLDERS.has(t);
}

function merge(...lists) {
  const byId = new Map();
  for (const m of lists.flat()) {
    if (!keep(m)) continue;
    const key = m.headerMessageId || `id:${m.id}`;
    if (!byId.has(key)) byId.set(key, m);
  }
  return [...byId.values()].sort((a, b) => new Date(b.date) - new Date(a.date));
}

function isFromPerson(m) {
  return parseAddr(m.author).email == person.email;
}

function plain(text, isHtml) {
  if (isHtml) {
    const doc = new DOMParser().parseFromString(text, "text/html");
    doc.querySelectorAll("blockquote, style, script").forEach(n => n.remove());
    text = doc.body?.textContent || "";
  }
  return text
    .split(/\r?\n/)
    .filter(l => !/^\s*>/.test(l) && !/^(On|W dniu|Dnia) .+(wrote|napisał|napisała|pisze):\s*$/i.test(l.trim()))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 260);
}

async function loadSnippet(m, el) {
  if (snippets.has(m.id)) {
    el.textContent = snippets.get(m.id);
    return;
  }
  let s = "";
  try {
    if (browser.messages.listInlineTextParts) {
      const parts = await browser.messages.listInlineTextParts(m.id);
      const p = parts.find(x => x.contentType == "text/plain") || parts[0];
      if (p) s = plain(p.content, p.contentType == "text/html");
    }
  } catch (e) {
    s = "";
  }
  snippets.set(m.id, s);
  el.textContent = s;
}

const io = new IntersectionObserver(entries => {
  for (const e of entries) {
    if (e.isIntersecting) {
      io.unobserve(e.target);
      const m = e.target._msg;
      loadSnippet(m, e.target.querySelector(".snip"));
    }
  }
}, { rootMargin: "300px" });

async function openMessage(m) {
  holdUntil = Date.now() + 2000;
  try {
    const [tab] = await browser.tabs.query({ mailTab: true, windowType: "normal" });
    if (tab) {
      await browser.mailTabs.setSelectedMessages(tab.id, [m.id]);
      await browser.tabs.update(tab.id, { active: true });
      await browser.windows.update(tab.windowId, { focused: true });
      return;
    }
  } catch (err) {
    // Fall back to a tab below.
  }
  browser.messageDisplay.open({ messageId: m.id, location: "tab" }).catch(err => {
    state.textContent = `Nie udało się otworzyć wiadomości: ${err.message}`;
  });
}

function itemFor(m) {
  const from = parseAddr(m.author);
  const li = document.createElement("li");
  li._msg = m;
  li.tabIndex = 0;
  if (!m.read) li.classList.add("unread");

  const av = document.createElement("div");
  av.className = "avatar";
  av.setAttribute("aria-hidden", "true");
  avatar(av, from.name, from.email, from.email == person.email ? photoUrl : null);

  const body = document.createElement("div");
  body.className = "body";
  const subj = document.createElement("p");
  subj.className = "subj";
  subj.textContent = m.subject || "(bez tematu)";

  const line = document.createElement("div");
  line.className = "line";
  const left = document.createElement("div");
  const fromEl = document.createElement("span");
  fromEl.className = "from";
  fromEl.textContent = from.name || from.email;
  left.append(fromEl);
  if (!isFromPerson(m)) {
    const to = document.createElement("span");
    to.className = "to";
    to.textContent = ` do ${person.name || person.email}`;
    left.append(to);
  }
  const date = document.createElement("time");
  date.className = "date";
  date.dateTime = new Date(m.date).toISOString();
  date.textContent = dateFmt.format(new Date(m.date));
  line.append(left, date);

  const snip = document.createElement("p");
  snip.className = "snip";
  const meta = document.createElement("div");
  meta.className = "meta";
  const bits = [];
  if (withAttachments.has(m.id)) bits.push("📎 załączniki");
  if (m.folder?.name) bits.push(m.folder.name);
  meta.textContent = bits.join(" · ");

  body.append(subj, line, snip, meta);
  li.append(av, body);
  li.setAttribute("aria-label", `${m.subject || "bez tematu"}, od ${from.name || from.email}, ${date.textContent}${m.read ? "" : ", nieprzeczytana"}`);
  li.addEventListener("click", () => openMessage(m));
  li.addEventListener("keydown", e => {
    if (e.key == "Enter" || e.key == " ") {
      e.preventDefault();
      openMessage(m);
    }
  });
  io.observe(li);
  return li;
}

function applyFilter() {
  const term = filter.value.trim().toLowerCase();
  const d = dir.value;
  shown = all.filter(m => {
    if (d == "in" && !isFromPerson(m)) return false;
    if (d == "out" && isFromPerson(m)) return false;
    if (d == "att" && !withAttachments.has(m.id)) return false;
    if (!term) return true;
    const hay = `${m.subject} ${m.author} ${(m.recipients || []).join(" ")} ${snippets.get(m.id) || ""}`.toLowerCase();
    return hay.includes(term) || (bodyHits?.has(m.id) ?? false);
  });
  list.replaceChildren();
  rendered = 0;
  renderMore();
}

function renderMore() {
  const frag = document.createDocumentFragment();
  for (const m of shown.slice(rendered, rendered + PAGE)) frag.append(itemFor(m));
  list.append(frag);
  rendered = Math.min(shown.length, rendered + PAGE);
  more.hidden = rendered >= shown.length;
  state.textContent = shown.length
    ? `Wiadomości: ${shown.length}${all.length >= CAP ? ` (pokazuję ostatnie ${CAP} w każdym kierunku)` : ""}.`
    : "Brak wiadomości dla tego filtru.";
}

let bodyTimer = null;
filter.addEventListener("input", () => {
  bodyHits = null;
  applyFilter();
  clearTimeout(bodyTimer);
  const term = filter.value.trim();
  if (term.length < 3 || !person) return;
  bodyTimer = setTimeout(async () => {
    try {
      const [a, b] = await Promise.all([
        queryAll({ author: person.email, fullText: term }, 300),
        queryAll({ recipients: person.email, fullText: term }, 300),
      ]);
      if (filter.value.trim() != term) return;
      bodyHits = new Set([...a, ...b].map(m => m.id));
      applyFilter();
    } catch (e) {}
  }, 500);
});
dir.addEventListener("change", applyFilter);
more.addEventListener("click", () => {
  const first = rendered;
  renderMore();
  list.children[first]?.focus();
});

async function loadPerson(email, name) {
  email = email.trim().toLowerCase();
  const gen = ++loadGen;
  person = { email, name: name || "" };
  history.replaceState(null, "", `?${PANEL ? "panel=1&" : ""}email=${encodeURIComponent(email)}${name ? `&name=${encodeURIComponent(name)}` : ""}`);
  hideSuggest();
  list.replaceChildren();
  more.hidden = true;
  filter.value = "";
  bodyHits = null;
  withAttachments = new Set();
  if (photoUrl) URL.revokeObjectURL(photoUrl);
  photoUrl = null;

  const contact = await findContact(email);
  if (gen != loadGen) return;
  if (contact) {
    person.name = person.name || contact.name;
    const photo = await contactPhoto(contact.id);
    if (gen != loadGen) {
      if (photo) URL.revokeObjectURL(photo);
      return;
    }
    photoUrl = photo;
  }
  $("person").hidden = false;
  $("tools").hidden = false;
  $("pName").textContent = person.name || email;
  $("pEmail").textContent = email;
  avatar($("pAvatar"), person.name, email, photoUrl);
  document.title = `Historia: ${person.name || email}`;

  state.textContent = "Szukam wiadomości…";
  try {
    const [inc, out] = await Promise.all([
      queryAll({ author: email }),
      queryAll({ recipients: email }),
    ]);
    if (gen != loadGen) return;
    all = merge(inc, out);
    applyFilter();
    const [ai, ao] = await Promise.all([
      queryAll({ author: email, attachment: true }, 300),
      queryAll({ recipients: email, attachment: true }, 300),
    ]);
    if (gen != loadGen) return;
    withAttachments = new Set([...ai, ...ao].map(m => m.id));
    for (const li of list.children) {
      const m = li._msg;
      if (withAttachments.has(m.id)) {
        const meta = li.querySelector(".meta");
        meta.textContent = ["📎 załączniki", m.folder?.name].filter(Boolean).join(" · ");
      }
    }
  } catch (e) {
    if (gen != loadGen) return;
    state.textContent = `Błąd wyszukiwania: ${e.message}`;
  }
}

// Wybór osoby
let sugItems = [];
let sugIndex = -1;
let sugTimer = null;

function hideSuggest() {
  suggest.hidden = true;
  who.removeAttribute("aria-activedescendant");
  who.setAttribute("aria-expanded", "false");
  sugIndex = -1;
}

function markSuggest() {
  [...suggest.children].forEach((li, i) => li.setAttribute("aria-selected", String(i == sugIndex)));
  if (sugIndex >= 0) who.setAttribute("aria-activedescendant", `sug-${sugIndex}`);
}

who.addEventListener("input", () => {
  $("who-err").hidden = true;
  who.removeAttribute("aria-invalid");
  clearTimeout(sugTimer);
  const q = who.value.trim();
  if (q.length < 2) return hideSuggest();
  sugTimer = setTimeout(async () => {
    let res = [];
    try {
      res = (await browser.contacts.quickSearch(q)).map(contactInfo).filter(c => c.email);
    } catch (e) {}
    sugItems = res.slice(0, 8);
    suggest.replaceChildren();
    sugItems.forEach((c, i) => {
      const li = document.createElement("li");
      li.id = `sug-${i}`;
      li.setAttribute("role", "option");
      const av = document.createElement("div");
      av.className = "avatar small";
      av.setAttribute("aria-hidden", "true");
      avatar(av, c.name, c.email, null);
      const t = document.createElement("span");
      t.textContent = c.name ? `${c.name} <${c.email}>` : c.email;
      li.append(av, t);
      li.addEventListener("mousedown", e => {
        e.preventDefault();
        who.value = c.email;
        loadPerson(c.email, c.name);
      });
      suggest.append(li);
    });
    suggest.hidden = !sugItems.length;
    who.setAttribute("aria-expanded", String(!!sugItems.length));
    sugIndex = -1;
  }, 250);
});

who.addEventListener("keydown", e => {
  if (suggest.hidden) return;
  if (e.key == "ArrowDown" || e.key == "ArrowUp") {
    e.preventDefault();
    const n = sugItems.length;
    sugIndex = (sugIndex + (e.key == "ArrowDown" ? 1 : -1) + n) % n;
    markSuggest();
  } else if (e.key == "Escape") {
    hideSuggest();
  } else if (e.key == "Enter" && sugIndex >= 0) {
    e.preventDefault();
    const c = sugItems[sugIndex];
    who.value = c.email;
    loadPerson(c.email, c.name);
  }
});
who.addEventListener("blur", () => setTimeout(hideSuggest, 150));

$("pick").addEventListener("submit", async e => {
  e.preventDefault();
  const v = who.value.trim();
  const parsed = parseAddr(v);
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parsed.email)) {
    return loadPerson(parsed.email, parsed.name);
  }
  if (sugItems.length) {
    who.value = sugItems[0].email;
    return loadPerson(sugItems[0].email, sugItems[0].name);
  }
  $("who-err").textContent = "Nie znalazłem takiej osoby w kontaktach. Wpisz pełny adres e-mail.";
  $("who-err").hidden = false;
  who.setAttribute("aria-invalid", "true");
  who.focus();
});

$("openOptions").addEventListener("click", e => {
  e.preventDefault();
  browser.runtime.openOptionsPage();
});

if (PANEL) {
  document.documentElement.classList.add("panel");
  $("closePanel").hidden = false;
  $("closePanel").addEventListener("click", () => {
    browser.runtime.sendMessage({ cmd: "historyClose" }).catch(console.error);
  });
  browser.runtime.onMessage.addListener(msg => {
    if (msg?.cmd != "historyPerson" || !msg.email) return;
    if (!msg.force && Date.now() < holdUntil) return;
    const email = msg.email.trim().toLowerCase();
    if (email == person?.email) return;
    who.value = email;
    loadPerson(email, msg.name || "");
  });
}

if (params.get("email")) {
  who.value = params.get("email");
  loadPerson(params.get("email"), params.get("name") || "");
} else if (PANEL) {
  state.textContent = "Zaznacz wiadomość, żeby zobaczyć korespondencję z jej nadawcą.";
  browser.runtime.sendMessage({ cmd: "historyCurrent" }).then(addr => {
    if (addr?.email && !person) {
      who.value = addr.email;
      loadPerson(addr.email, addr.name || "");
    }
  }).catch(() => {});
} else {
  who.focus();
  state.textContent = "Wpisz osobę, żeby zobaczyć całą korespondencję z nią.";
}
