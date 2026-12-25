/**
 * Neon Market next to Cyberpunk RED 0.93.2's item browser. FakeBrowser mirrors what the module uses
 * of CPRDocumentBrowser: the mode field, the row markup (cpr-browser-entry.hbs), the drag payload
 * (#onDragStart) and the action names. FakeBrowser is no proof that the real one behaves the same.
 */
import { settings, storedSettings, chat, contextMenus, MockActor, MockItem, setModule, register, eq, throws, done, load, player, gmUser } from "./helpers/foundry.mjs";

const Cart = await load("scripts/system-cart.js");
const { CPR } = await load("scripts/cpr-adapter.js");
const { findListings } = await load("scripts/shop-finder.js");
const { ShopConfigApp } = await load("scripts/apps/shop-config.js");
const { ShopApp } = await load("scripts/apps/shop-app.js");
const { FinderApp } = await load("scripts/apps/finder-app.js");
const { Transactions } = await load("scripts/transactions.js");
const { ShopSocket } = await load("scripts/socket.js");
const S = await load("scripts/shop-data.js");
const MODULE = "cpr-neon-market";
const SYS = "cyberpunk-red-core";
const SOA = "night-city-style-over-all";
const HUB = "cpr-neon-hub";
Object.assign(settings, { playersCanSell: true, defaultSellRate: 0.5, receiptMode: "none", systemCart: "browse", interactRange: 4 });

const notes = [];
globalThis.ui = { notifications: { info: (m) => notes.push(m), warn: (m) => notes.push(m) } };
const asked = [];
setModule(MODULE, { active: true, api: { findInShops: (uuid) => asked.push(uuid), apps: {} } });

class FakeBrowser {
  constructor({ mode }) { Object.assign(this, { mode, calls: [], minimized: false }); }
  render() { foundry.applications.instances.set("cpr-document-browser", this); this.calls.push("render"); }
  bringToFront() { this.calls.push("front"); }
  maximize() { this.minimized = false; this.calls.push("maximize"); }
  minimize() { this.minimized = true; this.calls.push("minimize"); }
  static drag(uuid, docClass = "Item") {
    const data = new Map([["text/plain", JSON.stringify({ type: docClass, uuid })]]);
    return { getData: (k) => data.get(k) ?? "" };
  }
}

const doc = (data) => {
  const item = new MockItem({ flags: {}, img: "x.svg", ...data });
  item.toObject = () => JSON.parse(JSON.stringify({ _id: item.id, name: item.name, type: item.type, img: item.img, system: item.system, flags: item.flags }));
  return item;
};

/* ---------- opening the browser ---------- */
{
  eq("no item browser, no error", Cart.openItemBrowser(), null);
  game.cpr = { apps: { CPRDocumentBrowser: FakeBrowser } };
  const first = Cart.openItemBrowser();
  eq("opens in item mode", [first.mode, first.calls], ["item", ["render"]]);
  first.minimized = true;
  eq("an open item browser is reused, filters and all", [Cart.openItemBrowser() === first, first.calls], [true, ["render", "maximize", "front"]]);
  new FakeBrowser({ mode: "actor" }).render();
  eq("an actor browser isn't", Cart.openItemBrowser().mode, "item");
}

/* ---------- dragging into stock ---------- */
const chip = { _id: "up1", name: "Smartgun Link", type: "itemUpgrade", system: { installedItems: { list: [] } }, flags: {} };
{
  const packGun = doc({
    id: "g", uuid: "Compendium.world.guns.Item.g", pack: "world.guns", name: "Custom Rifle", type: "weapon",
    system: { price: { market: 500 }, magazine: { value: 0, max: 25 }, installedItems: { list: ["up1"], usedSlots: 1 } },
    flags: { [SYS]: { cprInstallTree: [chip] } }
  });
  const worldGun = doc({
    id: "w", uuid: "Item.w", name: "World Rifle", type: "weapon",
    system: { price: { market: 500 }, installedItems: { list: ["up1"], usedSlots: 1 } }
  });
  worldGun.createInstalledObjectData = () => [chip];
  const skill = doc({ id: "s", uuid: "Item.s", name: "Athletics", type: "skill" });
  register(packGun, worldGun, skill);

  const host = new MockActor({ id: "shop", name: "Rosa" });
  const app = new ShopConfigApp(host);
  app.draft.categories = [{ id: "c", name: "Guns", items: [] }];
  const zone = { dataset: { dropCategory: "c" }, listeners: {}, classList: { add() {}, remove() {} }, addEventListener(t, f) { this.listeners[t] = f; } };
  app.element = { querySelectorAll: (sel) => (sel === "[data-drop-category]" ? [zone] : []), querySelector: () => null };
  app._onRender({}, {});
  const drop = async (dataTransfer) => {
    zone.listeners.drop({ preventDefault() {}, dataTransfer });
    await new Promise((r) => setTimeout(r));
  };
  await drop(FakeBrowser.drag(packGun.uuid));
  await drop(FakeBrowser.drag(worldGun.uuid));
  await drop(FakeBrowser.drag(skill.uuid));
  await drop(FakeBrowser.drag("Actor.x", "Actor"));
  const { items } = app.draft.categories[0];
  eq("browser rows become listings; skills and actors don't", items.map((e) => [e.itemData.name, e.sourceUuid]), [["Custom Rifle", packGun.uuid], ["World Rifle", "Item.w"]]);
  eq("their upgrades come along", items.map((e) => CPR.isUpgraded(e.itemData)), [true, true]);
  eq("the compendium item itself is untouched", packGun.flags[SYS].cprInstallTree.length, 1);
}

/* ---------- RED's cart ---------- */
{
  const classes = new Set();
  const listeners = {};
  const element = {
    dataset: {},
    classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) },
    addEventListener: (type, fn, opts) => { (listeners[type] ??= []).push(fn); element.capture = opts.capture; }
  };
  const button = (action) => {
    const el = { dataset: { tooltip: "Add to Cart" }, closest: (sel) => (sel === "[data-uuid]" ? { dataset: { uuid: "Item.w" } } : sel.includes(`"${action}"`) ? el : null) };
    return el;
  };
  const click = (action) => {
    const ev = { stopped: false, preventDefault() {}, stopImmediatePropagation() { this.stopped = true; }, target: button(action) };
    listeners.click[0](ev);
    return ev.stopped;
  };
  game.user = player;
  notes.length = 0;
  Cart.onRenderBrowser({}, element);
  Cart.onRenderBrowser({}, element);
  eq("one set of listeners however often it renders", [listeners.click.length, element.capture, contextMenus.length], [1, true, 1]);
  eq("by default the buy button finds shops", [click("addToCart"), asked], [true, ["Item.w"]]);
  eq("checkout is stopped, reading isn't", [click("purchaseCart"), click("openDocument"), notes.length, classes.has("nm-no-cart")], [true, false, 1, true]);
  const buy = button("addToCart");
  listeners.pointerover[0]({ target: buy });
  eq("and its tooltip says so", buy.dataset.tooltip, "NEONMARKET.Finder.Action");
  contextMenus[0].items[0].callback({ dataset: { uuid: "Item.w" } });
  eq("right-click finds shops too", [contextMenus[0].selector.includes(".cpr-browser-entry"), asked.length], [true, 2]);
  settings.systemCart = "allow";
  Cart.onRenderBrowser({}, element);
  eq("the GM can give RED's cart back", [click("addToCart"), click("purchaseCart"), classes.size], [false, false, 0]);
  settings.systemCart = "browse";
  game.user = gmUser;
  eq("never blocks the GM", Cart.cartBlocked(), false);
}

/* ---------- the one-time notice ---------- */
{
  chat.length = 0;
  await Cart.announceShopFirst();
  await Cart.announceShopFirst();
  eq("a world that never chose hears about it once, GMs only", [chat.length, chat[0].whisper, settings.shopFirstNotice], [1, ["gm"], true]);
  settings.shopFirstNotice = false;
  storedSettings.push({ key: `${MODULE}.systemCart` });
  await Cart.announceShopFirst();
  eq("a world that chose doesn't", [chat.length, settings.shopFirstNotice], [1, true]);
}

/* ---------- find in shops ---------- */
const listing = (id, name, extra = {}) => ({ id, itemData: { name, type: "weapon", img: "x.svg", system: { price: { market: 100 } }, flags: {} }, stock: -1, ...extra });
const shopActor = (id, items, { enabled = true, markup = 0, ...actor } = {}) => {
  const a = new MockActor({ id, name: id, flags: { [MODULE]: { shop: { enabled, identity: { name: id }, trade: { markup }, categories: [{ id: "c", name: "Guns", items }] } } } });
  a.testUserPermission = (u, level) => level === "LIMITED" && !!actor.limited;
  a.hasPlayerOwner = !!actor.hasPlayerOwner;
  return a;
};
{
  const near = shopActor("near", [listing("e1", "Heavy Pistol", { price: 200, stock: 2 })], { markup: 10 });
  const far = shopActor("far", [listing("e2", "Heavy Pistol", { name: "Rosa's Special", discount: 50 }), listing("e3", "Knife")]);
  const out = shopActor("out", [listing("e4", "Renamed", { sourceUuid: "Item.p", stock: 0, price: 1 })], { limited: true });
  const secret = shopActor("secret", [listing("e5", "Heavy Pistol")]);
  const ambush = shopActor("ambush", [listing("e6", "Heavy Pistol")]);
  const closed = shopActor("closed", [listing("e7", "Heavy Pistol")], { enabled: false, limited: true });
  const pc = shopActor("pc", [listing("e8", "Heavy Pistol")], { hasPlayerOwner: true, limited: true });
  game.actors = [near, far, out, secret, ambush, closed, pc];
  const token = (actor, x, extra = {}) => ({ actor, center: { x }, visible: true, document: { hidden: false }, ...extra });
  const me = token(new MockActor({ id: "me", name: "Vex" }), 0);
  globalThis.canvas = {
    tokens: { controlled: [me], placeables: [me, token(near, 2), token(far, 50), token(ambush, 1, { document: { hidden: true } })] },
    grid: { measurePath: ([a, b]) => ({ distance: Math.abs(a.x - b.x) }) }
  };
  const pistol = doc({ id: "p", uuid: "Item.p", name: "Heavy Pistol", type: "weapon" });
  const rows = () => findListings(pistol).map((l) => [l.shopName, l.price, l.reachable]);

  game.user = player;
  eq("players: known open shops at Market's prices, sold out last, reach respected", rows(), [["far", 50, false], ["near", 220, true], ["out", 1, false]]);
  game.user = gmUser;
  eq("GM: every open shop", findListings(pistol).map((l) => l.shopName).sort(), ["ambush", "far", "near", "out", "pc", "secret"]);
  eq("same name, other type: no match", findListings(doc({ uuid: "Item.z", name: "Heavy Pistol", type: "gear" })).length, 0);

  game.user = player;
  register(pistol, near, far);
  const finder = await FinderApp.open("Item.p");
  eq("a document that isn't an item opens nothing", await FinderApp.open("Actor.near"), null);
  const open = FinderApp.DEFAULT_OPTIONS.actions.openListing;
  const go = (actor, entry) => open.call(finder, {}, { dataset: { actor, category: "c", entry } });
  notes.length = 0;
  go("Actor.far", "e2");
  eq("a shop out of reach doesn't open", [ShopApp.instances.size, notes], [0, ["NEONMARKET.UI.TooFar"]]);
  go("Actor.near", "e1");
  eq("one in reach opens on that listing", ShopApp.instances.get("Actor.near")?.shopState.focus, { key: "catalog:c:e1" });
  eq("the browser steps aside and the finder closes", [foundry.applications.instances.get("cpr-document-browser").minimized, FinderApp.instance], [true, null]);
  game.user = gmUser;
  delete globalThis.canvas;
}

/* ---------- money ---------- */
const buyer = (wealth) => new MockActor({ id: "pc", name: "Vex", wealth });
const clerkWith = (items) => new MockActor({ id: "shop", name: "Rosa", flags: { [MODULE]: { shop: { enabled: true, categories: [{ id: "c", name: "Stock", items }], buyback: [] } } } });
const buyOne = (entryId = "e") => ({ buyerUuid: "Actor.pc", shopUuid: "Actor.shop", cart: [{ categoryId: "c", entryId, qty: 1 }] });
const wallet = (a) => [a.system.wealth.value, a.system.wealth.transactions.length];

/** An actor whose updates reach the server later, and tell every client in the order they land. */
class RemoteActor extends MockActor {
  async update(changes, options) {
    await new Promise((r) => setTimeout(r));
    await this.beforeLanding?.();
    await this.land(changes, options);
  }
  async land(changes, options = {}) {
    await super.update(changes);
    const nested = {};
    for (const [k, v] of Object.entries(changes)) foundry.utils.setProperty(nested, k, v);
    Hooks.callAll("updateActor", this, nested, options);
  }
}
/** What RED's cart does on a player's client: read, add up, write the total (deltaLedgerProperty). */
function redPurchase(actor, price, stale = actor.system.wealth) {
  const { value, transactions } = JSON.parse(JSON.stringify(stale));
  return { "system.wealth.value": value - price, "system.wealth.transactions": [...transactions, ["decreased", "Purchased items"]] };
}

{
  Transactions.init();
  const pc = new RemoteActor({ id: "pc", name: "Vex", wealth: 1000 });
  const shop = clerkWith([listing("e", "Knife")]);
  register(pc, shop);
  await Promise.all([ShopSocket.request("buy", buyOne()), ShopSocket.request("buy", buyOne())]);
  eq("two shop purchases at once are both paid", [wallet(pc), pc.items.size], [[800, 2], 2]);

  pc.beforeLanding = () => { pc.beforeLanding = null; return pc.land(redPurchase(pc, 300)); };
  await CPR.changeWealth(pc, -100, "Knife");
  eq("a RED purchase that lands just before ours isn't overwritten", wallet(pc), [400, 4]);

  const stale = JSON.parse(JSON.stringify(pc.system.wealth));
  const land = pc.land.bind(pc);
  pc.land = async (changes, options) => { pc.land = land; await land(changes, options); await land(redPurchase(pc, 50, stale)); };
  await CPR.changeWealth(pc, -100, "Knife");
  eq("nor does one that overwrites ours win", wallet(pc), [250, 6]);

  pc.beforeLanding = () => { pc.beforeLanding = null; return pc.land(redPurchase(pc, 200)); };
  await throws("crossed purchases can't overspend", () => CPR.changeWealth(pc, -100, "Knife"), "NotEnoughFunds");
  eq("the other purchase stands", wallet(pc), [50, 7]);
  eq("no hooks left behind", Hooks.count("updateActor"), 0);
}

{
  settings.requireApproval = true;
  const confirm = foundry.applications.api.DialogV2.confirm;
  const whileDeciding = (fn) => { foundry.applications.api.DialogV2.confirm = async () => { await fn(); return true; }; };
  const pc = buyer(100);
  const shop = clerkWith([listing("e", "Knife", { stock: 1 })]);
  register(pc, shop);
  whileDeciding(() => { pc.system.wealth.value = 10; });
  await throws("money spent while the GM decides", () => Transactions.buy(buyOne(), player), "NotEnoughFunds");
  pc.system.wealth.value = 100;
  whileDeciding(() => { shop.flags[MODULE].shop.categories[0].items[0].price = 5; });
  await throws("a shop edited while the GM decides", () => Transactions.buy(buyOne(), player), "ShopChanged");
  eq("nothing traded, the edit stands", [pc.system.wealth.value, pc.items.size, shop.flags[MODULE].shop.categories[0].items[0].price], [100, 0, 5]);
  foundry.applications.api.DialogV2.confirm = confirm;
  settings.requireApproval = false;
}

/* ---------- clothes from fashion modules ---------- */
{
  const jacket = (condition) => ({
    name: "Echo Jacket", type: "clothing", img: "j.svg", system: { price: { market: 100 }, amount: 1 },
    flags: {
      [SOA]: { styleData: { scSlot: "jacket", colors: { primary: "#f0f", accent: "#0ff" }, ...(condition && { condition }) }, bakedIcon: { original: "o.svg" } },
      [HUB]: { fashion: { style: "neoKitsch", faction: "mox" } },
      "cpr-neon-style-2070": { note: 1 }
    }
  });
  const stock = () => [{ id: "clean", itemData: jacket(), stock: -1 }, { id: "bloody", itemData: jacket("bloodied"), stock: -1 }];
  const setup = () => {
    const pc = buyer(5000);
    const add = pc.add.bind(pc);
    pc.add = (data) => { const i = add(data); i.toObject = () => JSON.parse(JSON.stringify({ _id: i.id, name: i.name, type: i.type, img: i.img, system: i.system, flags: i.flags })); return i; };
    const shop = clerkWith(stock());
    register(pc, shop);
    return { pc, shop };
  };
  const amounts = (pc) => pc.items.map((i) => [i.flags[SOA].styleData.condition ?? "clean", i.system.amount]);

  setModule(SOA, { active: true });
  setModule(HUB, { active: true });
  const { pc, shop } = setup();
  for (const e of ["clean", "clean", "bloody"]) await Transactions.buy(buyOne(e), player);
  eq("same looks stack, different ones don't", amounts(pc), [["clean", 2], ["bloodied", 1]]);
  const bloody = pc.items.find((i) => i.flags[SOA].styleData.condition);
  const { [MODULE]: _tag, ...flags } = bloody.flags;
  eq("every module's flags arrive", flags, jacket("bloodied").flags);
  await Transactions.sell({ sellerUuid: pc.uuid, shopUuid: shop.uuid, items: [{ itemId: bloody.id, qty: 1 }] }, player);
  const [back] = S.getShop(shop).buyback;
  await Transactions.buy({ ...buyOne(), cart: [{ source: "buyback", entryId: back.id, qty: 1 }] }, player);
  eq("sold and bought back: still bloodied, still apart", amounts(pc), [["clean", 2], ["bloodied", 1]]);

  setModule(SOA, undefined);
  setModule(HUB, { active: false });
  const plain = setup();
  for (const e of ["clean", "bloody"]) await Transactions.buy(buyOne(e), player);
  eq("without those modules, clothes stack by name as before", plain.pc.items.map((i) => i.system.amount), [2]);

  const dropped = S.makeEntry(Object.assign(doc({ ...jacket("bloodied"), id: "j" }), { uuid: "Compendium.x.y.Item.j", pack: "x.y" }));
  eq("a garment dragged from the browser keeps its flags", dropped.itemData.flags, jacket("bloodied").flags);
}

done("browser");
