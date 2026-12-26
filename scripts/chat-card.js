/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
// The shared SF2e chat card, for the messages Combater creates itself.

import { MODULE_ID, TOOLKIT_ID } from "./constants.js";

const SOURCE = "SF2e Combater";

/**
 * A message's `content` from the shared template. Every string in `data` (kind, icon, title, text...)
 * is localized and raw: the template escapes it, so escaping it here would show the entities.
 */
export function chatCard(data) {
  return foundry.applications.handlebars.renderTemplate(`modules/${TOOLKIT_ID}/templates/sf2e-design/chat-card.hbs`, { module: MODULE_ID, source: SOURCE, ...data });
}

/** The same head for a card whose body the template cannot hold. `kindHtml` is already escaped. */
export function chatCardHead(kindHtml) {
  return `<header class="sf-card-head"><span class="sf-card-source">${SOURCE}</span><span class="sf-card-kind">${kindHtml}</span></header>`;
}
