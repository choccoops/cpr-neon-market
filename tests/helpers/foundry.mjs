/**
 * Just enough of Foundry and Cyberpunk RED to run the module's rules and service jobs outside
 * Foundry. Runs under Node (the release build) and under SpiderMonkey shells (cjs/gjs).
 * Importing this sets the globals, so import it before any module code.
 */

export const log = globalThis.print ?? ((...a) => console.log(...a));

const getProperty = (o, p) => p.split(".").reduce((x, k) => (x == null ? undefined : x[k]), o);
const setProperty = (o, p, v) => {
  const ks = p.split(".");
  const last = ks.pop();
  let t = o;
  for (const k of ks) t = t[k] ??= {};
  t[last] = v;
};
const hasProperty = (o, p) => getProperty(o, p) !== undefined;
const deepClone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
function mergeObject(a, b) {
  const out = deepClone(a);
  const merge = (t, s) => {
    for (const [k, v] of Object.entries(s ?? {})) {
      if (v && typeof v === "object" && !Array.isArray(v) && t[k] && typeof t[k] === "object") merge(t[k], v);
      else t[k] = v;
    }
  };
  merge(out, b);
  return out;
}

/** Dice results to hand out, in order. Tests push onto it before each roll. */
export const dice = [];
export const chat = [];
export const settings = { requireApproval: false, receiptMode: "private" };
/** World settings somebody saved, as setting documents: { key }. */
export const storedSettings = [];
/** What the GM does in the next DialogV2s: `{ press: action, form: { field: value } }`, or null to close one. */
export const dialogAnswers = [];
/** As in Foundry, a button whose callback returns null or undefined answers with its action. */
async function pressButton({ buttons }) {
  const answer = dialogAnswers.shift();
  if (!answer) return null;
  const button = buttons.find((b) => b.action === answer.press);
  const elements = Object.fromEntries(Object.entries(answer.form ?? {}).map(([name, value]) => [name, { value }]));
  return (await button.callback?.({}, { form: { elements } })) ?? button.action;
}

/** Order of keys doesn't matter, as in Foundry's own objectsEqual. */
function objectsEqual(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => k in b && objectsEqual(a[k], b[k]));
}

/** ApplicationV2 without the rendering: tests call the class's own methods and actions. */
class MockApplication {
  constructor(options = {}) { this.options = options; }
  render() { this.rendered = true; this.renders = (this.renders ?? 0) + 1; return this; }
  async close() { this.rendered = false; this._onClose?.({}); return this; }
  _onRender() {}
  _onClose() {}
}

/** Right-click menus the module attached: { element, selector, items }. */
export const contextMenus = [];
class MockContextMenu {
  constructor(element, selector, items) { contextMenus.push({ element, selector, items }); }
}

let n = 0;
globalThis.foundry = {
  utils: { getProperty, setProperty, hasProperty, deepClone, mergeObject, objectsEqual, debounce: (f) => f, randomID: () => `id${++n}` },
  applications: {
    instances: new Map(),
    ux: {
      ContextMenu: { implementation: MockContextMenu },
      TextEditor: { implementation: { getDragEventData: (ev) => JSON.parse(ev.dataTransfer.getData("text/plain") || "{}") } }
    },
    api: { ApplicationV2: MockApplication, HandlebarsApplicationMixin: (Base) => Base, DialogV2: { confirm: async () => true, wait: pressButton } },
    handlebars: { renderTemplate: async (path, data) => JSON.stringify(data) }
  }
};
const hooks = new Map();
globalThis.Hooks = {
  on(name, fn) { hooks.set(++n, { name, fn }); return n; },
  once() {},
  off(_name, id) { hooks.delete(id); },
  callAll(name, ...args) { for (const h of [...hooks.values()]) if (h.name === name) h.fn(...args); },
  call(name, ...args) { return ![...hooks.values()].some((h) => h.name === name && h.fn(...args) === false); },
  count: (name) => [...hooks.values()].filter((h) => h.name === name).length
};
globalThis.Handlebars = { escapeExpression: (s) => String(s).replace(/[&<>"'`=]/g, (c) => `&#x${c.charCodeAt(0).toString(16)};`) };
globalThis.ChatMessage = { create: async (d) => chat.push(d), getSpeaker: () => ({}) };
globalThis.Roll = class {
  constructor(f) { this.formula = f; }
  async evaluate() {
    if (!dice.length) throw new Error(`no dice queued for ${this.formula}`);
    this.total = dice.shift();
    return this;
  }
};
globalThis.Actor = class {};
globalThis.Item = class {};

export const gmUser = { id: "gm", name: "GM", isGM: true, isSelf: true };
export const player = { id: "p1", name: "Player", isGM: false };

const modules = new Map();
export function setModule(id, data) {
  modules.set(id, data);
}

globalThis.game = {
  i18n: { localize: (k) => k, format: (k, d) => `${k}${d ? JSON.stringify(d) : ""}`, has: () => false, lang: "en" },
  settings: {
    get: (_m, k) => settings[k],
    set: async (_m, k, v) => { settings[k] = v; },
    storage: { get: () => storedSettings }
  },
  users: { activeGM: gmUser, filter: () => [gmUser] },
  user: gmUser,
  time: { worldTime: 86400 * 3 },
  actors: [],
  modules: { get: (id) => modules.get(id) }
};

/** As Foundry's server does: a write by somebody who doesn't own the document fails, whoever the code thought it was. */
function permit(actor, what) {
  if (!game.user.isGM && !actor?.testUserPermission(game.user, "OWNER")) throw new Error(`User ${game.user.name} lacks permission to ${what}`);
}

class Coll extends Map {
  filter(fn) { return [...this.values()].filter(fn); }
  find(fn) { return [...this.values()].find(fn); }
  map(fn) { return [...this.values()].map(fn); }
  [Symbol.iterator]() { return this.values(); }
}

export class MockItem extends Item {
  constructor(data) {
    super();
    Object.assign(this, data);
    this.system ??= {};
    this.flags ??= {};
    this.effects = new Coll();
  }
  async delete() { permit(this.parent, "delete Item"); this.parent.items.delete(this.id); }
  async update(changes) { permit(this.parent, "update Item"); for (const [k, v] of Object.entries(changes)) setProperty(this, k, v); }
  getFlag(scope, key) { return this.flags[scope]?.[key]; }
  async setFlag(scope, key, v) { permit(this.parent, "update Item"); (this.flags[scope] ??= {})[key] = v; }
  async unsetFlag(scope, key) { delete this.flags[scope]?.[key]; }
}

export class MockActor extends Actor {
  constructor({ id, name, hp = [40, 40], humanity = [60, 60], body = 6, wealth = 5000, owner = true, flags = {} }) {
    super();
    this.id = id;
    this.uuid = `Actor.${id}`;
    this.name = name;
    this.owner = owner;
    this.system = {
      derivedStats: { hp: { value: hp[0], max: hp[1], transactions: [] }, humanity: { value: humanity[0], max: humanity[1], transactions: [] }, deathSave: { penalty: 3 } },
      stats: { body: { value: body } },
      wealth: { value: wealth, transactions: [] },
      externalData: {}
    };
    this.items = new Coll();
    this.flags = flags;
  }
  get itemTypes() {
    const out = { criticalInjury: [], cyberware: [] };
    for (const i of this.items.values()) (out[i.type] ??= []).push(i);
    return out;
  }
  add(data) {
    const i = new MockItem({ ...data, parent: this, actor: this });
    this.items.set(i.id, i);
    return i;
  }
  /** `owner`: true for everybody, a user id for that player, false for nobody. `limited`: everybody sees its name. */
  testUserPermission(user, level) {
    return !!user.isGM || this.owner === true || this.owner === user.id || (level === "LIMITED" && !!this.limited);
  }
  getFlag(scope, key) { return this.flags[scope]?.[key]; }
  async setFlag(scope, key, v) { permit(this, "update Actor"); (this.flags[scope] ??= {})[key] = v; }
  async update(changes) { permit(this, "update Actor"); for (const [k, v] of Object.entries(changes)) setProperty(this, k, v); }
  async createEmbeddedDocuments(_t, list) { permit(this, "create Item"); return list.map((d) => this.add({ id: `new${++n}`, ...d })); }
  async deleteEmbeddedDocuments(_t, ids) { permit(this, "delete Item"); for (const id of ids) this.items.delete(id); }
  async updateEmbeddedDocuments(_t, list) {
    permit(this, "update Item");
    for (const { _id, ...changes } of list) for (const [k, v] of Object.entries(changes)) setProperty(this.items.get(_id), k, v);
  }
  async installItems(items) { for (const i of items) i.system.isInstalled = true; this.installed = items.map((i) => i.id); return true; }
  async loseHumanityValue(items, mode) { this.lostFor = items.map((i) => i.id); this.lossMode = mode; }
}

const docs = new Map();
globalThis.fromUuid = async (u) => docs.get(u) ?? null;
globalThis.fromUuidSync = (u) => docs.get(u) ?? null;
export function register(...actors) {
  docs.clear();
  for (const a of actors) docs.set(a.uuid, a);
}

/* ---------------------------------------- */
/*  Assertions                              */
/* ---------------------------------------- */

let fails = 0;
export function eq(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  log(`${ok ? "ok  " : "FAIL"} ${label}: ${JSON.stringify(got)}${ok ? "" : ` (want ${JSON.stringify(want)})`}`);
}
export async function throws(label, fn, match) {
  try {
    await fn();
    fails++;
    log(`FAIL ${label}: did not throw`);
  } catch (err) {
    const ok = err.message.includes(match);
    if (!ok) fails++;
    log(`${ok ? "ok  " : "FAIL"} ${label}: ${err.message}`);
  }
}
export function done(name) {
  log(fails ? `\n${name}: ${fails} FAILED` : `\n${name}: all passed`);
  if (fails && globalThis.process) globalThis.process.exitCode = 1;
}

/** Import a module file relative to the repo root (works in Node and SpiderMonkey shells). */
const ROOT = import.meta.url.replace(/tests\/helpers\/foundry\.mjs$/, "");
export const load = (path) => import(`${ROOT}${path}`);
