/**
 * One place for the Foundry V13 paths this module uses, so the next Foundry
 * version that moves something only needs a change here.
 */
export const Compat = {
  get DialogV2() {
    return foundry.applications.api.DialogV2;
  },

  /** The configured implementations, so hosts that swap one out (The Forge's file picker) are honored. */
  get FilePicker() {
    return foundry.applications.apps.FilePicker.implementation;
  },

  get TextEditor() {
    return foundry.applications.ux.TextEditor.implementation;
  },

  get AudioHelper() {
    return foundry.audio.AudioHelper;
  },

  renderTemplate(path, data) {
    return foundry.applications.handlebars.renderTemplate(path, data);
  },

  loadTemplates(paths) {
    return foundry.applications.handlebars.loadTemplates(paths);
  },

  getDragEventData(event) {
    return this.TextEditor.getDragEventData(event);
  },

  async enrichHTML(content, options = {}) {
    if (!content) return "";
    return this.TextEditor.enrichHTML(content, options);
  },

  /** Grid distance between two points in scene units. */
  measureDistance(a, b) {
    return canvas.grid.measurePath([a, b]).distance;
  },

  /** First active GM, the one who processes transactions. */
  get activeGM() {
    return game.users.activeGM ?? null;
  }
};
