/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { readCombatContext } from "../../state/combat-context.js";

// True while a step runs or waits for the GM, a canvas picker is open or a dialog asks about a step.
// Each writes its answer to the panel's context, so the next creature would get it.
export function panelHoldsCreature(panel) {
  return Boolean(panel._stepsInFlight?.size || panel._openChoices || panel._destinationPicker || panel._areaPicker);
}

// Who the panel shows: the selected token, then the choice it stores, then the current turn.
export function readPanelCombatContext(panel) {
  const options = { combatant: panel._selectedCombatant, exact: panel.fixedCombatant === true };
  const shown = panel._context;
  if (!options.exact && !panel._keepCombatant && panelHoldsCreature(panel)) {
    // From its own encounter, even when another one is on screen by now.
    const combat = globalThis.game?.combats?.get?.(shown?.combat?.id);
    const combatant = combat?.combatants?.get?.(shown?.combatant?.id);
    if (combatant) return readCombatContext(panel.refreshSource, { combat, combatant });
  }
  return readCombatContext(panel.refreshSource, options);
}
