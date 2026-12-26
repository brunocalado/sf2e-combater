/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { COMMON_ACTIONS } from './class-actions/common.js';
import { ENVOY_ACTIONS } from './class-actions/envoy.js';
import { OPERATIVE_ACTIONS } from './class-actions/operative.js';

export const CUSTOM_ACTION_TACTICS = [...COMMON_ACTIONS, ...ENVOY_ACTIONS, ...OPERATIVE_ACTIONS];

export function findCustomActionTactics(slug) {
  return CUSTOM_ACTION_TACTICS.find((entry) => entry.slug === slug) ?? null;
}

export const CUSTOM_ACTIONS = CUSTOM_ACTION_TACTICS;
export const findCustomAction = findCustomActionTactics;
