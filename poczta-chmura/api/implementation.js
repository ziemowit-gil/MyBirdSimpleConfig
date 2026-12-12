"use strict";

var { ExtensionCommon } = ChromeUtils.importESModule("resource://gre/modules/ExtensionCommon.sys.mjs");
var { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");

async function connectCloud(o) {
  const username = String(o?.username || "").trim();
  const password = String(o?.password || "");
  const server = String(o?.server || "https://atlas.feer.org.pl").trim().replace(/\/+$/, "");
  if (!username || !password) {
    throw new Error("Podaj login i hasło aplikacji.");
  }
  if (!/^https:\/\//.test(server)) {
    throw new Error("Adres serwera musi zaczynać się od https://");
  }
  const dav = `${server}/remote.php/dav`;
  const out = { books: [], calendars: [], errors: [] };

  if (o.contacts !== false) {
    try {
      const { CardDAVUtils } = ChromeUtils.importESModule("resource:///modules/CardDAVUtils.sys.mjs");
      const existing = new Set(
        MailServices.ab.directories.map(d => {
          try {
            return d.getStringValue("carddav.url", "");
          } catch (e) {
            return "";
          }
        })
      );
      const found = await CardDAVUtils.detectAddressBooks(username, password, dav, false, true);
      for (const b of found) {
        if (existing.has(b.url.href)) {
          continue;
        }
        b.create();
        out.books.push(b.name);
      }
    } catch (e) {
      out.errors.push(`Kontakty: ${e.message || e}`);
    }
  }

  if (o.calendars !== false) {
    try {
      const { cal } = ChromeUtils.importESModule("resource:///modules/calendar/calUtils.sys.mjs");
      const existing = new Set(cal.manager.getCalendars().map(c => c.uri.spec));
      const result = await cal.provider.detection.detect(username, password, dav, true, [], {});
      const list = result.get("caldav") || [...result.values()].flat();
      for (const c of list) {
        if (existing.has(c.uri.spec)) {
          continue;
        }
        cal.manager.registerCalendar(c);
        out.calendars.push(c.name);
      }
    } catch (e) {
      out.errors.push(`Kalendarze: ${e.message || e}`);
    }
  }
  return out;
}

async function createDpoczta(o) {
  const email = String(o?.email || "").trim().toLowerCase();
  const name = String(o?.name || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Nieprawidłowy adres e-mail.");
  }
  const existing = MailServices.accounts.findServer(email, "imap.dpoczta.pl", "imap");
  if (existing) {
    return { created: false, message: `Konto ${email} już istnieje.` };
  }

  const { AccountConfig } = ChromeUtils.importESModule("resource:///modules/accountcreation/AccountConfig.sys.mjs");
  const { CreateInBackend } = ChromeUtils.importESModule("resource:///modules/accountcreation/CreateInBackend.sys.mjs");

  const config = new AccountConfig();
  config.source = AccountConfig.kSourceUser;
  config.displayName = email;
  config.identity.realname = name || email;
  config.identity.emailAddress = email;

  Object.assign(config.incoming, {
    type: "imap",
    hostname: "imap.dpoczta.pl",
    port: 993,
    socketType: Ci.nsMsgSocketType.SSL,
    auth: Ci.nsMsgAuthMethod.passwordCleartext,
    username: email,
    password: null,
  });
  Object.assign(config.outgoing, {
    type: "smtp",
    hostname: "smtp.dpoczta.pl",
    port: 587,
    socketType: Ci.nsMsgSocketType.alwaysSTARTTLS,
    auth: Ci.nsMsgAuthMethod.passwordCleartext,
    username: email,
    password: null,
    addThisServer: true,
  });

  const existingOut = CreateInBackend.checkOutgoingServerAlreadyExists(config);
  if (existingOut) {
    config.outgoing.existingServerKey = existingOut.key;
  }

  const account = await CreateInBackend.createAccountInBackend(config);
  return {
    created: true,
    message: `Dodano konto ${email}. Betterbird zapyta o hasło przy pierwszym pobraniu poczty.`,
  };
}

function setSignature(o) {
  const email = String(o?.email || "").trim().toLowerCase();
  const html = String(o?.html || "");
  let count = 0;
  for (const id of MailServices.accounts.allIdentities) {
    if ((id.email || "").toLowerCase() != email) {
      continue;
    }
    id.htmlSigFormat = true;
    id.htmlSigText = html;
    id.attachSignature = false;
    id.sigOnReply = true;
    id.sigOnForward = true;
    count++;
  }
  return count;
}

function listDpoczta() {
  return MailServices.accounts.accounts
    .map(a => a.incomingServer)
    .filter(s => s?.hostName == "imap.dpoczta.pl")
    .map(s => s.username);
}

var feercloud = class extends ExtensionCommon.ExtensionAPI {
  getAPI() {
    return {
      feercloud: {
        createDpoczta: opts => createDpoczta(opts),
        connectCloud: opts => connectCloud(opts),
        listDpoczta: async () => listDpoczta(),
        setSignature: async opts => setSignature(opts),
      },
    };
  }
};
