// The page around the game: loads it on request, shows its output and feeds it one line at a time.
(() => {
  const $ = (id) => document.getElementById(id);
  const base = new URL(".", document.currentScript.src);
  const params = new URLSearchParams(location.search);
  const START_TIMEOUT = 20_000;
  let resume = null, current = null, started = false, timer;

  const setStatus = (s) => { document.documentElement.dataset.state = s; };
  setStatus("idle");

  // Inside a panel on the portfolio (?embed=1): no page heading, and the frame grows to fit.
  const host = params.has("embed") ? window.frameElement : null;
  if (host) {
    document.documentElement.classList.add("embed");
    new ResizeObserver(() => { host.style.height = `${Math.ceil($("demo").getBoundingClientRect().height)}px`; }).observe($("demo"));
  }

  function print(text) {
    $("out").append(text); // adds to the screen, leaving any selected text alone
    $("out").scrollTop = $("out").scrollHeight;
  }

  function chip(command) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = command;
    // Fills the bar only: the player still sends it. The keyboard opens only where there's a mouse.
    button.addEventListener("click", () => {
      $("cmd").value = command;
      if (matchMedia("(pointer: fine)").matches) $("cmd").focus({ preventScroll: true });
    });
    return button;
  }

  function resetHint() {
    $("hintbox").hidden = true;
    $("offer").replaceChildren();
  }

  function stop(state, message) {
    clearTimeout(timer);
    resume = null;
    setStatus(state);
    for (const id of ["cmd", "send", "hint"]) $(id).disabled = true;
    $("chips").replaceChildren();
    resetHint();
    if (message) { $("note").textContent = message; $("note").hidden = false; }
  }

  function fail(reason) {
    console.warn("demo failed:", reason);
    if (started) return stop("failed", "Something went wrong. Press Restart.");
    clearTimeout(timer);
    setStatus("failed");
    $("loading").hidden = true;
    $("start").hidden = true;
    $("fallback").hidden = false;
  }

  window.gameWrite = print;
  window.gameOver = () => stop("over");
  window.gameCrash = fail;
  window.gameRead = (state, handler) => {
    if (document.documentElement.dataset.state === "failed") return;
    resume = handler;
    current = window.nextStep(JSON.parse(state));
    if (!started) {
      started = true;
      clearTimeout(timer);
      $("intro").hidden = true;
      $("play").hidden = false;
      $("out").scrollTop = $("out").scrollHeight;
    }
    $("chips").replaceChildren(...current.suggestions.map(chip));
    setStatus("waiting");
  };

  function submit() {
    const line = $("cmd").value.trim();
    if (!resume || !line) return;
    const handler = resume;
    resume = null;
    $("cmd").value = "";
    resetHint();
    setStatus("running");
    print(`> ${line}\n`);
    handler(line);
  }

  const script = (name) => new Promise((resolve, reject) => {
    const tag = document.createElement("script");
    tag.src = new URL(name, base).href;
    tag.onload = resolve;
    tag.onerror = () => reject(new Error(`could not load ${name}`));
    document.body.append(tag);
  });

  // Nothing heavy downloads until the visitor asks for it.
  async function start() {
    if (document.documentElement.dataset.state !== "idle") return;
    setStatus("loading");
    $("start").hidden = true;
    $("loading").hidden = false;
    timer = setTimeout(() => fail("timed out"), START_TIMEOUT);
    try {
      const [text] = await Promise.all([
        fetch(new URL("game.txt", base)).then((r) => { if (!r.ok) throw new Error(`game.txt: ${r.status}`); return r.text(); }),
        script("hints.js"),
        script("classes.js"),
      ]);
      if (document.documentElement.dataset.state !== "loading") return;
      window.addEventListener("error", (e) => fail(e.message));
      window.main([text]);
    } catch (e) {
      fail(e);
    }
  }

  $("start").addEventListener("click", start);
  $("send").addEventListener("click", submit);
  $("cmd").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.repeat && !e.isComposing) submit(); });
  $("hint").addEventListener("click", () => {
    if (!current) return;
    $("hinttext").textContent = current.nudge;
    $("showme").hidden = !current.command;
    $("hintbox").hidden = false;
  });
  $("showme").addEventListener("click", () => $("offer").replaceChildren(chip(current.command)));
  // A reload, never a second call into the game: it keeps its state for as long as the page lives.
  $("restart").addEventListener("click", () => {
    const url = new URL(location.href);
    url.searchParams.set("go", "1");
    if (url.href === location.href) location.reload();
    else location.replace(url.href);
  });
  if (params.has("go")) start();
})();
