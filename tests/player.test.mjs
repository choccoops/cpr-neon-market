/**
 * What happens when the person at the keyboard is a player: requests over the socket, and what the
 * GM's client refuses whatever the message says.
 */
import { eq, throws, done, load, player, gmUser, settings, dice, chat, MockActor, register } from "./helpers/foundry.mjs";
const { ShopSocket } = await load("scripts/socket.js");
const { Transactions } = await load("scripts/transactions.js");
const { ClinicOps } = await load("scripts/clinic/clinic-ops.js");
const { TechOps } = await load("scripts/tech/tech-ops.js");
const { CPR } = await load("scripts/cpr-adapter.js");
const { ShopApp } = await load("scripts/apps/shop-app.js");
const V = await load("scripts/venues.js");
const MODULE = "cpr-neon-market";
Object.assign(settings, { playersCanSell: true, defaultSellRate: 0.5, receiptMode: "private" });

const users = new Map([gmUser, player].map((u) => [u.id, u]));
game.users = { activeGM: gmUser, get: (id) => users.get(id), filter: (fn) => [...users.values()].filter(fn) };
globalThis.canvas = null;
const sent = [];
let listener;
game.socket = { on: (_name, fn) => { listener = fn; }, emit: (_name, msg) => sent.push(msg) };
ShopSocket.init();
Transactions.init();
const notes = [];
globalThis.ui = { notifications: { info: (m) => notes.push(m), warn: (m) => notes.push(m) } };
const as = async (user, fn) => {
  game.user = user;
  try { return await fn(); } finally { game.user = gmUser; }
};

const gun = { name: "Pistol", type: "weapon", system: { price: { market: 100 } } };
const entry = (extra = {}) => ({ id: "e", name: "", price: null, stock: -1, itemData: gun, ...extra });
function world({ shop = {}, owner = "p1", wealth = 5000, tokens = [] } = {}) {
  const pc = new MockActor({ id: "pc", name: "Test Runner", wealth, owner });
  const clerk = new MockActor({ id: "shop", name: "Test Shop", owner: false, flags: { [MODULE]: { shop: { enabled: true, categories: [{ id: "c", name: "Guns", items: [entry()] }], buyback: [], ...shop } } } });
  clerk.getDependentTokens = () => tokens;
  register(pc, clerk);
  return { pc, clerk };
}
const cart = (qty = 1) => [{ categoryId: "c", entryId: "e", qty }];
const order = (extra = {}) => ({ buyerUuid: "Actor.pc", shopUuid: "Actor.shop", cart: cart(), ...extra });

/* ---------- the stand-ins are as strict as Foundry ---------- */
{
  const { clerk } = world();
  await as(player, () => throws("a player can't write to the shop", () => clerk.update({ x: 1 }), "lacks permission"));
}

/* ---------- a trade as a player sends it ---------- */
{
  const { pc, clerk } = world({ shop: { categories: [{ id: "c", name: "Guns", items: [entry({ stock: 2 })] }] } });
  await listener({ kind: "request", requestId: "r", op: "buy", gmId: "gm", wait: 30000, payload: order({ expected: 100 }) }, "p1");
  eq("bought, paid and taken from stock once", [pc.items.size, pc.system.wealth.value, clerk.flags[MODULE].shop.categories[0].items[0].stock], [1, 4900, 1]);
  eq("the receipt is whispered to the GM and the buyer", chat.at(-1).whisper, ["gm", "p1"]);
}
{
  const { pc } = world({ owner: "p2" });
  await throws("nobody spends another player's money", () => Transactions.buy(order(), player), "NotOwner");
  eq("which stays where it was", pc.system.wealth.value, 5000);
}
{
  const { pc } = world();
  await Transactions.buy(order({ cart: cart(30) }), player);
  eq("thirty paid for, thirty delivered", [pc.items.size, pc.system.wealth.value], [30, 2000]);
}
{
  const { pc } = world();
  await throws("a price that changed is refused, not charged", () => Transactions.buy(order({ expected: 1 }), player), "PriceChanged");
  eq("nothing happened", [pc.items.size, pc.system.wealth.value], [0, 5000]);
}
{
  world({ shop: { trade: { buyback: false }, buyback: [{ id: "b", itemData: gun, price: 1 }] } });
  await throws("a shop that stopped buyback sells none of it", () => Transactions.buy(order({ cart: [{ source: "buyback", entryId: "b" }] }), player), "ItemGone");
}

/* ---------- hidden shops ---------- */
{
  const scene = { id: "s1" };
  player.viewedScene = "s1";
  const { clerk } = world({ tokens: [{ parent: scene, hidden: true }] });
  await throws("a hidden shopkeeper doesn't trade", () => Transactions.buy(order(), player), "NotHere");
  await Transactions.buy(order(), gmUser);
  V.rememberShown("Actor.shop", ["p1"]);
  await Transactions.buy(order(), player);
  V.forgetShown("Actor.shop");
  await throws("until the GM takes the shop off their screen", () => Transactions.buy(order(), player), "NotHere");
  V.rememberShown("Actor.shop", ["p2"]);
  await throws("showing it to somebody else doesn't count", () => Transactions.buy(order(), player), "NotHere");
  V.forgetShown("Actor.shop");
  clerk.limited = true;
  await Transactions.buy(order(), player);
  player.viewedScene = "s2";
  clerk.limited = false;
  await Transactions.buy(order(), player);
  eq("a shop with no token on the player's scene trades (macros, tiles)", true, true);
}

/* ---------- waiting for the GM ---------- */
{
  const { pc } = world();
  let release;
  ShopSocket.register("slow", () => new Promise((r) => { release = r; }));
  const first = listener({ kind: "request", requestId: "a", op: "slow", gmId: "gm" }, "p1");
  await Promise.resolve();
  const late = listener({ kind: "request", requestId: "b", op: "buy", gmId: "gm", wait: 1, payload: order() }, "p1");
  await new Promise((r) => setTimeout(r, 10));
  release();
  await Promise.all([first, late]);
  eq("a request the player gave up on is dropped", [sent.at(-1).error, pc.system.wealth.value], ["NEONMARKET.Error.Timeout", 5000]);

  settings.requireApproval = true;
  const api = foundry.applications.api.DialogV2;
  const confirm = api.confirm;
  api.confirm = () => new Promise((r) => setTimeout(() => r(true), 20));
  await listener({ kind: "request", requestId: "c", op: "buy", gmId: "gm", wait: 5, payload: order() }, "p1");
  eq("and approving it too late charges nobody", [sent.at(-1).error, pc.system.wealth.value], ["NEONMARKET.Error.Timeout", 5000]);
  api.confirm = confirm;
  settings.requireApproval = false;
}
{
  const gm = { ...gmUser, isSelf: false };
  await as(player, async () => {
    game.users.activeGM = null;
    await throws("no GM: told at once", () => ShopSocket.request("buy", {}), "NoGM");
    game.users.activeGM = gm;
    const asked = throws("the GM leaves while asked: told at once", () => ShopSocket.request("buy", {}, { timeout: 60000 }), "GMLeft");
    Hooks.callAll("userConnected", gm, false);
    await asked;
  });
  game.users.activeGM = gmUser;
}

/* ---------- services ---------- */
{
  const pc = new MockActor({ id: "pc", name: "Test Runner", owner: "p1" });
  const venue = new MockActor({ id: "v", name: "Doc", owner: false, flags: { [MODULE]: { clinic: { enabled: true }, tech: { enabled: true } } } });
  register(pc, venue);
  const hurt = pc.add({ id: "inj", name: "Broken Arm", type: "criticalInjury", system: { quickFix: { type: "paramedic", dvParamedic: 13 } } });
  dice.push(6);
  await ClinicOps.run({ kind: "quickFix", patientUuid: pc.uuid, clinicUuid: venue.uuid, params: { injuryId: "inj" }, expected: 100 }, player);
  const before = JSON.stringify(hurt.flags);
  await throws("one Quick Fix a day, whoever asks", () => ClinicOps.run({ kind: "quickFix", patientUuid: pc.uuid, clinicUuid: venue.uuid, params: { injuryId: "inj" } }, player), "QuickFixedToday");
  eq("the first one's effects are still remembered", JSON.stringify(hurt.flags), before);

  game.modules.get = (id) => (id === "cpr-neon-at-home" ? { active: true, api: { setCondition: async () => {} } } : undefined);
  pc.add({ id: "car", name: "Truck", type: "vehicle", system: {}, flags: { "cpr-neon-at-home": { item: { condition: "destroyed" } } } });
  const repair = { kind: "repair", customerUuid: pc.uuid, shopUuid: venue.uuid, params: { itemId: "car", vehicleDamage: "minor" } };
  await throws("a destroyed vehicle isn't repaired at the minor price", () => TechOps.run({ ...repair, expected: 50 }, player), "PriceChanged");
  const was = pc.system.wealth.value;
  dice.push(9);
  await TechOps.run({ ...repair, expected: 500 }, player);
  eq("but at its own", was - pc.system.wealth.value, 500);
}

/* ---------- the window on a player's screen ---------- */
{
  const { pc, clerk } = world();
  const other = new MockActor({ id: "other", name: "Somebody", owner: "p2" });
  const spare = new MockActor({ id: "spare", name: "Spare", owner: "p1" });
  for (const a of [pc, other, spare]) a.type = "character";
  register(pc, clerk, other, spare);
  game.actors = [other, spare, pc];
  eq("the character list is the player's own, their character first", CPR.pickBuyer(null, { ...player, character: pc }).choices.map((a) => a.id), ["pc", "spare"]);
  eq("one picked before they lost it falls back to what the list shows", CPR.pickBuyer(other.uuid, { ...player, character: pc }).uuid, pc.uuid);
  eq("no character, no buyer", CPR.pickBuyer(null, { id: "p9", isGM: false }).uuid, null);

  game.modules.get = (id) => (id === MODULE ? { api: { apps: { ShopApp } } } : undefined);
  await as(player, async () => {
    const app = ShopApp.open(clerk);
    eq("a player opens an open shop", ShopApp.instances.size, 1);
    const drawn = app.renders;
    ShopApp.refreshFor({ id: "shop", uuid: "Actor.shop" });
    eq("and sees it change", app.renders, drawn + 1);
    clerk.flags[MODULE].shop.enabled = false;
    ShopApp.refreshFor(clerk);
    eq("it closes when the GM closes the shop", [ShopApp.instances.size, notes.at(-1)], [0, "NEONMARKET.Error.ShopClosed"]);
    eq("and doesn't open again", ShopApp.open(clerk), null);
    ShopApp.open(clerk, { shown: true });
    eq("unless the GM shows it", ShopApp.instances.size, 1);
    ShopApp.instances.clear();
  });
}

done("player");
