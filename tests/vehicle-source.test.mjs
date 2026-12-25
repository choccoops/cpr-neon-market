/**
 * vehicle-source.js, the one file that knows whose flags vehicle data is in: with Neon Vehicles, with only the
 * older vehicle sheet's data, and with neither. The same file is in Neon Hub, Neon At Home and Neon Market.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { VehicleSource: V, VEHICLES_ID: NEW, OLD_ID: OLD } = await import("../scripts/vehicle-source.js");

const people = new Map([["Actor.ann", { uuid: "Actor.ann", name: "Ann" }], ["Actor.bo", { uuid: "Actor.bo", name: "Bo" }], ["Actor.cy", { uuid: "Actor.cy", name: "Cy" }]]);
const [ann, bo, cy] = [...people.values()];

/** A world with these modules on. `api` stands in for Neon Vehicles'. */
function world(on = [], { gm = true, api = null } = {}) {
  globalThis.game = { user: { id: gm ? "gm" : "p1", isGM: gm }, actors: [], modules: new Map(on.map((id) => [id, { active: true, ...(id === NEW ? { api } : {}) }])) };
  globalThis.fromUuidSync = (uuid) => people.get(uuid) ?? null;
}
const set = (o, dotted, v) => {
  const keys = dotted.split(".");
  let t = o;
  for (const k of keys.slice(0, -1)) t = t[k] ??= {};
  if (keys.at(-1).startsWith("-=")) delete t[keys.at(-1).slice(2)];
  else t[keys.at(-1)] = structuredClone(v);
};
function actor(flags, items = []) {
  const a = { uuid: "Actor.van", id: "van", name: "Van", documentName: "Actor", type: "mook", flags: structuredClone(flags), updates: [] };
  a.items = items.map((i, n) => ({ id: `i${n}`, name: `Item ${n}`, flags: {}, ...structuredClone(i), parent: a }));
  a.update = async (u) => {
    a.updates.push(u);
    for (const [k, v] of Object.entries(u)) set(a, k, v);
  };
  return a;
}
const oldVan = (items) => actor({
  core: { sheetClass: `${OLD}.VehicleSheet` },
  [OLD]: { positions: [
    { id: "b", name: "Back Seat", order: 2, maxOccupants: 2, skills: "Evasion", occupants: ["Actor.bo"], bulletproofGlass: true, glassHpMax: 15, matchVehicleMove: true, note: "kept" },
    { id: "d", name: "Driver's Seat", order: 1, maxOccupants: 1, skills: "Drive Land Vehicle, Evasion", occupants: [], canControlWeapons: true, grantsTokenControl: true, bulletproofGlass: true, glassHpMax: 15, glassHp: 4 }
  ] }
}, items);
const newVan = (items) => actor({
  core: { sheetClass: `${NEW}.VehicleSheet` },
  [NEW]: { vehicle: { v: 1, kind: "land", speed: "", crewLocked: false, seats: [
    { id: "d", name: "Driver's Seat", kind: "driver", places: 1, drives: true, fires: true, movesToken: true, skills: ["Drive Land Vehicle", "Evasion"], stats: [], links: { move: "none", ref: false }, glass: { fitted: true, hp: 4, max: 15 }, crew: [] },
    { id: "b", name: "Back Seat", kind: "passenger", places: 2, drives: false, fires: false, movesToken: false, skills: ["Evasion"], stats: [], links: { move: "crewFromVehicle", ref: false }, glass: { fitted: true, hp: 15, max: 15 }, crew: ["Actor.bo"] }
  ] } }
}, items);
const OLD_ITEMS = [{ type: "weapon", flags: { [OLD]: { mountedPosition: "d" } } }, { type: "itemUpgrade", flags: { [OLD]: { mounted: true } } }, { type: "cyberware", flags: { [OLD]: { installed: true } } }, { type: "itemUpgrade" }, { type: "itemUpgrade", flags: { [OLD]: { mounted: false } } }];
const NEW_ITEMS = [{ type: "weapon", flags: { [NEW]: { seat: "d" } } }, { type: "itemUpgrade", flags: { [NEW]: { fitted: true } } }, { type: "cyberware", flags: { [NEW]: { fitted: true } } }, { type: "itemUpgrade" }, { type: "itemUpgrade", flags: { [NEW]: { fitted: false } } }];

/** What every module sees of the same van, whichever way it's kept. */
function reads(van, label) {
  assert.equal(V.isVehicle(van), true, label);
  assert.equal(V.kind(van), "land", label);
  assert.deepEqual(V.seats(van).map((s) => [s.id, s.name, s.kind, s.places, s.drives, s.fires, s.movesToken, s.skills, s.glass, s.crew, s.index, s.free]), [
    ["d", "Driver's Seat", "driver", 1, true, true, true, ["Drive Land Vehicle", "Evasion"], { fitted: true, hp: 4, max: 15 }, [], 0, 1],
    ["b", "Back Seat", "passenger", 2, false, false, false, ["Evasion"], { fitted: true, hp: 15, max: 15 }, ["Actor.bo"], 1, 1]
  ], label);
  assert.equal(V.driver(van), null, `${label}: nobody at the wheel is nobody, not the first passenger`);
  assert.deepEqual(V.crew(van).map((c) => [c.uuid, c.name, c.seat, c.driver]), [["Actor.bo", "Bo", "b", false]], label);
  assert.equal(V.seatOf(van, bo)?.id, "b", label);
  assert.equal(V.seatOf(van, ann), null, label);
  assert.deepEqual(V.freeSeats(van, bo).map((s) => s.id), ["d"], label);
  assert.deepEqual(V.freeSeats(van).map((s) => s.id), ["d", "b"], label);
  assert.deepEqual(V.guns(van).map((g) => [g.id, g.seat]), [["i0", "d"]], label);
  assert.deepEqual(V.guns(van, "b"), [], label);
  assert.deepEqual(van.items.map((i) => V.isFitted(i)), [false, true, true, false, false], label);
  assert.equal(V.isFitted(van.items[3], { fallback: true }), true, `${label}: nothing says, and the module's own answer counts`);
  assert.equal(V.isFitted(van.items[4], { fallback: true }), false, `${label}: it says no`);
  assert.equal(V.mountedSeat(van.items[0]), "d", label);
  assert.equal(V.mountedSeat(van.items[3]), null, label);
}

test("only the older sheet's data: read from its flags, and written back to them", async () => {
  for (const on of [[OLD], []]) {
    world(on);
    assert.equal(V.active(), on.length > 0);
    const van = oldVan(OLD_ITEMS);
    reads(van, `old data, ${on.length ? "its module on" : "no module on"}`);
    assert.equal(V.isLegacy(van), true);
    assert.equal((await V.setGlass(van, "b", 6)).ok, true);
    const [b, d] = van.flags[OLD].positions;
    assert.deepEqual([b.glassHp, b.glassHpMax, b.note, b.matchVehicleMove, d.glassHp], [6, 15, "kept", true, 4], "the rest of the seat, and the other seat, as they were");
    assert.equal(d.occupants.length, 0);
    assert.equal((await V.move(ann, van)).ok, true);
    assert.equal(V.seatOf(van, ann).id, "b", "with no seat named: one that doesn't drive");
    assert.equal((await V.move(cy, van, "b")).reason, "full");
    assert.equal((await V.move(ann, van, "d")).ok, true);
    assert.equal(V.driver(van), ann);
    assert.equal((await V.leave(ann, van)).ok, true);
    assert.equal((await V.leave(ann, van)).reason, "notAboard");
    const seats = V.seats(van);
    const done = await V.setSeats(van, [{ ...seats[0], places: 2 }, seats[1], { ...seats[1], id: "x", name: "Extra", crew: [] }]);
    assert.equal(done.ok, true);
    assert.deepEqual(V.seats(van).map((s) => [s.id, s.places, s.crew.length]), [["d", 2, 0], ["b", 2, 1], ["x", 2, 0]]);
    assert.equal(van.flags[OLD].positions.at(-1).builtIn, false);
    const n = van.updates.length;
    await V.setSeats(van, V.seats(van));
    assert.equal(van.updates.length, n, "nothing to change, nothing written");
    assert.equal(van.flags[NEW], undefined, "nothing of ours is left on it");
  }
});

test("Neon Vehicles' data with its module off: read from the flags, written by a GM only", async () => {
  world([]);
  const van = newVan(NEW_ITEMS);
  reads(van, "our data, no module on");
  assert.equal(V.isLegacy(van), false);
  assert.equal((await V.setGlass(van, "d", 9)).ok, true);
  assert.equal((await V.move(ann, van, "d")).ok, true);
  const [d] = van.flags[NEW].vehicle.seats;
  assert.deepEqual([d.glass.hp, d.crew, "index" in d, "free" in d], [9, ["Actor.ann"], false, false]);
  world([], { gm: false });
  assert.equal((await V.setGlass(van, "d", 1)).reason, "notAllowed");
  assert.equal(V.seats(van)[0].glass.hp, 9);
});

test("Neon Vehicles on: its API is asked, and makes the changes", async () => {
  const calls = [];
  const said = (name) => async (...args) => (calls.push([name, ...args.slice(1)]), { ok: true });
  const mine = newVan(NEW_ITEMS);
  const theirs = oldVan(OLD_ITEMS);
  // The API's answers for either van, worked out by the flags of the first.
  world([]);
  const views = V.seats(mine);
  const vehicles = new Set([mine, theirs]);
  const api = {
    isVehicle: (a) => vehicles.has(a), isManaged: (a) => a === mine, kind: () => "land", seats: (a) => structuredClone(views).map((s) => ({ ...s, from: a.name })),
    guns: (a, { seat = null } = {}) => (seat && seat !== "d" ? [] : [{ id: "i0", item: a.items[0], seat: "d" }]), isOnLoan: (u) => u.id === "p1",
    seat: said("seat"), leave: said("leave"), damageGlass: said("damageGlass"), repairGlass: said("repairGlass"), setSeats: said("setSeats")
  };
  world([NEW], { api });
  reads(mine, "our API");
  assert.equal(V.seats(mine)[0].from, "Van", "what it says, not the flags");
  await V.move(ann, mine, "b");
  await V.leave(bo, mine);
  await V.setGlass(mine, "d", 1);
  await V.setGlass(mine, "d", 99);
  await V.setGlass(mine, "d", 4);
  await V.setSeats(mine, V.seats(mine));
  await V.setSeats(mine, V.seats(mine).map((s) => ({ ...s, places: 3 })));
  assert.deepEqual(calls.map((c) => c.slice(0, 3)).slice(0, 4), [["seat", mine, "b"], ["leave", { vehicle: mine }], ["damageGlass", "d", 3], ["repairGlass", "d", 11]], "what's taken off or put back, never past full");
  assert.deepEqual(calls.slice(4).map(([name, seats]) => [name, seats.map((s) => s.places), "free" in seats[0]]), [["setSeats", [3, 3], false]], "only what changes");
  assert.equal(mine.updates.length, 0, "no flags written from here");
  // One the older module still runs: read through the API, written where that module looks.
  world([NEW, OLD], { api });
  reads(theirs, "our API, not converted");
  calls.length = 0;
  await V.setGlass(theirs, "b", 2);
  assert.deepEqual([calls.length, theirs.flags[OLD].positions[0].glassHp], [0, 2]);
  // Its module on, and its data stale: a converted vehicle's old marks say nothing any more.
  const converted = newVan([{ type: "itemUpgrade", flags: { [OLD]: { mounted: true } } }, { type: "weapon", flags: { [OLD]: { mountedPosition: "d" } } }]);
  converted.flags[OLD] = theirs.flags[OLD];
  assert.deepEqual([V.isFitted(converted.items[0]), V.mountedSeat(converted.items[1]), V.isLegacy(converted)], [false, null, false]);
  // A module that's on but broken (no api) still leaves the flags.
  world([NEW]);
  assert.equal(V.seats(mine).length, 2);
});

test("with neither: nothing, and nothing goes wrong", async () => {
  for (const on of [[], [OLD], [NEW]]) {
    world(on, { api: { isVehicle: () => false, isManaged: () => false, seats: () => [], guns: () => [], isOnLoan: () => false } });
    const someone = actor({}, [{ type: "weapon" }, { type: "itemUpgrade" }]);
    for (const a of [someone, null, undefined]) {
      assert.deepEqual([V.isVehicle(a), V.kind(a), V.seats(a), V.crew(a), V.driver(a), V.seatOf(a, ann), V.freeSeats(a), V.guns(a), V.isOnLoan({ id: "p1" }, a), V.isLegacy(a)], [false, null, [], [], null, null, [], [], false, false]);
    }
    assert.equal(V.isFitted(someone.items[1]), false);
    assert.equal(V.isFitted(null), false);
    assert.equal(V.mountedSeat(null), null);
    assert.deepEqual([(await V.move(ann, someone)).ok, (await V.leave(ann, someone)).ok, (await V.setGlass(someone, "d", 1)).ok], [false, false, false]);
    assert.equal(someone.updates.length, 0);
    assert.deepEqual([V.sheetFor(someone), V.oldOnly(someone)], [null, null]);
  }
  delete globalThis.game;
  assert.equal(V.active(), false, "nor before Foundry is there");
  assert.equal(V.isVehicle({ flags: {} }), false);
});

test("what an update touches, and whether an upgrade was mounted before it", () => {
  world([NEW], { api: {} });
  for (const id of [NEW, OLD]) {
    assert.equal(V.changed({ flags: { [id]: { x: 1 } } }), true);
    assert.equal(V.changed({ flags: { [`-=${id}`]: null } }), true);
  }
  for (const c of [{}, null, { name: "x" }, { flags: { core: {} } }]) assert.equal(V.changed(c), false);
  const cases = [[newVan, NEW, "fitted"], [oldVan, OLD, "mounted"]];
  for (const [make, id, key] of cases) {
    const on = make([{ type: "itemUpgrade", flags: { [id]: { [key]: true } } }]).items[0];
    const off = make([{ type: "itemUpgrade" }]).items[0];
    assert.equal(V.wasFitted(on, { flags: { [id]: { [key]: true } } }), false, "just mounted");
    assert.equal(V.wasFitted(off, { flags: { [id]: { [`-=${key}`]: null } } }), true, "just taken off");
    assert.equal(V.wasFitted(on, { name: "x" }), true);
    assert.equal(V.wasFitted(on, { flags: { [id === NEW ? OLD : NEW]: { mounted: true, fitted: true } } }), true, "the other's marks don't count here");
  }
});

test("data for a vehicle's new item, its sheet, and what the older module alone goes by", () => {
  const data = { name: "Gun", type: "weapon", flags: { [NEW]: { seat: "x" }, [OLD]: { mountedPosition: "x" }, other: { a: 1 } } };
  world([NEW], { api: {} });
  assert.deepEqual(V.itemFor(newVan(), data, { seat: "d" }).flags, { [NEW]: { seat: "d" }, [OLD]: { mountedPosition: "x" }, other: { a: 1 } });
  assert.deepEqual(V.itemFor(oldVan(), data, { seat: "d" }).flags, { [OLD]: { mountedPosition: "d" }, other: { a: 1 } });
  assert.equal(data.flags[NEW].seat, "x", "the original isn't touched");
  const both = newVan([{ type: "weapon", flags: { [NEW]: { seat: "d" } } }, { type: "gear" }]);
  both.flags[OLD] = oldVan().flags[OLD];
  assert.deepEqual([V.sheetFor(newVan()), V.sheetFor(oldVan()), V.oldOnly(both)], [null, `${NEW}.VehicleSheet`, null]);
  world([OLD]);
  assert.deepEqual([V.sheetFor(newVan()), V.sheetFor(oldVan())], [`${OLD}.VehicleSheet`, null]);
  assert.deepEqual(V.oldOnly(both), { actor: { [`flags.-=${NEW}`]: null }, items: [{ _id: "i0", [`flags.-=${NEW}`]: null }] });
  world([]);
  assert.deepEqual([V.sheetFor(newVan()), V.sheetFor(oldVan()), V.oldOnly(both)], [null, null, null]);
});

test("a vehicle on loan isn't its driver's own", () => {
  world([]);
  const van = newVan();
  van.flags[NEW].loans = { p1: { given: 3, before: null } };
  assert.deepEqual([V.isOnLoan({ id: "p1" }, van), V.isOnLoan({ id: "p2" }, van), V.isOnLoan(null, van)], [true, false, false]);
});

test("no other script names a vehicle sheet module", () => {
  for (const f of readdirSync(path.join(root, "scripts"), { recursive: true }).filter((x) => x.endsWith(".js") && x !== "vehicle-source.js")) {
    assert.doesNotMatch(readFileSync(path.join(root, "scripts", f), "utf8"), /mmutons-cyberpunk-red-vas|cpr-neon-vehicles/, f);
  }
});

// Against the real thing, when its checkout is beside this one.
const beside = path.join(root, "..", "cpr-neon-vehicles");
test("Neon Vehicles itself answers in these shapes", { skip: !existsSync(path.join(beside, "tests/helpers/foundry.mjs")) && "cpr-neon-vehicles isn't beside this module" }, async () => {
  const load = (f) => import(pathToFileURL(path.join(beside, f)).href);
  const keep = Object.fromEntries(["game", "Hooks", "ui", "foundry", "fromUuidSync", "ChatMessage", "CONST", "Actor"].map((k) => [k, globalThis[k]]));
  try {
    const { install } = await load("tests/helpers/foundry.mjs");
    let w = install();
    const [{ api }, { Ops }, { Convert }, { Socket }] = [await load("scripts/api.js"), await load("scripts/ops.js"), await load("scripts/convert.js"), await load("scripts/socket.js")];
    Ops.convert = (a, o) => Convert.run(a, o);
    const start = (oldModule) => {
      w = install({ oldModule });
      Socket.pending.clear();
      Socket.init((op, args, user, o) => Ops.handle(op, args, user, o));
      game.modules.get(NEW).api = api;
    };
    const make = (from) => w.add({ name: "Van", type: "mook", system: { stats: { move: { value: 20 } }, derivedStats: { hp: { value: 50, max: 50 } } }, flags: from.flags, items: from.items.map(({ parent, id, ...i }) => ({ _id: id, system: {}, ...i })) });
    const seen = (v) => V.seats(v).map((s) => [s.id, s.kind, s.places, s.drives, s.fires, s.skills, s.glass, s.crew, s.free]);
    world([]);
    const flagsSay = [seen(oldVan(OLD_ITEMS)), seen(newVan(NEW_ITEMS))];
    assert.deepEqual(flagsSay[0], flagsSay[1]);
    for (const [from, items, oldModule] of [[newVan, NEW_ITEMS, false], [oldVan, OLD_ITEMS, false], [oldVan, OLD_ITEMS, true]]) {
      start(oldModule);
      const p = w.person("Ann", "p1");
      const base = from(items);
      base.flags[from === newVan ? NEW : OLD][from === newVan ? "vehicle" : "positions"] = JSON.parse(JSON.stringify(from === newVan ? base.flags[NEW].vehicle : base.flags[OLD].positions).replaceAll("Actor.bo", w.person("Bo", "p2").uuid));
      const van = make(base);
      const strip = (rows) => rows.map((r) => r.toSpliced(7, 1));
      assert.deepEqual(strip(seen(van)), strip(flagsSay[0]), "the API reads as the flags do");
      assert.deepEqual([...van.items].map((i) => V.isFitted(i)), [false, true, true, false, false]);
      assert.deepEqual(V.guns(van).filter((g) => g.seat).map((g) => [g.id, g.seat]), [["i0", "d"]]);
      const all = [await V.setGlass(van, "d", 9), await V.move(p, van, "d"), await V.setSeats(van, V.seats(van).map((s) => (s.id === "b" ? { ...s, places: 4 } : s)))];
      assert.deepEqual(all.map((r) => r.ok), [true, true, true], JSON.stringify(all));
      assert.deepEqual(V.seats(van).map((s) => [s.places, s.glass.hp, s.crew.length]), [[1, 9, 1], [4, 15, 1]]);
      assert.equal(V.driver(van), p);
      assert.deepEqual([...van.items].map((i) => V.isFitted(i)), [false, true, true, false, false], "and still, once converted");
      assert.equal(!!van.flags[NEW]?.vehicle, !oldModule, "the older module's vehicles stay its own while it's on");
      assert.equal((await V.leave(p, van)).ok, true);
    }
  } finally {
    Object.assign(globalThis, keep);
  }
});
