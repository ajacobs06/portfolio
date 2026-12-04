// rackdash page. No framework: one EventSource, one 1 s tick, plain DOM.
"use strict";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const LOST_AFTER = 60_000;     // no events for this long → "backend unreachable"
const PAGE_IDLE = 60_000;      // any page returns to the overview after this long with no taps
const PAGE_POLL = 5_000;       // an open page re-fetches its entity this often; nothing is fetched for closed pages
const NIGHT_WAKE = 60_000;     // a tap at night shows the full view for this long
const SHIFTS = [[0, 0], [2, 1], [-1, 2], [-2, -1], [1, -2], [3, 0], [0, 3], [-3, 1]];

let S = null;                  // latest snapshot from the server
let skew = 0;                  // server clock − our clock, seconds
let lastEvent = Date.now();
let es = null, connectedAt = 0;
let route = null;              // the open page's entity id ("host/<id>"), or null on the overview
let P = null;                  // that page's data, from /api/entity/<id>
let pageHTML = "", pageIdle = null, pagePoll = null, pageBusy = false, pageError = "";
let wakeUntil = 0;
const dismissed = new Set();   // recoveries tapped away
const acking = new Set();      // acks sent but not yet reflected in a snapshot
const tileCache = new Map();
// Preview helpers for reviewing on the Mac: ?night=1 / ?night=0 forces the theme. Pages have addresses: #/host/<id>.
const params = new URLSearchParams(location.search);

let fmtTime, fmtDate, fmtHM;
function setTimezone(tz) {
  if (fmtTime && fmtTime.resolvedOptions().timeZone === tz) return;
  fmtTime = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: tz });
  fmtDate = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: tz });
  fmtHM = fmtTime;
}
setTimezone("Europe/London");

const serverNow = () => Date.now() / 1000 + skew;
function ago(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ${m % 60} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}
const hm = (epoch) => fmtHM.format(new Date(epoch * 1000));

// ── Data in ──────────────────────────────────────────────────────────────
function accept(snap) {
  lastEvent = Date.now();
  if (S && snap.build !== S.build) { location.reload(); return; } // new page deployed
  skew = snap.now - Date.now() / 1000;
  setTimezone(snap.timezone);
  for (const id of acking) if (!snap.alerts.some((a) => a.id === id && !a.acked)) acking.delete(id);
  S = snap;
  render();
}

function connect() {
  if (es) es.close();
  connectedAt = Date.now();
  es = new EventSource("api/stream");
  es.addEventListener("state", (e) => accept(JSON.parse(e.data)));
  es.addEventListener("ping", () => { lastEvent = Date.now(); });
}

fetch("api/state").then((r) => r.json()).then(accept).catch(() => {}).finally(connect);

// ── Rendering ────────────────────────────────────────────────────────────
function render() {
  if (!S) return;
  renderSummary();
  renderTiles();
  renderNight();
  renderTakeover();
}

function renderSummary() {
  const sum = $("summary");
  const band = S.alerts.length > 0 && S.alerts.every((a) => a.acked || acking.has(a.id));
  $("bar").classList.toggle("band", band);
  sum.dataset.status = S.summary.status;
  $("rackbtn").hidden = !S.rack;
  if (band) {
    const a = S.alerts[0];
    const more = S.alerts.length > 1 ? ` +${S.alerts.length - 1} more` : "";
    $("summary-text").textContent = `${a.name} down ${ago(serverNow() - a.since)}${more}`;
  } else {
    $("summary-text").textContent = S.summary.text;
  }
}

function tileHTML(t) {
  const figs = t.figures.map((f) => `
      <div class="fig" data-status="${f.status}">
        <div class="fig-v">${esc(f.value)}${f.unit ? `<span class="fig-u">${esc(f.unit)}</span>` : ""}</div>
        <div class="fig-l">${esc(f.label)}</div>
      </div>`).join("");
  return `<div class="tile-head"><i class="dot"></i><span class="tile-title">${esc(t.title)}</span></div>
    <div class="figs">${figs}</div>
    <div class="tile-line">${t.line.split(" · ").map((s) => `<span class="seg">${esc(s)}</span>`).join(" · ")}</div>`;
}

function renderTiles() {
  const grid = $("grid");
  grid.classList.toggle("five", S.tiles.length === 5);
  const ids = S.tiles.map((t) => t.id).join();
  if (grid.dataset.ids !== ids) { grid.innerHTML = ""; tileCache.clear(); grid.dataset.ids = ids; }
  for (const t of S.tiles) {
    let el = grid.querySelector(`[data-tile="${t.id}"]`);
    if (!el) {
      el = document.createElement("button");
      el.type = "button";
      el.className = "tile";
      el.dataset.tile = t.id;
      el.addEventListener("click", () => go(el.dataset.open));
      grid.appendChild(el);
    }
    el.dataset.open = t.open;
    const html = tileHTML(t);
    if (tileCache.get(t.id) !== html) { el.innerHTML = html; tileCache.set(t.id, html); }
    el.dataset.status = t.status;
  }
}

// ── Drill-down pages ─────────────────────────────────────────────────────
// The address is the entity id: #/host/<id>, #/vm/101, #/pod/<ns>/<name>, #/rack.
// One fetch at a time, only while a page is open; the server composes what to show.
const STATUS_WORD = { ok: "ok", warn: "warning", down: "down", off: "stopped", unknown: "checking", plan: "planned" };
const href = (id) => "#/" + id.split("/").map(encodeURIComponent).join("/");
function go(id) { location.hash = id ? href(id) : ""; }

function onRoute() {
  const m = location.hash.match(/^#\/(.+)$/);
  let next = null;
  try { next = m ? m[1].split("/").map(decodeURIComponent).join("/") : null; } catch { next = null; }
  if (next === route) return;
  route = next;
  clearInterval(pagePoll);
  clearTimeout(pageIdle);
  P = null; pageHTML = ""; pageError = "";
  $("page").hidden = !route;
  if (!route) return;
  bumpIdle();
  renderPage();
  loadPage();
  pagePoll = setInterval(loadPage, PAGE_POLL);
}
window.addEventListener("hashchange", onRoute);

function bumpIdle() {
  clearTimeout(pageIdle);
  pageIdle = setTimeout(() => go(null), PAGE_IDLE);
}

async function loadPage() {
  if (!route || pageBusy || document.hidden) return;
  const asked = route;
  pageBusy = true;
  try {
    const r = await fetch("api/entity/" + asked.split("/").map(encodeURIComponent).join("/"), { cache: "no-store" });
    if (asked !== route) return;
    if (r.status === 404) { pageError = P ? "no longer there" : "not there (yet)"; }
    else if (!r.ok) { pageError = `backend said ${r.status}`; }
    else {
      P = await r.json();
      pageError = "";
      // "k8s" is an alias for the VM the cluster runs in: show the real address.
      if (P.id && P.id !== route) { route = P.id; history.replaceState(null, "", href(P.id)); }
    }
  } catch { if (asked === route) pageError = "can't reach the backend"; }
  finally { pageBusy = false; }
  if (asked === route || (P && P.id === route)) renderPage();
}

$("back").addEventListener("click", () => {
  const up = P && P.crumbs.length > 1 ? P.crumbs[P.crumbs.length - 2].id : null;   // one level up, not browser history
  go(up);
});

function sparkline(series, max) {
  if (!series || series.length < 2) return `<svg class="spark" viewBox="0 0 240 40"></svg>`;
  const top = max || Math.max(...series, 1e-9) * 1.15, n = series.length;
  const pts = series.map((v, i) => `${(i / (n - 1) * 240).toFixed(1)},${(39 - Math.min(Math.max(v, 0), top) / top * 37).toFixed(1)}`).join(" ");
  return `<svg class="spark" viewBox="0 0 240 40" preserveAspectRatio="none"><polygon points="0,40 ${pts} 240,40"/><polyline points="${pts}"/></svg>`;
}

function gaugeHTML(g) {
  return `<div class="gauge" data-status="${esc(g.status)}">
    <div class="g-text"><div class="g-l">${esc(g.label)}</div>
      <div class="g-v">${esc(g.value)}<span class="g-u">${esc(g.unit)}</span></div>
      <div class="g-n">${esc(g.note)}</div></div>${sparkline(g.series, g.max)}</div>`;
}

function rowHTML(r) {
  const inner = `<i class="dot"></i><span class="n">${esc(r.name)}</span>${r.badge ? `<span class="badge">${esc(r.badge)}</span>` : ""}<span class="v">${esc(r.value)}</span>`;
  const cls = `prow${r.wide ? " wide" : ""}${r.stale ? " old" : ""}${/^\s/.test(r.name) ? " sub" : ""}`;
  return r.id
    ? `<a class="${cls} tap" href="${esc(href(r.id))}" data-status="${esc(r.status)}">${inner}<span class="chev">›</span></a>`
    : `<div class="${cls}" data-status="${esc(r.status)}">${inner}</div>`;
}

function sectionHTML(s) {
  const rows = s.rows.length ? s.rows.map(rowHTML).join("") : `<div class="pempty">${esc(s.empty || "Nothing to list.")}</div>`;
  return `<section class="psec${s.big ? " big" : ""}" data-status="${esc(s.status || "")}">
    <h3>${esc(s.title)}<span class="note">${esc(s.note || "")}</span></h3>
    ${s.message ? `<p class="pmsg">${esc(s.message)}</p>` : ""}${rows}</section>`;
}

function rackHTML(p) {
  const rk = p.rack, cells = [];
  const taken = new Set();
  for (const m of rk.mounts) {
    for (let u = m.u; u < m.u + m.size; u++) taken.add(u);
    const devs = m.devices.map((d) => {
      const inner = `<i class="dot"></i><span class="rd-n">${esc(d.name)}</span><span class="rd-s">${esc(d.summary)}</span>`;
      return d.id ? `<a class="rdev tap" href="${esc(href(d.id))}" data-status="${esc(d.status)}">${inner}</a>`
                  : `<div class="rdev" data-status="${esc(d.status)}">${inner}</div>`;
    }).join("");
    cells.push(`<div class="rmount ${esc(m.type)}${m.face === "rear" ? " rear" : ""}${m.size > 1 ? " tall" : ""}" style="grid-row:${m.u} / span ${m.size}">
      ${devs || `<span class="rfree">${esc(m.name)}</span>`}${m.face === "rear" ? `<span class="rface">rear</span>` : ""}</div>`);
  }
  for (let u = 1; u <= rk.units; u++) {
    cells.push(`<div class="ru" style="grid-row:${u}">${u}</div>`);
    if (!taken.has(u)) cells.push(`<div class="rmount free" style="grid-row:${u}"><span class="rfree">free</span></div>`);
  }
  const extra = (p.unplaced || []).length ? `<div class="runplaced">${p.unplaced.map(rowHTML).join("")}</div>` : "";
  return `<div class="rack" style="grid-template-rows:repeat(${rk.units}, 1fr)">${cells.join("")}</div>${extra}`;
}

function crumbsHTML(crumbs) {
  // Overview › … › parent › current. The middle collapses first; the current page never does.
  const items = [{ id: "", name: "Overview" }, ...crumbs];
  let shown = items;
  if (items.length > 4) shown = [items[0], { id: items[items.length - 3].id, name: "…" }, ...items.slice(-2)];
  return shown.map((c, i) => i === shown.length - 1
    ? `<span class="crumb here">${esc(c.name)}</span>`
    : `<a class="crumb" href="${c.id ? esc(href(c.id)) : "#"}">${esc(c.name)}</a><span class="sep">›</span>`).join("");
}

function renderPage() {
  if (!route) return;
  const body = $("pbody");
  if (!P) {
    $("crumbs").innerHTML = crumbsHTML([{ id: route, name: pageError ? route : "…" }]);
    $("pstatus").dataset.status = "unknown";
    $("pstatus-text").textContent = "";
    $("pupdated").textContent = "";
    body.className = "pbody wait";
    body.innerHTML = `<p class="pwait">${esc(pageError ? `${route}: ${pageError}` : "Loading…")}</p>`;
    pageHTML = "";
    return;
  }
  const p = P;
  $("crumbs").innerHTML = crumbsHTML(p.crumbs);
  $("pstatus").dataset.status = p.status;
  $("pstatus-text").textContent = p.badge && p.kind !== "k8s" ? `${STATUS_WORD[p.status] || p.status} · ${p.badge}` : STATUS_WORD[p.status] || p.status;
  updatePageAge();

  let html;
  if (p.rack) {
    html = rackHTML(p);
  } else {
    const facts = (p.facts || []).map(([k, v]) => `<div class="fk">${esc(k)}</div><div class="fv">${esc(v)}</div>`).join("");
    const ident = facts || p.prompt ? `<aside class="ident">
        ${p.prompt ? `<div class="prompt">${esc(p.prompt).replace(/^(\S+)( ~ \$ )/, '<b>$1</b><i>$2</i>')}</div>` : ""}
        <div class="ititle">${esc(p.title || p.name)}</div><div class="irule"></div>
        <div class="facts">${facts}</div></aside>` : "";
    const gauges = (p.gauges || []).length ? `<div class="gauges">${p.gauges.map(gaugeHTML).join("")}</div>` : "";
    const msg = p.message ? `<p class="pmsg top" data-status="${esc(p.status)}">${esc(p.message)}</p>` : "";
    html = `${ident}<div class="pmain${p.columns ? " cols" : ""}">${msg}${gauges}${(p.sections || []).map(sectionHTML).join("")}</div>`;
  }
  body.className = `pbody${p.rack ? " israck" : ""}${p.stale || pageError ? " stale" : ""}${!p.rack && !(p.facts || []).length && !p.prompt ? " wide" : ""}`;
  if (pageHTML !== html) {
    const main = body.querySelector(".pmain"), top = main ? main.scrollTop : 0;   // keep the scroll position across updates
    body.innerHTML = html;
    pageHTML = html;
    const now = body.querySelector(".pmain");
    if (now && top) now.scrollTop = top;
  }
}

function updatePageAge() {
  if (!route || !P) return;
  const el = $("pupdated");
  el.classList.toggle("bad", !!pageError);
  if (pageError) el.textContent = pageError;
  else el.textContent = P.checked_at ? `updated ${ago(serverNow() - P.checked_at)}` : "";
}

// ── Alert takeover and recovery card ─────────────────────────────────────
function activeAlerts() { return S.alerts.filter((a) => !a.acked && !acking.has(a.id)); }
function freshRecoveries() {
  const now = serverNow();
  return S.recoveries.filter((r) => now - r.at < S.recovery_display && !dismissed.has(`${r.id}@${r.at}`));
}

function renderTakeover() {
  const tk = $("takeover");
  const active = activeAlerts();
  if (active.length) {
    const a = active[0];
    tk.className = "takeover";
    $("tk-kicker").textContent = "Down";
    $("tk-title").textContent = a.name;
    $("tk-where").textContent = `${a.address ? a.address + " · " : ""}down ${ago(serverNow() - a.since)} (since ${hm(a.since)})`;
    $("tk-msg").textContent = a.message || "";
    const others = S.alerts.filter((x) => x.id !== a.id);
    $("tk-more").textContent = others.length ? `Also down: ${others.map((x) => x.name).join(", ")}` : "";
    const ok = Object.values(S.checks).filter((c) => c.status === "ok").map((c) => c.name);
    $("tk-ok").textContent = ok.length ? `Still OK: ${ok.join(", ")}` : "Nothing else is answering either.";
    $("tk-tap").textContent = "Tap to acknowledge";
    tk.hidden = false;
    return;
  }
  const rec = freshRecoveries();
  if (rec.length && !S.alerts.length) {
    const r = rec[0];
    tk.className = "takeover recovered";
    $("tk-kicker").textContent = "Recovered";
    $("tk-title").textContent = r.name;
    $("tk-where").textContent = `back after ${ago(r.down_for)}`;
    $("tk-msg").textContent = "";
    $("tk-more").textContent = rec.length > 1 ? `Also back: ${rec.slice(1).map((x) => x.name).join(", ")}` : "";
    $("tk-ok").textContent = "";
    $("tk-tap").textContent = "Tap to dismiss";
    tk.hidden = false;
    return;
  }
  tk.hidden = true;
}

$("takeover").addEventListener("click", () => {
  if (!S) return;
  const active = activeAlerts();
  if (active.length) {
    for (const a of active) {
      acking.add(a.id);
      fetch(`api/alerts/${encodeURIComponent(a.id)}/ack`, { method: "POST" }).catch(() => acking.delete(a.id));
    }
  } else {
    for (const r of freshRecoveries()) dismissed.add(`${r.id}@${r.at}`);
  }
  render();
});

// ── Night ────────────────────────────────────────────────────────────────
function isNight() {
  if (params.has("night")) return params.get("night") === "1";
  if (!S || Date.now() < wakeUntil) return false;
  const t = fmtHM.format(new Date());
  const { start, end } = S.night;
  return start <= end ? t >= start && t < end : t >= start || t < end;
}

function renderNight() {
  const night = isNight();
  document.body.classList.toggle("is-night", night);
  $("night").hidden = !night;
  $("bar").hidden = night;
  $("grid").hidden = night;
  if (night && route) go(null);
  if (!night) return;
  $("night-dots").innerHTML = S.tiles.map((t) => `<span data-status="${t.status}"><i class="dot"></i>${esc(t.title.split(" · ")[0])}</span>`).join("");
  $("night-alert").textContent = S.alerts.length ? S.alerts.map((a) => `${a.name} down ${ago(serverNow() - a.since)}`).join(" · ") : "";
}

$("night").addEventListener("click", () => { wakeUntil = Date.now() + NIGHT_WAKE; render(); });

// ── Housekeeping ─────────────────────────────────────────────────────────
document.addEventListener("pointerdown", () => { if (route) bumpIdle(); }, true);
// A real mouse (the Mac's browser, never the touchscreen) gets a pointer, hover highlights,
// and counts as activity, so a page doesn't close while you're reading or scrolling it.
document.addEventListener("pointermove", (e) => {
  if (e.pointerType !== "mouse") return;
  document.documentElement.classList.add("has-mouse");
  if (route) bumpIdle();
}, true);
document.addEventListener("wheel", () => { if (route) bumpIdle(); }, { capture: true, passive: true });
document.addEventListener("visibilitychange", () => { if (!document.hidden) loadPage(); });
document.addEventListener("contextmenu", (e) => e.preventDefault());

function pixelShift() {
  if (!S || !S.pixel_shift) return;
  const [x, y] = SHIFTS[Math.floor(Date.now() / 3_600_000) % SHIFTS.length];
  $("screen").style.transform = `translate(${x}px, ${y}px)`;
}

function tick() {
  const d = new Date();
  $("time").textContent = fmtTime.format(d);
  $("date").textContent = fmtDate.format(d);
  $("night-time").textContent = fmtTime.format(d);

  const silent = Date.now() - lastEvent;
  $("lost").hidden = silent < LOST_AFTER;
  if (silent >= LOST_AFTER) $("lost-since").textContent = `No updates since ${fmtTime.format(new Date(lastEvent))}.`;
  // EventSource retries by itself, but gives up for good on some HTTP errors.
  if (es && es.readyState === EventSource.CLOSED && Date.now() - connectedAt > 5000) connect();

  pixelShift();
  if (S) { renderSummary(); renderNight(); renderTakeover(); updatePageAge(); }
}
setInterval(tick, 1000);
tick();
onRoute();
