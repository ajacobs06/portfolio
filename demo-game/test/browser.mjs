// Plays the demo page in headless Chrome.
// Usage: node demo-game/test/browser.mjs [--panel <site URL>]
import { writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT, serve, launch, sleep } from "./chrome.mjs";

const panel = process.argv.indexOf("--panel") > 0 ? process.argv[process.argv.indexOf("--panel") + 1] : null;
const server = panel ? null : await serve(path.join(ROOT, "site"));
const chrome = await launch();
const { send, js, until, logs, requests } = chrome;
let bad = 0;
const check = (name, ok, extra = "") => { console.log(ok ? "PASS" : "FAIL", name, ok ? "" : extra); if (!ok) bad++; };
const shot = async (name) => writeFileSync(path.join(process.env.SHOTS || os.tmpdir(), name), Buffer.from((await send("Page.captureScreenshot")).result.data, "base64"));

// `D` is the demo's document: the page itself, or the frame inside the portfolio panel.
let D = "document";
const el = (id) => `${D}.getElementById("${id}")`;
const status = () => js(`${D}.documentElement.dataset.state`);
const waiting = (ms) => until(`["waiting","over","failed"].includes(${D}?.documentElement.dataset.state)`, ms);
const output = () => js(`${el("out")}.textContent`);
const bar = () => js(`${el("cmd")}.value`);
async function press(selector) {
  const p = await js(`(()=>{const e=${D}.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect(),f=${D}.defaultView.frameElement?.getBoundingClientRect()||{x:0,y:0};return [f.x+r.x+r.width/2,f.y+r.y+r.height/2]})()`);
  for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: p[0], y: p[1], button: "left", clickCount: 1 });
}
async function enter() {
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
}
async function say(line) {
  await js(`(()=>{const c=${el("cmd")};c.focus();c.value=${JSON.stringify(line)}})()`);
  await enter(); await waiting();
}
const chips = () => js(`[...${el("chips")}.querySelectorAll("button")].map(b=>b.textContent)`);
async function follow() {
  await js(`${el("chips")}.querySelector("button").click()`);
  await enter(); await waiting();
}
const room = async () => (await output()).split("You are currently in the ").pop().split("\n")[0];

async function open(query = "") {
  await send("Page.navigate", { url: `${server.url}/demos/text-game/${query}` });
  await until(`location.search === ${JSON.stringify(query)} && !!document.documentElement.dataset.state`);
}
async function fresh() { await open("?go=1"); if (!(await waiting(20000))) throw new Error("game did not start: " + JSON.stringify(logs)); }

// Follows the first suggestion until the final room. Returns "done", or where it got lost.
async function autopilot(limit, cls) {
  for (let n = 0; n < limit; n++) {
    if ((await room()) === "finalroom") return "done";
    const last = (await output()).trimEnd().split("\n").pop();
    if (cls && /balance of both/.test(last)) { await say(cls); continue; }
    await follow();
  }
  return `lost in ${await room()}: ${(await output()).slice(-600)}`;
}

async function standalone() {
  await send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 800, deviceScaleFactor: 1, mobile: false });
  requests.length = 0;
  await open(); await sleep(500);
  check("nothing heavy loads before Tap to start", (await status()) === "idle" && !requests.some((u) => /classes\.js|game\.txt|hints\.js/.test(u)), requests.join(" "));
  check("the start button has its wording", (await js(`${el("start")}.textContent`)) === "Tap to start");
  await press("#start");
  check("the game starts", (await waiting(20000)) && (await output()).includes("You are currently in the welcomeroom"), logs.join(" | "));

  let before = await output();
  await press("#chips button");
  check("a suggestion fills the bar without sending", (await bar()) === "get pendant" && (await output()) === before);
  await enter(); await waiting();
  check("Enter sends it", (await output()).includes("> get pendant\nYou pick up: pendant"));
  await press("#chips button"); await press("#send"); await waiting();
  check("Send sends too", (await output()).includes("> use pendant on welcomeroom"));

  before = await output();
  await say(""); await say("    ");
  check("a blank line sends nothing", (await output()) === before);
  await js(`${el("cmd")}.value="look room";${el("cmd")}.focus()`);
  await enter(); await enter(); await waiting(); await sleep(200);
  check("pressing Enter twice sends one line", (await output()).split("> look room").length === 2);
  await say("look <img src=x>");
  check("typed markup stays text", (await output()).includes("<img src=x>") && (await js(`${el("out")}.querySelector("img") === null`)));

  await press("#hint");
  check("first tap shows only the nudge", (await js(`${el("hinttext")}.textContent`)) === "A way out has opened." && (await js(`${el("offer")}.children.length`)) === 0);
  await press("#showme"); await press("#offer button");
  check("Show me offers the command, which fills the bar", (await bar()) === "move welcomeportal");
  await enter(); await waiting();
  check("the hint resets after a command", await js(`${el("hintbox")}.hidden`));
  for (let i = 0; i < 40; i++) await say("look room");
  check("long play stays scrolled to the newest line", await js(`(()=>{const o=${el("out")},c=${el("cmd")}.getBoundingClientRect();return o.scrollHeight>o.clientHeight && o.scrollHeight-o.scrollTop-o.clientHeight<4 && c.bottom<=innerHeight+scrollY && c.height>0})()`));

  for (const cls of ["tank", "assassin", "warrior"]) {
    await fresh();
    const end = await autopilot(60, cls);
    check(`suggestions alone finish the game as ${cls}`, end === "done" && (await output()).includes(`> ${cls}\n`), end);
  }
  await say("quit");
  check("quit switches the controls off", (await status()) === "over" && (await js(`${el("cmd")}.disabled && ${el("send")}.disabled && ${el("hint")}.disabled && ${el("chips")}.children.length===0`)));

  // Restart in the middle of a fight.
  await fresh();
  for (let i = 0; i < 60 && !/respective attacks/.test((await output()).trimEnd().split("\n").pop()); i++) await follow();
  await js("window.marker = 1"); await press("#restart");
  await until(`window.marker === undefined && document.documentElement.dataset.state === "waiting"`, 20000);
  await say("status score"); await say("status inventory");
  check("restart gives one fresh game", (await output()).includes("Player score: 100\n") && (await output()).includes("There are no items in your inventory") && (await output()).split("Game Start.").length === 2, (await output()).slice(-400));

  // A lost fight: every roll is rigged so the player misses and the enemy hits.
  await fresh();
  for (let i = 0; i < 60 && !/balance of both/.test((await output()).trimEnd().split("\n").pop()); i++) await follow();
  await js(`(()=>{const rolls=[0.999,0.4,0.001];let n=0;Math.random=()=>rolls[n++%3]})()`);
  await say("warrior");
  for (let i = 0; i < 20 && /respective attacks/.test((await output()).trimEnd().split("\n").pop()); i++) await say("heavy");
  const lost = (await output()).includes("Player lost");
  check("a lost fight still reaches the ending", lost && (await autopilot(3)) === "done", (await output()).slice(-500));

  // The ring button pressed before there is a bot: it still works once the bot exists.
  await fresh();
  for (let i = 0; i < 60 && (await room()) !== "ring"; i++) await follow();
  await say("get button"); await say("use button on ring");
  check("an early button press is refused", (await output()).includes("You do not have a bot to fight with"));
  const recovered = await autopilot(40);
  check("the button still starts the fight later", recovered === "done", recovered);

  // New output is added to the screen; what is already there is left alone.
  await fresh();
  await js(`(()=>{const o=${el("out")};window.first=o.firstChild;getSelection().setBaseAndExtent(o.firstChild,0,o.firstChild,7)})()`);
  const selected = await js("getSelection().toString()");
  await js(`${el("cmd")}.value="look room";${el("send")}.click()`); await waiting();
  check("new lines leave earlier text and its selection in place", selected.length === 7 && (await js(`${el("out")}.firstChild===window.first && getSelection().toString()`)) === selected, await js("getSelection().toString()"));

  // Rescue: wander at random, then follow the suggestions.
  let seed = 1; const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const things = ["pendant", "key", "redbutton", "joystick", "antenna", "controller", "guitar", "cash", "finger", "robotbody", "circuit", "robot", "player", "button"];
  const failures = [];
  let finished = 0;
  for (let s = 1; s <= 20; s++) {
    seed = s * 7919; await fresh();
    for (let i = 0; i < 60 && (await status()) === "waiting"; i++) {
      const roll = rnd(10), thing = things[rnd(things.length)], offered = await chips();
      if (["tank", "heavy"].includes(offered[0])) await say(offered[rnd(offered.length)]);
      else if (roll < 4) await follow();
      else if (roll < 6) await say(`drop ${thing}`);
      else if (roll === 6) await say("move backportal");
      else if (roll === 7) await say(`get ${thing}`);
      else if (roll === 8) await say(["use button on ring", "combine robot controller", "combine joystick antenna", "combine robotbody circuit"][rnd(4)]);
      else await say(["use key on drawers", "use finger on container", "use guitar on street", "use redbutton on childsbedroom", "use pendant on welcomeroom"][rnd(5)]);
    }
    const end = await autopilot(80);
    if (end === "done") finished++; else failures.push(`seed ${s}: ${end}`);
  }
  check(`20 wandering players are guided to the end (${finished} finished)`, finished === 20, failures.slice(0, 3).join("\n---\n"));

  // Tools carried into another room and dropped there.
  const followUntil = async (done) => { for (let i = 0; i < 60 && !(await done()); i++) await follow(); };
  const said = (line) => async () => (await output()).includes(line);
  for (const [name, reach, then] of [
    ["the key dropped in the classroom", said("> move welcomeportal"), ["get key", "get redbutton", "use redbutton on childsbedroom", "move bedroomportal", "drop key"]],
    ["the finger dropped in the warehouse", said("> get finger"), ["move docksportal", "drop finger"]],
    ["the finger taken back to the street", said("> get finger"), ["move backportal", "drop finger", "move streetportal"]],
    ["the ring button taken back to the warehouse", said("> get button"), ["move backportal", "drop button"]],
  ]) {
    await fresh();
    await followUntil(reach);
    for (const line of then) await say(line);
    const end = await autopilot(40);
    check(`suggestions recover ${name}`, end === "done", end);
  }

  check("no errors or security policy reports", logs.filter((l) => !l.includes("favicon")).length === 0, logs.join(" | "));
  await js(`window.gameCrash("test")`);
  check("a crash is explained", (await status()) === "failed" && (await js(`${el("note")}.textContent`)) === "Something went wrong. Press Restart." && (await js(`${el("cmd")}.disabled`)));

  await send("Network.setBlockedURLs", { urls: ["*classes.js*"] });
  await open("?go=1"); await waiting(25000);
  check("a failed load keeps the picture and says so", (await status()) === "failed" && (await js(`!${el("fallback")}.hidden && ${el("fallback")}.textContent.includes("The game couldn't load.")`)));
  await send("Network.setBlockedURLs", { urls: [] });

  // A phone.
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  await fresh(); await js(`${el("chips")}.querySelector("button").click()`);
  check("on a phone a suggestion does not open the keyboard", (await bar()) === "get pendant" && (await js(`document.activeElement !== ${el("cmd")}`)));
  check("nothing scrolls sideways on a phone", await js(`document.documentElement.scrollWidth <= 390`));
  await shot("game-390.png");
}

async function inPanel() {
  const FRAME = `document.querySelector("#sheet .demo iframe")`;
  const headers = (await fetch(panel + "/")).headers;
  check("the main page still refuses to be framed", headers.get("x-frame-options") === "DENY" && headers.get("content-security-policy").includes("frame-ancestors 'none'"));
  const demoHeaders = (await fetch(panel + "/demos/text-game/")).headers;
  check("the demo may be framed by the site only", demoHeaders.get("x-frame-options") === "SAMEORIGIN" && demoHeaders.get("content-security-policy").includes("frame-ancestors 'self'"));
  // Folders whose names change with their contents are kept for a year; pages and missing files are not.
  const cache = async (url) => (await fetch(panel + url)).headers.get("cache-control");
  const page = await (await fetch(panel + "/demos/text-game/")).text();
  const rack = await (await fetch(panel + "/demos/rackdash/")).text();
  const year = "public, max-age=31536000, immutable";
  for (const url of [`/demos/text-game/${page.match(/b\/[0-9a-f]{12}/)[0]}/classes.js`, `/demos/rackdash/${rack.match(/b\/[0-9a-f]{12}/)[0]}/demo.js`, "/demos/rackdash/pyodide-314.0.8/pyodide.mjs"]) {
    check(`kept for a year: ${url}`, (await cache(url)) === year, await cache(url));
  }
  check("demo pages are checked every time", (await cache("/demos/text-game/")) === "no-cache" && (await cache("/demos/rackdash/")) === "no-cache");
  for (const url of ["/demos/text-game/b/000000000000/classes.js", "/demos/rackdash/b/000000000000/demo.js", "/demos/rackdash/pyodide-314.0.8/missing.mjs"]) {
    check(`a missing file is not marked cacheable: ${url}`, !/max-age=[1-9]/.test((await cache(url)) || ""), await cache(url));
  }
  const openCard = async (id) => { await js(`document.querySelector('[data-open="${id}"]').click()`); await sleep(800); };
  // The pause lets the dialog's close event run before the test clicks again.
  const closed = async () => {
    const ok = await until(`!document.getElementById("sheet").open && !document.querySelector("#sheet iframe")`, 5000);
    await sleep(300);
    return ok;
  };
  const escape = async () => {
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  };
  for (const [w, h, mobile] of [[1440, 900, false], [390, 844, true]]) {
    console.log(`== ${w}x${h}`);
    D = "document"; requests.length = 0;
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
    await send("Page.navigate", { url: panel + "/" }); await sleep(1500);
    check("nothing from the demo loads before the card opens", !requests.some((u) => u.includes("/demos/")));
    await openCard("d-game");
    D = `${FRAME}.contentDocument`;
    await until(`!!${el("start")}`);
    check("the frame is titled for the game", (await js(`${FRAME}.title`)) === "Text game demo");
    await press("#start");
    check("the game starts in the panel", await waiting(20000), logs.join(" | "));
    await sleep(300); // the frame resizes itself just after the game appears
    await press("#chips button"); await press("#send"); await waiting();
    check("it takes a command", (await output()).includes("You pick up: pendant"));
    await sleep(500);
    // The frame is only as wide as the content, so an outline reaching past an edge element is cut off.
    const cut = await js(`(()=>{const d=${FRAME}.contentDocument,width=d.documentElement.clientWidth;return [".bar","#out","#chips button","#hint"].map(sel=>{const e=d.querySelector(sel),f=sel===".bar"?d.getElementById("cmd"):e;f.focus({focusVisible:true,preventScroll:true});const s=d.defaultView.getComputedStyle(e),r=e.getBoundingClientRect(),reach=Math.max(0,parseFloat(s.outlineOffset)+parseFloat(s.outlineWidth)),box=sel==="#out"?e.parentElement.getBoundingClientRect():{left:0,right:width};return s.outlineStyle==="none"?sel+" has no outline":r.left-reach<box.left-.5||r.right+reach>box.right+.5?sel+" is cut off":""}).filter(Boolean)})()`);
    check("focus outlines are drawn whole", cut.length === 0, cut.join(", "));
    await sleep(500);
    const m = await js(`(()=>{const s=document.getElementById("sheet"),f=${FRAME},d=f.contentDocument;return {over:s.scrollWidth-s.clientWidth,gap:Math.abs(f.clientHeight-d.getElementById("demo").getBoundingClientRect().height),inner:d.documentElement.scrollHeight-f.clientHeight,wide:d.documentElement.scrollWidth-f.clientWidth,after:!!(s.querySelectorAll(".block")[1].compareDocumentPosition(s.querySelector(".demo"))&4),heading:d.querySelector("h1").offsetHeight}})()`);
    check("below How it works, fitted, with no inner scrollbar", m.after && m.over <= 0 && m.gap <= 2 && m.inner <= 1 && m.wide <= 0 && m.heading === 0, JSON.stringify(m));
    await js(`document.querySelector("#sheet .demo").scrollIntoView({block:"start"})`); await sleep(400);
    await shot(`panel-${w}.png`);
    await js(`${FRAME}.contentWindow.marker = 1`); await press("#restart");
    await until(`${FRAME}.contentWindow.marker === undefined && ${el("cmd")} && ${D}.documentElement.dataset.state === "waiting"`, 20000);
    check("restart starts again inside the panel", (await output()).split("Game Start.").length === 2 && !(await output()).includes("pendant\n"));
    await js(`${el("cmd")}.focus()`); await escape();
    check("Escape inside the game closes the panel, even after a restart", await closed());
    D = "document"; await openCard("d-game"); D = `${FRAME}.contentDocument`;
    await until(`!!${el("start")}`);
    check("reopening gives a fresh game", (await status()) === "idle");
    D = "document"; await js(`document.querySelector("#sheet .x").click()`); await closed();
    await openCard("d-rackdash");
    check("the Rackdash panel keeps its title and start button", await until(`${FRAME}.title === "Rackdash demo" && !!${FRAME}.contentDocument.getElementById("start")`, 10000));
    await js(`document.querySelector("#sheet .x").click()`); await closed();
  }
  check("no errors or security policy reports", logs.filter((l) => !l.includes("favicon")).length === 0, logs.join(" | "));
}

try { await (panel ? inPanel() : standalone()); }
catch (error) { console.log("FAIL", error.message.slice(0, 600)); bad++; }
console.log("failures", bad);
chrome.close(); server?.close();
process.exit(bad ? 1 : 0);
