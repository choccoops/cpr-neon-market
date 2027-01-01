import { MODULE_ID } from "./constants.js";
import { Compat } from "./compat.js";
import { ShopSocket } from "./socket.js";
import { isShop } from "./shop-data.js";
import { ShopApp } from "./apps/shop-app.js";
import { VENUES, isVenue, primaryVenue, openVenue, chooseVenueSettings, rememberShown, forgetShown } from "./venues.js";

/**
 * All the ways a shop, clinic or tech shop gets opened:
 *  - Token HUD button on a shopkeeper token (GM: settings + open; players: open when in range)
 *  - Actor sheet header menu (GM)
 *  - Actor directory context menu (GM)
 *  - Interact keybinding (default G) near a shopkeeper token
 *  - GM "present to players" broadcast
 */
export const Interaction = {
  registerKeybindings() {
    game.keybindings.register(MODULE_ID, "interact", {
      name: "NEONMARKET.Keybinding.Interact",
      hint: "NEONMARKET.Keybinding.InteractHint",
      editable: [{ key: "KeyG" }],
      restricted: false,
      precedence: CONST.KEYBINDING_PRECEDENCE.NORMAL,
      onDown: () => {
        const token = this.nearestShopToken();
        if (!token) {
          // Only speak up where there is a shopkeeper to reach, or a token that tried.
          if (canvas?.tokens?.controlled?.length) ui.notifications.info(game.i18n.localize("NEONMARKET.UI.NoShopNearby"));
          else if (!game.user.isGM && this.shopTokens().length) {
            ui.notifications.info(game.i18n.localize(this.actingToken() ? "NEONMARKET.UI.NoShopNearby" : "NEONMARKET.UI.NoToken"));
          }
          return false;
        }
        openVenue(token.actor, primaryVenue(token.actor));
        return true;
      }
    });
  },

  registerHooks() {
    Hooks.on("renderTokenHUD", (hud, html) => this._onTokenHUD(hud, html));

    // One header menu entry opens a chooser for the store, clinic and tech shop settings,
    // so Neon Market takes a single slot in a menu shared with other modules.
    Hooks.on("getHeaderControlsActorSheetV2", (sheet, controls) => {
      if (!game.user.isGM) return;
      controls.unshift({
        icon: "fa-solid fa-city",
        label: "NEONMARKET.Venue.SheetButton",
        action: "neonMarketConfigure",
        onClick: () => chooseVenueSettings(sheet.document)
      });
    });

    Hooks.on("getActorContextOptions", (_app, options) => {
      options.push({
        name: "NEONMARKET.Venue.MenuEntry",
        icon: '<i class="fa-solid fa-city"></i>',
        condition: () => game.user.isGM,
        callback: (li) => {
          const actor = game.actors.get(li.dataset.entryId);
          if (actor) chooseVenueSettings(actor);
        }
      });
    });
  },

  registerSocketEvents() {
    ShopSocket.on("present", async ({ shopUuid, userIds }) => {
      rememberShown(shopUuid, userIds);
      // Without a list it's for the players, not for a second GM.
      if (Array.isArray(userIds) && userIds.length ? !userIds.includes(game.user.id) : game.user.isGM) return;
      const actor = await fromUuid(shopUuid);
      if (actor) ShopApp.open(actor, { shown: true });
    });
    ShopSocket.on("dismiss", ({ shopUuid }) => {
      forgetShown(shopUuid);
      ShopApp.instances.get(shopUuid)?.close();
    });
  },

  /** GM: open the shop on every connected player's screen. */
  present(actor, userIds = null) {
    if (!game.user.isGM) return;
    if (!isShop(actor)) ui.notifications.warn(game.i18n.localize("NEONMARKET.UI.PresentDisabled"));
    rememberShown(actor.uuid, userIds);
    ShopSocket.emit("present", { shopUuid: actor.uuid, userIds });
    ui.notifications.info(game.i18n.format("NEONMARKET.UI.Presented", { name: actor.name }));
  },

  dismiss(actor) {
    if (!game.user.isGM) return;
    forgetShown(actor.uuid);
    ShopSocket.emit("dismiss", { shopUuid: actor.uuid });
  },

  /** Controlled token that will do the talking: first controlled, else the user's character token. */
  actingToken() {
    const controlled = canvas?.tokens?.controlled?.[0];
    if (controlled) return controlled;
    const char = game.user.character;
    return char?.getActiveTokens?.()?.[0] ?? null;
  },

  inRange(from, to) {
    if (game.user.isGM && !from) return true;
    if (!from || !to) return false;
    const range = Number(game.settings.get(MODULE_ID, "interactRange")) || 0;
    if (range <= 0) return true;
    return Compat.measureDistance(from.center, to.center) <= range + 0.01;
  },

  /** Venue tokens on this scene that this user can walk up to. */
  shopTokens() {
    return (canvas?.tokens?.placeables ?? []).filter((t) => t.actor && isVenue(t.actor)
      // Players only reach NPC venues this way; trading between characters is a separate matter.
      && (game.user.isGM || (!t.actor.hasPlayerOwner && !t.document.hidden && t.visible)));
  },

  nearestShopToken() {
    const from = this.actingToken();
    if (!from || !canvas?.tokens) return null;
    let best = null;
    let bestDist = Infinity;
    for (const t of this.shopTokens()) {
      if (t === from) continue;
      const d = Compat.measureDistance(from.center, t.center);
      if (d < bestDist) {
        best = t;
        bestDist = d;
      }
    }
    return best && this.inRange(from, best) ? best : null;
  },

  _onTokenHUD(hud, html) {
    const token = hud.object;
    const actor = token?.actor;
    if (!actor) return;
    const col = html.querySelector(".col.right");
    if (!col) return;

    // Players reach venues with the interact key; the HUD buttons are the GM's.
    if (!game.user.isGM) return;
    const shopOn = isShop(actor);

    const make = (icon, tooltip, handler, extraClass = "") => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `control-icon neon-market-hud ${extraClass}`;
      btn.dataset.tooltip = game.i18n.localize(tooltip);
      btn.setAttribute("aria-label", btn.dataset.tooltip);
      btn.innerHTML = `<i class="${icon}"></i>`;
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        handler(ev);
      });
      col.appendChild(btn);
      return btn;
    };

    // One button opens what the actor offers (clinic, then tech shop, then store; each window
    // links to the others), one picks which settings to edit, and stores can be shown to players.
    const primary = primaryVenue(actor);
    if (primary) make(VENUES[primary].icon, VENUES[primary].label, () => openVenue(actor, primary));
    make("fa-solid fa-sliders", "NEONMARKET.Venue.MenuEntry", () => chooseVenueSettings(actor));
    if (shopOn) make("fa-solid fa-bullhorn", "NEONMARKET.UI.Present", () => this.present(actor));
  }
};
