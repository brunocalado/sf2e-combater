/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { t } from "../../i18n.js";

function snapshotEntries(snapshot) {
  return snapshot && typeof snapshot === "object" ? Object.entries(snapshot) : [];
}

export function snapshotMatches(current, expected) {
  const entries = snapshotEntries(expected);
  if (!entries.length) return true;
  return entries.every(([key, value]) => Object.is(current?.[key], value));
}

export function addRevertConflictWarning(warnings, label) {
  warnings?.push?.(t(
    "Revert.StateChanged",
    "Skipped undo for {label}: state changed after execution.",
    { label },
  ));
}

// Restores only when the current state still equals what execution produced. An op whose result
// couldn't be read (a move with no resolved end, a condition without a value) has no expectedAfter
// and is undone as is.
export function canRestoreSnapshot({ current, expectedAfter, warnings, label }) {
  if (!snapshotEntries(expectedAfter).length) return true;
  if (snapshotMatches(current, expectedAfter)) return true;
  addRevertConflictWarning(warnings, label);
  return false;
}
