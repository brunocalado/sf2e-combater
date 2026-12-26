/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { MODULE_ID, TOOLKIT_ID } from "../../constants.js";
import { executeDraftStep } from "../../engine/action/executor.js";
import { contextActorDocument } from "../../engine/actor-context.js";
import { executionReadinessForStep } from "../../engine/execution/state.js";
import { resolveTarget } from "../../engine/execution/targets.js";
import { revertDraftExecution, revertDraftStep } from "../../engine/action/revert.js";
import { readSustainedSpellEntries } from "../../engine/sustained-spells.js";
import { promptRetchDc, promptRetchResult } from "../retch-decision.js";
import { chooseRecovery } from "../assisted-recovery.js";
import { canReachGM, requestRetchDc, requestRetchResult } from "../../queries.js";
import { clearActionPreview } from "../action/preview.js";
import { awaitRecallKnowledgeRuling, recallKnowledgeWaitingText, startRecallKnowledge } from "../recall-knowledge-flow.js";
import { isSustainAction, sustainedSpellDraftFields } from "./view-model.js";
import { t } from "../../i18n.js";
import { drawableSwapItems, heldSwapItems, swapItemById } from "../../engine/equipment-items.js";
import { promptSwapSelection } from "../../engine/execution/equipment.js";
import { recordTrackedExecution, trackedStepHappened } from "../../state/action-tracker.js";
import { CARD_DIALOG_CLASS, cardPickerHtml, checkedValue } from "../card-picker.js";

function escapeHtml(value) {
  return foundry?.utils?.escapeHTML
    ? foundry.utils.escapeHTML(String(value ?? ""))
    : String(value ?? "");
}

export async function chooseSustainedSpellForStep(panel, step) {
  if (!panel._context || !step?.instanceId) return null;
  const entries = readSustainedSpellEntries(panel._context, undefined, panel._readActiveDraftPlan())
    .filter((entry) => entry.planned !== true && entry.sustained !== true);
  if (!entries.length) {
    globalThis.ui?.notifications?.warn?.(t("Notify.NoSustainNeeded", "No sustained spells need sustaining."));
    return null;
  }

  let selected = entries[0];
  if (entries.length > 1) {
    const dialog = globalThis.foundry?.applications?.api?.DialogV2;
    if (typeof dialog?.wait !== "function") {
      globalThis.ui?.notifications?.warn?.(t("Notify.ChooseSustainFirst", "Choose a spell from the Sustained spells section first."));
      return null;
    }
    const options = entries.map((entry, index) => ({
      value: entry.id, label: entry.name, img: entry.img ?? "", icon: "fa-wand-sparkles", tone: "blue", checked: index === 0,
      detail: entry.templateRefs?.length
        ? t("Dialog.SustainSpell.WithTemplate", "Sustained · area on the map")
        : t("Dialog.SustainSpell.Effect", "Sustained effect"),
    }));
    const choice = await dialog.wait({
      classes: [MODULE_ID, TOOLKIT_ID, "sf-window", CARD_DIALOG_CLASS, "themed", "theme-dark"],
      position: { width: 440, height: "auto" },
      window: { title: t("Dialog.SustainSpell.Title", "Sustain a Spell"), icon: "fa-solid fa-hourglass-half" },
      content: `<div class="combater-card-dialog-body"><p>${escapeHtml(t("Dialog.SustainSpell.Content", "Choose which sustained spell to sustain."))}</p>${cardPickerHtml({ name: "sustainSpell", options })}</div>`,
      buttons: [
        { action: "ok", label: t("Dialog.SustainSpell.Confirm", "Sustain"), icon: "fa-solid fa-check", class: "sf-btn is-primary", default: true, callback: (_event, button) => checkedValue(button.form, "sustainSpell") || "cancel" },
        { action: "cancel", label: t("Dialog.Cancel", "Cancel"), class: "sf-btn" },
      ],
      rejectClose: false,
    }).catch(() => "cancel");
    if (!choice || choice === "cancel") return null;
    selected = entries.find((entry) => entry.id === choice) ?? null;
    if (!selected) return null;
  }

  const current = panel._findActiveStep(step.instanceId) ?? step;
  const nextStep = panel._stepWithRetryReset(current, { sustainedSpell: sustainedSpellDraftFields(selected) });
  await panel._persistActiveDraftStep(nextStep);
  return {
    ...step,
    sustainedSpell: sustainedSpellDraftFields(selected),
  };
}

export async function choosePanelSwapItems(panel, instanceId) {
  if (!panel._context || !instanceId || !panel._canExecuteDraft()) return null;
  const step = panel._findActiveStep(instanceId) ?? panel._findDraftStep(instanceId);
  if (!step) return null;
  const context = panel._contextForDraftStep(instanceId) ?? panel._context;
  const actor = contextActorDocument(context, { allowActorFallback: true });
  const heldItems = heldSwapItems(actor);
  const drawableItems = drawableSwapItems(actor);
  if (!heldItems.length || !drawableItems.length) {
    globalThis.ui?.notifications?.warn?.(t("Exec.NoSwapItems", "Swap requires one held item and one worn item."));
    return null;
  }
  const selected = await promptSwapSelection(heldItems, drawableItems, step);
  if (!selected) return null;
  const heldItem = swapItemById(heldItems, selected.swapHeldItemId);
  const drawItem = swapItemById(drawableItems, selected.swapDrawItemId);
  if (!heldItem || !drawItem) return null;
  const current = panel._findActiveStep(instanceId) ?? step;
  const nextStep = panel._stepWithRetryReset(current, {
    swapHeldItemId: heldItem.id ?? heldItem._id ?? heldItem.uuid,
    swapDrawItemId: drawItem.id ?? drawItem._id ?? drawItem.uuid,
    swapHeldItemName: heldItem.name ?? "",
    swapDrawItemName: drawItem.name ?? "",
  });
  await panel._persistActiveDraftStep(nextStep);
  await panel.render({ force: true });
  return nextStep;
}

// The player and the GM can both run a player's plan. A step the other one ran may still show as
// pending here: the window redraws a moment after the plan changes, and the plan arrives after the
// receipt. Such a step is taken as done, not rolled a second time.
async function adoptPanelExecutedStep(panel, step, action) {
  const current = panel._findActiveStep(step.instanceId);
  if (!current) return false;
  if (current.execution?.status !== "done") {
    if (globalThis.game?.user?.isGM === true && panel._gmExecuteMode !== true) return false;
    // Retch has its receipt from the save roll on, and stays pending until the GM rules: without a
    // ruling it may run again, on the action already spent.
    if (String(action?.slug ?? action?.id ?? "") === "retch") return false;
    if (trackedStepHappened(panel._contextForDraftStep(step.instanceId) ?? panel._context, step.instanceId) !== true) return false;
    // No time and nothing to undo here, so the copy of whoever ran it replaces this one on arrival.
    await panel._persistActiveDraftStep({ ...current, execution: { status: "done" } });
  }
  await panel.refresh("action-execution");
  return true;
}

export async function executePanelDraftStep(panel, instanceId, event) {
  try {
    if (!panel._canExecuteDraft()) return;
    let step = panel._findDraftStep(instanceId);
    if (!panel._context || !step || step.executionStatus === "done") return;

    const action = step.action ?? step;
    if (await adoptPanelExecutedStep(panel, step, action)) return;
    if (isSustainAction(action) && !step.sustainedSpell) {
      step = await chooseSustainedSpellForStep(panel, step);
      if (!step) return;
    }

    const readiness = executionReadinessForStep(step, action);
    if (readiness.choices.length) {
      globalThis.ui?.notifications?.warn?.(readiness.warning || t("Notify.ResolveChoices", "Resolve required choices before executing."));
      return;
    }

    if (String(action?.slug ?? action?.id ?? "") === "recall-knowledge") {
      await resolvePanelRecallKnowledge(panel, step, action);
      return;
    }

    clearActionPreview();
    const result = await executeDraftStep({
      context: panel._contextForDraftStep(step.instanceId) ?? panel._context,
      step,
      action,
      event,
      choices: {
        swapHeldItemId: step.swapHeldItemId,
        swapDrawItemId: step.swapDrawItemId,
      },
    });
    await applyPanelExecutionResult(panel, step, result, event);
  } catch (error) {
    globalThis.console?.error?.(`${MODULE_ID} | Execute step failed`, error);
    globalThis.ui?.notifications?.error?.(t("Notify.ExecuteFailed", "Could not execute the step; see the console."));
  }
}

export async function resolvePanelRecallKnowledge(panel, step, action) {
  const context = panel._contextForDraftStep(step.instanceId) ?? panel._context;
  const actor = contextActorDocument(context, { allowActorFallback: true });
  const target = resolveTarget(step, action, {});
  if (!actor || !target?.token) {
    globalThis.ui?.notifications?.warn?.(t(
      "RecallKnowledge.TargetRequired",
      "Choose a creature target before using Recall Knowledge.",
    ));
    return;
  }

  const started = await startRecallKnowledge({
    actor,
    token: target.token,
    targetName: target.name ?? target.token?.name ?? "",
    beforeRoll: clearActionPreview,
  });
  if (!started) return;
  const { rollResult, payload } = started;
  // The dice are rolled, so the action is spent and the step done before the GM rules: a reload or a
  // GM who never answers must not leave a free roll behind. The cost goes on the receipt, not on a
  // flag of the roll card: that card is blind, so this client may not hold it to count.
  await applyPanelExecutionResult(panel, step, rollResult);
  if (rollResult.status !== "done") return;
  await awaitRecallKnowledgeRuling(payload, {
    onWaiting: (on) => setPanelAwaitingGm(panel, step.instanceId, on),
    // Nothing was recorded or revealed, so the undo leaves the GM nothing to put right.
    onGMLeft: async () => (await revertPanelDraftStep(panel, step.instanceId, { manualWarnings: false }))?.status === "reverted",
  });
}

export function handlePanelExecutionChoice(panel, step, choice, event, result = null) {
  if (choice === "destination") {
    panel._chooseDestination(step.instanceId);
    return true;
  }
  if (choice === "target") {
    // Why a target is needed (its planned target is down) beats "Target a token first".
    panel._chooseTarget(step.instanceId, result?.reason ? { reason: result.reason } : {});
    return true;
  }
  if (choice === "area") {
    panel._chooseArea(step.instanceId);
    return true;
  }
  if (choice === "retch-dc") {
    panel._continueStep(step.instanceId, () => providePanelRetchDc(panel, step, event));
    return true;
  }
  if (choice === "retch-result") {
    panel._continueStep(step.instanceId, () => confirmPanelRetchResult(panel, step, event, result?.rolled ?? null, result?.chatMessageIds ?? []));
    return true;
  }
  if (choice === "recovery-dc") {
    panel._continueStep(step.instanceId, () => providePanelRecovery(panel, step, event, result?.recovery ?? null));
    return true;
  }
  return false;
}

// Assisted recovery: the helper picks the persistent damage, the GM sets the DC, then the step runs.
export async function providePanelRecovery(panel, step, event, recovery) {
  if (!recovery) return;
  try {
    const choice = await chooseRecovery({
      recovery,
      onWaiting: (on) => setPanelAwaitingGm(panel, step.instanceId, on),
    });
    if (!choice) return;
    const result = await executeDraftStep({
      context: panel._contextForDraftStep(step.instanceId) ?? panel._context,
      step,
      action: step.action ?? step,
      event,
      choices: choice,
    });
    await applyPanelExecutionResult(panel, step, result, event);
  } catch (error) {
    globalThis.console?.error?.(`${MODULE_ID} | Assisted recovery step failed`, error);
    globalThis.ui?.notifications?.error?.(t("Notify.RecoveryFailed", "Assisted recovery could not be resolved; see the console."));
  }
}

export function retchActorName(panel) {
  return panel._context?.actor?.name ?? panel._context?.combatant?.name ?? null;
}

export async function setPanelAwaitingGm(panel, instanceId, on) {
  if (!instanceId) return;
  const before = panel._awaitingGm.has(instanceId);
  if (on) panel._awaitingGm.add(instanceId);
  else panel._awaitingGm.delete(instanceId);
  // The answer can come minutes later: it must not pull the window over what the user has open by then.
  // Not a refresh: nothing the plan is worked out from has changed.
  if (panel._awaitingGm.has(instanceId) !== before) await panel.render({ force: false, combaterBackground: true });
}

// Retch's DC and its result are the GM's to give. Resolves to the GM's answer, or null, after telling the
// player why, when the GM closed the prompt or never answered: the step then stays pending. Only a
// player with no GM to ask answers for themselves.
async function askGmAboutRetch(panel, step, { waiting, dismissed, unanswered, request, promptLocally }) {
  const notifications = globalThis.ui?.notifications;
  notifications?.info?.(waiting);
  // Read before asking: a GM who disconnects while the prompt is open still counts as reachable.
  const reachable = canReachGM();
  let answer;
  await setPanelAwaitingGm(panel, step.instanceId, true);
  try {
    answer = await request();
  } finally {
    await setPanelAwaitingGm(panel, step.instanceId, false);
  }
  if (answer?.cancelled) {
    notifications?.warn?.(dismissed);
    return null;
  }
  if (answer !== null) return answer;
  if (!reachable) return promptLocally();
  notifications?.warn?.(unanswered);
  return null;
}

export async function providePanelRetchDc(panel, step, event) {
  try {
    const actorName = retchActorName(panel);
    let dc;
    if (game?.user?.isGM === true) {
      dc = await promptRetchDc({ actorName });
    } else {
      dc = await askGmAboutRetch(panel, step, {
        waiting: t("Notify.WaitingRetchDcGM", "Waiting for the GM to set the Retch save DC."),
        dismissed: t("Notify.RetchDcDismissed", "The GM didn't set the Retch save DC. Nothing was rolled."),
        unanswered: t("Notify.RetchDcUnanswered", "The GM didn't answer. Nothing was rolled."),
        request: () => requestRetchDc({ actorName }),
        promptLocally: () => promptRetchDc({ actorName }),
      });
    }
    if (!Number.isFinite(dc)) return;
    const result = await executeDraftStep({
      context: panel._contextForDraftStep(step.instanceId) ?? panel._context,
      step,
      action: step.action ?? step,
      event,
      choices: { dc },
    });
    await applyPanelExecutionResult(panel, step, result, event);
  } catch (error) {
    globalThis.console?.error?.(`${MODULE_ID} | Retch DC step failed`, error);
    globalThis.ui?.notifications?.error?.(t("Notify.RetchFailed", "Retch could not be resolved; see the console."));
  }
}

export async function confirmPanelRetchResult(panel, step, event, rolled, retchSaveCards = []) {
  try {
    // The save is rolled, so its action is spent even if no ruling ever comes. The step itself stays
    // pending; running it again adds nothing to this receipt.
    await recordTrackedExecution(panel._contextForDraftStep(step.instanceId) ?? panel._context, step, { status: "done" });
    const actorName = retchActorName(panel);
    let decision;
    if (game?.user?.isGM === true) {
      decision = await promptRetchResult({ actorName, rolled });
    } else {
      decision = await askGmAboutRetch(panel, step, {
        waiting: t("Notify.WaitingRetchGM", "Waiting for the GM to judge your Retch save."),
        dismissed: t("Notify.RetchResultDismissed", "The GM didn't judge your Retch save. Its action stays spent; running the step again costs nothing more."),
        unanswered: t("Notify.RetchResultUnanswered", "The GM didn't answer. The action spent on Retch stays spent; running the step again costs nothing more."),
        request: () => requestRetchResult({ actorName, rolled }),
        promptLocally: () => promptRetchResult({ actorName, rolled }),
      });
    }
    if (!decision) return;
    const result = await executeDraftStep({
      context: panel._contextForDraftStep(step.instanceId) ?? panel._context,
      step,
      action: step.action ?? step,
      event,
      choices: { retchSucceeded: decision.succeeded === true, retchCritical: decision.critical === true, retchSaveCards },
    });
    await applyPanelExecutionResult(panel, step, result, event);
  } catch (error) {
    globalThis.console?.error?.(`${MODULE_ID} | Retch result step failed`, error);
    globalThis.ui?.notifications?.error?.(t("Notify.RetchFailed", "Retch could not be resolved; see the console."));
  }
}

export async function applyPanelExecutionResult(panel, step, result, event) {
  if (result?.status === "needs-choice") {
    handlePanelExecutionChoice(panel, step, result.choices?.[0], event, result);
    return;
  }
  if (!result || result.status === "cancelled") return;
  if (!panel._context || !step?.instanceId) return;

  const current = panel._findActiveStep(step.instanceId) ?? step;
  await recordTrackedExecution(panel._contextForDraftStep?.(step.instanceId) ?? panel._context, step, result);
  await panel._persistActiveDraftStep({ ...current, ...(result.patch ?? {}) });
  clearActionPreview();
  if (result.status === "failed" && result.error) globalThis.ui?.notifications?.warn?.(result.error);
  // In the background: a step that waited for the GM ends long after the click that ran it.
  await panel.refreshInBackground("action-execution");
}

// Whether an undo pressed while the step's run still holds it may wait for that run to end.
export function undoCanWait(panel, instanceId) {
  if (panel._findActiveStep(instanceId)?.execution?.status !== "done") return false;
  const step = panel._findDraftStep(instanceId);
  const action = step?.action ?? step;
  if (String(action?.slug ?? action?.id ?? "") !== "recall-knowledge") return true;
  // Its run ends when the GM rules, maybe minutes later: by then an undo would take back an answered question.
  globalThis.ui?.notifications?.info?.(recallKnowledgeWaitingText());
  return false;
}

export async function revertPanelDraftStep(panel, instanceId, { manualWarnings = true } = {}) {
  if (!panel._canExecuteDraft() || !panel._context) return null;
  const current = panel._findActiveStep(instanceId);
  if (!current || current?.execution?.status !== "done") return null;
  const { execution } = current;
  const result = await revertDraftStep({
    context: panel._contextForDraftStep(instanceId) ?? panel._context,
    step: manualWarnings ? current : { ...current, execution: { ...execution, revert: { ...execution.revert, manualWarnings: [] } } },
  });
  // A failed undo leaves the step done, so there is nothing to write.
  if (result.status === "reverted") await panel._persistActiveDraftStep({ ...current, ...result.patch });
  clearActionPreview();
  for (const warning of result.warnings ?? []) globalThis.ui?.notifications?.warn?.(warning);
  await panel.refresh("action-execution");
  return result;
}

export async function resetPanelExecution(panel) {
  if (!panel._canExecuteDraft() || !panel._context) return;
  const { draft, warnings } = await revertDraftExecution({
    context: panel._context,
    draft: panel._readActiveDraftPlan(),
    contextForStep: (step) => panel._contextForDraftStep(step?.instanceId) ?? panel._context,
  });
  await panel._writeActiveDraftPlan(draft);
  for (const warning of warnings ?? []) globalThis.ui?.notifications?.warn?.(warning);
  await panel.refresh("action-execution");
}
