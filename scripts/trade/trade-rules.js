import { MODULE_ID, TRADER_TYPES, TRADE_TYPES, TRADE_LIMITS } from "../constants.js";
import { CPR } from "../cpr-adapter.js";

/** What may change hands between two characters, who may start a trade, and what an offer looks like. Changes nothing. */

const AT_HOME = "cpr-neon-at-home";
const HUB = "cpr-neon-hub";
const FULL_BORG = "cpr-neon-full-borg";

const setting = (key) => game.settings.get(MODULE_ID, key);
const fail = (key, data) => new Error(data ? game.i18n.format(`NEONMARKET.Trade.Error.${key}`, data) : game.i18n.localize(`NEONMARKET.Trade.Error.${key}`));

export const canTrade = (actor) => TRADER_TYPES.includes(actor?.type) && !actor.pack;

/** May this user start trades at all? */
export function canStart(user = game.user) {
  if (!setting("tradeEnabled")) return false;
  if (user.isGM) return true;
  const who = setting("tradeWho");
  return who === "everyone" || (who === "trusted" && !!user.isTrusted);
}

export const inCombat = (actor) => [...(game.combats ?? [])].some((c) => c.started && [...(c.combatants ?? [])].some((m) => m.actor?.uuid === actor.uuid));

/**
 * The name players know somebody by, for them and for anything they can read later (cards, ledgers).
 * A character goes by its own name. Anybody else goes by their token's: a GM who renames an NPC's token
 * is hiding who it is, so wherever one of its tokens has another name, that's the one. The copy behind an
 * unlinked token goes by that token's name, whatever it is.
 */
export function publicName(actor) {
  if (!actor) return "";
  if (actor.isToken) return actor.token?.name || actor.name;
  if (actor.type === "character") return actor.name;
  const tokens = [...(actor.getDependentTokens?.({ linked: true }) ?? [])];
  const here = (t) => Number(t.parent?.id === canvas?.scene?.id);
  const names = [...tokens.sort((a, b) => here(b) - here(a)).map((t) => t.name), actor.prototypeToken?.name];
  return names.find((name) => name && name !== actor.name) ?? actor.name;
}

/** The name to show this user: GMs see who an NPC really is. */
export function nameFor(user, actor) {
  return user.isGM && actor && actor.type !== "character" ? actor.name : publicName(actor);
}

/** Both sides' names as a GM sees them, for what was written with the public ones. */
export function gmNames({ a, b }) {
  const names = tellApart([a, b].map((side) => {
    const actor = fromUuidSync(side.actorUuid);
    return { name: actor ? nameFor({ isGM: true }, actor) : side.name, user: side.userName };
  }));
  return { a: names[0], b: names[1] };
}

/** Names for a list of { name, user }, with the user in brackets wherever two would read the same. */
export function tellApart(list) {
  const count = (name) => list.filter((x) => x.name === name).length;
  return list.map(({ name, user }) => (count(name) > 1 && user ? `${name} (${user})` : name));
}

/* ---------------------------------------- */
/*  Items                                   */
/* ---------------------------------------- */

/** Weapons RED keeps as items that nobody can hand over. */
const BARE_HANDS = new Set(["unarmed", "martialArts"]);

/** An item that only exists because of another one still on the same character, as Neon Hub marks it. */
function partOf(item) {
  const flags = item.flags?.[HUB] ?? {};
  for (const key of ["popupOf", "chromeArmorOf", "builtInOf"]) {
    const owner = flags[key] ? item.parent?.items?.get(flags[key]) : null;
    if (owner) return owner;
  }
  return null;
}

/** Why an item can't be traded, as { key, data } for NEONMARKET.Trade.Refuse, or null when it can. */
export function refusal(item) {
  const no = (key, data = {}) => ({ key, data });
  if (!item || !TRADE_TYPES.includes(item.type) || BARE_HANDS.has(item.system?.weaponType)) return no("NotPhysical");
  if (CPR.isCore(item)) return no("Core");
  if (item.flags?.[HUB]?.lifestyle) return no("Lifestyle");
  if (item.flags?.[HUB]?.corpPerk) return no("CorpPerk");
  if (item.flags?.[FULL_BORG]?.fbcPackage || item.flags?.[FULL_BORG]?.body) return no("FullBorg");
  const owner = partOf(item);
  if (owner) return no("PartOf", { item: owner.name });
  // Ammo counts as installed in every gun it's loaded in; its spare rounds are still loose.
  if (item.type !== "ammo" && CPR.isInstalled(item)) {
    const holder = (item.system.installedIn ?? []).map((id) => item.parent?.items?.get(id)).find(Boolean);
    return holder ? no("Installed", { item: holder.name }) : no("InBody");
  }
  if (CPR.isStackable(item) && CPR.getAmount(item) < 1) return no("NoneLeft");
  const inside = CPR.installedChildren(item);
  const ice = inside.find((i) => i.type === "program" && i.system?.class === "blackice" && i.system?.isRezzed);
  if (ice) return no("Rezzed", { item: ice.name });
  if (inside.some((i) => i.flags?.[AT_HOME]?.builtIn)) return no("Cybersuite");
  return null;
}

export const refusalText = (reason) => (reason ? game.i18n.format(`NEONMARKET.Trade.Refuse.${reason.key}`, reason.data) : "");

/** A stack that carries upgrades leaves whole. */
const splits = (item) => CPR.isStackable(item) && !CPR.hasInstalled(item);

/** One item as both sides see it. `qty` null or missing: all of it. */
export function describe(item, qty = null) {
  const stack = CPR.isStackable(item);
  const have = stack ? CPR.getAmount(item) : 1;
  const ammo = [item, ...CPR.installedChildren(item)].reduce((n, i) => n + (Number(i.system?.magazine?.value) || 0), 0);
  return {
    id: item.id,
    name: item.name,
    img: item.img,
    type: item.type,
    stack,
    splits: splits(item),
    have,
    qty: Math.min(have, qty ?? have),
    inside: CPR.installedChildren(item).map((i) => i.name),
    rounds: ammo,
    ammo: item.system?.hasAmmoLoaded ? item.system.loadedAmmo?.name ?? "" : "",
    worn: item.system?.equipped === "equipped",
    stats: CPR.statLines(item).filter((s) => s.label !== game.i18n.localize("NEONMARKET.Stat.PerPurchase")).slice(0, 3)
  };
}

/* ---------------------------------------- */
/*  Offers                                  */
/* ---------------------------------------- */

/** Why no eurobucks can go between these two (mooks have no wallet in RED), or null. */
export function walletProblem(a, b, user = { isGM: false }) {
  const without = [a, b].find((x) => !CPR.hasWealth(x));
  return without ? game.i18n.format("NEONMARKET.Trade.NoWallet", { name: nameFor(user, without) }) : null;
}

/** Check what somebody wants to put up. Throws with the reason; returns { items: [{ id, qty }], eb }. */
export function checkOffer(actor, other, { items = [], eb = 0 } = {}) {
  if (!Array.isArray(items) || items.length > TRADE_LIMITS.maxRows) throw fail("TooMany", { max: TRADE_LIMITS.maxRows });
  const rows = [];
  const seen = new Set();
  for (const row of items) {
    const item = actor.items.get(row?.id);
    if (!item) throw fail("ItemGone");
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const reason = refusal(item);
    if (reason) throw new Error(`${item.name}: ${refusalText(reason)}`);
    if (!CPR.isStackable(item)) {
      rows.push({ id: item.id, qty: 1 });
      continue;
    }
    const have = CPR.getAmount(item);
    const qty = Number(row.qty ?? have);
    if (!Number.isInteger(qty) || qty < 1 || qty > have) throw fail("BadQty", { item: item.name, have });
    if (qty < have && !splits(item)) throw fail("Whole", { item: item.name });
    rows.push({ id: item.id, qty });
  }
  const money = Number(eb ?? 0);
  if (!Number.isInteger(money) || money < 0) throw fail("BadMoney");
  if (money > 0) {
    const problem = walletProblem(actor, other);
    if (problem) throw new Error(problem);
    CPR.requireFunds(actor, money);
  }
  return { items: rows, eb: money };
}

/**
 * What's left of an offer now: items that went or can't be traded any more drop out, amounts shrink to
 * what's there. Returns { items, eb, lines }, with the lines as both sides see them.
 */
export function currentOffer(actor, other, offer) {
  const items = [];
  const lines = [];
  for (const row of offer.items) {
    const item = actor.items.get(row.id);
    if (!item || refusal(item)) continue;
    const have = CPR.isStackable(item) ? CPR.getAmount(item) : 1;
    const qty = splits(item) ? Math.min(have, row.qty) : have;
    items.push({ id: row.id, qty });
    lines.push(describe(item, qty));
  }
  const eb = walletProblem(actor, other) ? 0 : Math.max(0, Math.min(offer.eb, CPR.getWealth(actor)));
  return { items, eb, lines };
}

/* ---------------------------------------- */
/*  Carrying                                */
/* ---------------------------------------- */

/**
 * How things arrive: carried, unless Neon At Home says that's more than the character has slots for.
 * It has no public check for that yet, so one named api.carryFits(actor, itemData[]) is used when it's
 * there. Without it, things arrive carried and At Home's own pop-up speaks up.
 */
export function arrivalState(actor, items) {
  const api = game.modules.get(AT_HOME)?.active ? game.modules.get(AT_HOME).api : null;
  if (!items.length || typeof api?.carryFits !== "function") return "carried";
  try {
    return api.carryFits(actor, items) === false ? "owned" : "carried";
  } catch (err) {
    console.warn(`${MODULE_ID} | carry check failed`, err);
    return "carried";
  }
}

/** Over the weight limit, by Neon At Home's own public reading? */
export function overweight(actor) {
  try {
    return game.modules.get(AT_HOME)?.active ? game.modules.get(AT_HOME).api?.weight?.(actor)?.status === "over" : false;
  } catch {
    return false;
  }
}
