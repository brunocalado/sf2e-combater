/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
// The Starfinder 2e system's names. It is built from the same codebase as Pathfinder 2e, so its code
// API keeps CONFIG.PF2E, game.pf2e and the pf2e.* hooks, while its documents, settings, assets and
// compendium packs are under "sf2e".

export const SYSTEM_ID = "sf2e";

const EMPTY = Object.freeze({});

// The system's own flag scope on a document.
export function systemFlags(doc) {
  return doc?.flags?.[SYSTEM_ID] ?? EMPTY;
}

// "<system>.<key>" — the system's client/world setting key as passed in updateSetting hooks.
export function systemSettingKey(key) {
  return `${SYSTEM_ID}.${key}`;
}

export function systemAsset(path) {
  return `systems/${SYSTEM_ID}/${String(path).replace(/^\/+/, "")}`;
}

export function compendiumUuid(pack, itemId, documentName = "Item") {
  return `Compendium.${SYSTEM_ID}.${pack}.${documentName}.${itemId}`;
}
