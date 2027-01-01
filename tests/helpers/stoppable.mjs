/**
 * Foundry stops at the first handler of these hooks that returns false (Hooks.call), so later
 * handlers never run. An arrow without braces returns its value, and a comparison or a helper's
 * "no" then stops everyone else. Async ones are safe: a promise is never false.
 * Names are from Foundry 13.351's Hooks.call sites. Mean it? Put "// stops the hook" on that line.
 */
const STOPPABLE = new RegExp(`^(?:${[
  "pre(?:Create|Update|Delete)[A-Z]\\w*", "paste[A-Z]\\w*", "preImportAdventure", "preMoveToken", "hotReload", "hotbarDrop",
  "dropRollTableSheetData", "dropActorSheetData", "dropCanvasData", "chatInput", "chatMessage", "chatBubble", "chatBubbleHTML",
  "applyActiveEffect", "modifyTokenAttribute", "dealCards", "passCards", "returnCards", "canvasReady",
  "configureCanvasEnvironment", "activateNote"
].join("|")})$`);

/** [{ line, hook }] for every arrow without braces listening to a stoppable hook. */
export function stoppableArrows(source) {
  const found = [];
  for (const m of source.matchAll(/Hooks\.(?:on|once)\(\s*["'`](\w+)["'`]\s*,\s*(async\b\s*)?(?:\([^()]*(?:\([^()]*\)[^()]*)*\)|\w+)\s*=>\s*(?!\{|\s)/g)) {
    if (m[2] || !STOPPABLE.test(m[1])) continue;
    const line = source.slice(0, m.index).split("\n").length;
    if (!source.split("\n")[line - 1].includes("// stops the hook")) found.push({ line, hook: m[1] });
  }
  return found;
}
