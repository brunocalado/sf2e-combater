/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { chatCard } from "../../chat-card.js";
import { MODULE_ID } from "../../constants.js";
import { t } from "../../i18n.js";

export async function createGuidance(action, actor) {
  if (globalThis.ChatMessage?.create) {
    // A reaction resolved by hand still spends the creature's reaction; the tracker reads this flag.
    const reaction = [action?.actionCost, action?.actionType, action?.activationActionCost].includes("reaction");
    await globalThis.ChatMessage.create({
      speaker: globalThis.ChatMessage.getSpeaker?.({ actor }) ?? {},
      content: await chatCard({
        kind: t("Guidance.CardKind", "Guidance"), icon: "fa-solid fa-circle-info",
        title: action?.name ?? t("Exec.ActionName", "Action"),
        text: action?.reason ?? t("Exec.ReviewActionLong", "Review this action before resolving it."),
      }),
      whisper: globalThis.game?.user?.id ? [globalThis.game.user.id] : undefined,
      ...(reaction ? { flags: { [MODULE_ID]: { reactionUse: true } } } : {}),
    });
    return true;
  }
  globalThis.ui?.notifications?.info?.(`${action?.name ?? t("Exec.ActionName", "Action")}: ${action?.reason ?? t("Exec.ReviewAction", "Review this action.")}`);
  return true;
}
