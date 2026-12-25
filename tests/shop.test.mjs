import { settings, chat, MockActor, register, eq, throws, done, load, player } from "./helpers/foundry.mjs";

const S = await load("scripts/shop-data.js");
const D = await load("scripts/tech/tech-data.js");
const { CPR } = await load("scripts/cpr-adapter.js");
const { getTree, setTree, migrateItemData } = await load("scripts/item-migrate.js");
const { Transactions } = await load("scripts/transactions.js");
const MODULE = "cpr-neon-market";
const SYS = "cyberpunk-red-core";
Object.assign(settings, { playersCanSell: true, defaultSellRate: 0.5, receiptMode: "none" });

let n = 0;
const worldItems = new Map();

/**
 * An actor that creates and deletes items the way CPRActor does in RED 0.93.2: installed items are
 * rebuilt from the namespaced flag, and without it the lookup among world items throws after the
 * parent exists (cpr-actor.js createEmbeddedDocuments, cpr-container.js createInstalledItemsOnActor).
 */
class RedActor extends MockActor {
  add(data) {
    const item = super.add({ id: `i${++n}`, ...JSON.parse(JSON.stringify(data)) });
    const actor = this;
    item.isEmbedded = true;
    item.toObject = () => JSON.parse(JSON.stringify({ _id: item.id, name: item.name, type: item.type, img: item.img, system: item.system, flags: item.flags }));
    item.recursiveGetAllInstalledItems = () => (item.system.installedItems?.list ?? []).flatMap((id) => {
      const child = actor.items.get(id);
      return child ? [child, ...child.recursiveGetAllInstalledItems()] : [];
    });
    item.createInstalledObjectData = () => {
      const nest = (parent) => (parent.system.installedItems?.list ?? []).map((id) => {
        const child = actor.items.get(id);
        const data = child.toObject();
        if (child.system.installedItems?.list?.length) data.flags[SYS] = { ...data.flags[SYS], cprInstallTree: nest(child) };
        return data;
      });
      const tree = nest(item);
      return tree.length ? tree : undefined;
    };
    return item;
  }
  async createEmbeddedDocuments(_t, list, context = { createInstalled: true }) {
    this.lastContext = context;
    if (context.cprIsMigrating) return list.map((d) => this.add({ ...d, id: context.keepId ? d._id : undefined }));
    const created = list.map((d) => this.add({ ...d, id: `i${++n}` }));
    const handled = new Set();
    const install = async (item) => {
      const tree = item.flags[SYS]?.cprInstallTree;
      const source = tree ?? item.system.installedItems.list.map((id) => {
        if (!worldItems.has(id)) throw new TypeError("Cannot read properties of undefined (reading 'toObject')");
        return worldItems.get(id);
      });
      const ids = [];
      for (const d of source) {
        const child = this.add({ ...d, id: `i${++n}` });
        ids.push(child.id);
        if (child.system.installedItems?.list?.length) await install(child);
      }
      if (tree) delete item.flags[SYS].cprInstallTree;
      item.system.installedItems.list = ids;
    };
    for (const item of created) {
      if (!context.createInstalled || !item.system.installedItems?.list?.length) continue;
      handled.add(item.id);
      await install(item);
    }
    for (const item of created) {
      if (handled.has(item.id) || !["weapon", "armor", "clothing"].includes(item.type) || !item.system.installedItems?.list?.length) continue;
      item.system.installedItems.list = item.system.installedItems.list.map((id) => this.add({ ...this.items.get(id).toObject(), id: `i${++n}` }).id);
    }
    return created;
  }
}

const upgrade = (extra = {}) => ({ name: "Smartgun Link", type: "itemUpgrade", img: "x.svg", flags: {}, system: { price: { market: 500 }, installedItems: { list: [], usedSlots: 0 } }, ...extra });
const rifle = (list = []) => ({ name: "Assault Rifle", type: "weapon", img: "r.svg", flags: {}, system: { price: { market: 500 }, magazine: { value: 0, max: 25 }, equipped: "carried", installedItems: { list, usedSlots: list.length } } });

/* ---------- saved item data ---------- */

{
  const old = {
    ...rifle(["aaa"]),
    flags: { cprInstallTree: [{ _id: "aaa", ...upgrade({ system: { installedItems: { list: ["bbb"] } }, flags: { cprInstallTree: [{ _id: "bbb", ...upgrade({ name: "Chip" }) }] } }) }] }
  };
  old.system.source = { book: "Core", page: 342 };
  migrateItemData(old);
  eq("0.92 install tree moves under the system's scope", [old.flags.cprInstallTree, getTree(old).map((c) => c.name)], [undefined, ["Smartgun Link"]]);
  eq("nested trees move too", [getTree(old)[0].flags.cprInstallTree, getTree(getTree(old)[0]).map((c) => c.name)], [undefined, ["Chip"]]);
  eq("source becomes sources", [old.system.source, old.system.sources], [undefined, [{ book: "Core", page: 342 }]]);
  const once = JSON.stringify(old);
  eq("migrating twice changes nothing", JSON.stringify(migrateItemData(old)) === once, true);

  const both = migrateItemData({ flags: { cprInstallTree: [{ name: "old" }], [SYS]: { cprInstallTree: [{ name: "new" }], keep: 1 } } });
  eq("a 0.93 tree wins over a leftover one", [getTree(both)[0].name, both.flags[SYS].keep, both.flags.cprInstallTree], ["new", 1, undefined]);
  eq("clearing the tree keeps other system flags", setTree(both, []).flags, { [SYS]: { keep: 1 } });
  const kept = migrateItemData({ system: { source: { book: "", page: 0 }, sources: [{ book: "DLC", page: 1 }] } });
  eq("existing sources are kept", kept.system, { sources: [{ book: "DLC", page: 1 }] });

  const slug = migrateItemData({ name: "Shotgun Slug (Rubber)", type: "ammo", img: `systems/${SYS}/icons/compendium/ammo/shotgun_slug_rubber.png`, system: {} });
  eq("ammo icon and Rubber crit rule", [slug.img.endsWith("rubber.svg"), slug.system.overrides.crit], [true, { override: true, threshold: 0, count: 0, bonus: 5 }]);
  eq("custom art is left alone", migrateItemData({ img: "worlds/x/ammo/slug.png" }).img, "worlds/x/ammo/slug.png");
  eq("Stun Baton never crits", migrateItemData({ name: "Stun Baton", type: "weapon", system: {} }).system.damageCrit.count, 0);
  eq("other weapons keep RED's defaults", migrateItemData({ name: "Knife", type: "weapon", system: {} }).system.damageCrit, undefined);
}

/* ---------- a shop saved under 0.92 ---------- */

const legacyListing = () => ({ ...rifle(["aaa"]), flags: { cprInstallTree: [{ _id: "aaa", ...upgrade() }] } });
function world(shop = {}, { wealth = 5000 } = {}) {
  const buyer = new RedActor({ id: "pc", name: "Vex", wealth });
  const clerk = new RedActor({ id: "shop", name: "Rosa", flags: { [MODULE]: { shop: { schema: 1, enabled: true, categories: [], buyback: [], ...shop } } } });
  register(buyer, clerk);
  return { buyer, clerk };
}
const base = { shopUuid: "Actor.shop" };
const catalog = (itemData, extra = {}) => [{ id: "c", name: "Guns", items: [{ id: "e", itemData, stock: 2, ...extra }] }];
const listOf = (a) => a.items.map((i) => i.name).sort();

{
  const { buyer, clerk } = world({ categories: catalog(legacyListing()) });
  eq("an old listing still shows its upgrades", CPR.isUpgraded(S.getShop(clerk).categories[0].items[0].itemData), true);
  await Transactions.buy({ ...base, buyerUuid: buyer.uuid, cart: [{ categoryId: "c", entryId: "e", qty: 1 }] }, player);
  const gun = buyer.items.find((i) => i.type === "weapon");
  eq("buying it delivers gun and upgrade once", listOf(buyer), ["Assault Rifle", "Smartgun Link"]);
  eq("the upgrade is installed", buyer.items.get(gun.system.installedItems.list[0])?.name, "Smartgun Link");
  eq("charged once", [buyer.system.wealth.value, buyer.system.wealth.transactions.length], [4500, 1]);
  const saved = clerk.flags[MODULE].shop;
  eq("the shop is saved in the new shape", [saved.schema, saved.categories[0].items[0].stock, saved.categories[0].items[0].itemData.flags.cprInstallTree], [2, 1, undefined]);
}

{
  // A tree the system can't rebuild: the purchase fails after the parent item exists.
  const broken = rifle(["gone"]);
  const { buyer, clerk } = world({ categories: catalog(broken) });
  buyer.add({ id: "old", ...rifle() });
  await throws("a failed delivery is reported", () => Transactions.buy({ ...base, buyerUuid: buyer.uuid, cart: [{ categoryId: "c", entryId: "e", qty: 1 }] }, player), "toObject");
  eq("nothing half-delivered, and the buyer's own rifle stays", buyer.items.map((i) => i.id), ["old"]);
  eq("refunded, stock untouched", [buyer.system.wealth.value, S.getShop(clerk).categories[0].items[0].stock], [5000, 2]);
}

/* ---------- selling ---------- */

function armed(shop) {
  const w = world(shop);
  w.buyer.add({ id: "up", ...upgrade() });
  w.buyer.add({ id: "gun", ...rifle(["up"]) });
  return w;
}

{
  const { buyer, clerk } = armed({ trade: { buyback: true, fundsMode: "finite", funds: 1000 } });
  await Transactions.sell({ ...base, sellerUuid: buyer.uuid, items: [{ itemId: "gun", qty: 1 }] }, player);
  eq("gun and upgrade leave, half price paid", [buyer.items.size, buyer.system.wealth.value], [0, 5250]);
  const back = S.getShop(clerk).buyback[0];
  eq("the buyback shelf keeps the upgrade in the 0.93 flag", [getTree(back.itemData).map((c) => c.name), back.itemData.flags.cprInstallTree], [["Smartgun Link"], undefined]);
  await Transactions.buy({ ...base, buyerUuid: buyer.uuid, cart: [{ source: "buyback", entryId: back.id, qty: 1 }] }, player);
  eq("buying it back returns both", [listOf(buyer), buyer.system.wealth.value], [["Assault Rifle", "Smartgun Link"], 5000]);
}

{
  const { buyer, clerk } = armed({});
  clerk.update = async () => { throw new Error("save failed"); };
  await throws("a sale that can't be saved fails", () => Transactions.sell({ ...base, sellerUuid: buyer.uuid, items: [{ itemId: "gun", qty: 1 }] }, player), "save failed");
  eq("rollback restores the gun once, with its own upgrade", [buyer.items.map((i) => i.id).sort(), buyer.items.get("gun").system.installedItems.list, buyer.system.wealth.value], [["gun", "up"], ["up"], 5000]);
}

/* ---------- blueprints ---------- */

{
  const t = D.normalizeTech({ blueprints: [{ itemData: legacyListing() }] }, null);
  eq("old blueprints are converted", [getTree(t.blueprints[0].itemData).length, t.blueprints[0].itemData.flags.cprInstallTree], [1, undefined]);
}

done("shop");
