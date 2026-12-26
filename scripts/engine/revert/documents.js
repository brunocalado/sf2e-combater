/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
function confirmedRemoved(collection, id) {
  return Boolean(collection?.get) && id != null && !collection.get(id);
}

async function deleteEffect(effectUuid) {
  if (!effectUuid || typeof globalThis.fromUuid !== "function") return;
  try {
    const effect = await globalThis.fromUuid(effectUuid);
    if (typeof effect?.delete !== "function") return;
    if (confirmedRemoved(effect.parent?.items, effect.id)) return;
    await effect.delete();
  } catch (_error) {
    // Best-effort: the timer effect may already be gone.
  }
}

export async function revertEffect(op) {
  await deleteEffect(op?.effectUuid);
}

// The region goes before its timer effect: when that effect goes, the GM's client deletes the region too
// (main.js), and the second delete of the two would fail. The effect goes even if the region can't.
export async function revertRegion(op) {
  try {
    await deleteRegion(op);
  } finally {
    await deleteEffect(op?.effectUuid);
  }
}

async function deleteRegion(op) {
  const scene = (op?.sceneId && globalThis.game?.scenes?.get?.(op.sceneId))
    ?? globalThis.canvas?.scene
    ?? null;
  if (!op?.regionId || !scene) return;
  if (confirmedRemoved(scene.regions, op.regionId)) return;
  if (typeof scene.deleteEmbeddedDocuments === "function") {
    await scene.deleteEmbeddedDocuments("Region", [op.regionId]);
    return;
  }
  const region = scene.regions?.get?.(op.regionId);
  if (typeof region?.delete === "function") {
    await region.delete();
    return;
  }
  throw new Error("region deletion API is unavailable");
}

export async function revertChat(op) {
  const id = op?.messageId;
  if (!id) return;
  const message = globalThis.game?.messages?.get?.(id) ?? null;
  // A player may undo a step the GM ran, but the server lets them delete only their own cards.
  if (message?.canUserModify?.(globalThis.game.user, "delete") === false) throw new Error("only the GM can delete this card");
  if (typeof message?.delete === "function") {
    await message.delete();
    return;
  }
  if (typeof globalThis.ChatMessage?.deleteDocuments === "function") {
    await globalThis.ChatMessage.deleteDocuments([id]);
    return;
  }
  throw new Error("chat message could not be deleted");
}
