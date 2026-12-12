"use strict";

const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");

function applyColors() {
  browser.theme.update(EM_THEME[darkQuery.matches ? "dark" : "light"]).catch(console.error);
}

darkQuery.addEventListener("change", applyColors);
applyColors();
buildIconCss().then(css => browser.emicons.setCss(css)).catch(console.error);
