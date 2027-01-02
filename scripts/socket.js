import { MODULE_ID, SOCKET_NAME, LIMITS } from "./constants.js";
import { Compat } from "./compat.js";

/**
 * A small request/response channel on top of game.socket.
 *
 * Players cannot write to a shop actor they do not own, so every trade is
 * sent to the active GM, who runs it (see transactions.js) and replies.
 * Handlers run through a single queue on the GM client so two players buying
 * the last item at the same moment cannot both succeed.
 *
 * Who sent a message is the user id Foundry's server adds as the listener's second argument.
 * Nothing a message says about its sender is believed.
 */
export class ShopSocket {
  static #pending = new Map();
  static #handlers = new Map();
  static #events = new Map();
  static #queue = Promise.resolve();
  /** When the player behind the running job stops waiting for it. */
  static #due = Infinity;

  static init() {
    game.socket.on(SOCKET_NAME, (msg, senderId) => this.#onMessage(msg, senderId));
    // A GM who leaves will never answer: say so now instead of after the whole wait.
    Hooks.on("userConnected", (user, connected) => {
      if (connected) return;
      for (const [id, pending] of this.#pending) {
        if (pending.gmId !== user.id) continue;
        clearTimeout(pending.timer);
        this.#pending.delete(id);
        pending.reject(new Error(game.i18n.localize("NEONMARKET.Error.GMLeft")));
      }
    });
  }

  /** Register a GM-side operation handler: async (payload, user) => result. */
  static register(op, handler) {
    this.#handlers.set(op, handler);
  }

  /** Register a handler for a GM's broadcast, run on every receiving client. */
  static on(event, handler) {
    this.#events.set(event, handler);
  }

  /** GM: tell every other client, or only the users in `to`. */
  static emit(event, payload, to = null) {
    const msg = { kind: "event", event, payload };
    if (to) game.socket.emit(SOCKET_NAME, msg, { recipients: to });
    else game.socket.emit(SOCKET_NAME, msg);
  }

  /**
   * Ask the active GM to run an operation, or the GM given as `gm` (whoever holds a trade, even if
   * another GM has become the active one since). If that's this client it runs locally.
   * @returns {Promise<any>} the handler result; rejects with the handler's error message.
   */
  static async request(op, payload, { timeout, gm = Compat.activeGM } = {}) {
    if (!gm) throw new Error(game.i18n.localize("NEONMARKET.Error.NoGM"));
    if (gm.isSelf) return this.#run(op, payload, game.user);

    const requestId = foundry.utils.randomID(16);
    const wait = timeout ?? (game.settings.get(MODULE_ID, "requireApproval") ? LIMITS.approvalTimeoutMs : LIMITS.requestTimeoutMs);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(requestId);
        reject(new Error(game.i18n.localize("NEONMARKET.Error.Timeout")));
      }, wait + LIMITS.answerGraceMs);
      this.#pending.set(requestId, { resolve, reject, timer, gmId: gm.id });
      game.socket.emit(SOCKET_NAME, {
        kind: "request",
        requestId,
        op,
        payload,
        gmId: gm.id,
        wait
      });
    });
  }

  /**
   * Called by a job before it changes anything: a player who was told "the GM didn't answer" must not
   * be charged when the queue or an approval window gets to their request later.
   */
  static requireWaiting() {
    if (Date.now() > this.#due) throw new Error(game.i18n.localize("NEONMARKET.Error.Timeout"));
  }

  static #run(op, payload, user, wait = Infinity) {
    const handler = this.#handlers.get(op);
    if (!handler) return Promise.reject(new Error(`Unknown operation: ${op}`));
    const due = Date.now() + wait;
    const job = this.#queue.then(async () => {
      this.#due = due;
      try {
        this.requireWaiting();
        return await handler(payload, user);
      } finally {
        this.#due = Infinity;
      }
    });
    this.#queue = job.catch(() => null);
    return job;
  }

  static async #onMessage(msg, senderId) {
    if (!msg || typeof msg !== "object") return;
    const user = game.users.get(senderId);
    if (!user) return;

    if (msg.kind === "request") {
      if (msg.gmId !== game.user.id) return;
      let reply;
      try {
        const result = await this.#run(msg.op, msg.payload, user, Number(msg.wait) > 0 ? Number(msg.wait) : Infinity);
        reply = { ok: true, result };
      } catch (err) {
        console.warn(`${MODULE_ID} | request "${msg.op}" from ${user.name} failed:`, err);
        reply = { ok: false, error: err?.message ?? String(err), code: err?.code ?? null };
      }
      game.socket.emit(SOCKET_NAME, { kind: "response", requestId: msg.requestId, targetId: user.id, ...reply });
      return;
    }

    if (msg.kind === "response") {
      if (msg.targetId !== game.user.id || !user.isGM) return;
      const pending = this.#pending.get(msg.requestId);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.#pending.delete(msg.requestId);
      if (msg.ok) pending.resolve(msg.result);
      else {
        const err = new Error(msg.error);
        err.code = msg.code ?? null;
        pending.reject(err);
      }
      return;
    }

    if (msg.kind === "event") {
      if (!user.isGM) return;
      const handler = this.#events.get(msg.event);
      if (handler) {
        try {
          await handler(msg.payload, user);
        } catch (err) {
          console.error(`${MODULE_ID} | event "${msg.event}" failed`, err);
        }
      }
    }
  }
}
