/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { contextActorDocument } from "../actor-context.js";
import { revertCondition } from "../execution/conditions.js";
import { revertPreparedAid } from "../execution/prepare-to-aid.js";
import { resetDraftExecution } from "../execution/state.js";
import { revertChat, revertEffect, revertRegion } from "../revert/documents.js";
import { revertAmmo, revertCarryType, revertConsumable, revertFrequency, revertReload, revertResource } from "../revert/item-resources.js";
import { revertMovement } from "../revert/movement.js";
import { revertAttunement } from "../execution/attune.js";
import { revertSlot } from "../revert/spell-slot.js";
import { revertSummonSustain } from "../execution/sustain.js";
import { t } from "../../i18n.js";
import { revertNpcReloadState } from "../npc-reload-state.js";
import { undoEnvironmentalProtectionToggle } from "../../systems/sf2e/automation/environmental-protection.js";
import { refundTrackedExecution } from "../../state/action-tracker.js";

async function applyRevertOp(op, scope) {
  switch (op?.kind) {
    case "movement":
      return revertMovement(op, scope);
    case "condition":
      return revertCondition(op, scope);
    case "region":
      return revertRegion(op);
    case "effect":
      return revertEffect(op);
    case "carry-type":
      return revertCarryType(op, scope);
    case "consumable":
      return revertConsumable(op, scope);
    case "reload":
      return revertReload(op, scope);
    case "ammo":
      return revertAmmo(op, scope);
    case "npc-reload-state":
      return revertNpcReloadState(op, scope);
    case "frequency":
      return revertFrequency(op, scope);
    case "chat":
      return revertChat(op);
    case "prepared-aid":
      return revertPreparedAid(op);
    case "slot":
      return revertSlot(op, scope);
    case "attunement":
      return revertAttunement(op);
    case "resource":
      return revertResource(op, scope);
    case "summon-sustain":
      return revertSummonSustain(op, scope);
    case "env-protection":
      return undoEnvironmentalProtectionToggle(scope.actor, op, scope.warnings);
    default:
      return undefined;
  }
}

// Undo a single executed step. A move goes first: if the token cannot be put back, the step still
// happened, so nothing else is undone, its action stays spent and the result is "failed" with no
// patch. Every other sub-operation is isolated so one failure cannot block the rest, and the step's
// execution status is reset to "pending" so it can be re-executed. Stored destination/target/area
// choices are left intact on the step.
export async function revertDraftStep({ context, step } = {}) {
  const revert = step?.execution?.revert;
  const warnings = [...(revert?.manualWarnings ?? [])];
  // warnings collected here are also persisted onto the reset step (not just shown as a toast),
  // so a step whose real-world effect wasn't actually undone stays distinguishable from a clean
  // revert even after the notification disappears -- it can still be re-executed either way.
  const resetPatch = () => ({ execution: { status: "pending", revertWarnings: warnings } });
  if (step?.execution?.status !== "done") return { status: "reverted", patch: resetPatch(), warnings };

  const ops = Array.isArray(revert?.ops) ? revert.ops : [];
  const actor = ops.length ? contextActorDocument(context, { allowActorFallback: true }) : null;
  const undo = async (op, opWarnings) => {
    try {
      return await applyRevertOp(op, { context, actor, warnings: opWarnings });
    } catch (error) {
      opWarnings.push(t("Revert.CouldNotRevert", "Could not revert {kind}: {error}", { kind: op?.kind ?? "action", error: error?.message ?? error }));
      return null;
    }
  };

  const movement = ops.find((op) => op?.kind === "movement");
  if (movement) {
    const movementWarnings = [];
    const result = await undo(movement, movementWarnings);
    if (!result?.reverted) return { status: "failed", warnings: movementWarnings };
  }
  for (const op of ops) {
    if (op !== movement) await undo(op, warnings);
  }
  await refundTrackedExecution(context, step);
  return { status: "reverted", patch: resetPatch(), warnings };
}

// Revert every completed step across the plan and uncounted lists in reverse execution
// order, then return the status-reset draft. Ordering is by execution.completedAt (newest
// first); ties fall back to reverse list position so plan-only drafts behave exactly as before.
// A step whose move cannot be undone ends the walk: it and everything run before it stay done.
// `contextForStep` lets callers resolve a per-step context (multi-combatant drafts).
export async function revertDraftExecution({ context, draft, contextForStep } = {}) {
  const steps = Array.isArray(draft?.steps) ? draft.steps : [];
  const uncounted = Array.isArray(draft?.uncounted) ? draft.uncounted : [];
  const warnings = [];
  const executed = [...steps, ...uncounted]
    .map((step, index) => ({ step, index, at: Number(step?.execution?.completedAt) || 0 }))
    .filter((entry) => entry.step?.execution?.status === "done")
    .sort((left, right) => (right.at - left.at) || (right.index - left.index));
  const stillDone = new Set(executed.map(({ step }) => step));
  for (const { step } of executed) {
    const stepContext = contextForStep?.(step) ?? context;
    const result = await revertDraftStep({ context: stepContext, step });
    warnings.push(...(result.warnings ?? []));
    if (result.status !== "reverted") break;
    stillDone.delete(step);
  }
  return { draft: resetDraftExecution(draft, stillDone), warnings };
}
