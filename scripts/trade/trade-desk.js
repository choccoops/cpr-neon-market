import { MODULE_ID, TRADE_LIMITS } from "../constants.js";
import { Compat } from "../compat.js";
import { CPR } from "../cpr-adapter.js";
import { planSwap, writeSwap, rollback } from "../item-mover.js";
import { formatEb } from "../shop-data.js";
import { ShopSocket } from "../socket.js";
import { requireAccess } from "../venues.js";
import { canStart, canTrade, inCombat, publicName, nameFor, tellApart, refusal, refusalText, walletProblem, checkOffer, currentOffer, arrivalState, overweight } from "./trade-rules.js";

const L = (key, data) => (data ? game.i18n.format(`NEONMARKET.Trade.${key}`, data) : game.i18n.localize(`NEONMARKET.Trade.${key}`));
const fail = (key, data) => new Error(L(`Error.${key}`, data));
const setting = (key) => game.settings.get(MODULE_ID, key);
const SIDES = ["a", "b"];
const other = (key) => (key === "a" ? "b" : "a");

/**
 * Trades between two characters, held by the GM's client that took the request. Players send what they
 * want to do (the trade.* operations below, through Market's one queue) and get the whole trade back
 * after every change; nobody but this client writes to an actor.
 *
 * A trade is requested (waiting for somebody to accept), open, in approval (both ready, the GM decides)
 * or running. Ended trades are gone from here; finished ones stay in the log so the GM can undo them.
 */
export class TradeDesk {
  static trades = new Map();
  /** User id to the timer that ends their trades if they don't come back. */
  static #away = new Map();
  /** Messages don't come back to the client that sent them, so this GM's own windows are told through here. */
  static deliver = () => {};

  static init() {
    const ops = {
      request: this.request, answer: this.answer, offer: this.offer, ready: this.ready,
      cancel: this.cancel, approve: this.approve, mine: this.mine, undo: this.undo
    };
    for (const [op, run] of Object.entries(ops)) ShopSocket.register(`trade.${op}`, (payload, user) => run.call(this, payload ?? {}, user));

    Hooks.on("userConnected", (user, connected) => this.onConnection(user, connected));
    const changed = (actor) => this.onActorChanged(actor);
    for (const hook of ["createItem", "updateItem", "deleteItem"]) Hooks.on(hook, (item) => { if (item.parent instanceof Actor) changed(item.parent); });
    Hooks.on("updateActor", (actor, changes) => { if (foundry.utils.hasProperty(changes, "system.wealth")) changed(actor); });
    Hooks.on("deleteActor", changed);
    Hooks.on("deleteToken", (token) => { if (!token.actorLink && token.actor) changed(token.actor); });
  }

  /* ---------------------------------------- */
  /*  Asking                                  */
  /* ---------------------------------------- */

  static async request({ fromUuid: fromId, toUuid: toId }, user) {
    if (!setting("tradeEnabled")) throw fail("Off");
    if (!canStart(user)) throw fail("MayNot");
    const a = await fromUuid(fromId);
    const b = await fromUuid(toId);
    if (!(a instanceof Actor) || !(b instanceof Actor) || !canTrade(a) || !canTrade(b)) throw fail("BadActor");
    if (a.uuid === b.uuid) throw fail("Self");
    if (!user.isGM && !a.testUserPermission(user, "OWNER")) throw new Error(game.i18n.localize("NEONMARKET.Error.NotOwner"));
    if (!b.hasPlayerOwner) {
      try {
        requireAccess(b, user);
      } catch {
        throw fail("NotHere");
      }
    }
    this.#requireAllowed(a, b, user);
    for (const actor of [a, b]) if (this.forActor(actor.uuid)) throw fail("Busy", { name: nameFor(user, actor) });

    const sides = { a: this.#side(a, user), b: this.#side(b, user) };
    const names = tellApart(SIDES.map((k) => ({ name: sides[k].name, user: sides[k].userName })));
    SIDES.forEach((k, i) => { sides[k].name = names[i]; });
    const seconds = Math.max(1, Number(setting("tradeTimeout")) || 60);
    const trade = {
      id: foundry.utils.randomID(16), rev: 0, status: "requested", startedBy: { id: user.id, name: user.name },
      notice: "", sides, seconds, timer: null
    };
    this.trades.set(trade.id, trade);
    this.#announce("tradeRequested", trade);
    if (SIDES.every((k) => sides[k].accepted)) trade.status = "open";
    else trade.timer = setTimeout(() => this.expire(trade.id), seconds * 1000);
    this.#push(trade);
    return { id: trade.id, status: trade.status };
  }

  /**
   * Who answers for an actor: the player whose character it is, else whoever asked if it's theirs too,
   * else another player who owns it, else the GM. Only people who are online count.
   */
  static #side(actor, asker) {
    const owners = game.users.filter((u) => u.active && !u.isGM && actor.testUserPermission(u, "OWNER"));
    const user = owners.find((u) => u.character?.uuid === actor.uuid) ?? owners.find((u) => u.id === asker.id) ?? owners[0]
      ?? (asker.isGM ? asker : Compat.activeGM);
    return {
      actorUuid: actor.uuid, name: publicName(actor), img: actor.img, userId: user.id, userName: user.name, gm: !!user.isGM,
      accepted: user.id === asker.id, ready: false, offer: { items: [], eb: 0 }, lines: []
    };
  }

  /** `user`: who is told. Left out, both sides are. */
  static #requireAllowed(a, b, user = { isGM: false }) {
    if (!setting("tradeInCombat")) for (const actor of [a, b]) if (inCombat(actor)) throw fail("Combat", { name: nameFor(user, actor) });
  }

  static async answer({ id, accept }, user) {
    const trade = this.#get(id);
    if (trade.status !== "requested") throw fail("Gone");
    const mine = SIDES.filter((k) => this.#runs(trade.sides[k], user) && !trade.sides[k].accepted);
    if (!mine.length) throw fail("NotYours");
    if (!accept) return this.#end(trade, "declined", user.name);
    for (const k of mine) trade.sides[k].accepted = true;
    if (SIDES.every((k) => trade.sides[k].accepted)) {
      clearTimeout(trade.timer);
      trade.status = "open";
    }
    this.#push(trade);
    return { id, status: trade.status };
  }

  /** Nobody answered in time. */
  static expire(id) {
    const trade = this.trades.get(id);
    if (trade?.status === "requested") this.#end(trade, "timeout");
  }

  /* ---------------------------------------- */
  /*  Offering                                */
  /* ---------------------------------------- */

  /** Replace everything one side puts up. Any change takes back both ticks. */
  static async offer({ id, side, items, eb }, user) {
    const trade = this.#get(id);
    const mine = this.#own(trade, side, user);
    const [actor, partner] = this.#actors(trade, side);
    const next = checkOffer(actor, partner, { items, eb });
    if (JSON.stringify(next) !== JSON.stringify(mine.offer)) {
      mine.offer = next;
      this.#loosen(trade);
      this.refresh(trade);
      this.#push(trade);
    }
    return { rev: trade.rev };
  }

  /** Tick or untick. A tick is for the offers as that person saw them (`rev`), not for what they've become since. */
  static async ready({ id, side, ready, rev }, user) {
    const trade = this.#get(id);
    const mine = this.#own(trade, side, user);
    if (!ready) {
      mine.ready = false;
      trade.status = "open";
      this.#push(trade);
      return { status: trade.status };
    }
    if (this.refresh(trade)) this.#push(trade);
    if (Number(rev) !== trade.rev) throw fail("Changed");
    if (!SIDES.some((k) => trade.sides[k].offer.items.length || trade.sides[k].offer.eb)) throw fail("Nothing");
    mine.ready = true;
    trade.notice = "";
    if (!SIDES.every((k) => trade.sides[k].ready)) this.#push(trade);
    // A GM who trades for one of the two has already agreed to it.
    else if (setting("tradeApproval") && !SIDES.some((k) => trade.sides[k].gm)) {
      trade.status = "approval";
      this.#push(trade);
    } else await this.#execute(trade);
    return { status: trade.status };
  }

  static async approve({ id, ok }, user) {
    if (!user.isGM) throw fail("GMOnly");
    const trade = this.#get(id);
    if (trade.status !== "approval") throw fail("Changed");
    if (!ok) this.#end(trade, "denied", user.name);
    else await this.#execute(trade);
    return { status: trade.status };
  }

  static async cancel({ id }, user) {
    const trade = this.#get(id);
    if (!user.isGM && !SIDES.some((k) => this.#runs(trade.sides[k], user)) && trade.startedBy.id !== user.id) throw fail("NotYours");
    this.#end(trade, "cancelled", user.name);
    return { status: trade.status };
  }

  /** What's open for this user: for somebody who just (re)loaded. */
  static async mine(_payload, user) {
    return [...this.trades.values()].filter((t) => this.#audience(t).includes(user.id) || user.isGM).map((t) => this.view(t));
  }

  /* ---------------------------------------- */
  /*  Keeping up                              */
  /* ---------------------------------------- */

  /**
   * Bring the offers in line with what both actors have now. Anything that looks different from what was
   * agreed to (a shot fired, a stack sold) takes back both ticks. Returns whether something did.
   */
  static refresh(trade) {
    const actors = { a: fromUuidSync(trade.sides.a.actorUuid), b: fromUuidSync(trade.sides.b.actorUuid) };
    if (!actors.a || !actors.b) return false;
    let changed = false;
    for (const k of SIDES) {
      const side = trade.sides[k];
      const now = currentOffer(actors[k], actors[other(k)], side.offer);
      const was = { ...side.offer, lines: side.lines };
      if (JSON.stringify(now) === JSON.stringify(was)) continue;
      side.offer = { items: now.items, eb: now.eb };
      side.lines = now.lines;
      changed = true;
    }
    if (changed) this.#loosen(trade);
    return changed;
  }

  static #loosen(trade) {
    trade.rev += 1;
    trade.notice = "";
    for (const k of SIDES) trade.sides[k].ready = false;
    if (trade.status === "approval") trade.status = "open";
  }

  static onActorChanged(actor) {
    const trade = this.forActor(actor.uuid);
    if (!trade || trade.status === "running") return;
    if (SIDES.some((k) => !fromUuidSync(trade.sides[k].actorUuid))) this.#end(trade, "gone");
    else if (this.refresh(trade)) this.#push(trade);
  }

  /** Somebody's connection dropped: nothing can go through without them, and they get a moment to come back. */
  static onConnection(user, connected) {
    const theirs = () => [...this.trades.values()].filter((t) => SIDES.some((k) => t.sides[k].userId === user.id));
    clearTimeout(this.#away.get(user.id));
    this.#away.delete(user.id);
    if (!connected && theirs().length) {
      this.#away.set(user.id, setTimeout(() => {
        this.#away.delete(user.id);
        for (const trade of theirs()) if (trade.status !== "running") this.#end(trade, "left", user.name);
      }, TRADE_LIMITS.graceMs));
    }
    for (const trade of theirs()) {
      if (trade.status === "running") continue;
      if (!connected) for (const k of SIDES) trade.sides[k].ready = false;
      if (!connected && trade.status === "approval") trade.status = "open";
      this.#push(trade);
    }
  }

  static forActor(uuid) {
    return [...this.trades.values()].find((t) => SIDES.some((k) => t.sides[k].actorUuid === uuid)) ?? null;
  }

  /* ---------------------------------------- */
  /*  Doing it                                */
  /* ---------------------------------------- */

  /** Everything or nothing. When it can't be done the trade stays open, unticked, and both sides are told why. */
  static async #execute(trade) {
    trade.status = "running";
    let result;
    try {
      const [a, b] = this.#actors(trade, "a");
      if (!setting("tradeEnabled")) throw fail("Off");
      this.#requireAllowed(a, b);
      for (const [k, actor] of [["a", a], ["b", b]]) {
        const user = game.users.get(trade.sides[k].userId);
        if (!user?.isGM && !(user && actor.testUserPermission(user, "OWNER"))) throw new Error(game.i18n.localize("NEONMARKET.Error.NotOwner"));
      }
      if (this.refresh(trade)) throw fail("Changed");
      if (Hooks.call(`${MODULE_ID}.preTrade`, this.payload(trade)) === false) return this.#end(trade, "vetoed");
      const gives = {};
      for (const [k, from, to] of [["a", a, b], ["b", b, a]]) {
        const { items } = trade.sides[k].offer;
        const state = arrivalState(to, items.map((row) => from.items.get(row.id).toObject()));
        gives[k] = items.map((row) => ({ ...row, state, was: from.items.get(row.id).system?.equipped ?? null }));
      }
      const landed = await this.#move(a, b, gives, { a: trade.sides.a.offer.eb, b: trade.sides.b.offer.eb }, "Ledger.Traded", { a: trade.sides.a.name, b: trade.sides.b.name });
      result = { a, b, gives, landed };
    } catch (err) {
      console.warn(`${MODULE_ID} | trade ${trade.id} did not go through`, err);
      this.#loosen(trade);
      trade.status = "open";
      if (SIDES.some((k) => !fromUuidSync(trade.sides[k].actorUuid))) return void this.#end(trade, "gone");
      this.refresh(trade);
      trade.notice = err.message;
      this.#push(trade);
      return;
    }

    // The trade stands from here on: a card or log that fails doesn't take it back.
    const { a, b, gives, landed } = result;
    const notes = [];
    for (const [k, to] of [["a", b], ["b", a]]) {
      if (gives[k].some((row) => row.state === "owned")) notes.push(L("Card.LeftOwned", { name: trade.sides[other(k)].name }));
      if (gives[k].length && overweight(to)) notes.push(L("Card.Overweight", { name: trade.sides[other(k)].name }));
    }
    const entry = {
      id: trade.id, at: Date.now(), undone: false, landed, notes,
      sides: Object.fromEntries(SIDES.map((k) => {
        const { actorUuid, name, img, userId, userName, offer, lines } = trade.sides[k];
        return [k, { actorUuid, name, img, userId, userName, eb: offer.eb, lines }];
      }))
    };
    try {
      await this.#saveLog([entry, ...this.log()]);
      await this.#card(entry);
    } catch (err) {
      console.error(`${MODULE_ID} | the trade went through, but not its record`, err);
    }
    this.#end(trade, "completed");
  }

  /**
   * Swap eurobucks and items between two actors, undoing every step if one fails.
   * @returns {Promise<{a: object[], b: object[]}>} where what each side gave ended up
   */
  static async #move(a, b, gives, eb, reason, names) {
    const user = game.user.name;
    const undo = [];
    const pay = async (from, to, amount) => {
      if (!amount) return;
      CPR.requireFunds(from, amount);
      for (const [actor, delta, partner] of [[from, -amount, to], [to, amount, from]]) {
        await CPR.changeWealth(actor, delta, L(reason, { name: partner === a ? names.a : names.b }), user);
        undo.push(() => CPR.changeWealth(actor, -delta, game.i18n.localize("NEONMARKET.Ledger.Rollback"), user));
      }
    };
    try {
      await pay(a, b, eb.a);
      await pay(b, a, eb.b);
      const plan = planSwap(a, b, gives);
      await writeSwap(a, b, plan, undo);
      return plan.landed;
    } catch (err) {
      await rollback(undo);
      throw err;
    }
  }

  /* ---------------------------------------- */
  /*  Undoing                                 */
  /* ---------------------------------------- */

  static log() {
    const log = setting("tradeLog");
    return Array.isArray(log) ? log : [];
  }

  static async #saveLog(log) {
    await game.settings.set(MODULE_ID, "tradeLog", log.slice(0, TRADE_LIMITS.maxLog));
  }

  /**
   * GM: hand everything back. It's a trade the other way, of the things as they are now (rounds fired since
   * stay fired), and like one it happens completely or, if something is gone, spent or installed, not at all.
   */
  static async undo({ trade: id }, user) {
    if (!user.isGM) throw fail("GMOnly");
    const entry = this.log().find((e) => e.id === id);
    if (!entry || entry.undone) throw fail("NoUndo");
    const a = await fromUuid(entry.sides.a.actorUuid);
    const b = await fromUuid(entry.sides.b.actorUuid);
    if (!a || !b) throw fail("BadActor");
    for (const actor of [a, b]) if (this.forActor(actor.uuid)) throw fail("Busy", { name: nameFor(user, actor) });

    const back = (landed, holder) => {
      const rows = new Map();
      for (const row of landed) {
        const item = holder.items.get(row.id);
        // Two stacks that were given may have become one.
        const qty = (rows.get(row.id)?.qty ?? 0) + (row.qty ?? 1);
        if (!item || (CPR.isStackable(item) && CPR.getAmount(item) < qty)) throw fail("UndoGone", { item: row.name, name: nameFor(user, holder) });
        const reason = refusal(item);
        if (reason) throw new Error(`${item.name}: ${refusalText(reason)}`);
        rows.set(row.id, { id: row.id, qty, state: row.was === "owned" ? "owned" : "carried" });
      }
      return [...rows.values()];
    };
    const { a: gaveA, b: gaveB } = entry.sides;
    const gives = { a: back(entry.landed.b, a), b: back(entry.landed.a, b) };
    // Only the difference goes back, so that somebody who has spent some isn't asked for more than they gained.
    const net = gaveA.eb - gaveB.eb;
    await this.#move(a, b, gives, { a: Math.max(0, -net), b: Math.max(0, net) }, "Ledger.Undone", { a: gaveA.name, b: gaveB.name });
    await this.#saveLog(this.log().map((e) => (e.id === id ? { ...e, undone: true } : e)));
    await this.#card({ ...entry, notes: [], undone: true });
    return { undone: true };
  }

  /* ---------------------------------------- */
  /*  Telling people                          */
  /* ---------------------------------------- */

  /** The trade as the windows draw it. */
  static view(trade) {
    const { id, rev, status, startedBy, notice, seconds } = trade;
    const actors = SIDES.map((k) => fromUuidSync(trade.sides[k].actorUuid));
    return {
      id, rev, status, startedBy, notice, seconds, gmId: game.user.id,
      noMoney: actors.every(Boolean) ? walletProblem(...actors) : null,
      away: SIDES.map((k) => trade.sides[k]).filter((s) => this.#away.has(s.userId)).map((s) => s.userName),
      sides: Object.fromEntries(SIDES.map((k) => [k, { ...trade.sides[k] }]))
    };
  }

  /** What the module's hooks are given: plain data, safe to keep. */
  static payload(trade, extra = {}) {
    const side = (s) => ({
      actorUuid: s.actorUuid, name: s.name, userId: s.userId, eurobucks: s.offer?.eb ?? 0,
      items: s.lines.map((l) => ({ id: l.id, name: l.name, type: l.type, quantity: l.qty }))
    });
    return { id: trade.id, startedBy: trade.startedBy.id, from: side(trade.sides.a), to: side(trade.sides.b), ...extra };
  }

  /** Everybody a trade concerns: both sides and whoever set it up. */
  static #audience(trade) {
    return [...new Set([...SIDES.map((k) => trade.sides[k].userId), trade.startedBy.id])];
  }

  static #tell(trade, event, payload) {
    const to = [...new Set([...this.#audience(trade), ...game.users.filter((u) => u.isGM && u.active).map((u) => u.id)])];
    const rest = to.filter((id) => id !== game.user.id);
    if (rest.length) ShopSocket.emit(event, payload, rest);
    this.deliver(event, payload);
  }

  static #push(trade) {
    this.#tell(trade, "tradeState", this.view(trade));
  }

  static #announce(hook, trade, extra = {}) {
    this.#tell(trade, "tradeHook", { hook, payload: this.payload(trade, extra) });
  }

  static #end(trade, reason, by = "") {
    clearTimeout(trade.timer);
    this.trades.delete(trade.id);
    trade.status = reason;
    this.#tell(trade, "tradeEnd", { view: this.view(trade), reason, by });
    if (reason === "completed") this.#announce("tradeCompleted", trade);
    else this.#announce("tradeCancelled", trade, { reason });
    return { id: trade.id, status: reason };
  }

  static async #card(entry) {
    const { a, b } = entry.sides;
    const column = (side, partner) => ({
      title: L(entry.undone ? "Card.TookBack" : "Card.Gave", { name: side.name, other: partner.name }),
      items: side.lines.map((l) => ({
        name: l.name, qty: l.qty, inside: l.inside.join(", "),
        rounds: l.rounds ? L("Rounds", { n: l.rounds }) : ""
      })),
      eb: side.eb ? formatEb(side.eb) : "",
      empty: !side.lines.length && !side.eb
    });
    const content = await Compat.renderTemplate(`modules/${MODULE_ID}/templates/chat-trade.hbs`, {
      undone: !!entry.undone, names: `${a.name} ⇄ ${b.name}`, sides: [column(a, b), column(b, a)], notes: entry.notes
    });
    const data = { content, speaker: { alias: L("Title") }, flags: { [MODULE_ID]: { trade: entry.id, undo: !!entry.undone } } };
    if (setting("tradeCard") !== "public") {
      data.whisper = [...new Set([a.userId, b.userId, ...game.users.filter((u) => u.isGM).map((u) => u.id)])];
    }
    await ChatMessage.create(data);
  }

  /* ---------------------------------------- */
  /*  Checks                                  */
  /* ---------------------------------------- */

  static #get(id) {
    const trade = this.trades.get(id);
    if (!trade) throw fail("Gone");
    return trade;
  }

  /** One GM can stand in for another; a player's side is theirs alone. */
  static #runs(side, user) {
    return side.userId === user.id || (side.gm && user.isGM);
  }

  static #own(trade, key, user) {
    const side = SIDES.includes(key) ? trade.sides[key] : null;
    if (!side || !this.#runs(side, user)) throw fail("NotYours");
    if (!["open", "approval"].includes(trade.status)) throw fail("NotOpen");
    return side;
  }

  static #actors(trade, key) {
    const list = [key, other(key)].map((k) => fromUuidSync(trade.sides[k].actorUuid));
    if (list.some((x) => !x)) throw fail("BadActor");
    return list;
  }
}
