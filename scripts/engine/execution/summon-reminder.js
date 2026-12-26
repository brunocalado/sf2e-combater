/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { MODULE_ID, SUMMONS_ID } from "../../constants.js";
import { isExecutingStep, recordTrackedExecution } from "../../state/action-tracker.js";
import { readDraftPlan, readSharedDraftPlan, writeDraftPlan, writeSharedDraftPlan, writeSharedDraftPlanActorFlag } from "../../state/draft-plans.js";
import { summonState, summonSustainPatch } from "./sustain.js";

const LISTS = ["steps", "uncounted"];

function pendingStep(draft, effectUuid) {
  return LISTS.flatMap((list) => draft[list] ?? [])
    .find((step) => step.sustainedSpell?.summonEffect === effectUuid && step.execution?.status !== "done") ?? null;
}

function withPatch(draft, instanceId, patch) {
  return { ...draft, ...Object.fromEntries(LISTS.map((list) => [list,
    (draft[list] ?? []).map((step) => step.instanceId === instanceId ? { ...step, ...patch } : step)])) };
}

// The player's plan is in their own storage and on the actor, and either may be what this client shows.
async function countSustain(effect, before) {
  const { combat } = globalThis.game;
  const { actor } = effect;
  if (!combat?.started || combat.combatant?.actor !== actor) return;
  const context = { actor: { document: actor }, combat, combatant: combat.combatant };
  const drafts = [readDraftPlan(context), readSharedDraftPlan(context)];
  const instanceId = drafts.map((draft) => pendingStep(draft, effect.uuid)?.instanceId).find(Boolean);
  const patch = summonSustainPatch(effect, before);
  await recordTrackedExecution(context, {
    instanceId: instanceId ?? `sustain-${effect.id}-${before.sustained + 1}`,
    action: { slug: "sustain-a-spell", name: effect.name, cost: 1 },
  }, { status: "done", patch });
  if (!instanceId) return;
  const [local, shared] = drafts.map((draft) => pendingStep(draft, effect.uuid) ? withPatch(draft, instanceId, patch) : null);
  if (local) writeDraftPlan(context, local);
  if (shared) await writeSharedDraftPlanActorFlag(context, writeSharedDraftPlan(context, shared));
}

// A creature Sustained from the reminder of SF2e Summons posts nothing in chat. Its effect says how many
// times it was, so the client that pressed the button counts the action and closes the planned step.
export function registerSummonReminderHooks(refresh) {
  const sustaining = new Map();
  globalThis.Hooks.on("preUpdateItem", (item, changes) => {
    const count = changes.flags?.[SUMMONS_ID]?.sustained;
    // A step Combater runs counts itself, and undoing one lowers the number.
    if (!(count > (item.flags[SUMMONS_ID]?.sustained ?? 0)) || isExecutingStep(item.actor)) return;
    sustaining.set(item.uuid, summonState(item));
  });
  globalThis.Hooks.on("updateItem", (item, _changes, _options, userId) => {
    const before = userId === globalThis.game.user.id ? sustaining.get(item.uuid) : null;
    if (!before) return;
    sustaining.delete(item.uuid);
    countSustain(item, before)
      .then(() => refresh("chat-actions"))
      .catch((error) => console.warn(`${MODULE_ID} | Counting a Sustain failed`, error));
  });
}
