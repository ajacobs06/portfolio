// The shell around the dashboard: starts Python in a worker, scales the screen, and bridges the two.
(() => {
  const $ = (id) => document.getElementById(id);
  const base = new URL(".", document.currentScript.src);
  const START_TIMEOUT = 60_000;
  const BELOW = 88; // the button row under the screen
  const subscribers = new Set();
  const waiting = new Map();
  let worker, latest = null, broken = false, nextId = 0, failed = false;
  // Inside a panel on the portfolio (?embed=1): no page heading, and the frame grows to fit.
  const host = new URLSearchParams(location.search).has("embed") ? window.frameElement : null;
  if (host) {
    document.documentElement.classList.add("embed");
    new ResizeObserver(() => { host.style.height = `${Math.ceil($("demo").getBoundingClientRect().height)}px`; }).observe($("demo"));
  }

  function fail(reason) {
    if (failed) return;
    failed = true;
    console.error("demo failed:", reason);
    worker?.terminate();
    $("stage").hidden = true;
    $("fallback-img").src = new URL("fallback.png", base).href;
    $("fallback").hidden = false;
  }

  // What shim.js, inside the dashboard's frame, talks to.
  window.rackdashDemo = {
    request(method, path) {
      return new Promise((resolve) => {
        const id = ++nextId;
        waiting.set(id, resolve);
        worker.postMessage({ type: "request", id, method, path });
      });
    },
    subscribe(fn) {
      subscribers.add(fn);
      if (latest !== null) queueMicrotask(() => subscribers.has(fn) && fn("state", latest));
      return () => subscribers.delete(fn);
    },
  };
  const publish = (kind, data) => subscribers.forEach((fn) => fn(kind, data));

  function fit() {
    if ($("stage").hidden) return;
    const width = $("stage").clientWidth;
    // Fit the screen and the button under it into the window without scrolling, where there's room.
    const above = $("frame").getBoundingClientRect().top + window.scrollY;
    // In a panel the frame grows with the page, so only the width limits the screen.
    const room = host ? 600 : Math.max(window.innerHeight - above - BELOW, 240);
    const scale = Math.min(1, width / 1024, room / 600);
    $("frame").style.width = `${1024 * scale}px`;
    $("frame").style.height = `${600 * scale}px`;
    $("screen").style.transform = `scale(${scale})`;
  }
  window.addEventListener("resize", fit);

  function ready() {
    // Only now, so the dashboard never shows "backend unreachable" while Python loads.
    // The picture stays up until the dashboard has drawn over it.
    $("screen").addEventListener("load", () => { $("cover").hidden = true; $("poster").hidden = true; }, { once: true });
    $("screen").src = new URL("screen/index.html", base).href + location.hash;
    $("screen").hidden = false;
    $("break").disabled = false;
    fit();
  }

  function notify(title, message) {
    const item = document.createElement("li");
    item.textContent = `${title}: ${message}`;
    $("notes").prepend(item);
    while ($("notes").children.length > 3) $("notes").lastElementChild.remove();
  }

  $("break").addEventListener("click", () => worker.postMessage({ type: "force", status: broken ? "ok" : "down" }));

  if (typeof WebAssembly !== "object" || typeof Worker !== "function") return fail("browser too old");
  fit();

  // Nothing heavy downloads until the visitor asks for it.
  function start() {
    $("start").hidden = true;
    $("loading").hidden = false;
    const timer = setTimeout(() => fail("timed out"), START_TIMEOUT);
    try {
      worker = new Worker(new URL("worker.js", base), { type: "module" });
    } catch (e) {
      clearTimeout(timer);
      return fail(e); // some locked-down browsers refuse outright
    }
    worker.onerror = (e) => fail(e.message || "worker did not start");
    worker.onmessage = ({ data }) => {
      switch (data.type) {
        case "progress": $("stage-name").textContent = data.stage; break;
        case "ready": clearTimeout(timer); ready(); break;
        case "error": clearTimeout(timer); fail(data.message); break;
        case "state": latest = data.data; publish("state", latest); break;
        case "ping": publish("ping", ""); break;
        case "notify": notify(data.title, data.message); break;
        case "broken": broken = data.value; $("break").textContent = broken ? "Fix it" : "Break something"; break;
        case "reply": waiting.get(data.id)?.({ status: data.status, body: data.body }); waiting.delete(data.id); break;
      }
    };
  }
  $("start").addEventListener("click", start);
})();
