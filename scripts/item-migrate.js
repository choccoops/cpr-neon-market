import { SYSTEM_ID } from "./constants.js";

const { getProperty, setProperty } = foundry.utils;

/**
 * Item data saved inside a shop, buyback shelf or blueprint is a plain copy, so Cyberpunk RED's
 * own world migration never sees it. These helpers bring a copy saved under RED 0.92 up to
 * the shape RED 0.93 expects. They change the data in place, and running them twice is harmless.
 */

/** Upgrades stored with an item: flags["cyberpunk-red-core"].cprInstallTree since RED 0.93. */
export function getTree(data) {
  const tree = data?.flags?.[SYSTEM_ID]?.cprInstallTree;
  return Array.isArray(tree) ? tree : [];
}

/** Store an item's upgrades, or remove the flag when there are none. Always clears the pre-0.93 location. */
export function setTree(data, tree) {
  data.flags ??= {};
  delete data.flags.cprInstallTree;
  if (tree?.length) setProperty(data, `flags.${SYSTEM_ID}.cprInstallTree`, tree);
  else if (data.flags[SYSTEM_ID]) delete data.flags[SYSTEM_ID].cprInstallTree;
  return data;
}

const AMMO_PNG = /^(systems\/cyberpunk-red-core\/icons\/compendium\/ammo\/.+)\.png$/;

/** Weapons the rulebook says can't cause a Critical Injury (RED migration 042, English names). */
const NEVER_CRIT = new Set(["Air Pistol", "Stun Gun", "Stun Baton", "Sub-Flechette Gun", "Burst Flamethrower"]);
const RUBBER_AMMO = /\(Rubber\)$/;

/** Bring one saved item, and every upgrade stored with it, up to RED 0.93. */
export function migrateItemData(data) {
  if (!data || typeof data !== "object") return data;

  // RED migrations 034 and 041: the install tree moved under the system's flag scope.
  const legacy = data.flags?.cprInstallTree;
  if (legacy !== undefined) setTree(data, getTree(data).length ? getTree(data) : legacy);
  for (const child of getTree(data)) migrateItemData(child);

  // RED migration 044: one source became a list.
  const source = getProperty(data, "system.source");
  if (source !== undefined) {
    const book = typeof source?.book === "string" ? source.book.trim() : "";
    if (book && !getProperty(data, "system.sources")?.length) {
      setProperty(data, "system.sources", [{ book: source.book, page: Math.max(0, Math.trunc(Number(source.page) || 0)) }]);
    }
    delete data.system.source;
  }

  // RED migration 040: the core ammo icons became SVGs.
  if (typeof data.img === "string") data.img = data.img.replace(AMMO_PNG, "$1.svg");

  // RED migration 042: items that never cause a Critical Injury. Everything else takes RED's defaults.
  if (data.type === "weapon" && NEVER_CRIT.has(data.name) && getProperty(data, "system.damageCrit") === undefined) {
    setProperty(data, "system.damageCrit", { threshold: 0, count: 0, bonus: 5 });
  }
  if (data.type === "ammo" && RUBBER_AMMO.test(data.name ?? "") && getProperty(data, "system.overrides.crit") === undefined) {
    setProperty(data, "system.overrides.crit", { override: true, threshold: 0, count: 0, bonus: 5 });
  }
  return data;
}
