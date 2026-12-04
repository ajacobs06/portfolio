import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { nextStep } = createRequire(import.meta.url)("../shell/hints.js");

// What each room shows at the start of a game.
const START = {
  wr: { items: [], equip: ["pe"], exits: [] },
  cb: { items: [], equip: ["k0", "bu"], exits: [] },
  cl: { items: ["an"], equip: [], exits: ["crp", "bcl"] },
  ca: { items: [], equip: [], exits: ["cp", "bca"] },
  pc: { items: [], equip: [], exits: ["pcp", "bpc"] },
  se: { items: [], equip: [], exits: ["sep", "bse"] },
  st: { items: [], equip: ["gu"], exits: ["stp", "bst"] },
  do: { items: [], equip: ["fi"], exits: ["dp", "bdo"] },
  cw: { items: ["ci"], equip: [], exits: ["wap", "bcw"] },
  fr: { items: [], equip: ["sf"], exits: ["bfr"] },
  lr: { items: [], equip: [], exits: [] },
};
function state(room, { inv = [], equip = [], rooms = {}, ask = "command", spent = false } = {}) {
  const all = structuredClone(START);
  for (const r of Object.values(all)) {
    r.items = r.items.filter((i) => !inv.includes(i));
    r.equip = r.equip.filter((e) => !equip.includes(e));
  }
  for (const [id, change] of Object.entries(rooms)) Object.assign(all[id], change);
  return { ask, room, inv, equip, rooms: all, spent };
}
const step = (s) => { const { command, nudge } = nextStep(s); return [command, nudge]; };

test("a fresh game starts with the pendant", () => {
  assert.deepEqual(step(state("wr")), ["get pendant", "The voice mentioned a pendant."]);
  assert.deepEqual(nextStep(state("wr")).suggestions, ["get pendant", "look room", "help"]);
});
test("the welcome portal is opened, then used", () => {
  assert.equal(step(state("wr", { equip: ["pe"] }))[0], "use pendant on welcomeroom");
  assert.equal(step(state("wr", { equip: ["pe"], rooms: { wr: { exits: ["wp"] } } }))[0], "move welcomeportal");
});
test("shut drawers need the key", () => {
  assert.deepEqual(step(state("cb")), ["get key", "Something here opens the drawers."]);
  assert.equal(step(state("cb", { equip: ["k0"] }))[0], "use key on drawers");
});
test("a joystick left behind sends the player back", () => {
  assert.deepEqual(step(state("cl")), ["move backportal", "You left the joystick behind. Go back for it."]);
});
test("a controller dropped here is picked up", () => {
  assert.deepEqual(step(state("ca", { rooms: { ca: { items: ["co"] } } })), ["get controller", "There's the controller you need."]);
});
test("the two controller parts are combined", () => {
  assert.equal(step(state("do", { inv: ["js", "an"] }))[0], "combine joystick antenna");
});
test("the robot parts are combined in the warehouse", () => {
  assert.equal(step(state("cw", { inv: ["co", "rb", "ci"] }))[0], "combine robotbody circuit");
});
test("reaching the ring without a circuit sends the player back", () => {
  assert.equal(step(state("fr", { inv: ["co", "rb"] }))[0], "move backportal");
});
test("a key dropped further ahead is reached by going forward", () => {
  const s = state("cb", { rooms: { cb: { equip: ["bu"], exits: ["cbp"] }, cl: { equip: ["k0"] } } });
  assert.equal(step(s)[0], "move bedroomportal");
});
test("a key dropped in the classroom is picked up there, not walked away from", () => {
  const s = state("cl", { equip: ["bu"], rooms: { cb: { equip: [], exits: ["cbp"] }, cl: { equip: ["k0"] } } });
  assert.deepEqual(step(s), ["get key", "There's the key you need."]);
});
test("a finger dropped further ahead is fetched before returning to the docks", () => {
  const rooms = { do: { equip: [] }, cw: { items: ["ci"], equip: ["fi"] } };
  assert.equal(step(state("do", { inv: ["co"], rooms }))[0], "move docksportal");
  assert.equal(step(state("cw", { inv: ["co"], rooms }))[0], "get finger");
});
test("a finger dropped behind sends the player back for it", () => {
  const rooms = { do: { equip: [] }, st: { equip: ["gu", "fi"] } };
  assert.deepEqual(step(state("do", { inv: ["co"], rooms })), ["move backportal", "You left the finger behind. Go back for it."]);
  assert.equal(step(state("st", { inv: ["co"], rooms }))[0], "get finger");
});
test("a ring button dropped outside the ring is fetched", () => {
  const rooms = { fr: { equip: [] }, cw: { items: [], equip: ["sf"] } };
  assert.equal(step(state("fr", { inv: ["pl"], rooms }))[0], "move backportal");
  assert.equal(step(state("cw", { inv: ["pl"], rooms }))[0], "get button");
});
test("the bot is called your bot, since its game name is player", () => {
  assert.deepEqual(step(state("fr", { rooms: { fr: { items: ["pl"] } } })), ["get player", "There's your bot. Pick it up."]);
  assert.deepEqual(step(state("fr", { rooms: { fr: { items: [] }, cw: { items: ["ci", "pl"] } } })), ["move backportal", "You left your bot behind. Go back for it."]);
});
test("the street steps are skipped once the cash was dropped elsewhere", () => {
  const s = state("st", { inv: ["co"], equip: ["gu"], rooms: { ca: { items: ["wc"] } } });
  assert.equal(step(s)[0], "move streetportal");
});
test("the ring: combine, press the button, then leave", () => {
  assert.equal(step(state("fr", { inv: ["co", "ro"] }))[0], "combine robot controller");
  assert.equal(step(state("fr", { inv: ["pl"] }))[0], "get button");
  assert.equal(step(state("fr", { inv: ["pl"], equip: ["sf"] }))[0], "use button on ring");
  assert.deepEqual(step(state("fr", { inv: ["pl"], equip: ["sf"], spent: true, rooms: { fr: { exits: ["bfr", "ex"] } } })), ["move finalexit", "The way home is open."]);
});
test("a button pressed too early can only be fixed by restarting", () => {
  const s = state("fr", { inv: ["pl"], equip: ["sf"], spent: true });
  assert.deepEqual(step(s), ["", "The start button only works once. Press Restart."]);
  assert.deepEqual(nextStep(s).suggestions, ["look room", "help"]);
});
test("fight questions offer the choices", () => {
  const pick = nextStep(state("fr", { ask: "class", spent: true }));
  assert.equal(pick.command, "warrior");
  assert.deepEqual(pick.suggestions, ["tank", "assassin", "warrior"]);
  assert.deepEqual(nextStep(state("fr", { ask: "attack", spent: true })).suggestions, ["heavy", "light"]);
});
test("the final room ends with quit", () => {
  assert.equal(step(state("lr"))[0], "quit");
});
