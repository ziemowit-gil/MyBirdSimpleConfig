const API = "https://api.todoist.com/api/v1";
const DEFAULTS = { token: "", projectId: "", projectName: "", dueString: "", includeBody: true };
const $ = (id) => document.getElementById(id);
const status = (text) => ($("status").textContent = text);

function setProjects(projects, selectedId) {
  const select = $("project");
  select.length = 1;
  for (const p of projects) select.add(new Option(p.name, p.id));
  select.value = selectedId || "";
}

async function fetchProjects(token) {
  const projects = [];
  let cursor = null;
  do {
    const url = new URL(`${API}/projects`);
    url.searchParams.set("limit", "200");
    if (cursor) url.searchParams.set("cursor", cursor);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(res.status === 401 || res.status === 403 ? "Token jest nieprawidłowy." : `Todoist odpowiedział ${res.status}.`);
    const data = await res.json();
    projects.push(...(Array.isArray(data) ? data : data.results || []));
    cursor = Array.isArray(data) ? null : data.next_cursor;
  } while (cursor);
  return projects;
}

async function save() {
  const select = $("project");
  await messenger.storage.local.set({
    token: $("token").value.trim(),
    projectId: select.value,
    projectName: select.value ? select.selectedOptions[0].textContent : "",
    dueString: $("dueString").value.trim(),
    includeBody: $("includeBody").checked,
  });
  status("Zapisano.");
}

messenger.storage.local.get(DEFAULTS).then((s) => {
  $("token").value = s.token;
  $("dueString").value = s.dueString;
  $("includeBody").checked = s.includeBody;
  if (s.projectId) setProjects([{ id: s.projectId, name: s.projectName || "Zapisany projekt" }], s.projectId);
});

for (const id of ["token", "project", "dueString", "includeBody"]) $(id).addEventListener("change", save);

$("loadProjects").addEventListener("click", async () => {
  const token = $("token").value.trim();
  if (!token) return status("Wpisz token.");
  status("Łączę z Todoist…");
  try {
    const projects = await fetchProjects(token);
    setProjects(projects, $("project").value);
    await save();
    status(`Token działa. Projektów: ${projects.length}.`);
  } catch (e) {
    status(`Błąd: ${e.message}`);
  }
});
