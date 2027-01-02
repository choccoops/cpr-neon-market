export const MODULE_ID = "cpr-neon-market";
export const SYSTEM_ID = "cyberpunk-red-core";
export const FLAG_KEY = "shop";
export const SOCKET_NAME = `module.${MODULE_ID}`;
export const TEMPLATE_PATH = `modules/${MODULE_ID}/templates`;

/** Two layout families. Any theme can run on either, but each theme has a home layout. */
export const LAYOUTS = {
  character: "NEONMARKET.Layout.Character",
  grid: "NEONMARKET.Layout.Grid"
};

/**
 * Nine themes, each with a home layout. Themes are pure CSS (see styles/neon-market.css);
 * the key becomes a `theme-<key>` class on the shop root.
 */
export const THEMES = {
  /** Neon Hub's calendar look: black chrome, notched corners, Tektur. The default. */
  chrome: { label: "NEONMARKET.Theme.Chrome", layout: "character", accent: "#ff2a6d", accent2: "#05d9e8" },
  neon: { label: "NEONMARKET.Theme.Neon", layout: "character", accent: "#ff2a6d", accent2: "#05d9e8" },
  corpo: { label: "NEONMARKET.Theme.Corpo", layout: "character", accent: "#c8a24a", accent2: "#e9edf2" },
  street: { label: "NEONMARKET.Theme.Street", layout: "character", accent: "#ffd400", accent2: "#e4322b" },
  nomad: { label: "NEONMARKET.Theme.Nomad", layout: "character", accent: "#e8813a", accent2: "#8fb3a3" },
  terminal: { label: "NEONMARKET.Theme.Terminal", layout: "grid", accent: "#39ff88", accent2: "#b6ffcf" },
  netmarket: { label: "NEONMARKET.Theme.NetMarket", layout: "grid", accent: "#9d4dff", accent2: "#00e5ff" },
  ripperdoc: { label: "NEONMARKET.Theme.Ripperdoc", layout: "grid", accent: "#1fb5a8", accent2: "#d9304f" },
  fixer: { label: "NEONMARKET.Theme.Fixer", layout: "grid", accent: "#f0a830", accent2: "#d8d2c4" }
};

/** Theme for new shops. Existing shops keep the theme they were saved with. */
export const DEFAULT_THEME = "chrome";

/**
 * Cyberpunk RED core price categories (CRB p.339). Used as the "rarity" display tier.
 * `max` is inclusive; the last tier catches everything above.
 */
export const PRICE_TIERS = [
  { key: "cheap", max: 10, label: "NEONMARKET.Tier.Cheap" },
  { key: "everyday", max: 20, label: "NEONMARKET.Tier.Everyday" },
  { key: "costly", max: 50, label: "NEONMARKET.Tier.Costly" },
  { key: "premium", max: 100, label: "NEONMARKET.Tier.Premium" },
  { key: "expensive", max: 500, label: "NEONMARKET.Tier.Expensive" },
  { key: "veryExpensive", max: 1000, label: "NEONMARKET.Tier.VeryExpensive" },
  { key: "luxury", max: 5000, label: "NEONMARKET.Tier.Luxury" },
  { key: "superLuxury", max: Infinity, label: "NEONMARKET.Tier.SuperLuxury" }
];

/** Per-shop sound effect slots. */
export const SFX_SLOTS = ["open", "select", "page", "purchase", "error"];

/** Speech bubble lines the clerk can say. */
export const SPEECH_KEYS = ["greeting", "select", "purchase", "sell", "noFunds", "farewell"];

/** Theme label overrides a GM can rename per shop. */
export const LABEL_KEYS = ["buy", "sell", "buyback", "cart", "checkout", "total", "balance", "outOfStock", "all"];

/** CPR item types that never appear in a shop's sell list. */
export const UNSELLABLE_TYPES = new Set(["skill", "role", "criticalInjury", "netarch"]);

/** Hard caps that keep a single request from doing something silly. */
export const LIMITS = {
  maxQty: 99,
  maxBuyback: 40,
  requestTimeoutMs: 30_000,
  /** How much longer the asker waits than the GM's client may take to start, so the two never disagree. */
  answerGraceMs: 5_000,
  approvalTimeoutMs: 180_000
};

/* ---------------------------------------- */
/*  Trades between characters               */
/* ---------------------------------------- */

/** Actors that can trade with each other, and the item types that can change hands, in the order they're listed. */
export const TRADER_TYPES = ["character", "mook"];
export const TRADE_TYPES = ["weapon", "ammo", "armor", "clothing", "gear", "drug", "cyberdeck", "program", "cyberware", "itemUpgrade", "vehicle"];

export const TRADE_LIMITS = {
  /** Different items one side can put up. */
  maxRows: 60,
  /** How long somebody who dropped out has to come back: long enough to reload the page. */
  graceMs: 20_000,
  /** Finished trades the GM can still undo. */
  maxLog: 20
};
