"use strict";

async function buildIconCss() {
  const map = await (await fetch(browser.runtime.getURL("icons/map.json"))).json();
  const base = browser.runtime.getURL("icons/fluent/");
  const decls = Object.entries(map)
    .map(([name, file]) => `    --icon-${name}: url("${base}${file}") !important;`)
    .join("\n");
  const scopes = [
    'url-prefix("chrome://messenger/")',
    'url-prefix("chrome://calendar/")',
    'url("about:3pane")',
    'url("about:message")',
    'url("about:addressbook")',
  ].join(", ");
  return `@-moz-document ${scopes} {\n  :root, :root[uidensity] {\n${decls}\n  }\n}\n`;
}

async function withIcons(opts) {
  const o = { ...opts };
  if (o.fluentIcons) {
    try {
      o.iconsCss = await buildIconCss();
    } catch (e) {
      console.error("ikony", e);
    }
  }
  return o;
}
