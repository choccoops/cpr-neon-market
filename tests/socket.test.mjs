/**
 * Who is believed on the module's socket. As on Foundry V13, the server hands each listener the
 * message and the id of the user who really sent it.
 */
import { eq, throws, done, load, player, gmUser, settings, MockActor, register } from "./helpers/foundry.mjs";
const { ShopSocket } = await load("scripts/socket.js");
const { Transactions } = await load("scripts/transactions.js");

const other = { id: "p2", name: "Other", isGM: false };
const users = new Map([gmUser, player, other].map((u) => [u.id, u]));
game.users = { activeGM: gmUser, get: (id) => users.get(id), filter: () => [gmUser] };
const sent = [];
let listener;
game.socket = { on: (_name, fn) => { listener = fn; }, emit: (_name, msg) => sent.push(msg) };
ShopSocket.init();
const settle = () => new Promise((r) => setTimeout(r));

{
  const seen = [];
  ShopSocket.register("who", async (_payload, user) => { seen.push(user.id); return "done"; });
  await listener({ kind: "request", requestId: "r1", op: "who", gmId: "gm", senderId: "gm" }, "p1");
  eq("a request runs as its real sender, whatever it claims", seen, ["p1"]);
  eq("and the answer goes to them", [sent[0].targetId, sent[0].ok, sent[0].result], ["p1", true, "done"]);
  await listener({ kind: "request", requestId: "r2", op: "who", gmId: "gm" }, "nobody");
  eq("no known sender, no work", [seen.length, sent.length], [1, 1]);
}
{
  sent.length = 0;
  game.user = player;
  const gm = { ...gmUser, isSelf: false };
  users.set("gm", gm);
  game.users.activeGM = gm;
  let answer = null;
  const asked = ShopSocket.request("who", {}, { timeout: 5000 }).then((r) => { answer = r; });
  const { requestId } = sent[0];
  await listener({ kind: "response", requestId, targetId: "p1", ok: true, result: "forged" }, "p2");
  await settle();
  eq("another player's answer is ignored", answer, null);
  await listener({ kind: "response", requestId, targetId: "p1", ok: true, result: "real" }, "gm");
  await asked;
  eq("the GM's counts", answer, "real");

  const shown = [];
  ShopSocket.on("present", (payload, user) => shown.push(user.id));
  await listener({ kind: "event", event: "present", payload: {}, senderId: "gm" }, "p2");
  await listener({ kind: "event", event: "present", payload: {} }, "gm");
  eq("only a GM opens shops on other screens", shown, ["gm"]);
  game.user = gmUser;
  game.users.activeGM = gmUser;
}
{
  settings.requireApproval = true;
  let content = "";
  const api = foundry.applications.api.DialogV2;
  const confirm = api.confirm;
  api.confirm = async (config) => { content = config.content; return false; };
  const pc = new MockActor({ id: "pc", name: "<b>Vex</b>", wealth: 500 });
  const entry = { id: "e", name: "Knife", price: 100, stock: 3, itemData: { name: "Knife", type: "weapon", system: {} } };
  const shop = new MockActor({ id: "shop", name: "Rosa", flags: { "cpr-neon-market": { shop: { enabled: true, identity: { name: "<i>Rosa's</i>" }, categories: [{ id: "c", name: "Stock", items: [entry] }], buyback: [] } } } });
  register(pc, shop);
  await throws("a refused trade", () => Transactions.buy({ buyerUuid: "Actor.pc", shopUuid: "Actor.shop", cart: [{ categoryId: "c", entryId: "e", qty: 1 }] }, player), "Denied");
  eq("names in the GM's approval window are text, not HTML", [/Vex/.test(content), /Rosa/.test(content), /<b>|<i>/.test(content)], [true, true, false]);
  api.confirm = confirm;
  settings.requireApproval = false;
}

done("socket");
