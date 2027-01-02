import { MODULE_ID, SYSTEM_ID } from "./constants.js";
import { CPR } from "./cpr-adapter.js";

const { deepClone, objectsEqual, randomID } = foundry.utils;

/**
 * How Neon Market puts items on an actor and takes them off again, shared by shops and by trades
 * between characters.
 *
 * Shops deal in saved copies, so they hand those to CPRActor, which rebuilds the upgrades. A trade moves
 * the real thing: everything that changes hands is worked out first as plain data (planSwap), then
 * written in as few steps as possible (writeSwap), each with its inverse on an undo stack.
 */

/**
 * Create items exactly as given, ids and installed upgrades included.
 * cprIsMigrating makes CPRActor hand the data straight to Foundry: its normal path would
 * duplicate every upgrade of a weapon, armor or clothing item that comes back with its upgrades.
 */
export const RESTORE_OPTIONS = { keepId: true, cprIsMigrating: true, CPRsplitStack: true };
/** Delete exactly these items: no uninstalling, and no putting a magazine's rounds back. */
const TAKE_OPTIONS = { cprIsMigrating: true, deleteInstalled: true };

/** Run an undo stack, last change first. A step that fails is logged and the rest still run. */
export async function rollback(undo) {
  for (const step of undo.reverse()) {
    try {
      await step();
    } catch (err) {
      console.error(`${MODULE_ID} | rollback step failed`, err);
    }
  }
}

const listOf = (item) => item?.system?.installedItems?.list ?? [];

/**
 * Could these two be one stack? Like CPR's automaticallyStackItems (same name and type, no upgrades
 * in either), unless a fashion module tells them apart.
 */
export function stacks(a, b) {
  return a.type === b.type && a.name === b.name && CPR.isStackable(a) && CPR.isStackable(b)
    && !CPR.hasInstalled(a) && !CPR.hasInstalled(b) && CPR.sameClothes(a, b);
}

/** Every module's flags on an item, without the ones that only say where it came from. */
function marks(item) {
  const out = {};
  for (const [scope, flags] of Object.entries(item.flags ?? {})) {
    if (scope === "core" || !flags || typeof flags !== "object") continue;
    const kept = { ...flags };
    if (scope === MODULE_ID) delete kept.source;
    if (scope === SYSTEM_ID) delete kept.cprInstallTree;
    if (Object.keys(kept).length) out[scope] = kept;
  }
  return out;
}

/**
 * Stricter than a shop: between two people nothing may be lost, so a stack that another module has
 * marked in some way (damaged, recolored, a datashard) stays apart. Ammo also has to be the same ammo.
 */
function joins(a, b) {
  return stacks(a, b) && objectsEqual(marks(a), marks(b))
    && (a.type !== "ammo" || (a.system.variety === b.system.variety && a.system.type === b.system.type));
}

/* ---------------------------------------- */
/*  Planning: plain data only               */
/* ---------------------------------------- */

const inventory = (actor) => new Map([...actor.items].map((i) => {
  const data = i.toObject();
  return [data._id, data];
}));

const held = (items, id) => [...items.values()].some((i) => listOf(i).includes(id));

/** Everything that leaves with an item: itself and what's installed in it, and which ammo each part had loaded. */
function gather(items, rootId) {
  const parts = [];
  const loads = [];
  const seen = new Set();
  const walk = (id) => {
    const item = items.get(id);
    if (!item || seen.has(id)) return;
    seen.add(id);
    const copy = deepClone(item);
    parts.push(copy);
    const keep = [];
    for (const child of listOf(item)) {
      const inner = items.get(child);
      if (!inner) continue;
      if (inner.type === "ammo") loads.push({ parent: copy, ammo: deepClone(inner) });
      else walk(child);
      keep.push(child);
    }
    if (copy.system?.installedItems?.list) copy.system.installedItems.list = keep;
  };
  walk(rootId);
  return { parts, loads };
}

/** Put a new id wherever an old one stands, flags of other modules included, and point UUIDs at the new owner. */
function rewrite(value, ids, from, to) {
  if (typeof value === "string") {
    if (ids.has(value)) return ids.get(value);
    const prefix = `${from}.Item.`;
    if (value.startsWith(prefix)) {
      const [id, ...rest] = value.slice(prefix.length).split(".");
      if (ids.has(id)) return [`${to}.Item.${ids.get(id)}`, ...rest].join(".");
    }
    return value;
  }
  if (Array.isArray(value)) return value.map((v) => rewrite(v, ids, from, to));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rewrite(v, ids, from, to)]));
  return value;
}

/** Carried or owned, never still worn or held; what's installed goes by what it's installed in, as in CPR's installItems. */
function settle(parts, state) {
  const byId = new Map(parts.map((p) => [p._id, p]));
  const [root] = parts;
  if (typeof root.system.equipped === "string") root.system.equipped = state;
  for (const part of parts) {
    if (part.type === "program" && part.system.isRezzed) part.system.isRezzed = false;
    if (typeof part.system?.equipped !== "string") continue;
    for (const id of listOf(part)) {
      const child = byId.get(id);
      if (typeof child?.system?.equipped === "string") child.system.equipped = part.system.equipped;
    }
  }
}

/** Take the offered rows out of an inventory. Ammo goes last, once the guns that go too have left. */
function takeOut(items, rows, before) {
  const order = (row) => (before.get(row.id)?.type === "ammo" ? 1 : 0);
  const packs = [];
  const emptied = new Set();
  for (const row of [...rows].sort((a, b) => order(a) - order(b))) {
    const item = items.get(row.id);
    if (!item) throw new Error(`${row.id} is not there`);
    const state = row.state === "owned" ? "owned" : "carried";
    const stack = CPR.isStackable(item);
    const have = CPR.getAmount(item);
    const qty = stack ? row.qty ?? have : 1;
    if (!Number.isInteger(qty) || qty < 1 || (stack && qty > have)) throw new Error(`bad amount of ${item.name}`);
    const loaded = item.type === "ammo" && held(items, row.id);
    if (stack && (qty < have || loaded)) {
      if (CPR.hasInstalled(item)) throw new Error(`${item.name} can't be split`);
      // Part of a stack, or all the spare rounds of ammo that's still in a gun: the gun keeps its link.
      item.system.amount = have - qty;
      const copy = { ...deepClone(item), _id: randomID(16) };
      copy.system.amount = qty;
      settle([copy], state);
      packs.push({ row, qty, parts: [copy], loads: [] });
      continue;
    }
    // Ammo is looked up as it was before the trade: the stack itself may be on its way too.
    const { parts, loads } = gather(new Map([...before, ...items]), row.id);
    settle(parts, state);
    for (const part of parts) items.delete(part._id);
    for (const { ammo } of loads) emptied.add(ammo._id);
    packs.push({ row, qty, parts, loads });
  }
  // As when CPR moves a gun between sheets: an empty stack nothing else is loaded from goes with it.
  for (const id of emptied) if (items.has(id) && !CPR.getAmount(items.get(id)) && !held(items, id)) items.delete(id);
  return packs;
}

/** Put what was taken out into another inventory. Returns where each row ended up. */
function putIn(items, packs, taken, from, to) {
  return packs.map(({ row, qty, parts, loads }) => {
    // Ids stay as they are where they can, so that flags pointing from one item to another keep working.
    const ids = new Map(parts.map((p) => [p._id, taken.has(p._id) || items.has(p._id) ? randomID(16) : p._id]));
    const made = parts.map((p) => rewrite(p, ids, from, to));
    const [root] = made;
    const stack = CPR.isStackable(root) ? [...items.values()].find((i) => joins(i, root) && (i.type === "ammo" || !held(items, i._id))) : null;
    if (stack) {
      stack.system.amount = CPR.getAmount(stack) + qty;
      return { id: stack._id, name: stack.name, qty, merged: true, was: row.was ?? null };
    }
    for (const part of made) {
      delete part.sort;
      delete part.folder;
      items.set(part._id, part);
    }
    // Rounds in a magazine: the count is on the gun, which needs an ammo item of its new owner's to draw on.
    for (const { parent, ammo } of loads) {
      let spare = [...items.values()].find((i) => i.type === "ammo" && joins(i, ammo));
      if (!spare) {
        spare = { ...deepClone(ammo), _id: randomID(16) };
        spare.system.amount = 0;
        items.set(spare._id, spare);
      }
      const gun = items.get(ids.get(parent._id));
      gun.system.installedItems.list = [...new Set(listOf(gun).map((id) => (id === ammo._id ? spare._id : id)))];
    }
    return { id: root._id, name: root.name, qty: CPR.isStackable(root) ? qty : null, merged: false, was: row.was ?? null };
  });
}

function difference(before, after) {
  const create = [];
  const update = [];
  const remove = [];
  for (const [id, item] of after) {
    const old = before.get(id);
    if (!old) create.push(item);
    else if (CPR.isStackable(item) && CPR.getAmount(item) !== CPR.getAmount(old)) update.push({ _id: id, was: CPR.getAmount(old), amount: CPR.getAmount(item) });
  }
  for (const [id, item] of before) if (!after.has(id)) remove.push(item);
  return { create, update, remove };
}

/**
 * Work out an exchange between two actors without touching either.
 * @param {Actor} a
 * @param {Actor} b
 * @param {{a: object[], b: object[]}} gives - what each gives: [{ id, qty, state }]; qty null for the whole stack,
 *   state "carried" or "owned" for how it arrives
 * @returns {{a: object, b: object, landed: {a: object[], b: object[]}}} each side's changes ({ create, update, remove }),
 *   and where what each side GAVE ended up with the other: [{ id, name, qty, merged, was }]
 */
export function planSwap(a, b, gives) {
  const before = { a: inventory(a), b: inventory(b) };
  const after = { a: deepCopy(before.a), b: deepCopy(before.b) };
  // A token's own copy of an actor can't reuse the ids of the actor it was made from either.
  const taken = (actor, own) => new Set([...own.keys(), ...(actor.isToken ? [...(actor.baseActor?.items ?? [])].map((i) => i.id) : [])]);
  const packs = { a: takeOut(after.a, gives.a ?? [], before.a), b: takeOut(after.b, gives.b ?? [], before.b) };
  const landed = {
    a: putIn(after.b, packs.a, taken(b, before.b), a.uuid, b.uuid),
    b: putIn(after.a, packs.b, taken(a, before.a), b.uuid, a.uuid)
  };
  return { a: difference(before.a, after.a), b: difference(before.b, after.b), landed };
}

const deepCopy = (items) => new Map([...items].map(([id, item]) => [id, deepClone(item)]));

/* ---------------------------------------- */
/*  Writing                                 */
/* ---------------------------------------- */

const SLOTS = ["currentArmorBody", "currentArmorHead", "currentArmorShield"];

/**
 * Write a plan. Each inverse is on `undo` before its change is made, so that one stopped halfway is undone too.
 * New items are made before the old ones go: if this client dies in between there's one too many, never one too few.
 * Another module may stop a single item without an error, so every step is checked.
 */
export async function writeSwap(a, b, plan, undo) {
  const sides = [[a, plan.a], [b, plan.b]];
  const stopped = (actor) => new Error(game.i18n.format("NEONMARKET.Trade.Error.Stopped", { name: actor.name }));

  for (const [actor, { create }] of sides) {
    if (!create.length) continue;
    const ids = create.map((d) => d._id);
    undo.push(async () => {
      const there = ids.filter((id) => actor.items.has(id));
      if (there.length) await actor.deleteEmbeddedDocuments("Item", there, { ...TAKE_OPTIONS });
    });
    await actor.createEmbeddedDocuments("Item", deepClone(create), { ...RESTORE_OPTIONS });
    if (ids.some((id) => !actor.items.has(id))) throw stopped(actor);
  }

  for (const [actor, { update }] of sides) {
    if (!update.length) continue;
    undo.push(() => actor.updateEmbeddedDocuments("Item", update.filter((u) => actor.items.has(u._id)).map((u) => ({ _id: u._id, "system.amount": u.was }))));
    await actor.updateEmbeddedDocuments("Item", update.map((u) => ({ _id: u._id, "system.amount": u.amount })));
    if (update.some((u) => CPR.getAmount(actor.items.get(u._id)) !== u.amount)) throw stopped(actor);
  }

  for (const [actor, { remove }] of sides) {
    if (!remove.length) continue;
    const ids = remove.map((d) => d._id);
    undo.push(async () => {
      const gone = remove.filter((d) => !actor.items.has(d._id));
      if (gone.length) await actor.createEmbeddedDocuments("Item", deepClone(gone), { ...RESTORE_OPTIONS });
    });
    await actor.deleteEmbeddedDocuments("Item", ids, { ...TAKE_OPTIONS });
    if (ids.some((id) => actor.items.has(id))) throw stopped(actor);

    // Armor that was the one on the token's SP bar. Only now: while the armor is still there, CPR writes the bar back onto it.
    const tracked = SLOTS.filter((slot) => ids.includes(actor.system?.externalData?.[slot]?.id));
    if (!tracked.length) continue;
    const old = Object.fromEntries(tracked.map((slot) => [`system.externalData.${slot}`, { ...deepClone(actor.system.externalData[slot]) }]));
    undo.push(() => actor.update(old));
    await actor.update(Object.fromEntries(tracked.map((slot) => [`system.externalData.${slot}`, { id: null, value: 0, max: 0 }])));
  }
}
