/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
// Starfinder 2e automation layer (replaces sf2e-anachronism-automation). Each feature adds its
// register call below.
import { registerAmmoCard } from "./ammo-card.js";
import { registerBatteryRecharge } from "./battery-recharge.js";
import { registerEnvironmentalProtection } from "./environmental-protection.js";
import { registerForceField } from "./force-field.js";
import { registerKillSteal } from "./kill-steal.js";
import { registerUnseenInArea } from "./unseen-in-area.js";
import { registerVitalityRecharge } from "./vitality-network.js";

export function registerSf2eAutomation() {
  registerVitalityRecharge();
  registerForceField();
  registerEnvironmentalProtection();
  registerBatteryRecharge();
  registerUnseenInArea();
  registerAmmoCard();
  // Not passive (no writes): it gates an existing prompt, so it runs even with the upstream module on.
  registerKillSteal();
}
