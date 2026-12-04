// Works out the next useful command from the game's state. No page code in here.
(() => {
  const ROOMS = ["wr", "cb", "cl", "ca", "pc", "se", "st", "do", "cw", "fr", "lr"];
  const NAMES = { pe: "pendant", k0: "key", bu: "redbutton", js: "joystick", an: "antenna", co: "controller", gu: "guitar", wc: "cash", fi: "finger", rb: "robotbody", ci: "circuit", ro: "robot", pl: "player", sf: "button" };
  const HOME = { pe: "wr", k0: "cb", bu: "cb", js: "cb", an: "cl", gu: "st", fi: "do", rb: "do", ci: "cw", sf: "fr" };
  const FORWARD = { wr: "welcomeportal", cb: "bedroomportal", cl: "classroomportal", ca: "cantineportal", pc: "cellportal", se: "sewerportal", st: "streetportal", do: "docksportal", cw: "warehouseportal" };
  // Something hidden until a tool is used on something.
  const LOCKED = { js: { tool: "k0", use: "use key on drawers" }, rb: { tool: "fi", use: "use finger on container" } };
  const NUDGES = {
    "get pendant": "The voice mentioned a pendant.",
    "use pendant on welcomeroom": "See what the pendant does in this room.",
    "move welcomeportal": "A way out has opened.",
    "get key": "Something here opens the drawers.",
    "use key on drawers": "Try the key on the drawers.",
    "get joystick": "Don't leave the joystick behind.",
    "get redbutton": "Check the bedside table.",
    "use redbutton on childsbedroom": "Press it and see.",
    "move bedroomportal": "Time to leave the bedroom.",
    "get antenna": "Something here pairs with the joystick.",
    "combine joystick antenna": "Put your two parts together.",
    "move classroomportal": "On to the next room.",
    "move cantineportal": "Nothing to do here. Keep moving.",
    "move cellportal": "Follow the convict.",
    "move sewerportal": "Get out of this smell.",
    "get guitar": "You could earn some money here.",
    "use guitar on street": "Play to the street.",
    "get cash": "Take your earnings.",
    "move streetportal": "Head for the next portal.",
    "get finger": "Look on the floor by the container.",
    "use finger on container": "It has a fingerprint lock.",
    "get robotbody": "You'll want that body.",
    "move docksportal": "Take the portal onward.",
    "get circuit": "Your robot body needs a brain.",
    "combine robotbody circuit": "Put them together.",
    "move warehouseportal": "The ring is next.",
    "combine robot controller": "Your robot needs its controller.",
    "get button": "Find the button that starts the fight.",
    "use button on ring": "Start the fight.",
    "warrior": "Warrior is the balanced choice.",
    "light": "Light hits more often, heavy hits harder.",
    "move finalexit": "The way home is open.",
    "quit": "You've finished. Quit to see your summary.",
  };

  const step = (command, nudge = NUDGES[command]) => ({ command, nudge });
  // The game names the finished bot "player", which reads as the visitor, so the wording calls it their bot.
  const label = (id) => (id === "pl" ? "your bot" : `the ${NAMES[id]}`);
  const there = (id) => (id === "pl" ? "There's your bot. Pick it up." : `There's the ${NAMES[id]} you need.`);

  function next(state) {
    if (state.ask === "class") return step("warrior");
    if (state.ask === "attack") return step("light");
    const here = state.room, now = ROOMS.indexOf(here);
    if (here === "lr") return step("quit");

    const carried = (id) => state.inv.includes(id) || state.equip.includes(id);
    const seenIn = (id) => ROOMS.find((r) => state.rooms[r].items.includes(id) || state.rooms[r].equip.includes(id));
    const open = (room, exit) => state.rooms[room].exits.includes(exit);
    // While something is still hidden and its tool isn't carried, the tool is what to go after.
    const target = (id) => (LOCKED[id] && !seenIn(id) && !carried(LOCKED[id].tool) ? LOCKED[id].tool : id);
    const at = (id) => ROOMS.indexOf(seenIn(id) || HOME[id]);

    // The step towards picking something up, or null if it lies further ahead.
    function fetch(wanted) {
      const id = target(wanted);
      const where = at(id);
      if (where > now) return null;
      if (where < now) {
        // A tool still in its own room isn't what the player missed: name the thing it unlocks.
        const missed = where === ROOMS.indexOf(HOME[wanted]) ? wanted : id;
        return step("move backportal", `You left ${label(missed)} behind. Go back for it.`);
      }
      if (seenIn(id) === here) return step(`get ${NAMES[id]}`, HOME[id] === here ? undefined : there(id));
      return LOCKED[id] ? step(LOCKED[id].use) : null;
    }

    function forward() {
      if (here === "wr" && !open("wr", "wp")) return carried("pe") ? step("use pendant on welcomeroom") : fetch("pe");
      if (here === "cb" && !open("cb", "cbp")) return carried("bu") ? step("use redbutton on childsbedroom") : fetch("bu");
      return FORWARD[here] ? step(`move ${FORWARD[here]}`) : step("look room", "Look around the room.");
    }

    if (open("fr", "ex")) return here === "fr" ? step("move finalexit") : forward();
    if (state.spent) return step("", "The start button only works once. Press Restart.");

    if (carried("js") && carried("an") && now >= ROOMS.indexOf("cl")) return step("combine joystick antenna");

    let wanted = [];
    if (carried("pl")) {
      if (!carried("sf")) wanted = ["sf"];
    } else {
      if (seenIn("pl")) wanted = ["pl"];
      else {
        if (!carried("co")) wanted.push(...(seenIn("co") ? ["co"] : ["js", "an"].filter((id) => !carried(id))));
        if (!carried("ro")) wanted.push(...(seenIn("ro") ? ["ro"] : ["rb", "ci"].filter((id) => !carried(id))));
      }
    }
    const due = wanted.filter((id) => at(target(id)) <= now).sort((a, b) => at(target(a)) - at(target(b)));
    for (const id of due) {
      const found = fetch(id);
      if (found) return found;
    }

    if (carried("rb") && carried("ci") && (here === "cw" || here === "fr")) return step("combine robotbody circuit");
    if (here === "fr") {
      if (carried("ro") && carried("co")) return step("combine robot controller");
      if (carried("pl")) return carried("sf") ? step("use button on ring") : fetch("sf");
    }
    // The street only adds score, so it is skipped once its pieces are elsewhere.
    if (here === "st" && !carried("wc")) {
      if (seenIn("wc") === "st") return step("get cash");
      if (!seenIn("wc") && carried("gu")) return step("use guitar on street");
      if (!seenIn("wc") && seenIn("gu") === "st") return step("get guitar");
    }
    return forward();
  }

  function nextStep(state) {
    const { command, nudge } = next(state);
    const suggestions = state.ask === "class" ? ["tank", "assassin", "warrior"]
      : state.ask === "attack" ? ["heavy", "light"]
      : [...new Set([command, "look room", "help"].filter(Boolean))];
    return { command, nudge, suggestions };
  }

  if (typeof module === "object") module.exports = { nextStep };
  else window.nextStep = nextStep;
})();
