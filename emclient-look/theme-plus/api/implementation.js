"use strict";

var { ExtensionCommon } = ChromeUtils.importESModule("resource://gre/modules/ExtensionCommon.sys.mjs");

let sheet = null;

function setCss(css) {
  const sss = Cc["@mozilla.org/content/style-sheet-service;1"].getService(Ci.nsIStyleSheetService);
  if (sheet && sss.sheetRegistered(sheet, sss.USER_SHEET)) {
    sss.unregisterSheet(sheet, sss.USER_SHEET);
  }
  sheet = null;
  if (typeof css == "string" && css.startsWith("@-moz-document")) {
    sheet = Services.io.newURI("data:text/css;charset=utf-8," + encodeURIComponent(css));
    sss.loadAndRegisterSheet(sheet, sss.USER_SHEET);
  }
}

var emicons = class extends ExtensionCommon.ExtensionAPI {
  onShutdown(isAppShutdown) {
    if (!isAppShutdown) {
      setCss("");
    }
  }

  getAPI() {
    return { emicons: { setCss: async css => setCss(css) } };
  }
};
