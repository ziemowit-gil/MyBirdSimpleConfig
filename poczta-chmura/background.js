"use strict";

const uploads = new Map();
const aborts = new Map();

async function mkcol(c, url) {
  const res = await fetch(url, { method: "MKCOL", headers: { Authorization: basicAuth(c.username, c.password) } });
  if (!res.ok && res.status != 405) {
    throw new Error(`Nie udało się utworzyć folderu (${res.status}).`);
  }
}

function isoDate(d) {
  return d.toISOString().slice(0, 10);
}

browser.cloudFile.onFileUpload.addListener(async (account, fileInfo) => {
  const c = await getCloud();
  if (!c.username || !c.password) {
    return { error: "Najpierw podaj login i hasło aplikacji w ustawieniach dodatku." };
  }
  const server = cleanServer(c.server);
  const root = `${server}/remote.php/dav/files/${encodeURIComponent(c.username)}`;
  const stamp = `${isoDate(new Date())}_${Date.now().toString(36)}`;
  const relDir = `${c.folder || DEFAULT_FOLDER}/${stamp}`;
  const ctrl = new AbortController();
  aborts.set(fileInfo.id, ctrl);
  try {
    await mkcol(c, `${root}/${davPath(c.folder || DEFAULT_FOLDER)}`);
    await mkcol(c, `${root}/${davPath(relDir)}`);
    const put = await fetch(`${root}/${davPath(relDir, fileInfo.name)}`, {
      method: "PUT",
      headers: { Authorization: basicAuth(c.username, c.password) },
      body: fileInfo.data,
      signal: ctrl.signal,
    });
    if (!put.ok) {
      return { error: `Wysyłanie nie powiodło się (${put.status}).` };
    }

    const body = new URLSearchParams({
      path: `/${relDir}/${fileInfo.name}`,
      shareType: "3",
      permissions: "1",
    });
    let expiry = null;
    if (Number(c.expiryDays) > 0) {
      expiry = new Date(Date.now() + Number(c.expiryDays) * 86400000);
      body.set("expireDate", isoDate(expiry));
    }
    const share = await fetch(`${server}/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json`, {
      method: "POST",
      headers: {
        Authorization: basicAuth(c.username, c.password),
        "OCS-APIRequest": "true",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
      signal: ctrl.signal,
    });
    const data = await share.json().catch(() => null);
    const url = data?.ocs?.data?.url;
    if (!share.ok || !url) {
      return { error: `Plik jest w chmurze, ale nie udało się utworzyć linku (${share.status}).` };
    }
    uploads.set(fileInfo.id, { dir: relDir, shareId: data.ocs.data.id });
    const templateInfo = {
      service_name: "Chmura FEER",
      service_url: server,
    };
    if (expiry) {
      templateInfo.download_expiry_date = { timestamp: expiry.getTime() };
    }
    return { url, templateInfo };
  } catch (e) {
    if (e.name == "AbortError") {
      return { aborted: true };
    }
    return { error: `Błąd połączenia z chmurą: ${e.message}` };
  } finally {
    aborts.delete(fileInfo.id);
  }
});

browser.cloudFile.onFileUploadAbort.addListener((account, fileId) => {
  aborts.get(fileId)?.abort();
});

browser.cloudFile.onFileDeleted.addListener(async (account, fileId) => {
  const u = uploads.get(fileId);
  if (!u) return;
  const c = await getCloud();
  const root = `${cleanServer(c.server)}/remote.php/dav/files/${encodeURIComponent(c.username)}`;
  await fetch(`${root}/${davPath(u.dir)}`, {
    method: "DELETE",
    headers: { Authorization: basicAuth(c.username, c.password) },
  }).catch(console.error);
  uploads.delete(fileId);
});

async function markConfigured() {
  const c = await getCloud();
  const ok = !!(c.username && c.password);
  for (const acc of await browser.cloudFile.getAllAccounts()) {
    await browser.cloudFile.updateAccount(acc.id, { configured: ok });
  }
}

browser.cloudFile.onAccountAdded.addListener(markConfigured);
browser.storage.onChanged.addListener(changes => {
  if (changes.cloud) markConfigured();
});
markConfigured();

browser.runtime.onInstalled.addListener(({ reason }) => {
  if (reason == "install") browser.runtime.openOptionsPage();
});
browser.browserAction.onClicked.addListener(() => browser.runtime.openOptionsPage());
