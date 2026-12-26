/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { slugify as normalizeSlug } from "../action/text.js";
import { normalizedActionFacts } from "../action/facts.js";
import { contextEnemies, contextTargets } from "../target-pool.js";
import { contextTriggerEvents } from "../../rules/event-context.js";
import { scoreCandidate } from "../scoring.js";
import { readCombatState, targetHasMarkState, targetHasTokenMark } from "../../rules/combat-state.js";
import { contextActorDocument } from "../actor-context.js";
import { hpPercent as entityHpPercent } from "../scoring/facts.js";
import { restoresHitPoints } from "../scoring/role-tactics.js";
import { grabbedBySelf } from "../own-grab.js";
import { actionReloadCost } from "../npc-reload-state.js";
import { distanceForReach } from "../../rules/token-geometry.js";
import { W } from "./weights.js";

export function actionKey(candidate) {
  return candidate.id ?? candidate.slug ?? candidate.name;
}


export function candidateTraitSlugs(candidate) {
  return [...normalizedActionFacts(candidate).traits];
}


export function isAttackAction(candidate) {
  return normalizedActionFacts(candidate).resolution.attack;
}


export function isStrikeAction(candidate) {
  return normalizedActionFacts(candidate).resolution.strike;
}


export function isSpellAction(candidate) {
  return normalizedActionFacts(candidate).resolution.spell;
}


export function isActionDiscountCandidate(candidate) {
  return candidate?.activityProfile?.actionDiscount === true;
}


export function isStrikeLikeCandidate(candidate) {
  return normalizedActionFacts(candidate).resolution.strikeLike;
}


export function targetConditionRequirementOptions(candidate) {
  return normalizedActionFacts(candidate).effects.requiredTargetConditions.map((group) => [...group]);
}


export function requiresTargetCondition(candidate) {
  return targetConditionRequirementOptions(candidate).length > 0;
}


export function conditionSatisfies(requirement, condition) {
  if (requirement === condition) return true;
  return requirement === "grabbed" && condition === "restrained";
}


export function candidateAppliedConditions(candidate) {
  return new Set(normalizedActionFacts(candidate).effects.appliedConditions);
}


export function stepSatisfiesTargetConditionRequirement(step, optionGroup) {
  const applied = candidateAppliedConditions(step);
  if (!applied.size) return false;
  return optionGroup.some((requirement) =>
    [...applied].some((condition) => conditionSatisfies(requirement, condition)),
  );
}


export function isGrabRider(candidate) {
  return normalizedActionFacts(candidate).sequencing.grabRider;
}


export function values(value) {
  if (Array.isArray(value)) return value;
  if (value instanceof Set) return Array.from(value);
  return value === undefined || value === null ? [] : [value];
}


export function previousActionRequirements(candidate) {
  return [...normalizedActionFacts(candidate).sequencing.previousActionRequirements];
}


export function requiresPreviousAction(candidate) {
  return previousActionRequirements(candidate).length > 0;
}


// A free setup (a free-action stance or buff) costs nothing, so it belongs in
// almost every plan. Narrowing keeps the top 12 by score and would drop it; it leads instead.
export function withFreeSetupsKept(candidates, eligible = candidates) {
  const isFreeSetup = (candidate) => Number(candidate?.actionCost) === 0 && Number(candidate?.score) > 0
    && (["setup", "buff"].includes(candidate?.role) || (candidate?.activityProfile?.recoversSpellResource === true && candidate?.activityProfile?.npcFamily !== "recharge")) && candidate?.source !== "strike"
    && !requiresPreviousAction(candidate);
  const free = eligible.filter(isFreeSetup);
  if (!free.length) return candidates;
  const keys = new Set(free);
  return [...free, ...candidates.filter((candidate) => !keys.has(candidate) && !free.some((entry) => entry.id && entry.id === candidate.id))];
}

// Running Reload "Stride, Step, or Sneak, then Interact to reload": with no reload weapon among the
// actor's Strikes the reload does nothing and the action is a Stride
// that only looks like more. Drop reload-only feats then; a Strike that also reloads stays.
export function withoutPointlessReloads(candidates) {
  const strikes = candidates.filter((candidate) => candidate?.source === "strike");
  if (!strikes.length || candidates.some((candidate) => candidate?.startsUnloaded === true)) return candidates;
  if (strikes.some((strike) => Number(actionReloadCost(strike)) > 0)) return candidates;
  const reloadOnly = (candidate) => candidate?.source !== "strike" && candidate?.executable !== "reload-weapon"
    && candidate?.activityProfile?.reload === true && candidate?.activityProfile?.includesStrike !== true
    && !(candidate?.activityProfile?.includes ?? []).includes("strike");
  return candidates.some(reloadOnly) ? candidates.filter((candidate) => !reloadOnly(candidate)) : candidates;
}

// A reload feat loads the gun for the turn's Strike. The search only adds candidates after the ones already in the turn, so with the
// Strike first it would pay its own Reload and the feat would reload a loaded gun.
export function withReloadFeatsFirst(candidates) {
  const isReloadFeat = (candidate) => candidate?.activityProfile?.reload === true
    && candidate?.executable !== "reload-weapon" && candidate?.source !== "strike";
  if (!candidates.some((candidate) => candidate?.source === "strike" && candidate?.startsUnloaded === true)) return candidates;
  const feats = candidates.filter(isReloadFeat);
  if (!feats.length) return candidates;
  return [...feats, ...candidates.filter((candidate) => !isReloadFeat(candidate))];
}

// A PC one hit from dropping: its best heal on itself must survive candidate narrowing (spell
// variants crowd a potion out) and lead the search, so "heal + one more action" is always tried.
export function withSelfHealFirstNearDeath(context, candidates, eligible = candidates) {
  const actor = contextActorDocument(context);
  const actorType = actor?.type ?? context?.profile?.actorType ?? context?.actor?.profile?.actorType;
  if (actorType !== "character") return candidates;
  const hp = Number(entityHpPercent(context?.profile ?? context?.actor?.profile ?? {}));
  if (!(hp > 0 && hp < 0.25)) return candidates;
  const selfId = context?.token?.id ?? context?.actor?.token?.id ?? null;
  const onSelf = (candidate) => {
    const target = candidate?.suggestedTarget;
    return !target || target.type === "self" || (selfId && target.id === selfId) || (actor && target.id === actor.id);
  };
  const heal = eligible
    .filter((candidate) => candidate?.role === "healing" && onSelf(candidate) && Number(candidate?.actionCost) <= 2 && restoresHitPoints(candidate))
    .toSorted((left, right) => right.score - left.score)[0];
  if (!heal) return candidates;
  const key = (candidate) => `${candidate?.id}|${candidate?.actionCost}`;
  return [heal, ...candidates.filter((candidate) => key(candidate) !== key(heal))];
}

export function isNonCantripSpell(candidate) {
  return normalizedActionFacts(candidate).resolution.nonCantripSpell;
}


// Grab, Knockdown, Push: only a Strike whose damage entry lists the ability (Jaws, not Claw).
// Unknown attack effects (no item data) don't block.
function strikeListsAttackEffect(step, effect) {
  const effects = step?.item?.system?.attackEffects?.value;
  // A Frenzy-style ability makes several of the creature's Strikes; which one hit isn't known.
  if (Number(step?.activityProfile?.countedStrikes) >= 2) return false;
  if (!Array.isArray(effects)) return true;
  return effects.some((value) => {
    const slug = normalizeSlug(value);
    return slug === effect || slug === `improved-${effect}`;
  });
}

export function stepSatisfiesPreviousRequirement(step, requirement) {
  if (!step) return false;
  const key = normalizeSlug(requirement);
  if (key === "previous-action") return true;
  if (key === "spell" || key === "spell-cast") return isSpellAction(step);
  if (key === "non-cantrip-spell") return isNonCantripSpell(step);
  if (key === "damaging-spell") return isSpellAction(step) && /damage/.test(String(step.role ?? ""));
  if (key === "strike" || key === "after-strike") return isStrikeLikeCandidate(step);
  if (key.startsWith("strike-with-")) return isStrikeLikeCandidate(step) && strikeListsAttackEffect(step, key.slice("strike-with-".length));
  if (key === "attack") return isAttackAction(step);
  if (key === "quickened-casting") return isActionDiscountCandidate(step);
  return false;
}


export function stepSatisfiesPreviousRequirements(step, requirements) {
  const meaningful = requirements.filter((requirement) => requirement !== "previous-action");
  const valuesToCheck = meaningful.length ? meaningful : requirements;
  return valuesToCheck.every((requirement) => stepSatisfiesPreviousRequirement(step, requirement));
}


export function contextSatisfiesPreviousRequirements(context, requirements) {
  const events = contextTriggerEvents(context);
  if (!events.size) return false;
  const meaningful = requirements.filter((requirement) => requirement !== "previous-action");
  if (!meaningful.length) return events.has("previous-action");
  return meaningful.every((requirement) => {
    const key = normalizeSlug(requirement);
    // The turn-start event doesn't say whether that spell dealt damage: the non-cantrip event stands in.
    if (key === "non-cantrip-spell" || key === "damaging-spell") return events.has("non-cantrip-spell");
    if (key === "spell" || key === "spell-cast") return events.has("spell-cast");
    if (key === "strike" || key === "after-strike" || key.startsWith("strike-with-")) return events.has("after-strike");
    return events.has(key);
  });
}


export function requiresAfterStrike(requirements) {
  return requirements.some((requirement) => {
    const key = normalizeSlug(requirement);
    return key === "strike" || key === "after-strike";
  });
}


export function isRangedAttackStep(step) {
  const range = currentAttackRange(step);
  if (Number.isFinite(range) && range > 15) return true;
  const traits = candidateTraitSlugs(step);
  return traits.some((trait) =>
    trait === "ranged"
    || trait.startsWith("thrown-")
    || trait.startsWith("range-")
    || trait.startsWith("volley-"),
  );
}


export function profileReach(context) {
  const profile = context?.profile ?? context?.actor?.profile ?? {};
  const value = Number(profile.reach?.value ?? profile.reach ?? profile.meleeReach);
  return Number.isFinite(value) && value >= 0 ? value : 5;
}


export function stepCanApplyNpcGrab(context, step) {
  if (!isStrikeLikeCandidate(step) || isRangedAttackStep(step)) return false;

  const profileReachValue = profileReach(context);
  const strikeReach = Number(currentAttackRange(step) ?? step?.activityProfile?.strikeReach ?? profileReachValue);
  if (Number.isFinite(strikeReach) && strikeReach > profileReachValue) return false;

  const strideCount = Number(step?.activityProfile?.strideCount ?? 0);
  if (strideCount > 0) return true;

  const target = targetForCandidate(context, step);
  const distance = Number(target?.distance);
  return !Number.isFinite(distance) || distanceForReach(target, profileReachValue) <= profileReachValue;
}


export function requiresConcreteNpcGrabStrike(candidate, requirements) {
  return isGrabRider(candidate) && requiresAfterStrike(requirements);
}


export function targetAlreadyHeldForNpcGrab(context, candidate) {
  const target = targetForCandidate(context, candidate);
  return targetHasCondition(target, "grabbed") || targetHasCondition(target, "restrained");
}


export function previousActionSatisfied(context, candidate, steps) {
  const requirements = previousActionRequirements(candidate);
  if (!requirements.length) return true;
  if (requiresConcreteNpcGrabStrike(candidate, requirements)) {
    if (targetAlreadyHeldForNpcGrab(context, candidate)) return true;
    const previousStep = steps.at(-1);
    return stepSatisfiesPreviousRequirements(previousStep, requirements)
      && stepCanApplyNpcGrab(context, previousStep);
  }
  if (contextSatisfiesPreviousRequirements(context, requirements)) return true;
  return stepSatisfiesPreviousRequirements(steps.at(-1), requirements);
}


export function targetIdentity(value) {
  return [
    value?.id,
    value?.uuid,
    value?.actor?.id,
    value?.actor?.uuid,
    value?.token?.id,
    value?.token?.uuid,
    value?.name,
  ]
    .filter((entry) => entry !== null && entry !== undefined)
    .map((entry) => String(entry));
}


export function targetForCandidate(context, candidate) {
  const fallback = contextTargets(context)[0] ?? contextEnemies(context)[0] ?? null;
  // A distinct-target multiattack (Double Attack, Bladestorm, ...) hits several DIFFERENT
  // creatures; its own preferredTarget/suggestedTarget describe a single "best overall target"
  // (e.g. whichever token is currently targeted in Foundry) that may not be either creature it
  // actually struck. A grab-rider follow-up inheriting "the previous strike's target" from this
  // step must land on one of the real distinctTargets, not that unrelated single-target guess.
  const distinctTargets = candidate?.activityProfile?.distinctTargets;
  const primaryDistinctTarget = Array.isArray(distinctTargets) ? distinctTargets[0] : null;
  const reference = primaryDistinctTarget ?? candidate?.preferredTarget ?? candidate?.suggestedTarget ?? fallback;
  if (!reference) return null;
  if (Number.isFinite(Number(reference.distance))) return reference;

  const ids = new Set(targetIdentity(reference));
  return [...contextTargets(context), ...contextEnemies(context)]
    .find((target) => targetIdentity(target).some((id) => ids.has(id)))
    ?? fallback;
}


export function targetHasCondition(target, requirement) {
  const conditions = target?.conditions;
  if (!conditions) return false;

  const matches = (slug) => conditionSatisfies(requirement, normalizeSlug(slug));
  if (Array.isArray(conditions)) {
    return conditions.some((condition) => matches(condition?.slug ?? condition?.name ?? condition));
  }
  if (Array.isArray(conditions.slugs) && conditions.slugs.some(matches)) return true;

  return Object.entries(conditions.values ?? {}).some(([slug, value]) => {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 && matches(slug);
  });
}


export function samePlannedTarget(context, candidate, step) {
  const candidateTarget = targetForCandidate(context, candidate);
  const stepTarget = targetForCandidate(context, step);
  if (!candidateTarget || !stepTarget) return true;
  const byToken = sameTokenTarget(candidateTarget, stepTarget);
  if (byToken !== null) return byToken;

  const candidateIds = new Set(targetIdentity(candidateTarget));
  const stepIds = targetIdentity(stepTarget);
  if (!candidateIds.size || !stepIds.length) return true;
  return stepIds.some((id) => candidateIds.has(id));
}


// Two tokens of one unlinked actor (Goon A, Goon B) share the actor id and name: when both sides
// name their token, the token decides. null when either side has no token to compare.
function sameTokenTarget(left, right) {
  const tokenIds = (value) => [value?.token?.id, value?.token?.uuid].filter(Boolean).map(String);
  const leftIds = tokenIds(left);
  const rightIds = tokenIds(right);
  if (!leftIds.length || !rightIds.length) return null;
  return rightIds.some((id) => leftIds.includes(id));
}

export function sameTargetReference(left, right) {
  if (!left || !right) return false;
  const byToken = sameTokenTarget(left, right);
  if (byToken !== null) return byToken;
  const leftIds = new Set(targetIdentity(left));
  const rightIds = targetIdentity(right);
  if (!leftIds.size || !rightIds.length) return false;
  return rightIds.some((id) => leftIds.has(id));
}


export function previousActionTargetSourceStep(candidate, steps) {
  const requirements = previousActionRequirements(candidate);
  if (!requirements.length) return null;

  const shouldInheritTarget = requirements.some((requirement) =>
    ["strike", "after-strike", "attack"].includes(normalizeSlug(requirement)),
  );
  if (!shouldInheritTarget) return null;

  const previousStep = steps.at(-1);
  return stepSatisfiesPreviousRequirements(previousStep, requirements) ? previousStep : null;
}


export function grabbedSetupTargetSourceStep(candidate, steps) {
  const appliesGrabbed = [...candidateAppliedConditions(candidate)].some((condition) =>
    conditionSatisfies("grabbed", condition),
  );
  if (!appliesGrabbed) return null;

  const previousStep = steps.at(-1);
  if (!previousStep) return null;
  return isStrikeLikeCandidate(previousStep) ? previousStep : null;
}


// Class marks (Hunt Prey) live on the actor's state or the target's effects, not its conditions.
const TOKEN_MARK_STATE_KEYS = { "hunted-prey": "huntedPreyTokenUuids", aim: "aimTokenUuids" };

function targetHasRequiredState(context, target, requirement, candidate = null) {
  if (targetHasCondition(target, requirement)) {
    const ownGrab = candidate?.activityProfile?.requiresOwnGrab === true && ["grabbed", "restrained"].includes(requirement);
    return !ownGrab || grabbedBySelf(context, target, currentAttackRange(candidate));
  }
  const stateKey = TOKEN_MARK_STATE_KEYS[requirement];
  if (!stateKey || !target) return false;
  if (targetHasMarkState(target, requirement)) return true;
  const state = context?.profile?.combatState
    ?? context?.actor?.profile?.combatState
    ?? readCombatState(contextActorDocument(context));
  return targetHasTokenMark(target, state?.[stateKey]);
}

export function targetConditionSourceStep(context, candidate, steps) {
  const optionGroups = targetConditionRequirementOptions(candidate);
  if (!optionGroups.length || !steps.length) return null;

  const currentTarget = targetForCandidate(context, candidate);
  let sourceStep = null;

  for (const group of optionGroups) {
    if (group.some((requirement) => targetHasRequiredState(context, currentTarget, requirement, candidate))) continue;

    const step = steps.toReversed().find((candidateStep) =>
      stepSatisfiesTargetConditionRequirement(candidateStep, group),
    );
    if (!step) return null;
    if (sourceStep && !samePlannedTarget(context, sourceStep, step)) return null;
    sourceStep = step;
  }

  return sourceStep;
}


// SF2e operative: a ranged Strike after Aim shoots the creature Aim marked.
export function aimTargetSourceStep(candidate, steps) {
  if (candidate?.source !== "strike") return null;
  // SF2e envoy Get 'Em! (1 action): any later Strike goes at the creature it singled out.
  const getEm = steps.findLast((step) => step?.activityProfile?.getEm === true && step?.activityProfile?.leadByExample !== true);
  if (getEm) return getEm;
  if (candidate?.isRanged !== true) return null;
  return steps.findLast((step) => step?.activityProfile?.aimMark === true) ?? null;
}

export function inheritPlannedTarget(context, candidate, steps) {
  const sourceStep = targetConditionSourceStep(context, candidate, steps)
    ?? grabbedSetupTargetSourceStep(candidate, steps)
    ?? previousActionTargetSourceStep(candidate, steps)
    ?? aimTargetSourceStep(candidate, steps);
  if (!sourceStep) return candidate;

  const inheritedTarget = targetForCandidate(context, sourceStep);
  if (!inheritedTarget) return candidate;

  const currentTarget = targetForCandidate(context, candidate);
  if (sameTargetReference(currentTarget, inheritedTarget)) return candidate;

  // scoreCandidate seeds its reasons from action.reasons (so a caller can annotate an action
  // before scoring and keep that note). candidate.reasons/reason here are the STALE text from
  // scoring the candidate standalone against its original (wrong, pre-inheritance) target, so
  // they must be cleared, not carried forward, or the recompute below just appends fresh reasons
  // after the stale ones instead of replacing them.
  return scoreCandidate(context, { ...candidate, reason: undefined, reasons: undefined, preferredTarget: inheritedTarget });
}


export function plannedStepSatisfiesTargetCondition(context, candidate, step, optionGroup) {
  return samePlannedTarget(context, candidate, step)
    && stepSatisfiesTargetConditionRequirement(step, optionGroup);
}


export function targetConditionSatisfied(context, candidate, steps) {
  const optionGroups = targetConditionRequirementOptions(candidate);
  if (!optionGroups.length) return true;

  const target = targetForCandidate(context, candidate);
  // There is only one hunted prey: Hunt Prey on someone else earlier in the plan moves the mark.
  const markMoved = (requirement) => Boolean(TOKEN_MARK_STATE_KEYS[requirement]) && steps.some((step) =>
    candidateAppliedConditions(step).has(requirement) && !samePlannedTarget(context, candidate, step));
  return optionGroups.every((group) =>
    group.some((requirement) => targetHasRequiredState(context, target, requirement, candidate) && !markMoved(requirement))
    || steps.some((step) => plannedStepSatisfiesTargetCondition(context, candidate, step, group)),
  );
}


export function currentAttackRange(candidate) {
  const values = [
    candidate?.range?.max,
    candidate?.targetingProfile?.maxRange,
    candidate?.targetingProfile?.range,
    candidate?.range?.increment,
    candidate?.activityProfile?.strikeReach,
  ]
    .filter((value) => value !== null && value !== undefined && value !== "")
    .map(Number);
  const range = values.find((value) => Number.isFinite(value) && value >= 0);
  if (range !== undefined) return range;
  return candidate?.source === "strike" ? 5 : null;
}


export function targetConditionChainBonus(context, steps) {
  let bonus = 0;

  for (const payoff of steps) {
    const groups = targetConditionRequirementOptions(payoff);
    if (!groups.length) continue;

    const source = steps.find((step) =>
      step !== payoff
      && groups.some((group) => plannedStepSatisfiesTargetCondition(context, payoff, step, group)),
    );
    if (!source) continue;

    bonus += W.targetConditionChainBonus;
    if (isGrabRider(source)) bonus += W.grabRiderChainBonus;
  }

  return bonus;
}
