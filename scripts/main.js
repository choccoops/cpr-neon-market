import { MODULE_ID, SYSTEM_ID, TEMPLATE_PATH, FLAG_KEY } from "./constants.js";
import { Compat } from "./compat.js";
import { ShopSocket } from "./socket.js";
import { Transactions } from "./transactions.js";
import { Interaction } from "./interaction.js";
import { registerSystemCart, refreshBrowsers, announceShopFirst } from "./system-cart.js";
import { ShopApp } from "./apps/shop-app.js";
import { ShopConfigApp } from "./apps/shop-config.js";
import { FinderApp } from "./apps/finder-app.js";
import { ClinicApp } from "./apps/clinic-app.js";
import { ClinicConfigApp } from "./apps/clinic-config.js";
import { ClinicOps } from "./clinic/clinic-ops.js";
import { TechApp } from "./apps/tech-app.js";
import { TechConfigApp } from "./apps/tech-config.js";
import { TechOps } from "./tech/tech-ops.js";
import { TECH_FLAG, getTech, saveTech, isTech } from "./tech/tech-data.js";
import { refreshVenues } from "./venues.js";
import { TradeDesk } from "./trade/trade-desk.js";
import { TradeClient } from "./trade/trade-client.js";
import { TradeApp } from "./apps/trade-app.js";
import { TradeDeskApp } from "./apps/trade-desk-app.js";
import { getShop, saveShop, isShop } from "./shop-data.js";
import { CLINIC_FLAG, getClinic, saveClinic, isClinic } from "./clinic/clinic-data.js";

function registerSettings() {
  const s = (key, data) => game.settings.register(MODULE_ID, key, { scope: "world", config: true, ...data });

  s("defaultSellRate", {
    name: "NEONMARKET.Settings.SellRate.Name",
    hint: "NEONMARKET.Settings.SellRate.Hint",
    type: Number,
    range: { min: 0, max: 1, step: 0.05 },
    default: 0.5,
    onChange: refreshVenues
  });
  s("playersCanSell", {
    name: "NEONMARKET.Settings.PlayersCanSell.Name",
    hint: "NEONMARKET.Settings.PlayersCanSell.Hint",
    type: Boolean,
    default: true,
    onChange: refreshVenues
  });
  s("requireApproval", {
    name: "NEONMARKET.Settings.RequireApproval.Name",
    hint: "NEONMARKET.Settings.RequireApproval.Hint",
    type: Boolean,
    default: false
  });
  s("interactRange", {
    name: "NEONMARKET.Settings.InteractRange.Name",
    hint: "NEONMARKET.Settings.InteractRange.Hint",
    type: Number,
    range: { min: 0, max: 30, step: 1 },
    default: 4
  });
  s("receiptMode", {
    name: "NEONMARKET.Settings.Receipt.Name",
    hint: "NEONMARKET.Settings.Receipt.Hint",
    type: String,
    choices: {
      public: "NEONMARKET.Settings.Receipt.Public",
      private: "NEONMARKET.Settings.Receipt.Private",
      none: "NEONMARKET.Settings.Receipt.None"
    },
    default: "private"
  });
  s("showPriceTiers", {
    name: "NEONMARKET.Settings.ShowTiers.Name",
    hint: "NEONMARKET.Settings.ShowTiers.Hint",
    type: Boolean,
    default: true,
    onChange: refreshVenues
  });
  s("systemCart", {
    name: "NEONMARKET.Settings.SystemCart.Name",
    hint: "NEONMARKET.Settings.SystemCart.Hint",
    type: String,
    choices: {
      allow: "NEONMARKET.Settings.SystemCart.Allow",
      browse: "NEONMARKET.Settings.SystemCart.Browse"
    },
    default: "browse",
    onChange: refreshBrowsers
  });
  const trade = (key, name, data) => s(key, { name: `NEONMARKET.Trade.Settings.${name}.Name`, hint: `NEONMARKET.Trade.Settings.${name}.Hint`, ...data });
  trade("tradeEnabled", "Enabled", { type: Boolean, default: true });
  trade("tradeWho", "Who", {
    type: String,
    choices: {
      everyone: "NEONMARKET.Trade.Settings.Who.Everyone",
      trusted: "NEONMARKET.Trade.Settings.Who.Trusted",
      gm: "NEONMARKET.Trade.Settings.Who.GM"
    },
    default: "everyone"
  });
  trade("tradeApproval", "Approval", { type: Boolean, default: false });
  trade("tradeInCombat", "Combat", { type: Boolean, default: true });
  trade("tradeTimeout", "Timeout", { type: Number, range: { min: 15, max: 300, step: 5 }, default: 60 });
  trade("tradeCard", "Card", {
    type: String,
    choices: {
      public: "NEONMARKET.Trade.Settings.Card.Public",
      private: "NEONMARKET.Trade.Settings.Card.Private"
    },
    default: "private"
  });
  s("tradeLog", { config: false, type: Array, default: [] });
  game.settings.registerMenu(MODULE_ID, "tradeDesk", {
    name: "NEONMARKET.Trade.Desk.Title",
    label: "NEONMARKET.Trade.Desk.Menu",
    hint: "NEONMARKET.Trade.Desk.Hint",
    icon: "fa-solid fa-handshake",
    type: TradeDeskApp,
    restricted: true
  });
  s("shopFirstNotice", { config: false, type: Boolean, default: false });
  game.settings.register(MODULE_ID, "duckVolume", {
    name: "NEONMARKET.Settings.Duck.Name",
    hint: "NEONMARKET.Settings.Duck.Hint",
    scope: "client",
    config: true,
    type: Number,
    range: { min: 0, max: 1, step: 0.05 },
    default: 0.2
  });
}

Hooks.once("init", () => {
  registerSettings();
  Interaction.registerKeybindings();
  Interaction.registerHooks();
  TradeClient.registerKeybindings();
  TradeClient.registerHooks();
  registerSystemCart();

  Compat.loadTemplates([
    `${TEMPLATE_PATH}/shop.hbs`,
    `${TEMPLATE_PATH}/shop-config.hbs`,
    `${TEMPLATE_PATH}/chat-receipt.hbs`,
    `${TEMPLATE_PATH}/find-in-shops.hbs`,
    `${TEMPLATE_PATH}/parts/stage.hbs`,
    `${TEMPLATE_PATH}/parts/nav.hbs`,
    `${TEMPLATE_PATH}/parts/listing.hbs`,
    `${TEMPLATE_PATH}/parts/detail.hbs`,
    `${TEMPLATE_PATH}/parts/cart.hbs`,
    `${TEMPLATE_PATH}/clinic.hbs`,
    `${TEMPLATE_PATH}/clinic-config.hbs`,
    `${TEMPLATE_PATH}/chat-service.hbs`,
    `${TEMPLATE_PATH}/tech.hbs`,
    `${TEMPLATE_PATH}/tech-config.hbs`,
    `${TEMPLATE_PATH}/trade.hbs`,
    `${TEMPLATE_PATH}/trade-desk.hbs`,
    `${TEMPLATE_PATH}/chat-trade.hbs`
  ]);

  const api = {
    /** Open a shop for the current user. Accepts an Actor, Token, TokenDocument or UUID. */
    open: async (target, options) => ShopApp.open(await resolveActor(target), options),
    /** GM: open the shop editor. */
    configure: async (target) => ShopConfigApp.open(await resolveActor(target)),
    /** GM: open the shop on every connected player's screen (or only the listed user ids). */
    present: async (target, userIds) => Interaction.present(await resolveActor(target), userIds),
    /** GM: close the shop on every player's screen. */
    dismiss: async (target) => Interaction.dismiss(await resolveActor(target)),
    getShop: async (target) => getShop(await resolveActor(target)),
    setShop: async (target, data) => saveShop(await resolveActor(target), data),
    isShop,
    /** Show which open shops sell an item, and for how much. Accepts an Item or its UUID. */
    findInShops: async (item) => FinderApp.open(item),
    /** Open a ripperdoc clinic or hospital for the current user. */
    openClinic: async (target, options) => ClinicApp.open(await resolveActor(target), options),
    /** GM: open the clinic editor. */
    configureClinic: async (target) => ClinicConfigApp.open(await resolveActor(target)),
    getClinic: async (target) => getClinic(await resolveActor(target)),
    setClinic: async (target, data) => saveClinic(await resolveActor(target), data),
    isClinic,
    /** Open a tech shop (repairs, upgrades, fabrication, invention) for the current user. */
    openTech: async (target, options) => TechApp.open(await resolveActor(target), options),
    /** GM: open the tech shop editor. */
    configureTech: async (target) => TechConfigApp.open(await resolveActor(target)),
    getTech: async (target) => getTech(await resolveActor(target)),
    setTech: async (target, data) => saveTech(await resolveActor(target), data),
    isTech,
    /**
     * GM: roll Invented Tech Upgrades onto a tech shop's stock from the Heat/Cost table.
     * options: { count, replace } — replace swaps out earlier rolled stock and keeps the rest.
     */
    rollTechUpgrades: async (target, options) => TechOps.restockActor(await resolveActor(target), options),
    /** Trades between two characters. */
    trade: {
      /**
       * Ask for a trade. `from` (an actor this user owns; a GM: any) and `to` are Actors, Tokens or UUIDs; what's left
       * out is asked for. Resolves to { id, status }, or null when it was refused or called off.
       */
      request: (options) => TradeClient.request(options),
      /** Open a trade's window again: by id, or this user's own. */
      open: (id) => TradeClient.open(id),
      /** The open trades this user knows of, as plain data. */
      list: () => [...TradeClient.views.values()].map((v) => foundry.utils.deepClone(v)),
      /** GM: every open trade, and the finished ones to undo. */
      desk: () => TradeDeskApp.open(),
      client: TradeClient
    },
    apps: { TradeApp, TradeDeskApp, ShopApp, ShopConfigApp, FinderApp, ClinicApp, ClinicConfigApp, TechApp, TechConfigApp }
  };
  game.modules.get(MODULE_ID).api = api;
});

Hooks.once("ready", () => {
  ShopSocket.init();
  Transactions.init();
  ClinicOps.init();
  TechOps.init();
  Interaction.registerSocketEvents();
  TradeDesk.init();
  TradeClient.init();
  announceShopFirst();

  if (game.system.id !== SYSTEM_ID && game.user.isGM) {
    ui.notifications.warn(game.i18n.format("NEONMARKET.Error.WrongSystem", { system: game.system.title }));
  }
});

/* ------------------------------------------ */
/*  Keep open shops in sync                   */
/* ------------------------------------------ */

Hooks.on("updateActor", (actor, changes) => {
  const shopChanged = foundry.utils.hasProperty(changes, `flags.${MODULE_ID}.${FLAG_KEY}`)
    || foundry.utils.hasProperty(changes, `flags.${MODULE_ID}.-=${FLAG_KEY}`);
  const walletChanged = foundry.utils.hasProperty(changes, "system.wealth");
  if (shopChanged || walletChanged) ShopApp.refreshFor(actor);
  if (walletChanged) TradeApp.refreshFor(actor);
  if (shopChanged) FinderApp.refresh();
  const clinicChanged = foundry.utils.hasProperty(changes, `flags.${MODULE_ID}.${CLINIC_FLAG}`)
    || foundry.utils.hasProperty(changes, `flags.${MODULE_ID}.-=${CLINIC_FLAG}`);
  if (clinicChanged || walletChanged || foundry.utils.hasProperty(changes, "system.derivedStats")
    || foundry.utils.hasProperty(changes, "system.stats")) ClinicApp.refreshFor(actor);
  // Tech shops show the customer's gear and vehicles: any change to them can matter.
  if (foundry.utils.hasProperty(changes, `flags.${MODULE_ID}.${TECH_FLAG}`) || walletChanged
    || foundry.utils.hasProperty(changes, "system.derivedStats") || foundry.utils.hasProperty(changes, "flags")) TechApp.refreshFor(actor);
});

// Who somebody can trade for changed: their character, or an actor's ownership.
Hooks.on("updateUser", (user) => {
  if (user.isSelf) refreshVenues();
});
Hooks.on("updateActor", (_actor, changes) => {
  if (changes.ownership) refreshVenues();
});

for (const hook of ["createItem", "updateItem", "deleteItem"]) {
  Hooks.on(hook, (item) => {
    if (item.parent instanceof Actor) {
      ShopApp.refreshFor(item.parent);
      ClinicApp.refreshFor(item.parent);
      TechApp.refreshFor(item.parent);
      TradeApp.refreshFor(item.parent);
    }
  });
}

Hooks.on("canvasTearDown", () => {
  for (const app of ShopApp.instances.values()) app.close();
  for (const app of ClinicApp.instances.values()) app.close();
  for (const app of TechApp.instances.values()) app.close();
});

async function resolveActor(target) {
  if (!target) return null;
  if (target instanceof Actor) return target;
  if (typeof target === "string") {
    const doc = await fromUuid(target);
    return doc instanceof Actor ? doc : doc?.actor ?? null;
  }
  return target.actor ?? null;
}
