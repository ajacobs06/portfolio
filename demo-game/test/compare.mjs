// Plays the same input into normal Java and into the browser build, and compares what they print.
// Usage: node demo-game/test/compare.mjs <game checkout>
import { spawn, execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT, serve, launch, sleep } from "./chrome.mjs";

const game = path.resolve(process.argv[2]);
const demo = path.join(ROOT, "site/demos/text-game/b");
const built = path.join(demo, readdirSync(demo)[0]);
const work = mkdtempSync(path.join(os.tmpdir(), "compare-"));
for (const f of ["classes.js", "game.txt"]) copyFileSync(path.join(built, f), path.join(work, f));
writeFileSync(path.join(work, "index.html"), `<!doctype html><meta charset="utf-8"><pre id="out"></pre><script src="classes.js"></script><script src="h.js"></script>`);
writeFileSync(path.join(work, "h.js"), `let waiting = null; window.over = false;
const out = document.getElementById("out");
window.gameWrite = (t) => { out.textContent += t; };
window.gameRead = (state, handler) => { waiting = handler; };
window.gameOver = () => { window.over = true; };
window.gameCrash = (m) => { console.error("crash " + m); window.over = true; };
window.ready = () => waiting !== null;
window.type = (v) => { const h = waiting; waiting = null; out.textContent += "> " + v + "\\n"; h(v); };
fetch("game.txt").then((r) => r.text()).then((t) => main([t]));`);

const classes = path.join(work, "jvm");
const sources = execFileSync("find", [path.join(game, "src"), "-name", "*.java"]).toString().trim().split("\n");
execFileSync("javac", ["-d", classes, ...sources]);

const walk = readFileSync(path.join(game, "README.md"), "utf8").split("Walkthrough (spoilers)")[1].split("```")[1].trim().split("\n").map((l) => l.replace(/\s{2,}\(.*/, "").trim()).filter(Boolean);
const names = [...readFileSync(path.join(game, "data/game.txt"), "utf8").matchAll(/(?:room|item|equipment|container|feature|exit|fighter):[^,]+,([^,]+),/g)].map((m) => m[1]);
let seed = 1;
const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
const odd = ["look room", "look exits", "look exit", "look features", "status inventory", "status player", "status map", "status score", "help", "help move", "help zzz", "", "   ", "get", "use", "use a on", "combine a", "dance", "GET  PENDANT!!", "get pe", "move", "drop", "look", "status", "café ☕", "<img src=x>", "move backportal", "move backportal", "use button on ring"];
const random = () => { const a = names[rnd(names.length)], b = names[rnd(names.length)];
  return [`look ${a}`, `get ${a}`, `drop ${a}`, `use ${a} on ${b}`, `combine ${a} ${b}`, `move ${a}`, `status ${a}`, odd[rnd(odd.length)], odd[rnd(odd.length)]][rnd(9)]; };

async function play(lines, read, ready, type) {
  const queue = [...lines];
  for (let n = 0; n < 400 && (await ready()); n++) {
    const last = (await read()).trimEnd().split("\n").pop();
    const line = /balance of both/.test(last) ? "wizard" : /respective attacks/.test(last) ? (n % 3 ? "light" : "nonsense") : queue.shift();
    if (line === undefined) break;
    await type(line);
  }
  return read();
}
// Fight rolls are random, so compare only up to the first one.
const comparable = (t) => t.split(/\n(?=.*(?:lost \d+ health|Attack missed))/)[0].trimEnd();

const server = await serve(work), chrome = await launch();
let differ = 0, sessions = 0;
async function session(lines) {
  const n = ++sessions;
  await chrome.send("Page.navigate", { url: `${server.url}/index.html?${n}` });
  if (!(await chrome.until(`location.search === "?${n}" && !!window.ready?.()`))) throw new Error("browser build did not start: " + JSON.stringify(chrome.logs.slice(0, 5)) + await chrome.js("location.href + \" | \" + document.body.innerText.slice(0, 600)"));
  const web = await play(lines, () => chrome.js("document.getElementById('out').textContent"),
    () => chrome.until("window.ready() || window.over").then(() => chrome.js("window.ready()")), (v) => chrome.js(`window.type(${JSON.stringify(v)})`));
  const p = spawn("java", ["-Dfile.encoding=UTF-8", "-Dstdout.encoding=UTF-8", "-cp", classes, "textadventure.Game"], { cwd: game });
  let out = "", done = false;
  p.stdout.setEncoding("utf8"); p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d)); p.on("close", () => (done = true));
  const prompt = /(Please enter a command:|respective attacks:|balance of both\.)\n$/;
  // One line per prompt: the game has three Scanners reading the same input.
  const java = await play(lines, async () => out, async () => { for (let i = 0; i < 800 && !done; i++) { if (prompt.test(out)) return true; await sleep(10); } return false; },
    async (v) => { out += `> ${v}\n`; p.stdin.write(`${v}\n`); });
  p.kill();
  if (comparable(web) !== comparable(java)) {
    differ++;
    const a = comparable(web).split("\n"), b = comparable(java).split("\n");
    let k = 0; while (a[k] === b[k]) k++;
    console.log("session", n, "differs at line", k, "\n web:", a.slice(k - 2, k + 3), "\n java:", b.slice(k - 2, k + 3));
  }
}
await session([...walk, "status score", "quit"]);
for (let i = 1; i <= 25; i++) { seed = i * 7919; await session([...walk.slice(0, (i * 5) % walk.length), ...Array.from({ length: 50 }, random)]); }
const errors = chrome.logs.filter((l) => !l.includes("favicon"));
console.log(`sessions ${sessions} differing ${differ} exceptions ${errors.length}`);
if (errors.length) console.log(errors.slice(0, 3));
chrome.close(); server.close();
process.exit(differ || errors.length ? 1 : 0);
