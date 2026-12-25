import { Interaction } from "./interaction.js";
import { isShop, getShop, buyPrice, entryName, formatEb } from "./shop-data.js";
import { CPR } from "./cpr-adapter.js";

/**
 * "Where can I buy this?": looks an item up in the catalogs of open shops.
 * Players only get shops they could already know about, so a hidden dealer stays hidden.
 */

const placeables = () => canvas?.tokens?.placeables ?? [];

/** The shop's tokens on this scene that the current user can see. */
function visibleTokens(actor) {
  return placeables().filter((t) => t.actor?.uuid === actor.uuid && (game.user.isGM || (!t.document.hidden && t.visible)));
}

/** GM: every shop. Players: NPC shops with a token in view, or whose actor they have Limited permission on. */
function isKnown(actor) {
  if (game.user.isGM) return true;
  if (actor.hasPlayerOwner) return false;
  return visibleTokens(actor).length > 0 || actor.testUserPermission(game.user, "LIMITED");
}

/** The same reach the interact key has: the finder is no way around walking up to the shop. */
function isReachable(actor) {
  if (game.user.isGM) return true;
  const from = Interaction.actingToken();
  return visibleTokens(actor).some((t) => Interaction.inRange(from, t));
}

/** Open shops among world actors and this scene's unlinked tokens. */
function openShops() {
  const actors = new Map();
  for (const actor of [...game.actors, ...placeables().map((t) => t.actor)]) {
    if (actor && isShop(actor)) actors.set(actor.uuid, actor);
  }
  return [...actors.values()];
}

/** The listing was made from this very item, or is the same kind of thing under the same name. */
export function isListingOf(entry, item) {
  if (entry.sourceUuid && entry.sourceUuid === item.uuid) return true;
  return entry.itemData.type === item.type && (entry.itemData.name === item.name || entryName(entry) === item.name);
}

/** Every listing of an item the current user may know about, in stock and cheapest first. */
export function findListings(item) {
  const found = [];
  for (const actor of openShops()) {
    if (!isKnown(actor)) continue;
    const shop = getShop(actor);
    for (const cat of shop.categories) {
      for (const entry of cat.items) {
        if (!isListingOf(entry, item)) continue;
        const lot = CPR.lotAmount(entry.itemData);
        const price = buyPrice(entry, shop);
        found.push({
          actorUuid: actor.uuid,
          categoryId: cat.id,
          entryId: entry.id,
          shopName: shop.identity.name,
          name: entryName(entry),
          price,
          priceLabel: formatEb(price),
          perBox: lot > 1 ? lot : null,
          upgraded: CPR.isUpgraded(entry.itemData),
          stock: entry.stock,
          finiteStock: entry.stock > 0,
          outOfStock: entry.stock === 0,
          reachable: isReachable(actor)
        });
      }
    }
  }
  return found.sort((a, b) => a.outOfStock - b.outOfStock || a.price - b.price || a.shopName.localeCompare(b.shopName));
}
