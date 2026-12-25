// Runs before the first paint so the page never flashes the wrong theme.
(function () {
  var t = "system";
  try { t = JSON.parse(localStorage.getItem("gtm.prefs") || "{}").theme || t; } catch (e) { /* storage may be blocked */ }
  if (t === "system") t = matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  document.documentElement.dataset.theme = t;
})();
