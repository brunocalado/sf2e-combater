/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { entityKey as targetKey } from "../../foundry-data.js";
import { slugify } from "../../engine/action/text.js";
import { canAttackTarget, contextEnemies } from "../../engine/target-pool.js";
import {
  actionCanReach,
  centerPoint,
  distanceFromCenterToTarget,
  reachableAttackCenters,
  targetThreatReach,
} from "../action/reach.js";
import { compareTacticalCenters } from "../../rules/battlefield-analysis.js";
import { aggroTargetValue } from "../../rules/aggro.js";
import { t } from "../../i18n.js";
import {
  contextProfile,
  movementBlockingCondition,
  movementRange,
  uniqueTargets,
} from "../action/reader-helpers.js";
import {
  candidateAverageDamage,
  isRangedStrike,
  rangedStrikeReach,
} from "./tactic-helpers.js";

function rangedRetreatStrikePlan(context, profile, strike) {
  if (!isRangedStrike(strike)) return null;

  const origin = centerPoint(context?.token);
  const reach = rangedStrikeReach(strike);
  const speed = movementRange(profile);
  if (!origin || reach <= 5 || speed <= 0) return null;

  for (const target of uniqueTargets(context)) {
    if (!actionCanReach(strike, target)) continue;

    const threatReach = targetThreatReach(target);
    const currentDistance = distanceFromCenterToTarget(context, origin, target, threatReach);
    if (!Number.isFinite(currentDistance) || currentDistance > threatReach) continue;

    const escapes = reachableAttackCenters(context, target, speed, reach, { ranged: true })
      .filter((center) => distanceFromCenterToTarget(context, center, target, threatReach) > threatReach)
      // A "retreat" that ends where it began is no retreat.
      .filter((center) => Math.hypot(Number(center.x) - Number(origin.x), Number(center.y) - Number(origin.y)) > 1);
    // Prefer a square out of every foe's reach, not just the one being escaped.
    const clear = escapes.filter((center) => contextEnemies(context).every((enemy) => enemy === target || !canAttackTarget(enemy)
      || !(distanceFromCenterToTarget(context, center, enemy, targetThreatReach(enemy)) <= targetThreatReach(enemy))));
    const attackCenter = (clear.length ? clear : escapes)
      .toSorted((left, right) => {
        const tactical = compareTacticalCenters(context, left, right, { target, preferFartherFromTarget: true });
        if (tactical !== 0) return tactical;
        const leftDistance = distanceFromCenterToTarget(context, left, target);
        const rightDistance = distanceFromCenterToTarget(context, right, target);
        if (leftDistance !== rightDistance) return rightDistance - leftDistance;
        return (left.cost ?? Infinity) - (right.cost ?? Infinity);
      })[0] ?? null;

    if (attackCenter) return { target: shotTarget(context, strike, attackCenter, reach, target), escaping: target, attackCenter, threatReach };
  }

  return null;
}

// Who to escape and whom to shoot are different questions: from the new square, shoot whoever the
// aggro model ranks highest among the enemies the Strike reaches (the escaped one by default).
function shotTarget(context, strike, center, reach, escaping) {
  let best = escaping;
  let bestValue = aggroTargetValue(context, strike, "damage", escaping);
  for (const target of uniqueTargets(context)) {
    if (target === escaping || !canAttackTarget(target)) continue;
    if (!(distanceFromCenterToTarget(context, center, target) <= reach)) continue;
    const value = aggroTargetValue(context, strike, "damage", target);
    if (value > bestValue) { best = target; bestValue = value; }
  }
  return best;
}

export function readRangedRetreatStrikeActivities(context, readyStrikes) {
  const profile = contextProfile(context);
  if (movementBlockingCondition(profile, { slug: "stride" })) return [];

  const seenTargets = new Set();
  return readyStrikes.flatMap((strike) => {
    const plan = rangedRetreatStrikePlan(context, profile, strike);
    if (!plan) return [];
    const { target, escaping, attackCenter, threatReach } = plan;

    const targetKeyValue = targetKey(target);
    if (targetKeyValue && seenTargets.has(targetKeyValue)) return [];
    if (targetKeyValue) seenTargets.add(targetKeyValue);

    const reach = rangedStrikeReach(strike);
    const slug = slugify(strike.name ?? strike.slug ?? "strike");
    return [{
      id: `stride-away-strike-${strike.id ?? slug}`,
      name: t("Action.StrideAwayStrike", "Stride Away -> {strike}", { strike: strike.name }),
      slug: `stride-away-strike-${slug}`,
      actionCost: 2,
      actionType: "action",
      source: "system-inferred",
      confidence: "medium",
      executable: "open-item",
      detected: true,
      available: true,
      item: strike.item ?? null,
      averageDamage: candidateAverageDamage(strike) || null,
      // An empty reload weapon: the planner charges its Reload before this shot.
      ...(strike.startsUnloaded ? { startsUnloaded: true } : {}),
      preferredTarget: target,
      role: "mobility-attack",
      activityProfile: {
        includes: ["stride", "strike"],
        includesStrike: true,
        retreatBeforeStrike: true,
        strideCount: 1,
        strikeReach: reach,
        threatReach,
        attackCenter,
      },
      targetingProfile: {
        enemy: true,
        reachAfterMove: true,
        retreatBeforeStrike: true,
        preferredTargetId: target.id ?? null,
        preferredTargetName: target.name ?? null,
      },
      attackTrait: true,
      setupFor: [],
      reasons: [escaping === target
        ? t("Reason.StrideAwayStrike", "Stride away from {target}, then Strike with {strike}.", { target: target.name, strike: strike.name })
        : t("Reason.StrideAwayStrikeOther", "Stride away from {escaping}, then Strike {target} with {strike}.", { escaping: escaping.name, target: target.name, strike: strike.name })],
    }];
  });
}
