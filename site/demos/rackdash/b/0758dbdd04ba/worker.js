// Runs Rackdash's Python (see driver.py) under Pyodide, off the page's main thread.
const PYODIDE = new URL("../../pyodide-314.0.8/", import.meta.url).href;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (e) => postMessage({ type: "error", message: String(e?.message || e) });

async function start() {
  postMessage({ type: "progress", stage: "1/3" });
  const { loadPyodide } = await import(`${PYODIDE}pyodide.mjs`);
  const py = await loadPyodide({ indexURL: PYODIDE });
  postMessage({ type: "progress", stage: "2/3" });
  await py.loadPackage(["pyyaml", "tzdata"]);
  const zip = await fetch(new URL("python.zip", import.meta.url));
  if (!zip.ok) throw new Error(`python.zip: ${zip.status}`);
  py.unpackArchive(await zip.arrayBuffer(), "zip", { extractDir: "/demo" });
  postMessage({ type: "progress", stage: "3/3" });
  py.globals.set("notify", (title, message) => postMessage({ type: "notify", title, message }));
  await py.runPythonAsync(`
import sys
sys.path.insert(0, "/demo")
from pathlib import Path
from driver import Demo
demo = Demo(Path("/demo/demo-checks.yaml"), notify)
await demo.poll_once()
await demo.start()
`);
  return py.globals.get("demo");
}

// Python tuples arrive as proxies: copy them out and free them.
function unpack(proxy) {
  const value = proxy.toJs();
  proxy.destroy();
  return value;
}

async function stream(demo) {
  let seen = -1;
  for (;;) {
    const next = await demo.next_state(seen, 15);
    if (next === undefined) {
      postMessage({ type: "ping" });
      continue;
    }
    const [version, data] = unpack(next);
    seen = version;
    postMessage({ type: "state", data });
    await sleep(1000); // at most one push a second, however many polls land
  }
}

try {
  const demo = await start();
  self.onmessage = async ({ data }) => {
    try {
      if (data.type === "force") postMessage({ type: "broken", value: demo.force(data.status) });
      if (data.type === "request") {
        const [status, body] = unpack(await demo.request(data.method, data.path));
        postMessage({ type: "reply", id: data.id, status, body });
      }
    } catch (e) {
      fail(e);
    }
  };
  postMessage({ type: "ready" });
  await stream(demo);
} catch (e) {
  fail(e);
}
