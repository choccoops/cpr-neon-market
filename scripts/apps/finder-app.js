import { MODULE_ID, TEMPLATE_PATH } from "../constants.js";
import { findListings } from "../shop-finder.js";
import { minimizeBrowsers } from "../system-cart.js";
import { ShopApp } from "./shop-app.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/** Which open shops sell an item, and for how much. Buying happens in the shop itself. */
export class FinderApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static instance = null;

  constructor(item, options = {}) {
    super(options);
    this.item = item;
  }

  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-finder`,
    classes: ["neon-market-dialog", "nm-finder"],
    tag: "div",
    window: { title: "NEONMARKET.Finder.Title", icon: "fa-solid fa-store" },
    position: { width: 460, height: "auto" },
    actions: { openListing: FinderApp.#onOpenListing }
  };

  static PARTS = { body: { template: `${TEMPLATE_PATH}/find-in-shops.hbs` } };

  /** @param {string|Item} target - an item, or the UUID of one */
  static async open(target) {
    const item = typeof target === "string" ? await fromUuid(target) : target;
    if (!(item instanceof Item)) return null;
    this.instance ??= new this(item);
    this.instance.item = item;
    await this.instance.render({ force: true });
    return this.instance;
  }

  /** Prices or stock changed somewhere: redraw if the window is open. */
  static refresh() {
    if (this.instance?.rendered) this.instance.render();
  }

  async _prepareContext() {
    return {
      item: { name: this.item.name, img: this.item.img },
      listings: findListings(this.item),
      isGM: game.user.isGM
    };
  }

  static #onOpenListing(event, target) {
    const { actor, category, entry } = target.dataset;
    // Look it up again: the token may have moved away, or the shop closed, since this was drawn.
    const listing = findListings(this.item).find((l) => l.actorUuid === actor && l.categoryId === category && l.entryId === entry);
    if (!listing?.reachable) {
      ui.notifications.info(game.i18n.localize("NEONMARKET.UI.TooFar"));
      return this.render();
    }
    minimizeBrowsers();
    ShopApp.open(fromUuidSync(actor), { preview: false, listing: { categoryId: category, entryId: entry } });
    this.close();
  }

  _onClose(options) {
    super._onClose?.(options);
    FinderApp.instance = null;
  }
}
