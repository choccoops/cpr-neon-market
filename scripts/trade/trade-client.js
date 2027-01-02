import { MODULE_ID, LIMITS, TRADER_TYPES } from "../constants.js";
import { Compat } from "../compat.js";
import { ShopSocket } from "../socket.js";
import { TradeApp } from "../apps/trade-app.js";
import { TradeDeskApp } from "../apps/trade-desk-app.js";
import { TradeDesk } from "./trade-desk.js";
import { canStart, canTrade, nameFor, gmNames, publicName, tellApart, walletProblem } from "./trade-rules.js";

const L = (key, data) => (data ? game.i18n.format(`NEONMARKET.Trade.${key}`, data) : game.i18n.localize(`NEONMARKET.Trade.${key}`));
const esc = (s) => Handlebars.escapeExpression(String(s ?? ""));
const MOBILE = "cpr-neon-mobile";

/** Everybody's end of a trade: asking for one, answering, and keeping the windows in step with the GM's client. */
export const TradeClient = {
  /** Trades this user is part of (a GM: all of them), by id, as last heard. */
  views: new Map(),
  _prompts: new Map(),

  init() {
    const on = { tradeState: (v) => this.onState(v), tradeEnd: (e) => this.onEnd(e), tradeHook: (h) => this.onHook(h) };
    for (const [event, run] of Object.entries(on)) ShopSocket.on(event, run);
    TradeDesk.deliver = (event, payload) => on[event]?.(payload);

    // The trade lives on the GM's client: without it there's nothing left to finish.
    Hooks.on("userConnected", (user, connected) => {
      if (connected) return;
      for (const view of [...this.views.values()]) if (view.gmId === user.id) this.onEnd({ view, reason: "gmLeft", by: user.name });
    });
    this.resume();
  },

  /** After a reload: pick up the trades that are still open. */
  async resume() {
    for (const gm of game.users.filter((u) => u.isGM && u.active)) {
      try {
        for (const view of await this.ask("mine", {}, gm)) this.onState(view);
      } catch {
        // A GM who is still loading has no trades to tell about.
      }
    }
  },

  /** Send an operation to the GM who holds the trade. Rejects with the reason. */
  ask(op, payload, gm = null) {
    gm ??= payload.id ? game.users.get(this.views.get(payload.id)?.gmId) : Compat.activeGM;
    if (payload.id && !gm?.active) return Promise.reject(new Error(L("Error.Gone")));
    return ShopSocket.request(`trade.${op}`, payload, { gm, timeout: LIMITS.requestTimeoutMs });
  },

  /** The same, telling the user when it's refused. Returns null then. */
  async tell(op, payload) {
    try {
      return await this.ask(op, payload);
    } catch (err) {
      ui.notifications.warn(err.message);
      return null;
    }
  },

  /** Which sides this user trades for. */
  mine: (view) => ["a", "b"].filter((k) => view.sides[k].userId === game.user.id),

  /* ---------------------------------------- */
  /*  What the GM's client says               */
  /* ---------------------------------------- */

  /** Trades come with the names players may see. */
  _named(view) {
    if (!game.user.isGM) return view;
    const names = gmNames(view.sides);
    const sides = Object.fromEntries(["a", "b"].map((k) => [k, { ...view.sides[k], name: names[k] }]));
    const actors = ["a", "b"].map((k) => fromUuidSync(view.sides[k].actorUuid));
    return { ...view, sides, noMoney: view.noMoney && actors.every(Boolean) ? walletProblem(...actors, game.user) : view.noMoney };
  },

  onState(view) {
    view = this._named(view);
    const before = this.views.get(view.id);
    if (before && before.gmId === view.gmId && before.rev > view.rev) return;
    this.views.set(view.id, view);
    const mine = this.mine(view);
    const waiting = view.status === "requested" && mine.some((k) => !view.sides[k].accepted);
    if (waiting) this._prompt(view);
    else this._closePrompt(view.id);

    // Windows open once and then only follow: closing one doesn't end the trade, and it shouldn't pop back up.
    const opens = before?.status !== view.status && (mine.length || view.startedBy.id === game.user.id
      ? !waiting && (!before || before.status === "requested")
      : view.status === "approval" && Compat.activeGM?.isSelf);
    if (opens) TradeApp.show(view);
    else TradeApp.instances.get(view.id)?.update(view);
    TradeDeskApp.refresh();
  },

  onEnd({ view, reason, by }) {
    view = this._named(view);
    const known = this.views.delete(view.id);
    this._closePrompt(view.id);
    TradeApp.instances.get(view.id)?.finish();
    TradeDeskApp.refresh();
    const party = this.mine(view).length || view.startedBy.id === game.user.id;
    if (!known || !party || (reason === "declined" || reason === "cancelled") && by === game.user.name) return;
    const text = L(`End.${reason}`, { a: view.sides.a.name, b: view.sides.b.name, by });
    ui.notifications[reason === "completed" ? "info" : "warn"](text);
  },

  /** The module's public hooks, on the GM's client and on those of everybody in the trade. */
  onHook({ hook, payload }) {
    if (["tradeRequested", "tradeCompleted", "tradeCancelled"].includes(hook)) Hooks.callAll(`${MODULE_ID}.${hook}`, payload);
  },

  /** "Will you trade?" Closing it is a no. */
  _prompt(view) {
    if (this._prompts.has(view.id)) return;
    const asked = this.mine(view).find((k) => !view.sides[k].accepted);
    const mine = view.sides[asked];
    const other = view.sides[asked === "a" ? "b" : "a"];
    let answered = false;
    const answer = (accept) => {
      if (answered) return;
      answered = true;
      this._prompts.delete(view.id);
      this.tell("answer", { id: view.id, accept });
    };
    const dialog = new Compat.DialogV2({
      classes: ["neon-market-dialog", "nm-trade-ask"],
      window: { title: L("Ask.Title"), icon: "fa-solid fa-right-left" },
      position: { width: Math.min(420, window.innerWidth - 16) },
      content: `<p>${L("Ask.Text", { user: esc(view.startedBy.name), name: esc(mine.name), other: esc(other.name) })}</p><p class="hint">${L("Ask.Hint", { seconds: view.seconds })}</p>`,
      buttons: [
        { action: "yes", icon: "fa-solid fa-check", label: L("Ask.Accept"), default: true, callback: () => answer(true) },
        { action: "no", icon: "fa-solid fa-xmark", label: L("Ask.Decline"), callback: () => answer(false) }
      ]
    });
    dialog.addEventListener("close", () => answer(false));
    this._prompts.set(view.id, { dialog, drop: () => { answered = true; } });
    dialog.render({ force: true });
  },

  _closePrompt(id) {
    const prompt = this._prompts.get(id);
    if (!prompt) return;
    this._prompts.delete(id);
    prompt.drop();
    prompt.dialog.close();
  },

  /* ---------------------------------------- */
  /*  Asking for a trade                      */
  /* ---------------------------------------- */

  /**
   * Ask for a trade between two actors (or their tokens, or uuids). Whatever is left out is picked in a small window.
   * @returns {Promise<{id: string, status: string}|null>}
   */
  async request({ from = null, to = null } = {}) {
    if (!canStart()) {
      ui.notifications.warn(L(game.settings.get(MODULE_ID, "tradeEnabled") ? "Error.MayNot" : "Error.Off"));
      return null;
    }
    if (!Compat.activeGM) {
      ui.notifications.warn(game.i18n.localize("NEONMARKET.Error.NoGM"));
      return null;
    }
    const a = await toActor(from);
    const b = await toActor(to);
    if (!a || !b || a.uuid === b.uuid) return this.pick({ from: a, to: a?.uuid === b?.uuid ? null : b });
    const res = await this.tell("request", { fromUuid: a.uuid, toUuid: b.uuid });
    if (res?.status === "requested") ui.notifications.info(L("Waiting", { name: nameFor(game.user, b) }));
    return res;
  },

  /** Show a trade this user is part of (a GM: any), again after its window was closed. */
  open(id = null) {
    const view = id ? this.views.get(id) : [...this.views.values()].find((v) => this.mine(v).length);
    if (view) TradeApp.show(view);
    return view ? TradeApp.instances.get(view.id) ?? null : null;
  },

  /** What a button or key does: bring back the open trade, trade with whoever is meant, or ask. */
  start({ from = null, to = null } = {}) {
    if (!from && !to && this.open()) return null;
    return this.request({ from: from ?? this.actingActor(to), to });
  },

  /** Who this user trades for unless they say otherwise: the selected token, their character, or the only one they own. */
  actingActor(besides = null) {
    const fits = (x) => canTrade(x) && x.uuid !== besides?.uuid && (game.user.isGM || x.isOwner);
    const selected = (canvas?.tokens?.controlled ?? []).map((t) => t.actor).find(fits);
    if (selected) return selected;
    if (fits(game.user.character)) return game.user.character;
    const own = this.givers().filter(fits);
    return own.length === 1 ? own[0] : null;
  },

  /** Actors this user can trade for. */
  givers() {
    const seen = new Map();
    const add = (x) => { if (canTrade(x) && (game.user.isGM || x.isOwner)) seen.set(x.uuid, x); };
    for (const t of canvas?.tokens?.controlled ?? []) add(t.actor);
    add(game.user.character);
    if (game.user.isGM) for (const t of canvas?.tokens?.placeables ?? []) add(t.actor);
    for (const x of game.actors) if (!game.user.isGM || x.hasPlayerOwner) add(x);
    return [...seen.values()];
  },

  /** Who they can be asked to trade with: everybody they can see here, and the other players' characters. */
  partners() {
    const seen = new Map();
    const add = (x) => { if (canTrade(x)) seen.set(x.uuid, x); };
    for (const t of canvas?.tokens?.placeables ?? []) if (game.user.isGM || (t.visible && !t.document.hidden)) add(t.actor);
    for (const x of game.actors) if (x.type === "character" && x.hasPlayerOwner) add(x);
    return [...seen.values()];
  },

  async pick({ from = null, to = null } = {}) {
    const givers = this.givers();
    const partners = this.partners();
    if (from && !givers.some((x) => x.uuid === from.uuid)) givers.unshift(from);
    if (to && !partners.some((x) => x.uuid === to.uuid)) partners.unshift(to);
    if (!givers.length) return void ui.notifications.warn(L("Error.NoCharacter"));
    if (!partners.some((x) => givers.length > 1 || x.uuid !== givers[0].uuid)) return void ui.notifications.warn(L("Error.Nobody"));
    const giver = from ?? givers[0];
    const partner = to ?? partners.find((x) => x.uuid !== giver.uuid);
    const options = (list, chosen) => {
      const names = tellApart(list.map((x) => ({ name: nameFor(game.user, x), user: ownerName(x) })));
      return list.map((x, i) => `<option value="${esc(x.uuid)}"${x.uuid === chosen?.uuid ? " selected" : ""}>${esc(names[i])}</option>`).join("");
    };
    const picked = await Compat.DialogV2.wait({
      classes: ["neon-market-dialog", "nm-trade-ask"],
      window: { title: L("Title"), icon: "fa-solid fa-right-left" },
      position: { width: Math.min(420, window.innerWidth - 16) },
      content: `<label class="nm-trade-pick"><span>${L("Pick.From")}</span><select name="from">${options(givers, giver)}</select></label>
        <label class="nm-trade-pick"><span>${L("Pick.To")}</span><select name="to">${options(partners, partner)}</select></label>`,
      buttons: [{
        action: "yes", icon: "fa-solid fa-right-left", label: L("Pick.Ask"), default: true,
        callback: (_event, button) => ({ from: button.form.elements.from.value, to: button.form.elements.to.value })
      }],
      rejectClose: false
    });
    if (!picked || typeof picked !== "object") return null;
    if (picked.from === picked.to) return void ui.notifications.warn(L("Error.Self"));
    return this.request(picked);
  },

  /* ---------------------------------------- */
  /*  Ways in                                 */
  /* ---------------------------------------- */

  /** "/trade", "/trade Name" and the GM's "/trades". Returns false when the message was one of them. */
  onChat(text) {
    const match = /^\/(trades?)(?:\s+([^]*))?$/i.exec(String(text ?? "").trim());
    if (!match) return true;
    if (match[1].toLowerCase() === "trades" && game.user.isGM) {
      TradeDeskApp.open();
      return false;
    }
    const wanted = (match[2] ?? "").trim().replace(/^\[(.*)\]$/, "$1").toLowerCase();
    if (!wanted) {
      this.start();
      return false;
    }
    const all = game.user.isGM ? [...this.partners(), ...game.actors.filter((x) => canTrade(x))] : this.partners();
    const people = [...new Map(all.map((x) => [x.uuid, x])).values()];
    const named = (test) => people.filter((x) => [nameFor(game.user, x), publicName(x)].some((n) => test(n.toLowerCase())));
    const found = [named((n) => n === wanted), named((n) => n.startsWith(wanted)), named((n) => n.includes(wanted))].find((l) => l.length) ?? [];
    if (!found.length) ui.notifications.warn(L("Error.NoSuch", { name: match[2].trim() }));
    else if (found.length > 1) this.pick({ from: this.actingActor(), to: found[0] });
    else this.start({ to: found[0] });
    return false;
  },

  registerKeybindings() {
    game.keybindings.register(MODULE_ID, "trade", {
      name: "NEONMARKET.Trade.Key.Name",
      hint: "NEONMARKET.Trade.Key.Hint",
      editable: [],
      restricted: false,
      onDown: () => {
        if (!canStart() && !this.views.size) return false;
        this.start({ to: this.meant() });
        return true;
      }
    });
  },

  /** The character under the pointer, else the one targeted. */
  meant() {
    const acting = this.actingActor();
    const tokens = [canvas?.tokens?.hover, ...(game.user.targets ?? [])];
    return tokens.map((t) => t?.actor).find((x) => canTrade(x) && x.uuid !== acting?.uuid) ?? null;
  },

  registerHooks() {
    Hooks.on("chatMessage", (_log, message) => {
      return this.onChat(message); // false when it was ours: Foundry would call it an unknown command
    });

    Hooks.on("renderTokenHUD", (hud, html) => {
      const actor = hud.object?.actor;
      const col = html.querySelector(".col.right");
      if (!col || !canTrade(actor) || !canStart()) return;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "control-icon neon-market-hud";
      button.dataset.tooltip = L("With");
      button.setAttribute("aria-label", button.dataset.tooltip);
      button.innerHTML = '<i class="fa-solid fa-right-left"></i>';
      button.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        // Foundry opens this HUD only for a token's owner, so it's the one who gives; a target says to whom.
        const target = [...(game.user.targets ?? [])].map((t) => t.actor).find((x) => canTrade(x) && x.uuid !== actor.uuid);
        this.request({ from: actor, to: target ?? null });
      });
      col.appendChild(button);
    });

    Hooks.on("getActorContextOptions", (_app, options) => {
      const actorOf = (li) => game.actors.get(li.dataset.entryId);
      options.push({
        name: "NEONMARKET.Trade.With",
        icon: '<i class="fa-solid fa-right-left"></i>',
        condition: (li) => canStart() && canTrade(actorOf(li)),
        callback: (li) => this._with(actorOf(li))
      });
    });

    Hooks.on("getUserContextOptions", (_app, options) => {
      const characterOf = (li) => game.users.get(li.dataset.userId)?.character ?? null;
      options.push({
        name: "NEONMARKET.Trade.With",
        icon: '<i class="fa-solid fa-right-left"></i>',
        condition: (li) => li.dataset.userId !== game.user.id && canStart() && canTrade(characterOf(li)),
        callback: (li) => this._with(characterOf(li))
      });
    });

    // GMs undo a trade from its card.
    Hooks.on("renderChatMessageHTML", (message, html) => {
      const flag = message.flags?.[MODULE_ID];
      if (!game.user.isGM || !flag?.trade || flag.undo) return;
      const entry = TradeDesk.log().find((e) => e.id === flag.trade);
      const card = html.querySelector(".nm-trade-card");
      if (!card || !entry) return;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "nm-trade-undo";
      button.disabled = entry.undone;
      button.textContent = L(entry.undone ? "Desk.Undone" : "Desk.Undo");
      button.addEventListener("click", async () => {
        if (await this.undo(flag.trade)) {
          button.disabled = true;
          button.textContent = L("Desk.Undone");
        }
      });
      card.appendChild(button);
    });

    // Neon Mobile's Tools menu. Without that module the hook never comes.
    Hooks.once(`${MOBILE}.registerActions`, (api) => {
      try {
        api?.registerAction?.({
          id: `${MODULE_ID}.trade`, module: MODULE_ID, label: "NEONMARKET.Trade.With", icon: "fa-solid fa-right-left",
          needsScene: false, visible: (user) => canStart(user), run: () => this.start()
        });
        api?.registerAction?.({
          id: `${MODULE_ID}.trades`, module: MODULE_ID, label: "NEONMARKET.Trade.Desk.Title", icon: "fa-solid fa-handshake",
          needsScene: false, visible: (user) => !!user?.isGM, run: () => TradeDeskApp.open()
        });
      } catch (err) {
        console.warn(`${MODULE_ID} | could not add trading to Neon Mobile`, err);
      }
    });
  },

  /** From a menu on somebody: they're the other party, or the giver when they're the only one this user has. */
  _with(actor) {
    const from = this.actingActor(actor);
    return this.request(from || !actor.isOwner ? { from, to: actor } : { from: actor });
  },

  async undo(id) {
    const entry = TradeDesk.log().find((e) => e.id === id);
    if (!entry || !game.user.isGM) return null;
    const names = gmNames(entry.sides);
    const ok = await Compat.DialogV2.confirm({
      classes: ["neon-market-dialog"],
      window: { title: L("Desk.Undo") },
      content: `<p>${L("Desk.UndoAsk", { a: esc(names.a), b: esc(names.b) })}</p>`,
      rejectClose: false
    });
    if (!ok) return null;
    const res = await this.tell("undo", { trade: id });
    TradeDeskApp.refresh();
    return res;
  }
};

/** The player an actor belongs to, or the GM. */
function ownerName(actor) {
  const owners = game.users.filter((u) => !u.isGM && actor.testUserPermission(u, "OWNER"));
  return (owners.find((u) => u.character?.uuid === actor.uuid) ?? owners[0] ?? Compat.activeGM)?.name ?? "";
}

async function toActor(target) {
  if (!target) return null;
  const doc = typeof target === "string" ? await fromUuid(target) : target;
  const actor = doc instanceof Actor ? doc : doc?.actor ?? null;
  return actor && TRADER_TYPES.includes(actor.type) ? actor : null;
}
