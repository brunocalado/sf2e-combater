/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
// A player's area doesn't target the creatures that player can't see, though by the rules it affects them.
// The card of the spell or the attack names them, for the GM only.
import { MODULE_ID, UNSEEN_FLAG } from "../../../constants.js";
import { t } from "../../../i18n.js";

function draw(message, html) {
  const uuids = game.user.isGM ? message.flags[MODULE_ID]?.[UNSEEN_FLAG] : null;
  if (!uuids?.length) return;
  const names = uuids.map((uuid) => fromUuidSync(uuid)?.name).filter(Boolean).join(", ");
  if (!names) return;
  const line = document.createElement("span");
  line.className = "effect-applied";
  line.textContent = t("Sf2e.UnseenInArea", "Also in the area, unseen by the player: {names}", { names });
  (html.querySelector(".message-buttons, .card-buttons") ?? html.querySelector(".message-content"))?.append(line);
}

export function registerUnseenInArea() {
  Hooks.on("renderChatMessageHTML", draw);
}
