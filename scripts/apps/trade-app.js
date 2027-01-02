import { MODULE_ID, TEMPLATE_PATH, TRADE_TYPES, TRADE_LIMITS } from "../constants.js";
import { Compat } from "../compat.js";
import { CPR } from "../cpr-adapter.js";
import { formatEb } from "../shop-data.js";
import { canTrade, describe, refusal, refusalText } from "../trade/trade-rules.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const L = (key, data) => (data ? game.i18n.format(`NEONMARKET.Trade.${key}`, data) : game.i18n.localize(`NEONMARKET.Trade.${key}`));
const client = () => game.modules.get(MODULE_ID).api.trade.client;

/**
 * One trade: what each side gives, side by side, or one above the other where it's narrow. Everything
 * works by tapping. What's shown is always what the GM's client last said, except this user's own
 * offer while a change to it is on its way.
 */
export class TradeApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static instances = new Map();

  constructor(view, options = {}) {
    super({ ...options, id: `${MODULE_ID}-trade-${view.id}` });
    this.view = view;
    /** This user's offers that are on their way to the GM: side to { items, eb }. */
    this.drafts = {};
    this.sending = Promise.resolve();
    this.pending = 0;
    this.adding = {};
    this.search = {};
    this.finished = false;
  }

  static DEFAULT_OPTIONS = {
    classes: ["neon-market-dialog", "nm-trade"],
    tag: "div",
    window: { title: "NEONMARKET.Trade.Title", icon: "fa-solid fa-right-left", resizable: true },
    position: { width: 760, height: 620 },
    actions: {
      toggleAdd: TradeApp.#onToggleAdd,
      addItem: TradeApp.#onAdd,
      removeItem: TradeApp.#onRemove,
      step: TradeApp.#onStep,
      allOf: TradeApp.#onAll,
      ready: TradeApp.#onReady,
      cancelTrade: TradeApp.#onCancel,
      approve: TradeApp.#onApprove
    }
  };

  static PARTS = { body: { template: `${TEMPLATE_PATH}/trade.hbs`, scrollable: ["", ".nm-trade-sides", ".nm-trade-inventory[data-side='a']", ".nm-trade-inventory[data-side='b']"] } };

  static show(view) {
    let app = this.instances.get(view.id);
    if (!app) {
      const width = Math.min(760, window.innerWidth - 8);
      const height = Math.min(620, window.innerHeight - 8);
      app = new this(view, { position: { width, height } });
      this.instances.set(view.id, app);
    }
    app.view = view;
    app.render({ force: true });
    return app;
  }

  update(view) {
    this.view = view;
    this.redraw();
  }

  /**
   * Draw again, but not between a press and its release: leaving a field sends what's in it, and the
   * button that was pressed to leave it has to be there still when the finger comes up.
   */
  redraw() {
    if (this.pressing) this.stale = true;
    else if (TradeApp.instances.get(this.view.id) === this) this.render();
  }

  #watchPresses() {
    if (this.watched === this.element) return;
    this.watched = this.element;
    const release = () => setTimeout(() => {
      this.pressing = false;
      if (this.stale) {
        this.stale = false;
        this.redraw();
      }
    });
    this.element.addEventListener("pointerdown", () => {
      this.pressing = true;
      for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, release, { once: true });
    });
  }

  /** A number half typed when the other side changes something stays as typed. */
  _preSyncPartState(partId, newElement, priorElement, state) {
    super._preSyncPartState?.(partId, newElement, priorElement, state);
    const input = priorElement.ownerDocument.activeElement;
    if (input?.type === "number" && priorElement.contains(input) && input.value !== input.defaultValue) state.typed = { name: input.name, value: input.value };
  }

  _syncPartState(partId, newElement, priorElement, state) {
    super._syncPartState?.(partId, newElement, priorElement, state);
    const input = state.typed && newElement.querySelector(`input[name="${state.typed.name}"]`);
    if (input) input.value = state.typed.value;
  }

  /** The trade is over: close without a word. */
  finish() {
    this.finished = true;
    this.close();
  }

  /** Redraw the windows that show this actor: their list of things to add changed. */
  static refreshFor(actor) {
    for (const app of this.instances.values()) if (app.mySides.some((k) => app.view.sides[k].actorUuid === actor.uuid)) app.redraw();
  }

  get mySides() {
    return client().mine(this.view);
  }

  /* ---------------------------------------- */
  /*  Drawing                                 */
  /* ---------------------------------------- */

  async _prepareContext() {
    const { view } = this;
    const mine = this.mySides;
    const order = mine.length === 1 && mine[0] === "b" ? ["b", "a"] : ["a", "b"];
    const live = ["open", "approval"].includes(view.status);
    return {
      view,
      live,
      watching: !mine.length,
      status: this.#status(mine),
      sides: order.map((k) => this.#side(k, mine, live)),
      canApprove: view.status === "approval" && game.user.isGM,
      canCancel: view.status !== "running"
    };
  }

  #status(mine) {
    const { view } = this;
    const { a, b } = view.sides;
    if (view.notice) return { kind: "warn", icon: "fa-triangle-exclamation", text: view.notice };
    if (view.away.length) return { kind: "warn", icon: "fa-plug-circle-xmark", text: L("Status.Away", { name: view.away.join(", ") }) };
    if (view.status === "requested") return { icon: "fa-hourglass-half", text: L("Status.Requested", { name: [a, b].filter((s) => !s.accepted).map((s) => s.userName).join(", ") }) };
    if (view.status === "approval") return { icon: "fa-gavel", text: L("Status.Approval") };
    if (!mine.length) return { icon: "fa-eye", text: L("Status.Watching") };
    return { icon: "fa-circle-info", text: L("Status.Open") };
  }

  #side(k, mine, live) {
    const side = this.view.sides[k];
    const editable = live && mine.includes(k);
    const actor = editable ? fromUuidSync(side.actorUuid) : null;
    const draft = this.drafts[k];
    let { lines } = side;
    let { eb } = side.offer;
    if (actor && draft) {
      lines = draft.items.map((row) => [actor.items.get(row.id), row.qty]).filter(([item]) => item).map(([item, qty]) => describe(item, qty));
      eb = draft.eb;
    }
    const title = mine.length === 1 ? L(mine[0] === k ? "YouGive" : "TheyGive") : L("Gives", { name: side.name });
    return {
      key: k, name: side.name, img: side.img, title, editable, ready: side.ready && !draft,
      lines: lines.map((l) => this.#line(l)),
      empty: !lines.length && !eb,
      eb, ebLabel: formatEb(eb), noMoney: this.view.noMoney,
      wealth: actor && !this.view.noMoney ? CPR.getWealth(actor) : null,
      wealthLabel: actor ? L("Of", { max: formatEb(CPR.getWealth(actor)) }) : "",
      adding: editable && !!this.adding[k],
      search: this.search[k] ?? "",
      groups: editable && this.adding[k] && actor ? this.#inventory(actor, lines) : []
    };
  }

  /** One row, ready to print: names of what's inside, rounds and the like are put into words on this client. */
  #line(l) {
    const details = [];
    if (l.rounds) details.push(l.ammo ? L("RoundsOf", { n: l.rounds, ammo: l.ammo }) : L("Rounds", { n: l.rounds }));
    if (l.inside.length) details.push(L("Includes", { items: l.inside.join(", ") }));
    if (l.worn) details.push(L("Worn"));
    return { ...l, details, statText: l.stats.map((s) => `${s.label} ${s.value}`).join(" · "), one: l.qty <= 1, all: l.qty >= l.have };
  }

  #inventory(actor, lines) {
    const offered = new Set(lines.map((l) => l.id));
    const groups = new Map(TRADE_TYPES.map((type) => [type, []]));
    for (const item of actor.items) {
      // Skills, roles and injuries aren't things: listing them all as refused would bury the gear.
      if (!groups.has(item.type) || offered.has(item.id)) continue;
      const reason = refusal(item);
      const row = this.#line(describe(item));
      groups.get(item.type).push({ ...row, reason: refusalText(reason), words: item.name.toLowerCase() });
    }
    return [...groups].filter(([, rows]) => rows.length).map(([type, rows]) => ({
      type, label: CPR.typeLabel(type),
      rows: rows.sort((x, y) => Number(!!x.reason) - Number(!!y.reason) || x.name.localeCompare(y.name, game.i18n.lang))
    }));
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const root = this.element;
    for (const input of root.querySelectorAll("input[data-search]")) {
      const apply = () => this.#filter(input);
      input.addEventListener("input", () => {
        this.search[input.dataset.search] = input.value;
        apply();
      });
      apply();
    }
    this.#watchPresses();
    for (const input of root.querySelectorAll("input[data-qty], input[data-eb]")) {
      const commit = () => {
        if (input.value === input.defaultValue) return;
        input.defaultValue = input.value;
        if (input.dataset.eb) this.setEb(input.dataset.eb, Number(input.value));
        else this.setQty(input.dataset.side, input.dataset.qty, Number(input.value));
      };
      for (const type of ["change", "blur"]) input.addEventListener(type, commit);
    }
    // Dropping something from the sheet works too, but is never needed.
    for (const zone of root.querySelectorAll("[data-drop-side]")) {
      zone.addEventListener("dragover", (ev) => ev.preventDefault());
      zone.addEventListener("drop", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.dropped(zone.dataset.dropSide, Compat.getDragEventData(ev));
      });
    }
  }

  #filter(input) {
    const words = input.value.trim().toLowerCase();
    const list = input.closest(".nm-trade-side")?.querySelector(".nm-trade-inventory");
    for (const group of list?.querySelectorAll(".nm-trade-group") ?? []) {
      let any = false;
      for (const row of group.querySelectorAll("[data-words]")) {
        row.hidden = !!words && !row.dataset.words.includes(words);
        any ||= !row.hidden;
      }
      group.hidden = !any;
    }
  }

  _onClose(options) {
    super._onClose?.(options);
    TradeApp.instances.delete(this.view.id);
    if (!this.finished && this.mySides.length && client().views.has(this.view.id)) ui.notifications.info(L("StillOpen"));
  }

  /* ---------------------------------------- */
  /*  Changing this user's offer              */
  /* ---------------------------------------- */

  /** Change an offer here at once and send it; quick taps go one after another, each on top of the last. */
  change(side, edit) {
    if (!this.mySides.includes(side)) return this.sending;
    const draft = this.drafts[side] ?? foundry.utils.deepClone(this.view.sides[side].offer);
    edit(draft);
    this.drafts[side] = draft;
    this.pending += 1;
    const sent = foundry.utils.deepClone(draft);
    this.sending = this.sending.then(() => client().ask("offer", { id: this.view.id, side, ...sent })).catch((err) => {
      // Back to what the GM's client has: later changes were built on one that was refused.
      this.drafts = {};
      ui.notifications.warn(err.message);
    }).then(() => {
      this.pending -= 1;
      if (this.pending > 0) return;
      this.drafts = {};
      this.redraw();
    });
    this.redraw();
    return this.sending;
  }

  add(side, item) {
    const reason = refusal(item);
    if (reason) return void ui.notifications.warn(`${item.name}: ${refusalText(reason)}`);
    // One at a time for what comes in stacks, except ammo and stacks that only go whole.
    const qty = CPR.isStackable(item) && item.type !== "ammo" && !CPR.hasInstalled(item) ? 1 : CPR.isStackable(item) ? CPR.getAmount(item) : 1;
    return this.change(side, (offer) => {
      if (offer.items.length >= TRADE_LIMITS.maxRows || offer.items.some((r) => r.id === item.id)) return;
      offer.items.push({ id: item.id, qty });
    });
  }

  setQty(side, id, qty) {
    const have = CPR.getAmount(fromUuidSync(this.view.sides[side].actorUuid)?.items.get(id));
    return this.change(side, (offer) => {
      const row = offer.items.find((r) => r.id === id);
      if (row) row.qty = Math.min(have, Math.max(1, Math.trunc(qty) || 1));
    });
  }

  setEb(side, eb) {
    const actor = fromUuidSync(this.view.sides[side].actorUuid);
    return this.change(side, (offer) => { offer.eb = Math.min(CPR.getWealth(actor), Math.max(0, Math.trunc(eb) || 0)); });
  }

  async dropped(side, data) {
    const item = data?.type === "Item" ? await fromUuid(data.uuid) : null;
    if (!item) return;
    if (!canTrade(item.parent) || item.parent.uuid !== this.view.sides[side].actorUuid || !this.mySides.includes(side)) {
      return void ui.notifications.warn(L("Error.NotTheirs", { name: this.view.sides[side].name }));
    }
    this.add(side, item);
  }

  static #onToggleAdd(_event, target) {
    const { side } = target.dataset;
    this.adding[side] = !this.adding[side];
    this.render();
  }

  static #onAdd(_event, target) {
    const { side, id } = target.dataset;
    const item = fromUuidSync(this.view.sides[side].actorUuid)?.items.get(id);
    if (item) this.add(side, item);
  }

  static #onRemove(_event, target) {
    const { side, id } = target.dataset;
    this.change(side, (offer) => { offer.items = offer.items.filter((r) => r.id !== id); });
  }

  static #onStep(_event, target) {
    const { side, id, by } = target.dataset;
    const row = (this.drafts[side] ?? this.view.sides[side].offer).items.find((r) => r.id === id);
    if (row) this.setQty(side, id, row.qty + Number(by));
  }

  static #onAll(_event, target) {
    this.setQty(target.dataset.side, target.dataset.id, Infinity);
  }

  static async #onReady(_event, target) {
    const { side } = target.dataset;
    const ready = !this.view.sides[side].ready;
    // The tick is for the other offer as it was on screen; this user's own last change may still be on its way.
    const partner = () => JSON.stringify(this.view.sides[side === "a" ? "b" : "a"].lines) + this.view.sides[side === "a" ? "b" : "a"].offer.eb;
    const seen = partner();
    await this.sending;
    if (ready && partner() !== seen) return void ui.notifications.warn(L("Error.Changed"));
    await client().tell("ready", { id: this.view.id, side, ready, rev: this.view.rev });
  }

  static async #onCancel() {
    await client().tell("cancel", { id: this.view.id });
  }

  static async #onApprove(_event, target) {
    await client().tell("approve", { id: this.view.id, ok: target.dataset.ok === "1" });
  }
}
