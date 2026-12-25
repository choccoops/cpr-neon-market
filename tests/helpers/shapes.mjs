/** Vehicle data in both shapes, so that a test can run once with each: Neon Vehicles' and the older vehicle sheet's. */
export const NEW = "cpr-neon-vehicles";
export const OLD = "mmutons-cyberpunk-red-vas";
export const SHAPES = [NEW, OLD];

/** A compendium vehicle as one that only ever had this shape. */
export function only(shape, doc) {
  const other = shape === NEW ? OLD : NEW;
  const d = structuredClone(doc);
  if (d.flags[other]) d.flags.core.sheetClass = `${shape}.VehicleSheet`;
  for (const x of [d, ...(d.items ?? [])]) if (x.flags) delete x.flags[other];
  return d;
}
const key = (shape, type) => (shape === NEW ? "fitted" : type === "cyberware" ? "installed" : "mounted");
/** The flags of a mounted upgrade (or installed cyberware). */
export const fitted = (shape, type = "itemUpgrade") => ({ [shape]: { [key(shape, type)]: true } });
/** The flags of a gun on a seat. */
export const gunAt = (shape, seat) => ({ [shape]: { [shape === NEW ? "seat" : "mountedPosition"]: seat } });
/** Take an item off the vehicle, or put it on, the way the sheet of this shape does. */
export function fit(shape, item, on = true) {
  item.flags[shape] ??= {};
  if (on) item.flags[shape][key(shape, item.type)] = true;
  else delete item.flags[shape][key(shape, item.type)];
}
/** An actor's vehicle flags from one description of its seats: [{ id, name, kind, places, crew, fires, glass: { hp, max } }]. */
export function seated(shape, seats = [], kind = "land") {
  if (shape === NEW) {
    return { [NEW]: { vehicle: { v: 1, kind, speed: "", crewLocked: false, seats: seats.map(({ glass, ...s }) => ({
      places: 1, drives: s.kind === "driver", fires: false, movesToken: s.kind === "driver", skills: [], stats: [], links: { move: "none", ref: false }, crew: [], ...s, glass: { fitted: !!glass, hp: glass?.hp ?? 0, max: glass?.max ?? 0 }
    })) } } };
  }
  return { [OLD]: { positions: seats.map((s, order) => ({
    id: s.id, name: s.name, order, maxOccupants: s.places ?? 1, occupants: s.crew ?? [], canControlWeapons: !!s.fires, skills: (s.skills ?? []).join(", "), bulletproofGlass: !!s.glass, glassHp: s.glass?.hp ?? 0, glassHpMax: s.glass?.max ?? 0
  })) } };
}
