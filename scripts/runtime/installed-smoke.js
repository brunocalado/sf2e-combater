/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { SYSTEM_ID } from "../system.js";

function versionParts(value) {
  return String(value ?? "")
    .split(/[.+-]/, 3)
    .map((part) => Number.parseInt(part, 10))
    .map((part) => (Number.isFinite(part) ? part : 0));
}

function compareVersions(left, right) {
  const a = versionParts(left);
  const b = versionParts(right);
  for (let index = 0; index < Math.max(a.length, b.length, 3); index += 1) {
    const delta = (a[index] ?? 0) - (b[index] ?? 0);
    if (delta) return Math.sign(delta);
  }
  return 0;
}

function supports(version, compatibility = {}) {
  if (compatibility.minimum && compareVersions(version, compatibility.minimum) < 0) return false;
  if (compatibility.maximum && compareVersions(version, compatibility.maximum) > 0) return false;
  return true;
}

function includes(source, text) {
  return String(source ?? "").includes(text);
}

/** Inspect installed Foundry and sf2e artifacts against every version-sensitive contract we consume. */
export function inspectInstalledRuntimeContract({
  moduleManifest,
  foundryManifest,
  systemManifest,
  foundryTokenSource,
  systemSource,
} = {}) {
  const foundryVersion = String(foundryManifest?.version ?? "");
  const systemVersion = String(systemManifest?.version ?? "");
  const systemRelationship = (moduleManifest?.relationships?.systems ?? [])
    .find((relationship) => relationship?.id === systemManifest?.id);
  const contracts = Object.freeze({
    nativeMovement: includes(foundryTokenSource, "async move(waypoints"),
    recordedMovementUndo: includes(foundryTokenSource, "async revertRecordedMovement(movementId)"),
    movementMeasurement: includes(foundryTokenSource, "measureMovementPath(waypoints"),
    movementHook: includes(foundryTokenSource, 'Hooks.callAll("moveToken"'),
    pf2eActionLookup: includes(systemSource, "game.pf2e.actions.get("),
    pf2eActionUse: includes(systemSource, ".use({"),
    spellCast: includes(systemSource, ".entry.cast("),
    spellSlotState: includes(systemSource, "setSlotExpendedState("),
    itemMacro: includes(systemSource, "rollItemMacro("),
  });
  const foundrySupported = Boolean(foundryVersion)
    && supports(foundryVersion, moduleManifest?.compatibility);
  const systemSupported = systemManifest?.id === SYSTEM_ID
    && Boolean(systemVersion)
    && supports(systemVersion, systemRelationship?.compatibility);
  const failures = [];
  if (!foundrySupported) failures.push(`Installed Foundry ${foundryVersion || "unknown"} is outside module compatibility.`);
  if (!systemSupported) failures.push(`Installed sf2e ${systemVersion || "unknown"} is outside module compatibility.`);
  for (const [contract, available] of Object.entries(contracts)) {
    if (!available) failures.push(`Installed runtime contract is missing: ${contract}.`);
  }
  return Object.freeze({
    ok: failures.length === 0,
    foundry: Object.freeze({ version: foundryVersion, supported: foundrySupported }),
    system: Object.freeze({ version: systemVersion, supported: systemSupported }),
    contracts,
    failures: Object.freeze(failures),
  });
}
