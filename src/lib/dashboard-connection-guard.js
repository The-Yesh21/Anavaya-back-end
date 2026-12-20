// Inlined into the HTML: stays available while the dashboard bundle is loading.
(function () {
  var phase = "loading";
  var delayed = false;
  var assetFailed = false;
  var timer;
  var card;
  var title;
  var description;
  var connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;

  function pending() { return phase === "loading" || phase === "verifying"; }
  function weakConnection() {
    return connection && (/^(slow-2g|2g)$/.test(connection.effectiveType) ||
      (typeof connection.downlink === "number" && connection.downlink > 0 && connection.downlink < 1));
  }
  function render() {
    if (!document.body) return;
    var heading;
    var detail;
    if (navigator.onLine === false) {
      heading = "You’re offline";
      detail = "The dashboard cannot reach the server. Reconnect to the internet, then reload the page.";
    } else if (pending() && weakConnection()) {
      heading = "Your internet connection may be too slow";
      detail = "The browser reports a slow connection. The dashboard may take longer to load. Try a stronger Wi-Fi or mobile-data connection.";
    } else if (assetFailed) {
      heading = "Dashboard files could not load";
      detail = "Check your connection and reload. A required file or the server may also be unavailable.";
    } else if (pending() && delayed) {
      heading = "Dashboard is taking longer to load";
      detail = "Your connection may be slow, or the server may still be starting. You can keep waiting or reload the page.";
    }
    if (!heading) {
      if (card) card.hidden = true;
      return;
    }
    if (!card) {
      var style = document.createElement("style");
      style.textContent = "#anavaya-connection-notice{position:fixed;z-index:2147483000;bottom:16px;left:50%;transform:translateX(-50%);box-sizing:border-box;width:calc(100% - 32px);max-width:620px;padding:16px 18px;border:1px solid #c3a35f;border-radius:12px;background:#fff8e8;color:#372a12;box-shadow:0 8px 32px #0002;font:14px/1.5 system-ui,sans-serif;display:flex;align-items:center;gap:16px}#anavaya-connection-notice[hidden]{display:none}#anavaya-connection-notice strong{display:block;font-size:15px}#anavaya-connection-notice p{margin:4px 0 0;overflow-wrap:anywhere}#anavaya-connection-notice button{flex-shrink:0;min-height:44px;padding:8px 14px;border:1px solid currentColor;border-radius:8px;background:transparent;color:inherit;font:inherit;cursor:pointer}#anavaya-connection-notice button:focus-visible{outline:3px solid #8c6d27;outline-offset:3px}html[data-theme=dark] #anavaya-connection-notice{background:#2b2417;color:#f8e8c2;border-color:#987a3e}@media(max-width:480px){#anavaya-connection-notice{align-items:stretch;flex-direction:column;gap:10px;padding:12px 14px;max-height:60vh;overflow:auto}}";
      document.head.appendChild(style);
      card = document.createElement("aside");
      card.id = "anavaya-connection-notice";
      card.setAttribute("role", "status");
      card.setAttribute("aria-live", "polite");
      card.setAttribute("aria-atomic", "true");
      var copy = document.createElement("div");
      title = document.createElement("strong");
      description = document.createElement("p");
      copy.append(title, description);
      var retry = document.createElement("button");
      retry.type = "button";
      retry.textContent = "Reload page";
      retry.onclick = function () { location.reload(); };
      card.append(copy, retry);
      document.body.appendChild(card);
    }
    title.textContent = heading;
    description.textContent = detail;
    card.hidden = false;
  }
  function startTimer() {
    clearTimeout(timer);
    delayed = false;
    if (pending()) timer = setTimeout(function () { delayed = true; render(); }, 8000);
    render();
  }
  window.addEventListener("anavaya:dashboard-state", function (event) {
    var next = event.detail && event.detail.phase;
    if (!["loading", "verifying", "ready", "error"].includes(next)) return;
    if (next === phase) return;
    phase = next;
    // Explicit app/auth errors own their messages; avoid blaming connection speed.
    assetFailed = false;
    startTimer();
  });
  window.addEventListener("offline", render);
  window.addEventListener("online", function () { startTimer(); });
  if (connection && connection.addEventListener) connection.addEventListener("change", render);
  window.addEventListener("error", function (event) {
    var target = event.target;
    if (target && (target.tagName === "SCRIPT" ||
      (target.tagName === "LINK" && target.rel === "stylesheet")) &&
      /\/dashboard-assets\//.test(target.src || target.href || "")) {
      assetFailed = true;
      render();
    }
  }, true);
  window.addEventListener("vite:preloadError", function () { assetFailed = true; render(); });
  window.addEventListener("unhandledrejection", function (event) {
    var message = String(event.reason && (event.reason.message || event.reason) || "");
    if (/dynamically imported module|importing a module|Loading chunk|module script/i.test(message)) {
      assetFailed = true;
      render();
    }
  });
  document.addEventListener("DOMContentLoaded", render, { once: true });
  startTimer();
})();
