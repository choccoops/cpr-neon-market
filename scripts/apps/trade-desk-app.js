import { MODULE_ID, TEMPLATE_PATH } from "../constants.js";
import { formatEb } from "../shop-data.js";
import { TradeDesk } from "../trade/trade-desk.js";
import { gmNames } from "../trade/trade-rules.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const client = () => game.modules.get(MODULE_ID).api.trade.client;
const L = (key, data) => (data ? game.i18n.format(`NEONMARKET.Trade.${key}`, data) : game.i18n.localize(`NEONMARKET.Trade.${key}`));

/** GM: every trade that's open, to watch, approve or cancel, and the finished ones that can be undone. */
export class TradeDeskApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static instance = null;

  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-trade-desk`,
    classes: ["neon-market-dialog", "nm-trade-desk"],
    tag: "div",
    window: { title: "NEONMARKET.Trade.Desk.Title", icon: "fa-solid fa-handshake", resizable: true },
    position: { width: 480, height: "auto" },
    actions: {
      watch: (_event, target) => client().open(target.dataset.id),
      cancelTrade: (_event, target) => client().tell("cancel", { id: target.dataset.id }),
      approve: (_event, target) => client().tell("approve", { id: target.dataset.id, ok: target.dataset.ok === "1" }),
      undo: (_event, target) => client().undo(target.dataset.id)
    }
  };

  static PARTS = { body: { template: `${TEMPLATE_PATH}/trade-desk.hbs`, scrollable: [""] } };

  constructor(options = {}) {
    super(options);
    TradeDeskApp.instance = this;
  }

  static open() {
    if (!game.user.isGM) return null;
    const app = this.instance ?? new this();
    app.render({ force: true });
    return app;
  }

  static refresh() {
    if (this.instance?.rendered) this.instance.render();
  }

  async _prepareContext() {
    const given = (side) => [...side.lines.map((l) => (l.qty > 1 ? `${l.name} ×${l.qty}` : l.name)), ...(side.eb ? [formatEb(side.eb)] : [])].join(", ") || L("NothingYet");
    return {
      open: [...client().views.values()].map((v) => ({
        id: v.id, names: `${v.sides.a.name} ⇄ ${v.sides.b.name}`,
        status: L(`Desk.Status.${v.status}`), approval: v.status === "approval"
      })),
      done: TradeDesk.log().map((e) => ({
        id: e.id, undone: e.undone, names: Object.values(gmNames(e.sides)).join(" ⇄ "),
        when: new Date(e.at).toLocaleString(game.i18n.lang, { dateStyle: "short", timeStyle: "short" }),
        gave: given(e.sides.a), got: given(e.sides.b)
      }))
    };
  }

  _onClose(options) {
    super._onClose?.(options);
    TradeDeskApp.instance = null;
  }
}
