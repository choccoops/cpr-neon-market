/** No handler stops a Foundry hook for everyone else by accident. */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { eq, done } from "./helpers/foundry.mjs";
import { stoppableArrows } from "./helpers/stoppable.mjs";

eq("an arrow without braces is caught", stoppableArrows('Hooks.on("canvasReady", (canvas) => this.check(canvas?.scene));'), [{ line: 1, hook: "canvasReady" }]);
eq("braces, async and other hooks are fine", stoppableArrows('Hooks.on("canvasReady", (c) => { f(c); });\nHooks.on("preCreateItem", async (i) => f(i));\nHooks.on("updateActor", (a) => f(a));'), []);

const root = path.resolve(import.meta.dirname, "../scripts");
for (const file of await readdir(root, { recursive: true })) {
  if (file.endsWith(".js")) eq(`${file}: no hook stopped by accident`, stoppableArrows(await readFile(path.join(root, file), "utf8")), []);
}

done("stoppable");
