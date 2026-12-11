(function () {
  var failures = [];
  var timer;
  var mounted = false;
  function cleanPath(value) {
    try {
      var url = new URL(value, location.href);
      return url.origin === location.origin ? url.pathname : "";
    } catch (_) { return ""; }
  }
  function failedModule(error) {
    var message = String(error && (error.message || error) || "");
    var match = message.match(/https?:\/\/[^\s"'<>]+|\/(?:landing\/)?assets\/[^\s"'<>]+/);
    return match ? cleanPath(match[0]) : failures[0];
  }
  function show(kind, resource) {
    if (document.getElementById("anavaya-load-error")) return;
    if (!document.body) {
      document.addEventListener("DOMContentLoaded", function () { show(kind, resource); }, { once: true });
      return;
    }
    clearTimeout(timer);
    var curtain = document.getElementById("anavaya-preloader-curtain");
    if (curtain) curtain.remove();
    var page = document.createElement("section");
    page.id = "anavaya-load-error";
    page.setAttribute("role", "alert");
    page.style.cssText = "position:fixed;inset:0;z-index:2147483647;overflow:auto;background:#f7f5ef;color:#202923;display:grid;place-items:center;padding:24px;font:16px/1.6 Arial,sans-serif;box-sizing:border-box";
    var card = document.createElement("div");
    card.style.cssText = "width:100%;max-width:580px";
    var brand = document.createElement("p");
    brand.textContent = "ANAVAYA";
    brand.style.cssText = "letter-spacing:3px;font-size:12px;color:#746027";
    var title = document.createElement("h1");
    title.textContent = "This page could not finish loading";
    title.style.cssText = "font:normal 32px/1.2 Georgia,serif;margin:16px 0";
    var description = document.createElement("p");
    description.textContent = "A required part of the page failed to load. Reload to try again, or copy the details below when reporting the problem.";
    var retry = document.createElement("button");
    retry.textContent = "Reload page";
    retry.style.cssText = "padding:12px 18px;background:#17201e;color:white;border:0;border-radius:6px;font:inherit;cursor:pointer;margin-right:8px";
    retry.onclick = function () { location.reload(); };
    var copy = document.createElement("button");
    copy.textContent = "Copy error details";
    copy.style.cssText = "padding:12px 18px;background:white;color:#17201e;border:1px solid #b8bcaf;border-radius:6px;font:inherit;cursor:pointer";
    var details = document.createElement("details");
    details.open = true;
    details.style.marginTop = "24px";
    var summary = document.createElement("summary");
    summary.textContent = "Technical details";
    var report = document.createElement("pre");
    report.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.6 monospace;background:#ece9df;padding:16px;border-radius:6px";
    var lines = ["Anavaya page load failure", "Time (UTC) " + new Date().toISOString(), "Page " + location.pathname, "Failure " + kind];
    if (resource) lines.push("Resource " + resource);
    report.textContent = lines.join("\n");
    copy.onclick = function () {
      if (!navigator.clipboard) { copy.textContent = "Select and copy the details below"; return; }
      navigator.clipboard.writeText(report.textContent).then(function () {
        copy.textContent = "Details copied";
      }, function () { copy.textContent = "Select and copy the details below"; });
    };
    details.append(summary, report);
    card.append(brand, title, description, retry, copy, details);
    page.appendChild(card);
    document.body.appendChild(page);
    if (resource) {
      fetch(resource, { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(5000) }).then(function (response) {
        report.textContent += "\nResource check HTTP " + response.status;
      }, function () { report.textContent += "\nResource check failed to reach server"; });
    }
  }
  window.addEventListener("error", function (event) {
    var target = event.target;
    if (!target || !/^(SCRIPT|LINK)$/.test(target.tagName)) return;
    if (target.tagName === "LINK" && target.rel !== "stylesheet") return;
    var path = cleanPath(target.src || target.href);
    if (path) { failures.push(path); show("Required asset could not load", path); }
  }, true);
  window.addEventListener("unhandledrejection", function (event) {
    var message = String(event.reason && (event.reason.message || event.reason) || "");
    if (/dynamically imported module|importing a module|Loading chunk|module script/i.test(message)) {
      show("JavaScript module could not load", failedModule(event.reason));
    }
  });
  window.addEventListener("vite:preloadError", function (event) {
    show("JavaScript module could not load", failedModule(event.payload));
  });
  window.addEventListener("anavaya:hydrated", function () { mounted = true; clearTimeout(timer); });
  timer = setTimeout(function () { if (!mounted) show("Page startup timed out", failures[0]); }, 30000);
})();
