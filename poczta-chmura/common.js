"use strict";

const DEFAULT_SERVER = "https://atlas.feer.org.pl";
const DEFAULT_FOLDER = "Załączniki z poczty";

async function getCloud() {
  const { cloud } = await browser.storage.local.get("cloud");
  return {
    server: DEFAULT_SERVER,
    username: "",
    password: "",
    folder: DEFAULT_FOLDER,
    expiryDays: 30,
    ...(cloud || {}),
  };
}

async function setCloud(patch) {
  const cur = await getCloud();
  await browser.storage.local.set({ cloud: { ...cur, ...patch } });
}

function cleanServer(s) {
  return String(s || "").trim().replace(/\/+$/, "");
}

function basicAuth(user, pass) {
  const bytes = new TextEncoder().encode(`${user}:${pass}`);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return "Basic " + btoa(bin);
}

function davPath(...parts) {
  return parts
    .flatMap(p => String(p).split("/"))
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/");
}

async function testCloud(c) {
  const res = await fetch(`${cleanServer(c.server)}/ocs/v2.php/cloud/user?format=json`, {
    headers: { Authorization: basicAuth(c.username, c.password), "OCS-APIRequest": "true" },
  });
  if (res.status == 401) throw new Error("Zły login albo hasło aplikacji.");
  if (!res.ok) throw new Error(`Serwer odpowiedział ${res.status}.`);
  const data = await res.json();
  return data?.ocs?.data?.["display-name"] || data?.ocs?.data?.id || c.username;
}
