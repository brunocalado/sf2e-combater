/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import {
  candidateAppliedConditions,
  candidateTraitSlugs,
  conditionSatisfies,
  currentAttackRange,
  isAttackAction,
  profileReach,
  samePlannedTarget,
  targetForCandidate,
} from "./rules.js";
import {
  appliesProne,
  isMoveAndStrike,
} from "./projections.js";
import { distanceForReach, footprintPathDistanceFeet, movementFootprintForToken, reachDistanceFeet } from "../../rules/token-geometry.js";
import { contextActorDocument } from "../actor-context.js";
import { attackReaches, isAttackByReach } from "../scoring/facts.js";
import { isRaiseAShieldStep, raisesShield } from "../action/raises-shield.js";
import { actorInBattleForm, isBattleFormStep } from "../../rules/battle-forms.js";

export const BASIC_MOVE_SLUGS = new Set(["crawl", "step", "stride"]);

const GENERIC_ATTACK_SLUGS = new Set(["trip", "grapple", "disarm", "shove", "reposition"]);
const PRONE_INCOMPATIBLE_MOVES = new Set(["stride", "step", "high-jump", "long-jump", "tumble-through"]);

export function includesStand(step) {
  const includes = Array.isArray(step?.activityProfile?.includes) ? step.activityProfile.includes : [];
  return step?.slug === "stand"
    || step?.activityProfile?.removesCondition === "prone"
    || includes.map((entry) => String(entry ?? "").toLowerCase()).includes("stand");
}

function isCrawl(step) {
  const includes = Array.isArray(step?.activityProfile?.includes) ? step.activityProfile.includes : [];
  return step?.slug === "crawl"
    || Number(step?.activityProfile?.crawlDistance) > 0
    || includes.map((entry) => String(entry ?? "").toLowerCase()).includes("crawl");
}

function requiresProneForCover(step) {
  return step?.slug === "take-cover" && step?.activityProfile?.requiresProneCover === true;
}

// Taking cover behind a tower shield needs it raised: already up, or Raise a Shield earlier this turn.
function towerCoverWithoutRaisedShield(context, candidate, steps) {
  if (candidate?.slug !== "take-cover" || candidate?.activityProfile?.towerShieldCover !== true) return false;
  if (context?.profile?.combatState?.raisedShieldActive === true) return false;
  return !steps.some(raisesShield);
}

// An activity that already Raises your Shield: a plain Raise a Shield alongside it is wasted.
function redundantRaiseShield(candidate, steps) {
  if (isRaiseAShieldStep(candidate)) return steps.some(raisesShield);
  return raisesShield(candidate) && steps.some(isRaiseAShieldStep);
}

// Take Cover's bonus ends when you leave your space or use an attack action, so nothing after it
// in the same turn may do either.
function breaksTakenCover(candidate) {
  const includes = (Array.isArray(candidate?.activityProfile?.includes) ? candidate.activityProfile.includes : [])
    .map((entry) => String(entry ?? "").toLowerCase());
  return isAttackAction(candidate)
    || BASIC_MOVE_SLUGS.has(candidate?.slug)
    || isMoveAndStrike(candidate)
    || includes.some((entry) => BASIC_MOVE_SLUGS.has(entry));
}

function stridesWithoutStanding(step) {
  if (includesStand(step)) return false;
  const profile = step?.activityProfile ?? {};
  if (PRONE_INCOMPATIBLE_MOVES.has(String(step?.slug ?? "").toLowerCase())) return true;
  if (Number(profile.strideCount) > 0) return true;
  const includes = Array.isArray(profile.includes) ? profile.includes.map((part) => String(part).toLowerCase()) : [];
  return includes.includes("stride") || includes.includes("step");
}

function profileSpeed(context) {
  const profile = context?.profile ?? context?.actor?.profile ?? {};
  const value = Number(profile.speed?.value ?? profile.speed ?? profile.landSpeed);
  return Number.isFinite(value) && value > 0 ? value : 25;
}

function targetNeedsRepeatedStride(context, candidate, attackPathAvailable = false) {
  if (attackPathAvailable) return false;
  if (candidate?.slug !== "stride" || candidate?.source !== "generic") return false;
  const target = targetForCandidate(context, candidate);
  const distance = Number(target?.distance);
  if (!Number.isFinite(distance)) return false;
  // On a real board the context is projected past earlier moves (it carries the planned square):
  // still out of reach means another Stride helps. Without geometry, fall back to Speed + reach.
  return context?.token?.plannedCenter
    ? distanceForReach(target, profileReach(context)) > profileReach(context)
    : distance > profileSpeed(context) + profileReach(context);
}

export function isRepeatablePlanningAction(context, candidate, attackPathAvailable = false) {
  if (targetNeedsRepeatedStride(context, candidate, attackPathAvailable)) return true;
  return candidate.source === "strike" || isRepeatableSwarmAttack(context, candidate);
}

// A swarm's 1-action damage ability (Swarming Bites) is its whole offense and has no frequency:
// it can use it every action, like a Strike.
function isRepeatableSwarmAttack(context, candidate) {
  if (Number(candidate?.actionCost) !== 1 || !["save-damage", "damage"].includes(candidate?.role)) return false;
  if (String(candidate?.source ?? "").startsWith("spell")) return false;
  const raw = contextActorDocument(context)?.system?.traits?.value;
  const traits = raw instanceof Set ? [...raw] : Array.isArray(raw) ? raw : [];
  if (!traits.includes("swarm")) return false;
  const item = candidate?.item;
  if (item?.system?.frequency) return false;
  return !/can['’]t use .* again|once per/i.test(String(item?.system?.description?.value ?? ""));
}

function isStanceAction(step) {
  const slug = String(step?.slug ?? "").toLowerCase();
  const name = String(step?.name ?? "").toLowerCase();
  const traits = Array.isArray(step?.traits) ? step.traits.map((trait) => String(trait).toLowerCase()) : [];
  return step?.activityProfile?.stance === true
    || traits.includes("stance")
    || slug.endsWith("-stance")
    || name.includes(" stance");
}

function endsAwayFromMelee(step) {
  const profile = step?.activityProfile ?? {};
  const targeting = step?.targetingProfile ?? {};
  return profile.retreatBeforeStrike === true
    || profile.retreatAfterStrike === true
    || targeting.retreatBeforeStrike === true
    || targeting.retreatAfterStrike === true;
}

function isMeleeOnlyAction(candidate) {
  const targeting = candidate?.targetingProfile ?? {};
  const range = currentAttackRange(candidate);
  return candidate?.requiresEnemyInReach === true
    || targeting.requiresEnemyInReach === true
    || targeting.reach === true
    || targeting.melee === true
    || targeting.meleeOnly === true
    || GENERIC_ATTACK_SLUGS.has(candidate?.slug)
    || (candidate?.source === "strike" && Number.isFinite(range) && range <= 5);
}

function reachesCurrentTarget(context, candidate) {
  if (!isAttackAction(candidate)) return false;

  const range = currentAttackRange(candidate);
  if (!Number.isFinite(range) || range < 0) return false;

  const target = targetForCandidate(context, candidate);
  const distance = Number(target?.distance);
  return Number.isFinite(distance) && attackReaches(candidate, target, range);
}

// A move-and-strike composite (e.g. "Stride -> Tentacle") has its own attackCenter -- the landing
// square its Stride repositions the actor to. The first such step's landing square, if any.
function firstAttackCenter(steps) {
  for (const step of steps) {
    const center = step?.activityProfile?.attackCenter;
    if (center) return center;
  }
  return null;
}

// A plain, independent attack candidate's (no attackCenter of its own) target may only be in range
// from the actor's CURRENT (pre-plan) position -- if a move-and-strike composite is or becomes
// part of the same plan, repositioning the actor elsewhere, this candidate's own target can become
// unreachable once that move actually happens. Also catches the same-target case where the move
// was sized for a LONGER-reaching action (e.g. a 10-ft-reach Tentacle) than this candidate has
// (e.g. a 5-ft generic maneuver like Grapple, which has no explicit range of its own) -- the two
// must not be assumed interchangeable just because they're aimed at the same enemy. Falls back to
// the actor's generic melee reach (profileReach) for candidates with no explicit range, matching
// how the candidate-generation/availability checks elsewhere already treat a bare maneuver's reach.
function plainCandidateUnreachableFromCenter(context, plainCandidate, attackCenter) {
  if (!isAttackAction(plainCandidate) || plainCandidate?.activityProfile?.attackCenter) return false;

  const target = targetForCandidate(context, plainCandidate);
  const targetCenter = target?.token?.center ?? target?.center;
  if (!target || !targetCenter) return false;

  const range = currentAttackRange(plainCandidate) ?? profileReach(context);
  if (!Number.isFinite(range) || range < 0) return false;

  const footprint = movementFootprintForToken(context?.token);
  const distance = isAttackByReach(plainCandidate)
    ? reachDistanceFeet(attackCenter, footprint, targetCenter, target, range)
    : footprintPathDistanceFeet(attackCenter, footprint, targetCenter, target);
  return !(Number.isFinite(distance) && distance <= range);
}

// Candidates can be combined in either order while a plan is built -- the move-and-strike
// composite might already be committed when a plain action is considered, or a plain action might
// already be committed when the composite is considered later. Check both directions.
function hasCommittedMoveTargetConflict(context, candidate, steps) {
  const candidateCenter = candidate?.activityProfile?.attackCenter;
  if (candidateCenter) {
    return steps.some((step) => plainCandidateUnreachableFromCenter(context, step, candidateCenter));
  }
  const committedCenter = firstAttackCenter(steps);
  if (!committedCenter) return false;
  return plainCandidateUnreachableFromCenter(context, candidate, committedCenter);
}

function appliesHeldCondition(candidate) {
  return [...candidateAppliedConditions(candidate)]
    .some((condition) => conditionSatisfies("grabbed", condition));
}

function hasSameTargetHoldConflict(context, candidate, steps) {
  if (!appliesHeldCondition(candidate)) return false;
  const candidateTarget = targetForCandidate(context, candidate);
  if (!candidateTarget) return false;
  return steps.some((step) =>
    appliesHeldCondition(step)
    && targetForCandidate(context, step)
    && samePlannedTarget(context, candidate, step),
  );
}

// Another Stride is progress while the target is still out of reach from where the earlier moves end
// (the context here is projected past them). A straight-line check against Speed alone missed walls:
// the path around them is longer than the distance, so one Stride rarely gets there.
function canPairRepeatedStride(context, candidate, steps, attackPathAvailable = false) {
  if (attackPathAvailable || candidate?.slug !== "stride" || candidate?.source !== "generic") return false;
  if (!steps.every((step) => !BASIC_MOVE_SLUGS.has(step?.slug) || step?.slug === "stride")) return false;
  return targetNeedsRepeatedStride(context, candidate, attackPathAvailable);
}

export function hasAttackPathAvailable(context, candidates) {
  // Only an attack that can actually be made: an unreachable or blocked composite isn't a path.
  return candidates.some((candidate) =>
    candidate?.available !== false && !candidate?.needsApproach && Number(candidate?.score) > 0
    && isAttackAction(candidate)
    && (reachesCurrentTarget(context, candidate) || isMoveAndStrike(candidate)),
  );
}

// In a polymorph battle form only the form's own Strikes are legal: no spells (Dismiss and a form spell
// aside), no manipulate actions, no reloads or draws, and no ranged or thrown weapon Strikes. A worn
// form's live Strikes are already the form's own, so only a form planned this turn limits Strikes.
function forbiddenInBattleForm(step, plannedForm) {
  if (isBattleFormStep(step) || step?.slug === "dismiss") return false;
  const profile = step?.activityProfile ?? {};
  const traits = candidateTraitSlugs(step);
  if (step?.source === "strike") {
    if (!plannedForm) return false;
    return step?.isRanged === true || Number(step?.range?.increment) > 0 || step?.altUsage === "thrown"
      || traits.some((trait) => trait.startsWith("thrown"));
  }
  const isSpell = String(step?.source ?? "").startsWith("spell") || step?.item?.type === "spell"
    || step?.isCantrip === true || profile.spell === true;
  return isSpell || traits.includes("manipulate") || step?.executable === "reload-weapon" || step?.executable === "draw-weapon"
    || profile.reload === true || profile.drawsWeapon === true
    || (profile.includesStrike === true && (Number(step?.range?.increment) > 0 || step?.isRanged === true));
}

function battleFormForbids(context, candidate, steps) {
  const worn = actorInBattleForm(context?.profile ?? context?.actor?.profile);
  if (isBattleFormStep(candidate)) {
    // The planner orders a form before the Strikes it replaces, so a form joining a plan with a Strike
    // also lands before every step that cannot be done in it.
    if (worn || !steps.some((step) => step?.source === "strike" || step?.activityProfile?.includesStrike === true)) return false;
    return steps.some((step) => forbiddenInBattleForm(step, true));
  }
  const plannedForm = steps.some(isBattleFormStep);
  if (!plannedForm && !worn) return false;
  return forbiddenInBattleForm(candidate, plannedForm);
}

export function hasPlanConflict(context, candidate, steps, attackPathAvailable = false) {
  if (battleFormForbids(context, candidate, steps)) return true;
  // A two-handed weapon let go of this turn (to Battle Medicine) can't Strike until regripped.
  if (candidate?.source === "strike" && steps.some((step) => step?.releasesGrip === true)) {
    const profile = context?.profile ?? context?.actor?.profile ?? {};
    const gripped = profile.twoHandGripWeaponIds ?? [];
    if (gripped.includes(candidate?.item?.id)) return true;
    // Which one-handed weapon was dropped isn't tracked: none of them Strikes again this turn.
    if (!gripped.length && (profile.droppableWeaponIds ?? []).includes(candidate?.item?.id)) return true;
  }
  if (towerCoverWithoutRaisedShield(context, candidate, steps)) return true;
  if (redundantRaiseShield(candidate, steps)) return true;
  if (steps.some((step) => step?.slug === "take-cover") && breaksTakenCover(candidate)) return true;
  if (candidate?.variantGroup && steps.some((step) => step?.variantGroup === candidate.variantGroup)) {
    return true;
  }

  // A drawn weapon stays in hand: drawing the same rapier twice wastes an action (thrown weapons
  // draw another one, so they can repeat).
  // A thrown weapon only needs drawing again once the plan has actually thrown it.
  const drawnItemId = (step) => (step?.activityProfile?.drawsWeapon === true ? step?.item?.id ?? null : null);
  const thrownItem = (step, id) => (step?.item?.id ?? null) === id
    && (step?.altUsage === "thrown" || Number(step?.range?.increment) > 0);
  // Hands: every weapon drawn this turn (that isn't thrown away again) needs a free hand; a third
  // Draw with both hands full is impossible.
  const handsFree = Number(context?.profile?.handsFree ?? context?.actor?.profile?.handsFree);
  if (Number.isFinite(handsFree) && candidate?.activityProfile?.drawsWeapon === true) {
    const handsOf = (step) => Math.max(1, Number(step?.item?.system?.usage?.hands ?? step?.item?.hands) || 1);
    const kept = [...steps, candidate].filter((step) => step?.activityProfile?.drawsWeapon === true
      && !(step?.altUsage === "thrown" || Number(step?.range?.increment) > 0 && candidateTraitSlugs(step).some((trait) => trait.startsWith("thrown"))));
    const ids = new Set();
    const needed = kept.reduce((total, step) => {
      const id = step?.item?.id ?? step?.id;
      if (ids.has(id)) return total;
      ids.add(id);
      return total + handsOf(step);
    }, 0);
    if (needed > handsFree) return true;
  }
  const drawn = drawnItemId(candidate);
  if (drawn && steps.some((step) => drawnItemId(step) === drawn)
    && !steps.some((step) => thrownItem(step, drawn))) return true;

  // A stowed weapon's Strike only exists once this plan has drawn it.
  if (candidate?.requiresDrawnWeaponId
    && !steps.some((step) => step?.activityProfile?.drawsWeapon === true && (step?.item?.id ?? null) === candidate.requiresDrawnWeaponId)) return true;

  // A fist right after drawing a weapon: Strike with the weapon you just drew instead.
  const isFist = (step) => step?.item?.slug === "basic-unarmed" || step?.item?.id === "xxPF2ExUNARMEDxx";
  const drewWeapon = (step) => step?.activityProfile?.drawsWeapon === true
    || (step?.activityProfile?.includes ?? []).includes("draw");
  if (isFist(candidate) && steps.some(drewWeapon)) return true;

  // One flourish per turn.
  const isFlourish = (step) => candidateTraitSlugs(step).includes("flourish");
  if (isFlourish(candidate) && steps.some(isFlourish)) return true;

  // SF2e solarian: Attune once per round; a Solar Flare in another aspect needs that Attune earlier in
  // the plan; and once the plan switches aspect, the current aspect's attuned Strikes are gone.
  const attuneAspect = (step) => (step?.activityProfile?.attune === true ? step.activityProfile.attuneAspect : null);
  if (attuneAspect(candidate) && steps.some(attuneAspect)) return true;
  if (candidate?.requiresAttunement && !steps.some((step) => attuneAspect(step) === candidate.requiresAttunement)) return true;
  const currentAttunedStrike = (step) => !step?.requiresAttunement && candidateTraitSlugs(step).includes("attuned");
  if ((attuneAspect(candidate) && steps.some(currentAttunedStrike)) || (currentAttunedStrike(candidate) && steps.some((step) => attuneAspect(step) && !step.activityProfile?.fromUnattuned))) return true;

  // SF2e envoy: one directive per round (Get 'Em!, plain or Lead by Example).
  const isDirective = (step) => step?.activityProfile?.getEm === true || candidateTraitSlugs(step).includes("directive");
  if (isDirective(candidate) && steps.some(isDirective)) return true;

  // SF2e unwieldy: the weapon attacks once per round (one Strike, Area Fire or Auto-Fire).
  const unwieldyWeaponId = (step) => {
    const item = step?.weaponItem ?? step?.item ?? step?.strike?.item ?? null;
    const traits = item?.system?.traits?.value;
    return Array.isArray(traits) && traits.includes("unwieldy") && step?.attackTrait ? (item.id ?? item.uuid ?? null) : null;
  };
  const unwieldyId = unwieldyWeaponId(candidate);
  if (unwieldyId && steps.some((step) => unwieldyWeaponId(step) === unwieldyId)) return true;

  if (includesStand(candidate) && steps.some(includesStand)) {
    return true;
  }

  if (isStanceAction(candidate) && steps.some(isStanceAction)) {
    return true;
  }

  if (
    (includesStand(candidate) && steps.some((step) => isCrawl(step) || requiresProneForCover(step)))
    || ((isCrawl(candidate) || requiresProneForCover(candidate)) && steps.some(includesStand))
  ) {
    return true;
  }

  if (
    BASIC_MOVE_SLUGS.has(candidate.slug)
    && steps.some((step) => BASIC_MOVE_SLUGS.has(step.slug))
    && !canPairRepeatedStride(context, candidate, steps, attackPathAvailable)
  ) {
    return true;
  }

  if (
    (appliesProne(candidate) && steps.some(stridesWithoutStanding))
    || (stridesWithoutStanding(candidate) && steps.some(appliesProne))
  ) {
    return true;
  }

  if (
    (appliesProne(candidate) && steps.some(isAttackAction))
    || (isAttackAction(candidate) && steps.some(appliesProne))
  ) {
    return true;
  }

  const basicMove = BASIC_MOVE_SLUGS.has(candidate.slug);
  const moveStrike = isMoveAndStrike(candidate);
  if (
    (basicMove && steps.some(isMoveAndStrike))
    || (moveStrike && steps.some((step) => BASIC_MOVE_SLUGS.has(step.slug)))
  ) {
    return true;
  }

  const candidateEndsAway = endsAwayFromMelee(candidate);
  const existingEndsAway = steps.some(endsAwayFromMelee);
  const candidateMeleeOnly = isMeleeOnlyAction(candidate);
  const existingMeleeOnly = steps.some(isMeleeOnlyAction);
  if (
    (existingEndsAway && candidateMeleeOnly)
    || (candidateEndsAway && existingMeleeOnly)
  ) {
    return true;
  }

  // "Don't walk if the attack already reaches" -- except for an approach candidate, which only
  // reaches on the projected board *because of* that move.
  if (
    (basicMove && steps.some((step) => !step.needsApproach && reachesCurrentTarget(context, step)))
    // A Stride that brought an approach step into reach served that step.
    || (!candidate.needsApproach && reachesCurrentTarget(context, candidate)
      && steps.some((step) => BASIC_MOVE_SLUGS.has(step.slug))
      && !steps.some((step) => step.needsApproach))
  ) {
    return true;
  }

  if (hasCommittedMoveTargetConflict(context, candidate, steps)) {
    return true;
  }

  return hasSameTargetHoldConflict(context, candidate, steps);
}
