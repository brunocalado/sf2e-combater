/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import {
  readStrideMultiattackActivities,
  readStrideStrikeActivities,
} from "./stride-reader.js";
import { readRangedRetreatStrikeActivities } from "./retreat-reader.js";
import { readFlankStrikeActivities } from "./flank-reader.js";
import { readSkirmishKiteActivities } from "./kite-reader.js";
import { readStrikeStepAwayActivities } from "./step-away-reader.js";
import { readRetreatMoveActivities } from "./retreat-move-reader.js";

export function readPositionalMovementActions(context, readyStrikes, generatedActivities, spells = []) {
  const actions = [
    ...readStrideStrikeActivities(context, readyStrikes),
    ...readStrideMultiattackActivities(context, generatedActivities, readyStrikes),
    ...readRangedRetreatStrikeActivities(context, readyStrikes),
    ...readSkirmishKiteActivities(context, readyStrikes, spells),
    ...readFlankStrikeActivities(context, readyStrikes),
    ...readStrikeStepAwayActivities(context, readyStrikes),
    ...readRetreatMoveActivities(context),
  ];
  const movementAction = context?.profile?.movementAction ?? context?.actor?.profile?.movementAction;
  if (!movementAction) return actions;
  return actions.map((action) => Number(action?.activityProfile?.strideCount) > 0
    ? { ...action, movementAction }
    : action);
}
