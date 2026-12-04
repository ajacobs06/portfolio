// Loaded before app.js in the demo: the dashboard's API calls go to Python in the shell's worker.
(() => {
  const bridge = window.parent !== window && window.parent.rackdashDemo;
  if (!bridge) {
    location.replace("../../../" + location.hash); // opened on its own: go to the demo page
    return;
  }
  // Keys pressed here stay in this frame: pass Escape on, so a panel holding the demo can close.
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") window.parent.dispatchEvent(new window.parent.KeyboardEvent("keydown", { key: "Escape" }));
  });
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = String(input);
    if (!url.startsWith("api/")) return realFetch(input, init);
    const r = await bridge.request(init.method || "GET", url);
    return new Response(r.body, { status: r.status, headers: { "Content-Type": "application/json" } });
  };
  window.EventSource = class {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSED = 2;
    constructor() {
      this.readyState = 1;
      this.listeners = {};
      this.stop = bridge.subscribe((kind, data) => (this.listeners[kind] || []).forEach((fn) => fn({ data })));
      window.addEventListener("pagehide", () => this.close());
    }
    addEventListener(kind, fn) { (this.listeners[kind] ||= []).push(fn); }
    close() { this.readyState = 2; this.stop(); }
  };
})();
