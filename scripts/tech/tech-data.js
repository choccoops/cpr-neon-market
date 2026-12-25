import { MODULE_ID, THEMES, DEFAULT_THEME } from "../constants.js";
import { migrateItemData } from "../item-migrate.js";

const { mergeObject, deepClone } = foundry.utils;

export const TECH_FLAG = "tech";
/** 2: blueprints use RED 0.93's item data shape, converted when read. */
export const TECH_SCHEMA = 2;

/** The Tech's check bases (TECH + Skill), one per TECH skill that repairs something (CRB pp.140-142). */
export const TECH_SKILLS = ["basicTech", "cybertech", "electronics", "weaponstech", "landVehicle", "seaVehicle", "airVehicle"];

/** Maker specialties (CRB p.147). Their ranks add to the matching checks. */
export const MAKER = ["field", "upgrade", "fabrication", "invention"];

export const TECH_SERVICES = ["repair", "upgrade", "tups", "fabricate", "invent"];

/** Cyberpunk RED's price categories (CRB p.385). */
export const CATEGORIES = ["cheap", "everyday", "costly", "premium", "expensive", "veryExpensive", "luxury", "superLuxury"];

/**
 * Heat: how hot an Invented Tech Upgrade runs, from the Invented Tech Upgrades DLC's thermometer.
 * Cost is Cost #2 (the invention's own materials); the DV is the price category's (CRB p.148).
 */
export const HEAT = {
  mild: { cost: 100, category: "premium", dv: 17 },
  medium: { cost: 500, category: "expensive", dv: 21 },
  hot: { cost: 1000, category: "veryExpensive", dv: 24 },
  extraHot: { cost: 5000, category: "luxury", dv: 29 },
  diablo: { cost: 10000, category: "superLuxury", dv: 29 }
};
export const HEATS = Object.keys(HEAT);

/** What an Invented Tech Upgrade can be installed in. */
export const TUP_FITS = ["any", "weapon", "melee", "ranged", "armor", "cyberware", "cyberlimb", "cybereye", "cyberdeck", "vehicle", "electronics"];

/** Vehicle damage levels for repairs (CRB p.140). */
export const VEHICLE_DAMAGE = ["minor", "major", "destroyed"];

/**
 * A complete tech shop configuration. The rulebook doesn't price an NPC Tech's time, so the labor
 * defaults are this module's: roughly a working day's pay per day of work, from the Tech Hustle table.
 */
export function defaultTech(actor) {
  const theme = THEMES[DEFAULT_THEME];
  return {
    schema: TECH_SCHEMA,
    enabled: false,
    theme: DEFAULT_THEME,
    identity: {
      name: actor?.name ?? game.i18n.localize("NEONMARKET.Tech.Default.Name"),
      subtitle: game.i18n.localize("NEONMARKET.Tech.Default.Subtitle"),
      tech: actor?.name ?? "",
      art: actor?.img ?? "",
      background: "",
      greeting: game.i18n.localize("NEONMARKET.Tech.Default.Greeting"),
      accent: theme.accent,
      accent2: theme.accent2
    },
    skills: Object.fromEntries(TECH_SKILLS.map((k) => [k, 12])),
    maker: Object.fromEntries(MAKER.map((k) => [k, 2])),
    services: Object.fromEntries(TECH_SERVICES.map((k) => [k, true])),
    fees: {
      labor: { cheap: 10, everyday: 10, costly: 20, premium: 50, expensive: 200, veryExpensive: 400, luxury: 1000, superLuxury: 2000 },
      vehicle: { minor: 50, major: 100, destroyed: 500 }
    },
    blueprints: [],
    // Invented Tech Upgrades for sale. Labor is half of Cost #1 + Cost #2 (DLC), with an optional floor.
    tups: [],
    tupFees: { laborPercent: 50, minimum: 0 },
    generator: { count: 3, maxHeat: "extraHot" },
    options: {
      chargeOnFailure: false,
      feesToActor: false,
      tupAutoSuccess: true
    }
  };
}

const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const fee = (v, fallback) => Math.max(0, Math.round(num(v, fallback)));

/** Fill missing fields from defaults and coerce types. */
export function normalizeTech(raw, actor) {
  const base = defaultTech(actor);
  const t = mergeObject(base, deepClone(raw ?? {}), { inplace: false, insertKeys: true });
  if (!THEMES[t.theme]) t.theme = DEFAULT_THEME;
  for (const k of TECH_SKILLS) t.skills[k] = Math.max(0, Math.round(num(t.skills[k], 12)));
  for (const k of MAKER) t.maker[k] = Math.min(10, Math.max(0, Math.round(num(t.maker[k], 0))));
  for (const k of TECH_SERVICES) t.services[k] = t.services[k] !== false;
  for (const k of CATEGORIES) t.fees.labor[k] = fee(t.fees.labor[k], base.fees.labor[k]);
  for (const k of VEHICLE_DAMAGE) t.fees.vehicle[k] = fee(t.fees.vehicle[k], base.fees.vehicle[k]);
  t.blueprints = Array.isArray(t.blueprints) ? t.blueprints.filter((b) => b?.itemData?.name) : [];
  for (const b of t.blueprints) {
    b.id ||= foundry.utils.randomID(12);
    migrateItemData(b.itemData);
    b.category = CATEGORIES.includes(b.category) ? b.category : "";
  }
  t.tups = Array.isArray(t.tups) ? t.tups.map(normalizeTup).filter(Boolean) : [];
  t.tupFees.laborPercent = Math.min(500, fee(t.tupFees.laborPercent, 50));
  t.tupFees.minimum = fee(t.tupFees.minimum, 0);
  t.generator.count = Math.min(12, Math.max(1, Math.round(num(t.generator.count, 3))));
  if (!HEAT[t.generator.maxHeat]) t.generator.maxHeat = "extraHot";
  t.options.tupAutoSuccess = t.options.tupAutoSuccess !== false;
  t.options.chargeOnFailure = !!t.options.chargeOnFailure;
  t.options.feesToActor = !!t.options.feesToActor;
  return t;
}

/** One Invented Tech Upgrade on sale. Cost and DV start at the heat's and can be changed by the GM. */
export function normalizeTup(raw) {
  const name = String(raw?.name ?? "").trim();
  if (!name) return null;
  const heat = HEAT[raw.heat] ? raw.heat : "medium";
  return {
    id: raw.id || foundry.utils.randomID(12),
    key: String(raw.key ?? ""),
    name,
    effect: String(raw.effect ?? ""),
    heat,
    fits: TUP_FITS.includes(raw.fits) ? raw.fits : "any",
    cost: fee(raw.cost, HEAT[heat].cost),
    dv: Math.max(0, Math.round(num(raw.dv, HEAT[heat].dv))),
    install: raw.install !== false,
    kit: raw.kit !== false,
    source: ["rolled", "custom", "invented"].includes(raw.source) ? raw.source : "custom",
    inventedFor: String(raw.inventedFor ?? ""),
    onlyFor: String(raw.onlyFor ?? "")
  };
}

export function getRawTech(actor) {
  return actor?.getFlag?.(MODULE_ID, TECH_FLAG) ?? null;
}

export function isTech(actor) {
  return !!getRawTech(actor)?.enabled;
}

export function getTech(actor) {
  return normalizeTech(getRawTech(actor), actor);
}

export async function saveTech(actor, tech) {
  const clean = deepClone(tech);
  clean.schema = TECH_SCHEMA;
  return actor.update({ [`flags.${MODULE_ID}.${TECH_FLAG}`]: clean });
}
