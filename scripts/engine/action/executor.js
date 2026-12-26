/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { MODULE_ID } from "../../constants.js";
import { actionSlug, requiresDestinationForAction, requiresTargetForAction } from "./requirements.js";
import { contextActorDocument } from "../actor-context.js";
import { readMovementAvailability } from "../../readers/generic-action-reader.js";
import { readConditions } from "../../readers/actor-profile.js";
import { noteUnseenInArea, prepareAreaExecution } from "../execution/area.js";
import {
  destinationFromStep,
  executeMovement,
  isTeleportAction,
} from "../execution/movement.js";
import {
  executeDrawWeapon,
  executeDropWeapon,
  executeReloadWeapon,
  executeSheatheWeapon,
  executeSwapItems,
} from "../execution/equipment.js";
import { executeDropProne, executeRetch, executeStand } from "../execution/conditions.js";
import { executeNativeAction } from "../execution/native-item.js";
import { executePrepareToAid } from "../execution/prepare-to-aid.js";
import { executeAssistedRecovery } from "../execution/assisted-recovery.js";
import { executeSystemAction } from "../execution/system-action.js";
import { executeStrike, strikeVariantIndex } from "../execution/strike.js";
import { executeAreaFire } from "../execution/area-fire.js";
import { applyTargetMarkSelfEffect } from "../execution/mark-effect.js";
import { executeGetEm } from "../execution/get-em.js";
import { toggleEnvironmentalProtection } from "../../systems/sf2e/automation/environmental-protection.js";
import { iomedaesShield } from "../../systems/sf2e/automation/iomedaes-shield.js";
import { transferVitality } from "../../systems/sf2e/automation/vitality-network.js";
import { executeAttune } from "../execution/attune.js";
import { executeSustainSpell } from "../execution/sustain.js";
import { executeTeleport } from "../execution/teleport.js";
import {
  canvasTokenById,
  resolveTarget,
  targetTokenId,
} from "../execution/targets.js";
import { canAttackTarget, contextEnemies } from "../target-pool.js";
import { inActionReach } from "../scoring/tactic-helpers.js";
import { targetFullyImmuneToDamage, targetImmuneToActionTraits } from "../scoring/facts.js";
import { attachRevertOp, executionPatch, revertEnvelope } from "../execution/results.js";
import { adoptStepChat, chatMessageFromResult } from "../execution/chat-revert.js";
import { executionAction, executionReadinessForStep } from "../execution/state.js";
import { t } from "../../i18n.js";
import { beginTrackedExecution, recordTrackedExecution } from "../../state/action-tracker.js";
import { serializeExecution, serializeStep, STEP_EXECUTED_HOOK } from "../../api/shape.js";
import { collectChatMessages, hitOutcome, readRolls } from "../../api/chat.js";

export { canvasTokenById, currentTargetSelection, plannedTargetSelection, setTokenTargets, targetTokenId, tokenId } from "../execution/targets.js";
export { executionReadinessForStep, nextPendingExecutionStep, resetDraftExecution } from "../execution/state.js";

export function actorDocument(context) {
  return contextActorDocument(context, { allowActorFallback: true });
}

// The nearest living, attackable enemy this action reaches from where the step runs.
function actionTraitList(action) {
  const item = action?.effectiveItem ?? action?.item;
  const traits = action?.traits ?? item?.system?.traits?.value ?? [];
  return Array.isArray(traits) ? traits : [];
}

function livingTargetInReach(context, action, downed) {
  const profile = context?.profile ?? context?.actor?.profile ?? {};
  const downedId = downed?.id ?? null;
  const enemy = contextEnemies(context)
    .filter((entry) => canAttackTarget(entry) && !(Number(entry?.hpPercent) <= 0))
    .filter((entry) => (entry?.token?.id ?? entry?.id) !== downedId && entry?.id !== downedId)
    .filter((entry) => inActionReach(profile, action, entry))
    // Never hand the spell to a foe it can't affect (fire on a fire elemental, mental on a mindless).
    .filter((entry) => !targetFullyImmuneToDamage(context, action, entry)
      && !targetImmuneToActionTraits(context, entry, actionTraitList(action)))
    .toSorted((left, right) => (Number(left?.distance) || Infinity) - (Number(right?.distance) || Infinity))[0];
  const token = enemy ? canvasTokenById(enemy.token?.id ?? enemy.id) : null;
  if (!token) return null;
  const name = token.name ?? token.document?.name ?? enemy.name ?? "";
  return { token, id: targetTokenId(token), label: t("Label.Target", "Target: {name}", { name }) };
}

// Public hook (see API.md): every step that ran, from the panel or the scripting API.
function announceStepExecuted(context, step, result) {
  if (result?.status !== "done" && result?.status !== "failed") return;
  try {
    globalThis.Hooks?.callAll?.(
      STEP_EXECUTED_HOOK,
      context?.combatant?.id ?? null,
      serializeStep({ ...step, ...(result.patch ?? {}) }),
      serializeExecution(step, result),
    );
  } catch (error) {
    globalThis.console?.warn?.(`${MODULE_ID} | stepExecuted hook listener failed`, error);
  }
}

// Scripting API opt-in (rollDamage): a Strike that hit rolls its damage too, critical damage on a
// critical hit. The damage card is undone with the step. Nothing is applied to the target.
async function rollStrikeDamage(options, result, chat) {
  const action = options.action ?? options.step?.action ?? null;
  if (result?.status !== "done" || !(action?.executable === "strike" || action?.source === "strike")) return result;
  const outcome = hitOutcome(readRolls(chat.ids));
  const roller = outcome === "criticalSuccess" ? action.critical : action.damage;
  if (!outcome || typeof roller !== "function") return result;
  const before = chat.ids.length;
  try {
    await roller.call(action.strike ?? action, { event: options.event ?? null });
  } catch (error) {
    globalThis.console?.warn?.(`${MODULE_ID} | Strike damage roll failed`, error);
    return result;
  }
  let withDamage = result;
  for (const messageId of chat.ids.slice(before)) withDamage = attachRevertOp(withDamage, { kind: "chat", messageId });
  return withDamage;
}

export async function executeDraftStep(options = {}) {
  if (options.step?.quickenedNextTurn) return { ...executionReadinessForStep(options.step), patch: {} };
  const end = beginTrackedExecution(options.context, options.step ?? {});
  // The chat cards the step posts while it runs (attack, save, spell cards), for the scripting API.
  const chat = collectChatMessages();
  try {
    let result = await executeDraftStepImpl(options);
    result = adoptStepChat(result, [...chat.ids], readRolls(chat.ids));
    if (options.rollDamage === true) result = await rollStrikeDamage(options, result, chat);
    const chatMessageIds = chat.stop();
    if (result && typeof result === "object" && chatMessageIds.length) {
      result.chatMessageIds = [...chatMessageIds];
      result.rolls = readRolls(chatMessageIds);
    }
    await recordTrackedExecution(options.context, { ...options.step, action: options.action ?? options.step?.action }, result);
    announceStepExecuted(options.context, options.step, result);
    return result;
  } finally {
    chat.stop();
    end();
  }
}

// What SF2e Anachronism Automation did in our place is not known here, so it can't be undone here.
function delegatedRevert(action) {
  return revertEnvelope([], [t("Revert.DelegatedManual", "{action} was applied by SF2e Anachronism Automation. Undo it by hand.", { action: action?.name ?? t("Exec.ThisActionCap", "This action") })]);
}

// Hit points applied from a healing card are only named: nothing records them, and the target may not
// be this player's to write.
function transferVitalityRevert(actor, target, { healed, messageId, slug, valueBefore, valueAfter }) {
  const name = target?.token?.name ?? target?.token?.actor?.name ?? actor?.name ?? "";
  return revertEnvelope([
    messageId ? { kind: "chat", messageId } : null,
    { kind: "resource", actorUuid: actor.uuid, slug, valueBefore, expectedAfter: { value: valueAfter } },
  ], [t("Revert.HealingManual", "If the {n} HP of Transfer Vitality were applied to {target}, take them back by hand.", { n: healed, target: name })]);
}

// The system's recovery check only rolls: whoever applied its result has to take it back.
function recoveryCheckRevert(action) {
  const untrackedChatWarning = t("Exec.ManualUndo", "Undo {action} manually; its chat output could not be tracked.", { action: action?.name ?? t("Exec.ThisAction", "this action") });
  return {
    ...revertEnvelope([], [t("Revert.RecoveryManual", "If you changed dying, wounded or doomed after the recovery check, set them back by hand."), untrackedChatWarning]),
    untrackedChatWarning,
  };
}

async function executeDraftStepImpl({ context, step, action = step?.action ?? step, event = null, choices = {} } = {}) {
  if (!step || !action) return { status: "failed", patch: executionPatch({}, "failed", { error: t("Exec.NoActionSelected", "No action selected.") }), error: t("Exec.NoActionSelected", "No action selected.") };

  const resolvedAction = executionAction(step, action);
  const actor = actorDocument(context);
  const slug = actionSlug(resolvedAction);
  // Draft projection assumes Escape succeeds; execution must use the actor's live conditions.
  const movementContext = actor?.itemTypes?.condition
    ? { ...context, profile: { ...(context?.profile ?? context?.actor?.profile ?? {}), conditions: readConditions(actor) } }
    : context;
  const movementAvailability = readMovementAvailability(movementContext, resolvedAction);
  if (!movementAvailability.available) {
    const error = movementAvailability.reason;
    return { status: "failed", patch: executionPatch({}, "failed", { error }), error };
  }
  let patch = {};
  const destination = destinationFromStep(step, choices);
  if (destination) patch.destination = destination;

  let target = requiresTargetForAction(resolvedAction) ? resolveTarget(step, resolvedAction, choices) : null;
  if (requiresTargetForAction(resolvedAction)) {
    if (!target) return { status: "needs-choice", choices: ["target"], patch };
    // The planned target died earlier this turn (an NPC at 0 HP): never attack the body. Take the
    // nearest living enemy the action still reaches; with none, ask, saying why. A target the user
    // or picked by hand (their Foundry target) is used as given.
    const targetActorDocument = target.token?.actor ?? target.token?.document?.actor ?? null;
    const targetHp = Number(targetActorDocument?.system?.attributes?.hp?.value);
    if (!Object.prototype.hasOwnProperty.call(choices, "targetTokenIds") && step.targetSelection !== "manual"
      && targetActorDocument?.type === "npc" && Number.isFinite(targetHp) && targetHp <= 0) {
      const replacement = livingTargetInReach(context, resolvedAction, target);
      if (!replacement) {
        const name = target.token?.name ?? targetActorDocument?.name ?? "";
        return {
          status: "needs-choice", choices: ["target"], patch,
          reason: t("Exec.TargetDown", "{name} is down. Target another creature in Foundry, then run this step.", { name }),
        };
      }
      target = replacement;
      // The Strike (and native actions) resolve the target again from the run's choices.
      choices = { ...choices, targetTokenIds: target.ids ?? [target.id], targetLabel: target.label };
    }
    patch.targetTokenIds = target.ids ?? [target.id];
    patch.targetLabel = target.label;
  }

  let regionOp = null;
  const areaExecution = await prepareAreaExecution({ context, action: resolvedAction, step, choices, target, patch });
  if (areaExecution.status === "needs-choice") return areaExecution;
  patch = areaExecution.patch;
  regionOp = areaExecution.regionOp;

  let result;
  if (isTeleportAction(resolvedAction)) {
    result = await executeTeleport({ actor, context, step, action: resolvedAction, event, choices, patch });
  } else if (requiresDestinationForAction(resolvedAction)) {
    result = await executeMovement({ context, step, action: resolvedAction, choices });
  } else if (resolvedAction?.executable === "prepare-to-aid") {
    result = await executePrepareToAid({ context, actor, target, patch });
  } else if (resolvedAction?.executable === "assisted-recovery") {
    result = await executeAssistedRecovery({ context, actor, target, choices, patch });
  } else if (resolvedAction?.executable === "recovery-check") {
    // The system's own recovery check: it rolls the flat check and leaves the dying value to the table.
    const roll = typeof actor?.rollRecovery === "function" ? await actor.rollRecovery(event) : null;
    result = roll === null && typeof actor?.rollRecovery !== "function"
      ? { status: "failed", patch: executionPatch({}, "failed", { error: t("Exec.NoRecoveryApi", "Recovery check API is not available.") }), error: t("Exec.NoRecoveryApi", "Recovery check API is not available.") }
      : { status: "done", patch: executionPatch({}, "done", { result: t("Exec.RecoveryRolled", "Recovery check rolled."), revert: roll ? recoveryCheckRevert(resolvedAction) : null }) };
  } else if (slug === "stand") {
    result = await executeStand(actor);
  } else if (slug === "drop-prone") {
    result = await executeDropProne(actor);
  } else if (slug === "sustain-a-spell") {
    result = await executeSustainSpell({ actor, step, action: resolvedAction });
  } else if (slug === "retch") {
    result = await executeRetch({ actor, context, action: resolvedAction, event, choices });
  } else if (resolvedAction?.executable === "draw-weapon") {
    result = await executeDrawWeapon({ actor, action: resolvedAction });
  } else if (resolvedAction?.executable === "drop-weapon") {
    result = await executeDropWeapon({ actor, action: resolvedAction });
  } else if (resolvedAction?.executable === "sheathe-weapon") {
    result = await executeSheatheWeapon({ actor, action: resolvedAction });
  } else if (resolvedAction?.executable === "swap-items") {
    result = await executeSwapItems({ actor, choices });
  } else if (resolvedAction?.executable === "reload-weapon") {
    result = await executeReloadWeapon({ actor, action: resolvedAction });
  } else if (resolvedAction?.executable === "attune") {
    result = await executeAttune({ actor, action: resolvedAction, patch });
  } else if (resolvedAction?.executable === "get-em") {
    result = await executeGetEm({ actor, context, step, action: resolvedAction, target, event, choices, patch });
  } else if (resolvedAction?.executable === "transfer-vitality") {
    const transferred = await transferVitality({ actor, target: target?.token ?? null });
    if (transferred?.busy || transferred?.cancelled) return { status: "cancelled", patch: {} };
    result = transferred
      ? { status: "done", patch: executionPatch(patch, "done", { result: t("Exec.Transferred", "Transferred {n} HP.", { n: transferred.healed }), revert: transferVitalityRevert(actor, target, transferred) }) }
      : { status: "failed", patch: executionPatch(patch, "failed", { error: t("Exec.TransferCancelled", "No vitality was transferred.") }), error: t("Exec.TransferCancelled", "No vitality was transferred.") };
  } else if (resolvedAction?.executable === "iomedaes-shield") {
    // The step's own targets only: the user's Foundry targets are often the enemy just struck.
    const shieldTargets = target?.tokens ?? (target?.token ? [target.token] : []);
    const outcome = await iomedaesShield({ actor, targets: shieldTargets });
    const error = !outcome ? t("Exec.ShieldFailed", "Iomedae's Shield was not applied.")
      : !outcome.delegated && !outcome.shielded.length ? t("Exec.ShieldNobody", "Nobody could receive Iomedae's Shield.")
        : null;
    const revert = error ? null : outcome.delegated ? delegatedRevert(resolvedAction) : revertEnvelope(
      outcome.effectUuids.map((effectUuid) => ({ kind: "effect", effectUuid })),
      outcome.byGm.length ? [t("Revert.ShieldManual", "Iomedae's Shield and its immunity stay on {names}. Ask the GM to remove them.", { names: outcome.byGm.join(", ") })] : [],
    );
    result = error
      ? { status: "failed", patch: executionPatch(patch, "failed", { error }), error }
      : { status: "done", patch: executionPatch(patch, "done", { result: outcome.delegated ? t("Exec.ShieldDelegated", "Iomedae's Shield sent to SF2e Anachronism Automation.") : t("Exec.ShieldGranted", "Shielded {n}.", { n: outcome.shielded.length }), revert }) };
  } else if (resolvedAction?.executable === "environmental-protection") {
    const outcome = await toggleEnvironmentalProtection({ actor });
    if (outcome?.busy) return { status: "cancelled", patch: {} };
    const revert = !outcome ? null : outcome.delegated ? delegatedRevert(resolvedAction) : revertEnvelope([{
      kind: "env-protection",
      armorUuid: outcome.armorUuid,
      chargesBefore: outcome.chargesBefore,
      wasOn: !outcome.on,
      ...(outcome.endsAt === undefined ? {} : { endsAt: outcome.endsAt }),
      expectedAfter: { on: outcome.on, charges: outcome.chargesAfter },
    }]);
    result = outcome
      ? { status: "done", patch: executionPatch({ ...patch, name: action.name }, "done", { result: outcome.delegated ? t("Exec.EnvProtectionDelegated", "Environmental Protection sent to SF2e Anachronism Automation.") : outcome.on ? t("Exec.EnvProtectionOn", "Environmental Protection is on.") : t("Exec.EnvProtectionOff", "Environmental Protection is off."), revert }) }
      : { status: "failed", patch: executionPatch(patch, "failed", { error: t("Exec.EnvProtectionFailed", "Environmental Protection was not changed.") }), error: t("Exec.EnvProtectionFailed", "Environmental Protection was not changed.") };
  } else if (resolvedAction?.executable === "area-fire") {
    result = await executeAreaFire({ context, actor, action: resolvedAction, step, choices, event, patch, unseen: areaExecution.unseen });
  } else if (resolvedAction?.executable === "strike" || resolvedAction?.source === "strike") {
    result = await executeStrike({ actor, step, action: resolvedAction, event, choices });
  } else if (resolvedAction?.activityProfile?.npcFamily === "grab-rider" && resolvedAction?.activityProfile?.noAttackRoll === true) {
    // Grab after a Strike that lists it: the creature hit is grabbed automatically (PF2e leaves
    // applying it to the GM), so post the ability and apply the condition it describes.
    result = await executeNativeAction({ actor, action: resolvedAction, event, target, patch });
    const grabbedActor = target?.token?.actor ?? target?.token?.document?.actor ?? null;
    if (result?.status === "done" && typeof grabbedActor?.increaseCondition === "function" && !grabbedActor.hasCondition?.("grabbed")) {
      await grabbedActor.increaseCondition("grabbed");
    }
  } else if (slug === "seek" || resolvedAction?.executable === "pf2e-action") {
    result = await executeSystemAction({ actor, step, action: resolvedAction, event, choices });
  } else {
    result = await executeNativeAction({
      actor,
      action: resolvedAction,
      event,
      // An area's targets are the creatures it covers, already targeted above. Naming the planned
      // one would retarget only it, and the damage card would list just that creature.
      target: areaExecution.areaMarker ? null : target,
      patch,
      trackSustainedSpell: !regionOp?.effectUuid,
      // An attack spell takes the step's multiple attack penalty, like a Strike.
      attackNumber: strikeVariantIndex(step, resolvedAction, choices) + 1,
    });
    if (resolvedAction?.activityProfile?.aimMark === true) {
      result = await applyTargetMarkSelfEffect({ actor, action: resolvedAction, target, result });
    }
    if (result?.status === "done") await noteUnseenInArea(chatMessageFromResult(result.nativeResult), areaExecution.unseen);
  }

  return attachRevertOp(result, regionOp);
}
