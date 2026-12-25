/**
 * Where vehicle data lives: the one file of this module that knows. Neon Vehicles keeps it, and is
 * asked through its API; an older vehicle sheet module kept it in flags of its own, which a world
 * may still have. Every other file asks here and gets the same shapes either way (Neon Vehicles'
 * docs/API.md). With neither module it reads what's on the actor, and is empty when nothing is.
 *
 * | Situation                                              | Read               | Write         |
 * | Neon Vehicles on, and the vehicle is its own            | its API            | its API       |
 * | Neon Vehicles on, the older module too, not converted   | its API            | the old flags |
 * | only the older module on                                | the old flags      | the old flags |
 * | neither                                                 | ours, else the old | the same, GM  |
 *
 * The same file is in Neon Hub, Neon At Home and Neon Market: change it in all of them. It imports
 * nothing. Flags are read as plain properties, as getFlag throws for a module that isn't active.
 */
export const VEHICLES_ID = "cpr-neon-vehicles";
export const OLD_ID = "mmutons-cyberpunk-red-vas";
const HUB_ID = "cpr-neon-hub";
const NCM_ID = "cpr-neon-combat-manager";
const SHEET = { [VEHICLES_ID]: `${VEHICLES_ID}.VehicleSheet`, [OLD_ID]: `${OLD_ID}.VehicleSheet` };

const list = (v) => (Array.isArray(v) ? v : []);
const on = (id) => globalThis.game?.modules?.get?.(id)?.active === true;
const api = () => (on(VEHICLES_ID) ? globalThis.game.modules.get(VEHICLES_ID).api ?? null : null);
const flags = (doc, id) => doc?.flags?.[id] ?? null;
const uuidOf = (p) => (typeof p === "string" ? p : p?.uuid ?? null);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const done = (data = {}) => ({ ok: true, ...data });
const refused = (reason) => ({ ok: false, reason, message: "" });
const resolve = (uuid) => {
  try {
    return globalThis.fromUuidSync?.(uuid) ?? null;
  } catch {
    return null;
  }
};

const hasOld = (actor) => Array.isArray(flags(actor, OLD_ID)?.positions) || String(actor?.flags?.core?.sheetClass ?? "").startsWith(`${OLD_ID}.`);
const hasOurs = (actor) => !!flags(actor, VEHICLES_ID)?.vehicle;

/** Whose flags count for this vehicle. A converted one keeps its old flags, which say nothing any more. */
function scopeOf(actor) {
  if (on(VEHICLES_ID)) return hasOurs(actor) || !hasOld(actor) ? VEHICLES_ID : OLD_ID;
  if (on(OLD_ID)) return OLD_ID;
  return hasOurs(actor) || !hasOld(actor) ? VEHICLES_ID : OLD_ID;
}
/** An item's flags count by its vehicle's scope; one by itself (in a compendium) by what it has. */
const itemScope = (item, vehicle) => (vehicle ? scopeOf(vehicle) : flags(item, VEHICLES_ID) || !flags(item, OLD_ID) ? VEHICLES_ID : OLD_ID);
const fittedKey = (item, scope) => (scope === VEHICLES_ID ? "fitted" : item?.type === "cyberware" ? "installed" : "mounted");
/** Does Neon Vehicles make the changes to this one? */
const managed = (actor) => api()?.isManaged?.(actor) === true;

/* ------------------------------------------ */
/*  Reading the flags                         */
/* ------------------------------------------ */

const DRIVES = /driver|pilot|cockpit|helm|rider/i;
const GUNS = /gunner|turret/i;
const CONTROL = { "pilot air vehicle": "air", "pilot sea vehicle": "sea", "drive land vehicle": "land" };
const skillsOf = (v) => (Array.isArray(v) ? v : String(v ?? "").split(",")).map((x) => String(x).trim()).filter(Boolean);

function seatKind(name, suit) {
  if (/co[-\s]?pilot/i.test(name)) return "copilot";
  if (/driver|cockpit|helm|pilot/i.test(name)) return suit ? "suit" : "driver";
  if (GUNS.test(name)) return "gunner";
  if (/cabin/i.test(name)) return "cabin";
  return /passenger|back|side/i.test(name) ? "passenger" : "custom";
}

function kindFromFlags(actor) {
  if (scopeOf(actor) === VEHICLES_ID && hasOurs(actor)) return flags(actor, VEHICLES_ID).vehicle.kind ?? "land";
  if (flags(actor, HUB_ID)?.acpa2070) return "suit";
  const hub = flags(actor, HUB_ID)?.vehicle2070?.kind;
  if (["land", "sea", "air"].includes(hub)) return hub;
  if (flags(actor, NCM_ID)?.suit === true) return "suit";
  const skills = list(flags(actor, OLD_ID)?.positions).flatMap((p) => skillsOf(p?.skills)).map((s) => s.toLowerCase());
  for (const [skill, kind] of Object.entries(CONTROL)) if (skills.includes(skill)) return kind;
  return skills.includes("athletics") ? "bike" : "land";
}

/** Work out what a seat's own fields don't say. */
const withRoom = (seats) => seats.map((s, index) => ({ ...s, index, free: Math.max(0, s.places - s.crew.length), over: s.crew.length > s.places }));

function oldSeats(actor) {
  const suit = kindFromFlags(actor) === "suit";
  const hub = !!flags(actor, HUB_ID)?.vehicle2070;
  const rank = (p) => Number(p.order) || 0;
  const positions = list(flags(actor, OLD_ID)?.positions).filter((p) => p && typeof p === "object").sort((a, b) => rank(a) - rank(b));
  const seats = positions.map((p) => {
    const name = String(p.name ?? "");
    const skills = skillsOf(p.skills);
    const max = Math.max(0, Number(p.glassHpMax) || 0);
    const hp = Number(p.glassHp ?? max) || 0;
    return {
      id: p.id, name, kind: seatKind(name, suit), places: Math.max(1, Math.trunc(Number(p.maxOccupants)) || 1),
      drives: !(hub && GUNS.test(name)) && (skills.some((s) => s.toLowerCase() in CONTROL) || DRIVES.test(name)),
      fires: p.canControlWeapons === true, movesToken: p.grantsTokenControl === true, skills,
      glass: { fitted: p.bulletproofGlass === true, hp: Math.min(max, Math.max(0, hp)), max },
      crew: list(p.occupants).filter((u) => typeof u === "string" && u)
    };
  });
  // A vehicle none of whose seats say so is driven from the first.
  if (seats.length && !seats.some((s) => s.drives)) seats[0].drives = true;
  return withRoom(seats);
}

function ourSeats(actor) {
  return withRoom(list(flags(actor, VEHICLES_ID)?.vehicle?.seats).map((s) => ({
    ...structuredClone(s), name: String(s.name ?? ""), places: Math.max(1, Math.trunc(Number(s.places)) || 1), skills: list(s.skills).slice(), crew: list(s.crew).slice(),
    glass: { fitted: s.glass?.fitted === true, hp: Number(s.glass?.hp) || 0, max: Number(s.glass?.max) || 0 }
  })));
}

/* ------------------------------------------ */
/*  Writing the flags                         */
/* ------------------------------------------ */

const stored = ({ index, free, over, guns, ...seat }) => seat;

/** A seat of ours in the older module's fields, over what it had. */
function oldPosition(seat, was, order) {
  return {
    ...(was ?? { id: seat.id, order, builtIn: false, statMods: "", matchOccupantMove: false, matchVehicleMove: false, matchOccupantRef: false }),
    name: seat.name, maxOccupants: seat.places, skills: list(seat.skills).join(", "), canControlWeapons: seat.fires === true, grantsTokenControl: seat.movesToken === true,
    bulletproofGlass: seat.glass?.fitted === true, glassHp: seat.glass?.hp ?? 0, glassHpMax: seat.glass?.max ?? 0, occupants: list(seat.crew).slice()
  };
}

/** Write the seats to the flags they were read from. */
async function writeSeats(actor, seats) {
  if (!on(VEHICLES_ID) && !on(OLD_ID) && !globalThis.game?.user?.isGM) return refused("notAllowed");
  const now = VehicleSource.seats(actor);
  if (same(now.map(stored), seats.map(stored))) return done();
  if (scopeOf(actor) === VEHICLES_ID) {
    if (!hasOurs(actor)) return refused("notVehicle");
    await actor.update({ [`flags.${VEHICLES_ID}.vehicle.seats`]: seats.map(stored) });
    return done();
  }
  const wanted = new Map(seats.map((s) => [s.id, s]));
  const before = new Map(now.map((s) => [s.id, s]));
  const raw = list(flags(actor, OLD_ID)?.positions);
  const next = raw.filter((p) => wanted.has(p?.id)).map((p) => (same(stored(before.get(p.id)), stored(wanted.get(p.id))) ? { ...p } : oldPosition(wanted.get(p.id), p)));
  let order = Math.max(-1, ...raw.map((p) => Number(p?.order) || 0));
  for (const s of seats) if (!before.has(s.id)) next.push(oldPosition(s, null, ++order));
  await actor.update({ [`flags.${OLD_ID}.positions`]: next });
  return done();
}

const without = (seats, uuid) => seats.map((s) => ({ ...s, crew: s.crew.filter((u) => u !== uuid) }));

/* ------------------------------------------ */
/*  What the module asks                      */
/* ------------------------------------------ */

export const VehicleSource = {
  /** Is a vehicle sheet module on: Neon Vehicles, or the older one? */
  active: () => on(VEHICLES_ID) || on(OLD_ID),

  isVehicle(actor) {
    if (!actor) return false;
    return api()?.isVehicle?.(actor) === true || hasOurs(actor) || hasOld(actor) || !!flags(actor, HUB_ID)?.vehicle2070 || !!flags(actor, HUB_ID)?.acpa2070;
  },

  /** Does this vehicle go by the older module's data? */
  isLegacy: (actor) => hasOld(actor) && scopeOf(actor) === OLD_ID,

  /** "land", "sea", "air", "bike", "suit", "mount", "other"; null when it's no vehicle. */
  kind: (actor) => (VehicleSource.isVehicle(actor) ? api()?.kind?.(actor) ?? kindFromFlags(actor) : null),

  /** Every seat: { id, name, kind, places, drives, fires, movesToken, skills, glass: { fitted, hp, max }, crew, index, free, over }. */
  seats(actor) {
    if (!actor) return [];
    // Plain data (a compendium's, a test's) isn't an Actor to the API: its flags are read here.
    const seats = api()?.isVehicle?.(actor) === true ? list(api().seats(actor)) : [];
    return seats.length ? seats : scopeOf(actor) === VEHICLES_ID ? ourSeats(actor) : oldSeats(actor);
  },

  /** Everyone aboard: { uuid, actor, name, seat, seatName, index, driver }. */
  crew(actor) {
    const seats = this.seats(actor);
    const wheel = driverUuid(seats);
    return seats.flatMap((s) => s.crew.map((uuid, index) => {
      const person = resolve(uuid);
      return { uuid, actor: person, name: person?.name ?? "", seat: s.id, seatName: s.name, index, driver: uuid === wheel };
    }));
  },
  /** Who's at the wheel (an Actor), or null when nobody is. */
  driver(actor) {
    const uuid = driverUuid(this.seats(actor));
    return uuid ? resolve(uuid) : null;
  },
  seatOf: (actor, person) => (uuidOf(person) ? VehicleSource.seats(actor).find((s) => s.crew.includes(uuidOf(person))) ?? null : null),
  freeSeats: (actor, person = null) => VehicleSource.seats(actor).filter((s) => s.free > 0 && !s.crew.includes(uuidOf(person))),

  /** The guns mounted on a vehicle, or on one of its seats: [{ id, item, seat }]. */
  guns(actor, seat = null) {
    if (api()?.isVehicle?.(actor) === true) return list(api().guns(actor, { seat }));
    const ids = new Set(this.seats(actor).map((s) => s.id));
    return [...(actor?.items ?? [])].filter((i) => i.type === "weapon").map((item) => ({ id: item.id ?? item._id, item, seat: this.mountedSeat(item, { vehicle: actor }) }))
      .filter((g) => ids.has(g.seat) && (!seat || g.seat === seat));
  },

  /**
   * Is an upgrade mounted on its vehicle, or a suit's cyberware installed? `fallback`: the answer when nothing says.
   * `vehicle`: whose it is, when that isn't the item's parent.
   */
  isFitted(item, { vehicle = item?.parent, fallback = false } = {}) {
    const scope = itemScope(item, vehicle);
    const value = flags(item, scope)?.[fittedKey(item, scope)];
    if (value !== undefined && value !== null) return value === true;
    // Converting marks only what was mounted: the old flag still tells "no" from "never said".
    return fallback && flags(item, OLD_ID)?.[fittedKey(item, OLD_ID)] !== false;
  },
  /** The id of the seat a weapon is mounted on, or null. */
  mountedSeat(item, { vehicle = item?.parent } = {}) {
    const scope = itemScope(item, vehicle);
    const id = flags(item, scope)?.[scope === VEHICLES_ID ? "seat" : "mountedPosition"];
    return typeof id === "string" && id ? id : null;
  },

  /** Does an update (of an actor or an item) touch vehicle data? */
  changed: (changes) => Object.keys(changes?.flags ?? {}).some((k) => [VEHICLES_ID, OLD_ID].includes(k.replace(/^-=/, ""))),
  /** Was this item fitted before the update that just came in? */
  wasFitted(item, changes) {
    const scope = itemScope(item, item?.parent);
    const now = this.isFitted(item);
    if (changes?.flags && `-=${scope}` in changes.flags) return true;
    const part = changes?.flags?.[scope];
    const key = fittedKey(item, scope);
    return part && (key in part || `-=${key}` in part) ? !now : now;
  },

  /** Does this user have the vehicle only while they sit in it? Then it isn't theirs to keep, repair or refit. */
  isOnLoan(user, actor) {
    if (!user || !actor) return false;
    return api()?.isOnLoan?.(user, actor) === true || !!flags(actor, VEHICLES_ID)?.loans?.[user.id];
  },

  /**
   * An item's data made ready for this vehicle: `seat` is where it's mounted, and only marks that count are kept.
   * (A mark of ours on a vehicle that goes by its old flags would come back when it's converted.)
   */
  itemFor(actor, data, { seat = null } = {}) {
    const scope = scopeOf(actor);
    const out = { ...data, flags: { ...(data.flags ?? {}) } };
    if (seat) out.flags[scope] = { ...(out.flags[scope] ?? {}), [scope === VEHICLES_ID ? "seat" : "mountedPosition"]: seat };
    if (scope === OLD_ID) delete out.flags[VEHICLES_ID];
    return out;
  },

  /** The sheet a vehicle should have instead, when the one it names belongs to a module that's off and the other is on. */
  sheetFor(actor) {
    const sheet = String(actor?.flags?.core?.sheetClass ?? "");
    const [mine, other] = sheet.startsWith(`${VEHICLES_ID}.`) ? [VEHICLES_ID, OLD_ID] : sheet.startsWith(`${OLD_ID}.`) ? [OLD_ID, VEHICLES_ID] : [];
    return mine && !on(mine) && on(other) ? SHEET[other] : null;
  },
  /** With only the older module on, a vehicle carrying both kinds of data goes by the old: these updates drop the other. */
  oldOnly(actor) {
    if (on(VEHICLES_ID) || !on(OLD_ID) || !hasOld(actor) || !hasOurs(actor)) return null;
    return {
      actor: { [`flags.-=${VEHICLES_ID}`]: null },
      items: [...(actor.items ?? [])].filter((i) => flags(i, VEHICLES_ID)).map((i) => ({ _id: i.id ?? i._id, [`flags.-=${VEHICLES_ID}`]: null }))
    };
  },

  /* Changing: each returns { ok: true } or { ok: false, reason, message }. */

  /** Put someone in a seat; without one, the first free place that doesn't drive. They leave where they were. */
  async move(person, actor, seat = null) {
    if (managed(actor)) return api().seat(person, actor, seat);
    const uuid = uuidOf(person);
    const seats = this.seats(actor);
    const open = seats.filter((s) => s.free > 0 && !s.crew.includes(uuid));
    const target = seat ? seats.find((s) => s.id === seat) : open.find((s) => !s.drives) ?? open[0];
    if (!uuid || !target) return refused(seat || !seats.length ? "noSeat" : "full");
    if (target.crew.includes(uuid)) return refused("sameSeat");
    if (target.free <= 0) return refused("full");
    for (const other of globalThis.game?.actors ?? []) {
      if (other.uuid === actor.uuid || !this.isVehicle(other) || !this.seatOf(other, uuid)) continue;
      const left = await this.leave(uuid, other);
      if (!left.ok) return left;
    }
    return writeSeats(actor, without(seats, uuid).map((s) => (s.id === target.id ? { ...s, crew: [...s.crew, uuid] } : s)));
  },

  async leave(person, actor) {
    if (managed(actor)) return api().leave(person, { vehicle: actor });
    if (!this.seatOf(actor, person)) return refused("notAboard");
    return writeSeats(actor, without(this.seats(actor), uuidOf(person)));
  },

  /** Set what's left of a seat's bulletproof glass. */
  async setGlass(actor, seat, hp) {
    const seats = this.seats(actor);
    const at = seats.find((s) => s.id === seat);
    if (!at) return refused("noSeat");
    const next = Math.min(at.glass.max, Math.max(0, Number(hp) || 0));
    if (next === at.glass.hp) return done();
    if (managed(actor)) return next < at.glass.hp ? api().damageGlass(actor, seat, at.glass.hp - next) : api().repairGlass(actor, seat, next - at.glass.hp);
    return writeSeats(actor, seats.map((s) => (s.id === seat ? { ...s, glass: { ...s.glass, hp: next } } : s)));
  },

  /** A new layout, in the shape `seats()` gives. Seats that stay keep their crew. */
  async setSeats(actor, seats) {
    const now = this.seats(actor);
    if (same(now.map(stored), seats.map(stored))) return done();
    if (managed(actor)) return api().setSeats(actor, seats.map(stored));
    const crew = new Map(now.map((s) => [s.id, s.crew]));
    return writeSeats(actor, seats.map((s) => ({ ...s, crew: crew.get(s.id) ?? [] })));
  }
};

/** The first person in the first occupied seat that drives; with no seat that drives, in the first occupied one. */
function driverUuid(seats) {
  const wheel = seats.some((s) => s.drives) ? seats.filter((s) => s.drives) : seats;
  return wheel.find((s) => s.crew.length)?.crew[0] ?? null;
}
