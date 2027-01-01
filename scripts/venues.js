import { MODULE_ID } from "./constants.js";
import { isShop } from "./shop-data.js";
import { isClinic } from "./clinic/clinic-data.js";
import { isTech } from "./tech/tech-data.js";

/**
 * The three things an actor can be: a store, a clinic and a tech shop, in any combination.
 * Windows reach each other through the module API, so no app imports another.
 */
export const VENUES = {
  clinic: { icon: "fa-solid fa-user-doctor", label: "NEONMARKET.Venue.clinic", is: isClinic, open: "openClinic", configure: "configureClinic", app: "ClinicApp", closed: "NEONMARKET.Clinic.Error.Closed" },
  tech: { icon: "fa-solid fa-screwdriver-wrench", label: "NEONMARKET.Venue.tech", is: isTech, open: "openTech", configure: "configureTech", app: "TechApp", closed: "NEONMARKET.Tech.Error.Closed" },
  shop: { icon: "fa-solid fa-store", label: "NEONMARKET.Venue.shop", is: isShop, open: "open", configure: "configure", app: "ShopApp", closed: "NEONMARKET.Error.ShopClosed" }
};

/** Shops a GM opened on players' screens this session: actor uuid to the user ids it was for, or null for everyone. */
const shown = new Map();

export function rememberShown(uuid, userIds) {
  const ids = Array.isArray(userIds) && userIds.length ? userIds : null;
  shown.set(uuid, ids && shown.get(uuid) !== null ? [...(shown.get(uuid) ?? []), ...ids] : null);
}

export function forgetShown(uuid) {
  shown.delete(uuid);
}

const wasShown = (uuid, user) => shown.has(uuid) && (shown.get(uuid)?.includes(user.id) ?? true);

/**
 * GM side: a player can't trade with a venue whose every token on their scene is hidden, unless a GM
 * opened it for them or gave them Limited permission. One with no token there (opened by a macro or a
 * tile) is fine.
 */
export function requireAccess(actor, user) {
  if (user.isGM || wasShown(actor.uuid, user) || actor.testUserPermission(user, "LIMITED")) return;
  const tokens = actor.isToken ? [actor.token] : actor.getDependentTokens?.({ linked: true }) ?? [];
  const here = tokens.filter((t) => t.parent?.id === user.viewedScene);
  if (here.length && here.every((t) => t.hidden)) throw new Error(game.i18n.localize("NEONMARKET.Error.NotHere"));
}

/** Players don't get into a closed venue. Tells them, and returns whether this is one. */
export function turnedAway(actor, key) {
  if (game.user.isGM || VENUES[key].is(actor)) return false;
  ui.notifications.info(game.i18n.localize(VENUES[key].closed));
  return true;
}

/** Redraw every open venue: a world setting, the user's character or somebody's ownership changed. */
export function refreshVenues() {
  const apps = game.modules.get(MODULE_ID).api?.apps ?? {};
  for (const v of Object.values(VENUES)) for (const app of apps[v.app]?.instances?.values() ?? []) app.render();
}

/** The other venues this actor runs, for header buttons. */
export function venueLinks(actor, except) {
  return Object.entries(VENUES)
    .filter(([key, v]) => key !== except && v.is(actor))
    .map(([key, v]) => ({ key, icon: v.icon, label: game.i18n.localize(v.label) }));
}

export function isVenue(actor) {
  return Object.values(VENUES).some((v) => v.is(actor));
}

export function openVenue(actor, key) {
  const v = VENUES[key];
  return v ? game.modules.get(MODULE_ID).api[v.open](actor) : null;
}

/** What an interaction opens first: clinic, then tech shop, then store (each links to the others). */
export function primaryVenue(actor) {
  return Object.keys(VENUES).find((key) => VENUES[key].is(actor)) ?? null;
}

/** One full-screen venue at a time: close every open one except `keep`. */
export function closeOtherVenues(keep) {
  const apps = game.modules.get(MODULE_ID).api?.apps ?? {};
  for (const v of Object.values(VENUES)) {
    for (const app of apps[v.app]?.instances?.values() ?? []) if (app !== keep) app.close();
  }
}

/**
 * GM: one entry point to an actor's store, clinic and tech shop settings. Asks which one,
 * showing whether each is open, then opens its editor.
 */
export async function chooseVenueSettings(actor) {
  if (!actor || !game.user.isGM) return null;
  const api = game.modules.get(MODULE_ID).api;
  const L = (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k));
  const order = ["shop", "clinic", "tech"];
  const key = await foundry.applications.api.DialogV2.wait({
    classes: ["neon-market-dialog", "neon-market-chooser"],
    window: { title: L("NEONMARKET.Venue.ChooseTitle", { name: actor.name }), icon: "fa-solid fa-city" },
    content: `<p class="hint">${L("NEONMARKET.Venue.ChooseHint")}</p>`,
    buttons: order.map((k) => ({
      action: k,
      icon: VENUES[k].icon,
      label: `${L(`NEONMARKET.Venue.Settings.${k}`)} · ${L(VENUES[k].is(actor) ? "NEONMARKET.Venue.On" : "NEONMARKET.Venue.Off")}`,
      callback: () => k
    })),
    rejectClose: false
  });
  return key ? api[VENUES[key].configure](actor) : null;
}
