import { MODULE_ID } from "./constants.js";

/**
 * Cyberpunk RED 0.93 has its own item browser, where players can buy anything from any enabled
 * compendium at list price, with no shop, stock or GM approval. It charges the character itself
 * and never goes through Neon Market, so the two never charge for the same thing. By default
 * players can only browse there: its buy button looks the item up in Neon Market's open shops
 * instead. The "systemCart" setting gives RED's cart back.
 */
const BUY = '[data-action="addToCart"]';
const CHECKOUT = '[data-action="purchaseCart"]';
const ITEM_ROW = '.cpr-browser-entry[data-doc-class="Item"]';

export function cartBlocked() {
  return !game.user.isGM && game.settings.get(MODULE_ID, "systemCart") === "browse";
}

function openBrowsers() {
  const Browser = game.cpr?.apps?.CPRDocumentBrowser;
  return Browser ? [...foundry.applications.instances.values()].filter((app) => app instanceof Browser) : [];
}

/**
 * Open RED's item browser, for dragging stock into a shop. An item browser that's already open
 * comes to the front with its filters intact. Returns null when the system has none.
 */
export function openItemBrowser() {
  const Browser = game.cpr?.apps?.CPRDocumentBrowser;
  if (!Browser) return null;
  const open = openBrowsers().find((app) => app.mode === "item");
  if (open) {
    if (open.minimized) open.maximize();
    open.bringToFront();
    return open;
  }
  const app = new Browser({ mode: "item" });
  app.render({ force: true });
  return app;
}

/** Shops are full screen and sit below windows, so get the browser out of the way. */
export function minimizeBrowsers() {
  for (const app of openBrowsers()) app.minimize();
}

const findInShops = (uuid) => game.modules.get(MODULE_ID).api.findInShops(uuid);

export function onRenderBrowser(app, element) {
  if (!element) return;
  element.classList.toggle("nm-no-cart", cartBlocked());
  if (element.dataset.neonMarketCart) return;
  // The window element outlives its re-renders and rows are added in batches, so listen once, up here.
  element.dataset.neonMarketCart = "1";
  element.addEventListener("click", (ev) => {
    if (!cartBlocked()) return;
    const buy = ev.target.closest?.(BUY);
    if (!buy && !ev.target.closest?.(CHECKOUT)) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    if (buy) findInShops(buy.closest("[data-uuid]")?.dataset.uuid);
    else ui.notifications.info(game.i18n.localize("NEONMARKET.UI.CartBlocked"));
  }, { capture: true });

  // The row's button says "Add to cart"; correct it before Foundry reads the tooltip.
  const relabel = (ev) => {
    const buy = cartBlocked() && ev.target.closest?.(BUY);
    if (buy) buy.dataset.tooltip = game.i18n.localize("NEONMARKET.Finder.Action");
  };
  element.addEventListener("pointerover", relabel, { capture: true });
  element.addEventListener("focusin", relabel, { capture: true });

  new foundry.applications.ux.ContextMenu.implementation(element, ITEM_ROW, [{
    name: "NEONMARKET.Finder.Action",
    icon: '<i class="fa-solid fa-store"></i>',
    callback: (li) => findInShops(li.dataset.uuid)
  }], { jQuery: false, fixed: true });
}

export function registerSystemCart() {
  Hooks.on("renderCPRDocumentBrowser", onRenderBrowser);
}

/** When the setting changes, redraw any browser that's already open. */
export function refreshBrowsers() {
  for (const app of openBrowsers()) app.render();
}

/**
 * Buying through shops became the default in 1.7.0. Foundry only stores settings someone changed,
 * so a world that never chose gets the new default and one whisper to its GMs; a choice made
 * earlier stands and needs no message.
 */
export async function announceShopFirst() {
  if (!game.users.activeGM?.isSelf || game.settings.get(MODULE_ID, "shopFirstNotice")) return;
  const chosen = game.settings.storage.get("world").find((s) => s.key === `${MODULE_ID}.systemCart`);
  if (!chosen) {
    await ChatMessage.create({
      content: `<p><strong>${game.i18n.localize("NEONMARKET.ShopFirst.Title")}</strong></p><p>${game.i18n.localize("NEONMARKET.ShopFirst.Body")}</p>`,
      whisper: game.users.filter((u) => u.isGM).map((u) => u.id)
    });
  }
  await game.settings.set(MODULE_ID, "shopFirstNotice", true);
}
