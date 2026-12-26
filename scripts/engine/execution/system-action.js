/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { t } from "../../i18n.js";
import { actionSlug, requiresTargetForAction } from "../action/requirements.js";
import { chatActionRevert } from "./chat-revert.js";
import { executionPatch } from "./results.js";
import { resolveTarget, setTarget, targetActor } from "./targets.js";
import { pf2eRuntime } from "../../runtime/pf2e-runtime.js";

function numeric(value, fallback = null) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export async function usePf2eAction({ actor, action, event, targetToken = null, step = null }) {
  const mapPenaltyValue = numeric(step?.mapPenalty ?? action?.mapPenalty, 0);
  const options = {
    actors: actor ? [actor] : [],
    actor,
    event,
    target: targetActor(targetToken) ?? targetToken ?? null,
    statistic: action?.skill ?? action?.statistic,
    difficultyClass: action?.difficultyClass ?? action?.dc ?? null,
    traits: action?.traits,
    // Non-strike attack actions do not get MAP tracked automatically by PF2e; pass raw penalty.
    ...(mapPenaltyValue > 0 ? { multipleAttackPenalty: -mapPenaltyValue } : {}),
  };

  return pf2eRuntime.useAction(actionSlug(action), options, {
    variant: action?.variant ?? action?.variantSlug ?? null,
  });
}

async function useBattleMedicineAction({ actor, action, event, targetToken = null, step = null }) {
  return usePf2eAction({
    actor,
    action: {
      ...action,
      name: "Treat Wounds",
      slug: "treat-wounds",
      statistic: action?.statistic ?? action?.skill ?? "medicine",
      skill: action?.skill ?? "medicine",
    },
    event,
    targetToken,
    step,
  });
}

export async function executeSystemAction({ actor, step, action, event, choices }) {
  const target = requiresTargetForAction(action) ? resolveTarget(step, action, choices) : null;
  if (requiresTargetForAction(action) && !target) {
    return { status: "needs-choice", choices: ["target"], patch: {} };
  }
  if (target) setTarget(target.token);
  // PF2e has no standalone Stabilize: it is Administer First Aid's stabilize variant.
  const systemAction = actionSlug(action) === "stabilize"
    ? { ...action, id: "administer-first-aid", slug: "administer-first-aid", name: "Administer First Aid", variant: "stabilize", statistic: action?.statistic ?? action?.skill ?? "medicine" }
    : action;
  const result = actionSlug(action) === "battle-medicine"
    ? await useBattleMedicineAction({ actor, action, event, targetToken: target?.token ?? null, step })
    : await usePf2eAction({ actor, action: systemAction, event, targetToken: target?.token ?? null, step });
  if (!result) {
    return {
      status: "failed",
      patch: executionPatch(target ? { targetTokenIds: [target.id], targetLabel: target.label } : {}, "failed", {
        error: t("Exec.NoActionApi", "The system's action API is not available."),
      }),
      error: t("Exec.NoActionApi", "The system's action API is not available."),
    };
  }
  return {
    status: "done",
    patch: executionPatch(target ? { targetTokenIds: [target.id], targetLabel: target.label } : {}, "done", {
      result: t("Exec.ActionOpened", "Action opened."),
      revert: chatActionRevert(result, action, { target }),
    }),
    nativeResult: result,
  };
}
