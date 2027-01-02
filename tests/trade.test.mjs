import { eq, throws, done, load, settings, chat, gmUser, player, register, setModule, MockActor } from "./helpers/foundry.mjs";

const { TradeDesk } = await load("scripts/trade/trade-desk.js");
const { ShopSocket } = await load("scripts/socket.js");
const rules = await load("scripts/trade/trade-rules.js");
const { planSwap } = await load("scripts/item-mover.js");

/* ---------- a table: a GM, two players and RED's own items ---------- */

const copy = (x) => JSON.parse(JSON.stringify(x));

/** Items as RED's data models answer: what's installed in what is worked out from the lists. */
class Trader extends MockActor {
  constructor({ type = "character", ...data }) {
    super(data);
    this.type = type;
    this.img = "a.svg";
    this.system.installedItems = { list: [] };
    if (type === "mook") delete this.system.wealth;
    this.stop = null;
  }
  get hasPlayerOwner() { return typeof this.owner === "string"; }
  get isOwner() { return this.testUserPermission(game.user, "OWNER"); }
  add(data) {
    const actor = this;
    const item = super.add({ img: "i.svg", ...copy(data), id: data._id ?? data.id });
    item.isEmbedded = true;
    const list = (i) => i.system.installedItems?.list ?? [];
    const holders = () => [...(actor.system.installedItems.list.includes(item.id) ? [actor.id] : []), ...[...actor.items].filter((i) => list(i).includes(item.id)).map((i) => i.id)];
    Object.defineProperties(item.system, {
      isInstalled: { get: () => holders().length > 0 },
      installedIn: { get: holders },
      hasAmmoLoaded: { get: () => list(item).some((id) => actor.items.get(id)?.type === "ammo") },
      loadedAmmo: { get: () => list(item).map((id) => actor.items.get(id)).find((i) => i?.type === "ammo") }
    });
    item.toObject = () => copy({ _id: item.id, name: item.name, type: item.type, img: item.img, system: item.system, flags: item.flags, sort: 5, folder: null });
    item.recursiveGetAllInstalledItems = () => list(item).map((id) => actor.items.get(id)).filter(Boolean).flatMap((i) => [i, ...i.recursiveGetAllInstalledItems()]);
    return item;
  }
  async createEmbeddedDocuments(type, list, options) {
    if (this.stop === "create") throw new Error("disk full");
    this.options = options;
    const kept = this.stop === "veto" ? list.slice(1) : list;
    return super.createEmbeddedDocuments(type, kept);
  }
  async deleteEmbeddedDocuments(type, ids, options) {
    if (this.stop === "delete") { this.stop = null; throw new Error("no deleting"); }
    return super.deleteEmbeddedDocuments(type, ids, options);
  }
  /** Everything about it that a trade may touch. */
  get state() {
    return JSON.stringify({ eb: this.system.wealth?.value ?? null, items: [...this.items].map((i) => i.toObject()).sort((a, b) => a._id.localeCompare(b._id)) });
  }
}

const p2 = { id: "p2", name: "Second", isGM: false };
const gm2 = { id: "gm2", name: "Other GM", isGM: true };
const everybody = [gmUser, player, p2, gm2];
for (const u of everybody) u.active = true;
gm2.active = false;
game.users = { activeGM: gmUser, get: (id) => everybody.find((u) => u.id === id), filter: (f) => everybody.filter(f) };
game.combats = [];
game.socket = { on() {}, emit() {} };

const defaults = { tradeEnabled: true, tradeWho: "everyone", tradeApproval: false, tradeInCombat: true, tradeTimeout: 60, tradeCard: "private", tradeLog: [] };
const reset = () => { Object.assign(settings, copy(defaults)); chat.length = 0; told.length = 0; TradeDesk.trades.clear(); };
const told = [];
TradeDesk.deliver = (event, payload) => told.push([event, copy(payload)]);
const last = (event) => told.filter(([e]) => e === event).at(-1)?.[1];

/** Timers are run by hand. */
const timers = new Map();
let t = 0;
globalThis.setTimeout = (fn, ms) => { timers.set(++t, { fn, ms }); return t; };
globalThis.clearTimeout = (id) => timers.delete(id);
const fire = () => { for (const [id, { fn }] of [...timers]) { timers.delete(id); fn(); } };

const inst = (list = []) => ({ list, slots: 3, usedSlots: list.length });
const gun = (id, list, rounds, extra = {}) => ({ id, name: "LMG", type: "weapon", flags: {}, system: { equipped: "equipped", magazine: { value: rounds, max: 50 }, installedItems: inst(list) }, ...extra });
const ammo = (id, amount, extra = {}) => ({ id, name: "Basic Rifle", type: "ammo", flags: {}, system: { amount, variety: "rifle", type: "basic" }, ...extra });
const thing = (id, type, system = {}, extra = {}) => ({ id, name: id, type, flags: {}, system, ...extra });

TradeDesk.init();
const ops = Object.fromEntries(["request", "answer", "offer", "ready", "cancel", "approve", "undo", "mine"].map((op) => [op, (payload, user) => TradeDesk[op](payload, user)]));
function table(extra = {}) {
  const v = new Trader({ id: "v", name: "V", owner: "p1", wealth: 1000 });
  const j = new Trader({ id: "j", name: "Jackie", owner: "p2", wealth: 200, ...extra });
  register(v, j);
  return { v, j };
}
async function open(v, j) {
  const { id } = await ops.request({ fromUuid: v.uuid, toUuid: j.uuid }, player);
  if (TradeDesk.trades.get(id).status === "requested") await ops.answer({ id, accept: true }, p2);
  return id;
}
const tick = async (id, side, user) => ops.ready({ id, side, ready: true, rev: TradeDesk.trades.get(id)?.rev }, user);
const both = async (id) => { await tick(id, "a", player); return tick(id, "b", p2); };

/* ---------- what can be traded ---------- */

{
  reset();
  const { v } = table();
  const why = (item) => rules.refusal(item)?.key ?? null;
  for (const type of ["weapon", "armor", "clothing", "gear", "ammo", "drug", "cyberware", "cyberdeck", "program", "itemUpgrade", "vehicle"]) {
    eq(`a loose ${type} can go`, why(v.add(thing(`t-${type}`, type, { amount: 2 }))), null);
  }
  for (const type of ["skill", "role", "criticalInjury", "netarch"]) eq(`a ${type} can't`, why(v.add(thing(type, type))), "NotPhysical");
  eq("nor bare hands", why(v.add(thing("fists", "weapon", { weaponType: "unarmed" }))), "NotPhysical");
  eq("nor core items", why(v.add(thing("core", "cyberware", { core: true }))), "Core");
  eq("nor housing", why(v.add(thing("flat", "gear", { amount: 1 }, { flags: { "cpr-neon-hub": { lifestyle: { rent: 1 } } } }))), "Lifestyle");
  eq("nor a borg body", why(v.add(thing("borg", "cyberware", {}, { flags: { "cpr-neon-full-borg": { fbcPackage: true } } }))), "FullBorg");
  eq("an empty stack is nothing", why(v.add(thing("none", "gear", { amount: 0 }))), "NoneLeft");
  const arm = v.add(thing("arm", "cyberware", { installedItems: inst(["popup"]) }));
  const popup = v.add(thing("popup", "cyberware"));
  eq("an option in a loose foundation goes with it", [why(arm), why(popup)], [null, "Installed"]);
  v.system.installedItems.list = ["arm"];
  eq("installed in the body", why(arm), "InBody");
  const shot = v.add(ammo("a1", 10));
  v.add(gun("g1", ["a1"], 5));
  eq("spare rounds of loaded ammo are loose", why(shot), null);
  const ice = v.add(thing("ice", "program", { class: "blackice", isRezzed: true }));
  const deck = v.add(thing("deck", "cyberdeck", { installedItems: inst(["ice"]) }));
  eq("a deck with a Rezzed Black ICE stays", [why(deck), why(ice)], ["Rezzed", "Installed"]);
  eq("the gun made by a pop-up stays with it", why(v.add(thing("pg", "weapon", {}, { flags: { "cpr-neon-hub": { popupOf: "popup" } } }))), "PartOf");
}

/* ---------- offers ---------- */

{
  reset();
  const { v, j } = table();
  v.add(thing("drugs", "drug", { amount: 3 }));
  v.add(thing("jacket", "clothing", { amount: 2, installedItems: inst(["up"]) }));
  v.add(thing("up", "itemUpgrade"));
  eq("an offer is cleaned up", rules.checkOffer(v, j, { items: [{ id: "drugs", qty: 2 }, { id: "drugs", qty: 3 }], eb: 10 }), { items: [{ id: "drugs", qty: 2 }], eb: 10 });
  for (const qty of [0, 4, 1.5, "x"]) await throws(`${qty} of 3`, () => rules.checkOffer(v, j, { items: [{ id: "drugs", qty }] }), "BadQty");
  await throws("part of an upgraded stack", () => rules.checkOffer(v, j, { items: [{ id: "jacket", qty: 1 }] }), "Whole");
  await throws("an item that isn't there", () => rules.checkOffer(v, j, { items: [{ id: "nope" }] }), "ItemGone");
  for (const eb of [-5, 0.5]) await throws(`${eb}eb`, () => rules.checkOffer(v, j, { eb }), "BadMoney");
  await throws("more than they have", () => rules.checkOffer(v, j, { eb: 1001 }), "NotEnoughFunds");
  const mook = new Trader({ id: "m", name: "Tyger", type: "mook" });
  await throws("money to a mook", () => rules.checkOffer(v, mook, { eb: 5 }), "NoWallet");
}

/* ---------- who may ---------- */

{
  reset();
  const { v, j } = table();
  const ask = (user = player, from = v, to = j) => ops.request({ fromUuid: from.uuid, toUuid: to.uuid }, user);
  settings.tradeEnabled = false;
  await throws("switched off", () => ask(), "Error.Off");
  settings.tradeEnabled = true;
  settings.tradeWho = "trusted";
  await throws("trusted only", () => ask(), "MayNot");
  player.isTrusted = true;
  const first = await ask();
  eq("a trusted player may", first.status, "requested");
  await ops.cancel({ id: first.id }, player);
  settings.tradeWho = "gm";
  await throws("GM only", () => ask(), "MayNot");
  settings.tradeWho = "everyone";
  await throws("somebody else's character", () => ask(player, j, v), "NotOwner");
  await throws("with oneself", () => ask(player, v, v), "Self");
  const box = new Trader({ id: "box", name: "Box", type: "container", owner: false });
  register(v, j, box);
  await throws("a container", () => ask(player, v, box), "BadActor");
  settings.tradeInCombat = false;
  game.combats = [{ started: true, combatants: [{ actor: j }] }];
  await throws("in combat", () => ask(), "Combat");
  settings.tradeInCombat = true;
  const { id } = await ask();
  await throws("one trade at a time", () => ask(), "Busy");
  game.combats = [];
  await throws("only the one asked answers", () => ops.answer({ id, accept: true }, player), "NotYours");
  await ops.answer({ id, accept: false }, p2);
  eq("declined", [TradeDesk.trades.size, last("tradeEnd").reason, last("tradeHook").hook], [0, "declined", "tradeCancelled"]);
  eq("its timer went too", timers.size, 0);

  await ask();
  eq("60 seconds to answer", [...timers.values()].map((x) => x.ms), [60000]);
  fire();
  eq("nobody answered", [TradeDesk.trades.size, last("tradeEnd").reason], [0, "timeout"]);

  p2.active = false;
  const offline = await ask();
  eq("owner offline: a GM answers", [TradeDesk.trades.get(offline.id).sides.b.userId, offline.status], ["gm", "requested"]);
  TradeDesk.trades.clear();
  p2.active = true;
  const byGM = await ask(gmUser);
  eq("a GM starts one: both players are asked", [offline.status, ...["a", "b"].map((k) => TradeDesk.trades.get(byGM.id).sides[k].accepted)], ["requested", false, false]);
  timers.clear();
}

/* ---------- a gun with its upgrade and magazine ---------- */

{
  reset();
  const { v, j } = table();
  v.add(ammo("spare", 90));
  v.add(thing("scope", "itemUpgrade", {}));
  v.add(gun("lmg", ["scope", "spare"], 37, { flags: { "other-mod": { skin: "gold", holds: "scope" } } }));
  const plan = planSwap(v, j, { a: [{ id: "lmg" }], b: [] });
  eq("planning touches nothing", [v.items.size, j.items.size], [3, 0]);
  eq("only the gun and its upgrade leave", plan.a.remove.map((i) => i._id).sort(), ["lmg", "scope"]);

  const id = await open(v, j);
  await ops.offer({ id, side: "a", items: [{ id: "lmg" }], eb: 0 }, player);
  await ops.offer({ id, side: "b", items: [], eb: 150 }, p2);
  eq("both see it", [last("tradeState").sides.a.lines[0].rounds, last("tradeState").sides.a.lines[0].inside.length, last("tradeState").sides.b.offer.eb], [37, 1, 150]);
  await both(id);
  const got = j.items.get("lmg");
  eq("the gun arrives with its rounds, unequipped", [got.system.magazine.value, got.system.equipped, got.flags["other-mod"]], [37, "carried", { skin: "gold", holds: "scope" }]);
  const [up, rounds] = got.system.installedItems.list.map((x) => j.items.get(x));
  eq("linked to ammo of its new owner, none of it spare", [up.id, rounds.type, rounds.name, rounds.system.amount], ["scope", "ammo", "Basic Rifle", 0]);
  eq("the giver keeps the spare rounds", [...v.items].map((i) => [i.id, i.system.amount]), [["spare", 90]]);
  eq("paid", [v.system.wealth.value, j.system.wealth.value], [1150, 50]);
  eq("both ledgers name the other", [v.system.wealth.transactions.at(-1)[1].includes("Jackie"), j.system.wealth.transactions.at(-1)[1].includes('"V"') || j.system.wealth.transactions.at(-1)[1].includes("V")], [true, true]);
  eq("one card, for the two and the GM", [chat.length, chat[0].whisper], [1, ["p1", "p2", "gm", "gm2"]]);
  eq("completed", [TradeDesk.trades.size, last("tradeHook").hook, last("tradeHook").payload.from.items[0].name], [0, "tradeCompleted", "LMG"]);

  // Undo, after firing seven rounds and buying more.
  got.system.magazine.value = 30;
  await throws("a player can't undo", () => ops.undo({ trade: id }, player), "GMOnly");
  j.system.wealth.value = 50;
  await ops.undo({ trade: id }, gmUser);
  const home = v.items.get("lmg");
  eq("undone: back where it was, with what's left in it", [home.system.magazine.value, home.system.installedItems.list, v.items.get("spare").system.amount], [30, ["scope", "spare"], 90]);
  eq("and nothing left behind", [j.items.size, v.system.wealth.value, j.system.wealth.value], [0, 1000, 200]);
  await throws("once", () => ops.undo({ trade: id }, gmUser), "NoUndo");
}

/* ---------- ammo that's loaded and ammo that comes along ---------- */

{
  reset();
  const { v, j } = table();
  v.add(ammo("spare", 40));
  v.add(gun("one", ["spare"], 10));
  v.add(gun("two", ["spare"], 20, { name: "Rifle" }));
  j.add(ammo("theirs", 5));
  const id = await open(v, j);
  await ops.offer({ id, side: "a", items: [{ id: "spare", qty: 40 }, { id: "one" }] }, player);
  await ops.offer({ id, side: "b", items: [], eb: 1 }, p2);
  await both(id);
  eq("joined their stack, and the gun draws on it", [j.items.get("theirs").system.amount, j.items.get("one").system.installedItems.list, j.items.size], [45, ["theirs"], 2]);
  eq("the gun that stayed is still loaded", [v.items.get("spare").system.amount, v.items.get("two").system.installedItems.list, v.items.get("two").system.magazine.value], [0, ["spare"], 20]);
}

/* ---------- a cyberdeck with its programs, both ways at once ---------- */

{
  reset();
  const { v, j } = table();
  v.add(thing("sword", "program", { isRezzed: true }));
  v.add(thing("deck", "cyberdeck", { equipped: "equipped", installedItems: inst(["sword", "gone"]) }));
  j.add(thing("deck", "gear", { amount: 1 }));
  j.add(thing("plate", "armor", { equipped: "equipped" }));
  j.system.externalData = { currentArmorBody: { id: "plate", value: 11, max: 11 } };
  const id = await open(v, j);
  await ops.offer({ id, side: "a", items: [{ id: "deck" }] }, player);
  await ops.offer({ id, side: "b", items: [{ id: "plate" }] }, p2);
  await both(id);
  const deck = [...j.items].find((i) => i.type === "cyberdeck");
  eq("an id that's taken gets a new one", [deck.id === "deck", j.items.get("deck").type], [false, "gear"]);
  eq("its program is in it, not running", [deck.system.installedItems.list, j.items.get("sword").system.isRezzed], [["sword"], false]);
  eq("worn armor comes off", [v.items.get("plate").system.equipped, j.system.externalData.currentArmorBody], ["carried", { id: null, value: 0, max: 0 }]);
  eq("created exactly as given", [j.options.cprIsMigrating, j.options.keepId], [true, true]);
}

/* ---------- stacks ---------- */

{
  reset();
  const { v, j } = table();
  v.add(thing("Speedheal", "drug", { amount: 5 }));
  j.add({ ...thing("s2", "drug", { amount: 1 }), name: "Speedheal" });
  v.add(thing("Coat", "clothing", { amount: 1, installedItems: inst() }, { flags: { "some-mod": { color: "red" } } }));
  j.add({ ...thing("c2", "clothing", { amount: 1, installedItems: inst() }), name: "Coat" });
  const id = await open(v, j);
  await ops.offer({ id, side: "a", items: [{ id: "Speedheal", qty: 2 }, { id: "Coat", qty: 1 }] }, player);
  await both(id);
  eq("the same drug joins the stack", [v.items.get("Speedheal").system.amount, j.items.get("s2").system.amount], [3, 3]);
  eq("a marked coat stays itself", [j.items.size, j.items.get("Coat").flags["some-mod"]], [3, { color: "red" }]);
  await ops.undo({ trade: id }, gmUser);
  eq("undone", [v.items.get("Speedheal").system.amount, j.items.get("s2").system.amount, j.items.size], [5, 1, 2]);
}

/* ---------- it all happens or none of it ---------- */

for (const [what, who] of [["create", "j"], ["veto", "j"], ["delete", "v"], ["delete", "j"]]) {
  reset();
  const { v, j } = table();
  v.add(ammo("spare", 9));
  v.add(thing("scope", "itemUpgrade"));
  v.add(gun("lmg", ["scope", "spare"], 7));
  v.add(thing("Meds", "drug", { amount: 5 }));
  j.add({ ...thing("m2", "drug", { amount: 1 }), name: "Meds" });
  j.add(thing("plate", "armor", { equipped: "equipped" }));
  const id = await open(v, j);
  await ops.offer({ id, side: "a", items: [{ id: "lmg" }, { id: "Meds", qty: 2 }], eb: 300 }, player);
  await ops.offer({ id, side: "b", items: [{ id: "plate" }], eb: 20 }, p2);
  const before = [v.state, j.state];
  ({ v, j })[who].stop = what;
  await both(id);
  eq(`stopped at ${what} on ${who}: everything is as it was`, [v.state, j.state].map((s, i) => s === before[i]), [true, true]);
  const trade = TradeDesk.trades.get(id);
  eq("and the trade is open again, unticked, saying why", [trade.status, trade.sides.a.ready, !!trade.notice, chat.length, settings.tradeLog.length], ["open", false, true, 0, 0]);
}

/* ---------- ticks ---------- */

{
  reset();
  const { v, j } = table();
  v.add(thing("Meds", "drug", { amount: 5 }));
  const id = await open(v, j);
  const trade = TradeDesk.trades.get(id);
  await throws("nothing for nothing", () => tick(id, "a", player), "Nothing");
  await ops.offer({ id, side: "a", items: [{ id: "Meds", qty: 5 }] }, player);
  await throws("somebody else's side", () => ops.offer({ id, side: "b", items: [] }, player), "NotYours");
  await tick(id, "a", player);
  await ops.offer({ id, side: "a", items: [{ id: "Meds", qty: 5 }] }, player);
  eq("the same offer again changes nothing", trade.sides.a.ready, true);
  const seen = trade.rev;
  await ops.offer({ id, side: "b", items: [], eb: 5 }, p2);
  eq("any change takes back both ticks", [trade.sides.a.ready, trade.sides.b.ready], [false, false]);
  await throws("a tick for an offer that has changed since", () => ops.ready({ id, side: "a", ready: true, rev: seen }, player), "Changed");
  await tick(id, "a", player);
  v.items.get("Meds").system.amount = 2;
  Hooks.callAll("updateItem", v.items.get("Meds"), {});
  eq("so does using some", [trade.sides.a.ready, trade.sides.a.offer.items], [false, [{ id: "Meds", qty: 2 }]]);
  await tick(id, "a", player);
  v.items.delete("Meds");
  await throws("gone without a word: noticed at the next tick", () => ops.ready({ id, side: "b", ready: true, rev: trade.rev }, p2), "Changed");
  await throws("a stranger can't cancel", () => ops.cancel({ id }, { id: "p3", isGM: false }), "NotYours");
  await ops.cancel({ id }, p2);
  eq("either side can", last("tradeEnd").reason, "cancelled");
}

/* ---------- the GM's say ---------- */

{
  reset();
  settings.tradeApproval = true;
  const { v, j } = table();
  let id = await open(v, j);
  await ops.offer({ id, side: "a", eb: 100 }, player);
  await both(id);
  eq("waits for the GM", [TradeDesk.trades.get(id).status, v.system.wealth.value], ["approval", 1000]);
  await throws("not for a player to approve", () => ops.approve({ id, ok: true }, player), "GMOnly");
  await ops.approve({ id, ok: false }, gmUser);
  eq("refused", [last("tradeEnd").reason, v.system.wealth.value], ["denied", 1000]);
  id = await open(v, j);
  await ops.offer({ id, side: "a", eb: 100 }, player);
  await both(id);
  await ops.approve({ id, ok: true }, gmUser);
  eq("approved", [v.system.wealth.value, j.system.wealth.value], [900, 300]);

  settings.tradeApproval = false;
  settings.tradeCard = "public";
  const veto = Hooks.on("cpr-neon-market.preTrade", (trade) => trade.from.eurobucks !== 13);
  id = await open(v, j);
  await ops.offer({ id, side: "a", eb: 13 }, player);
  await both(id);
  eq("another module says no", [last("tradeEnd").reason, v.system.wealth.value], ["vetoed", 900]);
  id = await open(v, j);
  await ops.offer({ id, side: "a", eb: 14 }, player);
  await both(id);
  eq("or nothing; a public card whispers to nobody", [v.system.wealth.value, chat.at(-1).whisper], [886, undefined]);
  Hooks.off("cpr-neon-market.preTrade", veto);
}

/* ---------- leaving ---------- */

{
  reset();
  timers.clear();
  const { v, j } = table();
  const id = await open(v, j);
  await ops.offer({ id, side: "a", eb: 1 }, player);
  await tick(id, "a", player);
  Hooks.callAll("userConnected", player, false);
  eq("dropped out: unticked, and the other side is told", [TradeDesk.trades.get(id).sides.a.ready, last("tradeState").away], [false, ["Player"]]);
  Hooks.callAll("userConnected", player, true);
  eq("back after a reload, where they were", [timers.size, last("tradeState").away, (await ops.mine({}, player)).map((x) => x.sides.a.offer.eb)], [0, [], [1]]);
  Hooks.callAll("userConnected", p2, false);
  fire();
  eq("gone for good", [TradeDesk.trades.size, last("tradeEnd").reason], [0, "left"]);
}

/* ---------- carrying ---------- */

{
  reset();
  const { v, j } = table();
  v.add(gun("lmg", [], 0));
  let full = false;
  setModule("cpr-neon-at-home", { active: true, api: { carryFits: () => !full, weight: () => ({ status: "over" }) } });
  const plain = await open(v, j);
  await ops.offer({ id: plain, side: "a", items: [{ id: "lmg" }] }, player);
  full = true;
  await both(plain);
  eq("no slots left: owned, and the card says so", [j.items.get("lmg").system.equipped, chat[0].content.includes("LeftOwned"), chat[0].content.includes("Overweight")], ["owned", true, true]);
  setModule("cpr-neon-at-home", undefined);
}

/* ---------- through the socket ---------- */

{
  reset();
  const { v, j } = table();
  const res = await ShopSocket.request("trade.request", { fromUuid: v.uuid, toUuid: j.uuid });
  eq("the operations are registered", res.status, "requested");
}

/* ---------- names ---------- */

{
  reset();
  const { v, j } = table();
  j.prototypeToken = { name: "V" };
  j.token = { name: "V" };
  let id = await open(v, j);
  eq("an actor goes by its own name, not its prototype token's", TradeDesk.trades.get(id).sides.b.name, "Jackie");
  await ops.cancel({ id }, player);
  j.isToken = true;
  j.token.name = "Masked Man";
  id = await open(v, j);
  eq("an unlinked token by the token's", TradeDesk.trades.get(id).sides.b.name, "Masked Man");
  await ops.cancel({ id }, player);
  j.token.name = "V";
  id = await open(v, j);
  eq("the same name twice: whose is whose", ["a", "b"].map((k) => TradeDesk.trades.get(id).sides[k].name), ["V (Player)", "V (Second)"]);
  await ops.offer({ id, side: "a", eb: 10 }, player);
  await both(id);
  eq("in the ledger and on the card too", [v.system.wealth.transactions.at(-1)[1].includes("V (Second)"), j.system.wealth.transactions.at(-1)[1].includes("V (Player)"), chat[0].content.includes("V (Player) ⇄ V (Second)")], [true, true, true]);
  await ops.undo({ trade: id }, gmUser);
  eq("and when undone", v.system.wealth.transactions.at(-1)[1].includes("V (Second)"), true);

  // One player, both characters.
  j.isToken = false;
  j.owner = "p1";
  id = (await ops.request({ fromUuid: v.uuid, toUuid: j.uuid }, player)).id;
  eq("owning both: open at once, both sides theirs", [TradeDesk.trades.get(id).status, ...["a", "b"].map((k) => TradeDesk.trades.get(id).sides[k].userId)], ["open", "p1", "p1"]);
}

{
  reset();
  globalThis.canvas = { scene: { id: "here" } };
  const v = new Trader({ id: "v", name: "V", owner: "p1", wealth: 1000 });
  const boss = new Trader({ id: "boss", name: "Adam Smasher", type: "mook", owner: false });
  register(v, boss);
  const gm = { isGM: true };
  const seen = () => [rules.publicName(boss), rules.nameFor(player, boss), rules.nameFor(gm, boss)];
  boss.prototypeToken = { name: "Big Chromed Guy" };
  eq("a mook's alias for players, its name for GMs", seen(), ["Big Chromed Guy", "Big Chromed Guy", "Adam Smasher"]);
  boss.prototypeToken.name = "Adam Smasher";
  boss.getDependentTokens = () => [{ name: "Stranger", parent: { id: "there" } }, { name: "Masked Man", parent: { id: "here" } }];
  eq("a placed token renamed by hand counts, the one on this scene first", seen(), ["Masked Man", "Masked Man", "Adam Smasher"]);
  v.add(thing("Meds", "drug", { amount: 5 }));
  const { id } = await ops.request({ fromUuid: v.uuid, toUuid: boss.uuid }, player);
  const busy = await ops.request({ fromUuid: v.uuid, toUuid: boss.uuid }, player).catch((err) => err.message);
  await ops.answer({ id, accept: true }, gmUser);
  await ops.offer({ id, side: "a", items: [{ id: "Meds", qty: 1 }] }, player);
  await tick(id, "a", player);
  await tick(id, "b", gmUser);
  eq("the trade went through", last("tradeEnd").reason, "completed");
  eq("nothing sent, posted or logged has the real name", JSON.stringify([told, chat, settings.tradeLog, busy]).includes("Smasher"), false);
  eq("the GM's list does", rules.gmNames(settings.tradeLog[0].sides), { a: "V", b: "Adam Smasher" });

  const { TradeClient } = await load("scripts/trade/trade-client.js");
  const view = last("tradeEnd").view;
  game.user = player;
  const theirs = TradeClient._named(view);
  game.user = gmUser;
  const ours = TradeClient._named(view);
  eq("each screen its own", [theirs.sides.b.name, theirs.noMoney.includes("Smasher"), ours.sides.b.name, ours.noMoney.includes("Smasher")], ["Masked Man", false, "Adam Smasher", true]);
  globalThis.canvas = null;
}

/* ---------- what each screen does with it ---------- */

{
  reset();
  const { v, j } = table();
  v.add(thing("Meds", "drug", { amount: 5 }));
  const notes = [];
  globalThis.ui = { notifications: { info: (m) => notes.push(m), warn: (m) => notes.push(m) } };
  globalThis.canvas = null;
  globalThis.window = { innerWidth: 360, innerHeight: 640 };
  game.actors = [v, j];
  const prompts = [];
  const { Compat } = await load("scripts/compat.js");
  foundry.applications.api.DialogV2 = class {
    constructor(options) { this.options = options; prompts.push(this); }
    addEventListener(_type, fn) { this.onClose = fn; }
    render() {}
    close() { this.closed = true; this.onClose(); }
  };
  eq("the prompt's class is looked up when needed", typeof Compat.DialogV2, "function");
  const { TradeClient } = await load("scripts/trade/trade-client.js");
  const { TradeApp } = await load("scripts/apps/trade-app.js");
  setModule("cpr-neon-market", { active: true, api: { trade: { client: TradeClient } } });
  const answers = [];
  TradeClient.ask = async (op, payload) => { answers.push([op, payload]); return {}; };
  const as = (user) => { game.user = user; user.isSelf = true; };

  game.user = gmUser;
  const { id } = await ops.request({ fromUuid: v.uuid, toUuid: j.uuid }, player);
  const asked = copy(last("tradeState"));
  game.user = p2;
  TradeClient.onState(asked);
  eq("the one asked gets the question, not the window", [prompts.length, TradeApp.instances.size], [1, 0]);
  prompts[0].close();
  eq("closing it is a no", answers, [["answer", { id, accept: false }]]);
  TradeClient.views.clear();
  TradeClient.onState(asked);
  TradeClient.onEnd({ view: asked, reason: "timeout" });
  eq("timed out: it goes away without an answer", [prompts[1].closed, answers.length, TradeClient.views.size], [true, 1, 0]);

  game.user = gmUser;
  await ops.answer({ id, accept: true }, p2);
  const live = copy(last("tradeState"));
  game.user = player;
  TradeClient.onState(live);
  const app = TradeApp.instances.get(id);
  eq("no wider than the phone", app.options.position, { width: 352, height: 620 });
  const ctx = await app._prepareContext();
  eq("this user's side first, theirs to change", ctx.sides.map((s) => [s.title, s.editable, s.wealth]), [["NEONMARKET.Trade.YouGive", true, 1000], ["NEONMARKET.Trade.TheyGive", false, null]]);
  answers.length = 0;
  app.add("a", v.items.get("Meds"));
  app.setQty("a", "Meds", 3);
  app.setEb("a", 5000);
  eq("shown at once", (await app._prepareContext()).sides[0].lines.map((l) => l.qty), [3]);
  await app.sending;
  eq("sent in order, each on top of the last, never more than there is", answers.map(([, p]) => [p.items[0].qty, p.eb]), [[1, 0], [3, 0], [3, 1000]]);
  eq("the other side can't be touched", [app.change("b", () => { throw new Error("no"); }) instanceof Promise, answers.length], [true, 3]);
  await TradeApp.DEFAULT_OPTIONS.actions.ready.call(app, {}, { dataset: { side: "a" } });
  eq("a tick names the offers it's for", answers.at(-1), ["ready", { id, side: "a", ready: true, rev: live.rev }]);
  await app.close();
  eq("closing the window leaves the trade open", [TradeClient.views.size, notes.at(-1)], [1, "NEONMARKET.Trade.StillOpen"]);
  TradeClient.onState({ ...live, rev: live.rev + 1 });
  eq("and it doesn't pop back up", TradeApp.instances.size, 0);
  eq("/trade brings it back", [TradeClient.onChat("/trade"), TradeApp.instances.size], [false, 1]);
  eq("other messages are left alone", [TradeClient.onChat("/trader hi"), TradeClient.onChat("trade?")], [true, true]);
  TradeClient.views.clear();
  const wanted = [];
  TradeClient.start = (x) => wanted.push(x.to.name);
  TradeClient.onChat("/trade jack");
  TradeClient.onChat("/trade [Jackie]");
  eq("/trade Name", wanted, ["Jackie", "Jackie"]);
  TradeClient.onChat("/trade nobody");
  eq("nobody by that name", notes.at(-1).includes("NoSuch"), true);
  as(gmUser);
}

/* ---------- every text there is ---------- */

{
  const { readFileSync, readdirSync } = await import("node:fs");
  const root = new URL("../", import.meta.url);
  const read = (path) => readFileSync(new URL(path, root), "utf8");
  const lang = JSON.parse(read("lang/en.json"));
  const has = (key) => typeof foundry.utils.getProperty(lang, key) === "string";
  const code = ["scripts/main.js", "scripts/item-mover.js", ...readdirSync(new URL("scripts/trade", root)).map((f) => `scripts/trade/${f}`),
    "scripts/apps/trade-app.js", "scripts/apps/trade-desk-app.js", "templates/trade.hbs", "templates/trade-desk.hbs", "templates/chat-trade.hbs"].map(read).join("\n");
  const keys = [
    ...[...code.matchAll(/NEONMARKET\.Trade\.[A-Za-z.]*[A-Za-z]/g)].map((m) => m[0]),
    ...[...code.matchAll(/\bL\("([A-Za-z0-9.]+)"/g)].map((m) => `NEONMARKET.Trade.${m[1]}`),
    ...[...code.matchAll(/\bfail\("([A-Za-z]+)"/g)].map((m) => `NEONMARKET.Trade.Error.${m[1]}`),
    ...[...code.matchAll(/\bno\("([A-Za-z]+)"/g)].map((m) => `NEONMARKET.Trade.Refuse.${m[1]}`),
    ...["Enabled", "Who", "Approval", "Combat", "Timeout", "Card"].flatMap((s) => ["Name", "Hint"].map((k) => `NEONMARKET.Trade.Settings.${s}.${k}`)),
    ...["completed", "declined", "cancelled", "timeout", "denied", "vetoed", "left", "gone", "gmLeft"].map((k) => `NEONMARKET.Trade.End.${k}`)
  ].filter((k) => !["NEONMARKET.Trade.Error", "NEONMARKET.Trade.Refuse", "NEONMARKET.Trade.Settings"].includes(k));
  eq("no text is missing", [...new Set(keys)].filter((k) => !has(k)), []);
}

done("trade");
