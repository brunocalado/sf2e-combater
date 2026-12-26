/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { MODULE_ID } from "../constants.js";
import { SYSTEM_ID } from "../system.js";

// Flag scopes whose values feed the panel (the system, Foundry core and this module). A change
// that only writes another module's flags cannot change a plan.
export const PANEL_FLAG_SCOPES = new Set([MODULE_ID, "core", SYSTEM_ID]);

const BOOKKEEPING_KEYS = new Set(["_id", "_stats"]);
const FRAME_FALLBACK_MS = 50;

function flagScopes(key, value) {
  if (key === "flags") return value && typeof value === "object" ? Object.keys(value) : null;
  if (key.startsWith("flags.")) return [key.split(".")[1]];
  return null;
}

export function changeOnlyTouchesForeignFlags(changed, scopes = PANEL_FLAG_SCOPES) {
  if (!changed || typeof changed !== "object") return false;
  const entries = Object.entries(changed).filter(([key]) => !BOOKKEEPING_KEYS.has(key));
  if (!entries.length) return false;
  return entries.every(([key, value]) => {
    const touched = flagScopes(key, value);
    return Boolean(touched?.length) && touched.every((scope) => !scopes.has(scope));
  });
}

export function nextAnimationFrame(host = globalThis) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    if (typeof host.requestAnimationFrame === "function") host.requestAnimationFrame(finish);
    host.setTimeout?.(finish, typeof host.requestAnimationFrame === "function" ? FRAME_FALLBACK_MS : 0);
    if (typeof host.setTimeout !== "function" && typeof host.requestAnimationFrame !== "function") finish();
  });
}

export function createFrameCoalescer(run, { frame = nextAnimationFrame } = {}) {
  let pending = null;
  let background = true;
  return (options = {}) => {
    background &&= options.background === true;
    pending ??= frame().then(() => {
      const runOptions = { background };
      pending = null;
      background = true;
      return run(runOptions);
    });
    return pending;
  };
}

// A queued background refresh is already satisfied when a full refresh render began after the last
// change that queued it: that render read the newer state. Step execution refreshes the panel
// itself right after writing its own flags, so the debounced echo of those writes would rebuild
// the same plan a second time.
export function queuedRefreshAlreadyCovered(panel, lastChangeAt) {
  const renderedAt = Number(panel?._refreshRenderStartedAt);
  return Number.isFinite(renderedAt) && Number.isFinite(lastChangeAt) && renderedAt > lastChangeAt;
}

// The system stamps these on a combatant as turns pass. Nothing Combater shows reads them, and every
// client sees the write right after the turn change already refreshed its panel.
const TURN_BOOKKEEPING_FLAGS = new Set(["roundOfLastTurn", "roundOfLastTurnEnd"]);

export function combatantChangeIsTurnBookkeeping(changed) {
  if (!changed || typeof changed !== "object") return false;
  const entries = Object.entries(changed).filter(([key]) => !BOOKKEEPING_KEYS.has(key));
  if (!entries.length) return false;
  return entries.every(([key, value]) => {
    const scopeKey = `flags.${SYSTEM_ID}`;
    if (key.startsWith(`${scopeKey}.`)) return TURN_BOOKKEEPING_FLAGS.has(key.slice(scopeKey.length + 1));
    if (key === scopeKey) return value && typeof value === "object" && Object.keys(value).every((flag) => TURN_BOOKKEEPING_FLAGS.has(flag));
    if (key !== "flags" || !value || typeof value !== "object") return false;
    const scopes = Object.entries(value);
    return scopes.length > 0 && scopes.every(([scope, flags]) => scope === SYSTEM_ID && flags && typeof flags === "object"
      && Object.keys(flags).length > 0 && Object.keys(flags).every((flag) => TURN_BOOKKEEPING_FLAGS.has(flag)));
  });
}

export function panelRefreshDeferred(panel) {
  return panel?.minimized === true;
}
