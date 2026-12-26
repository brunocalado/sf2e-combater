/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
// An Area Fire or Auto-Fire rolled from the character sheet spends nothing: the system doesn't, and the
// sheet places no area, so only the player knows how many creatures were in it. Its card gets a button
// that spends the ammunition, with undo. The cards of planned shots never do: the plan spends for them.
import { AMMO_FLAG, MODULE_ID, TOOLKIT_ID } from "../../../constants.js";
import { t } from "../../../i18n.js";
import { systemFlags } from "../../../system.js";
import { ammoRevertOp, ammoSnapshot, spendRounds, spendsAreaAmmo, totalRounds } from "../../../engine/execution/ammo.js";
import { areaShotCost, plannedShots } from "../../../engine/execution/area-fire.js";
import { revertAmmo } from "../../../engine/revert/item-resources.js";
import { AREA_FIRE_TYPES, areaFireExpend } from "../../../readers/area-fire-reader.js";
import { EXPEND_AMMO_MODULE_ID } from "./coexistence.js";

const PART_CLASS = `${MODULE_ID}-ammo`;

const ammoFlag = (message) => message.flags[MODULE_ID]?.[AMMO_FLAG];

export function markPlannedCard(message) {
  const context = systemFlags(message).context;
  if (!AREA_FIRE_TYPES.has(context?.type) || !plannedShots.delete(context.identifier)) return;
  message.updateSource({ flags: { [MODULE_ID]: { [AMMO_FLAG]: { by: "plan" } } } });
}

// One user per card. A flag has no compare-and-set: with two, both could spend for the same card.
function isPresser(message, actor) {
  const { author } = message;
  return author?.active && actor.testUserPermission(author, "OWNER") ? author.isSelf : game.users.activeGM?.isSelf === true;
}

// The weapon whose ammunition this user may spend or return from this card, or null.
export function pressableWeapon(message) {
  const { context, origin } = systemFlags(message);
  const actor = message.speakerActor;
  const weapon = actor?.items.get(String(context?.identifier).split(".")[0]);
  // The card of a deleted unlinked token falls back to the world actor, whose weapon has the same id.
  if (!weapon || weapon.uuid !== origin?.uuid || !spendsAreaAmmo(weapon) || !isPresser(message, actor)) return null;
  const spent = ammoFlag(message);
  // Spent with that module before it was turned off: a press here would charge the shot twice.
  if (!spent) return message.flags[EXPEND_AMMO_MODULE_ID]?.expended ? null : weapon;
  // The card's author can write any flag on it, and an op says which items to delete and create. Followed
  // only on this card's weapon, and only when its author could make those writes without this client's help.
  const trusted = !spent.op || (spent.op.weaponUuid === weapon.uuid && actor.testUserPermission(message.author, "OWNER"));
  return spent.by === "card" && trusted ? weapon : null;
}

async function askCreatures() {
  const field = new foundry.data.fields.NumberField({ min: 0, integer: true, label: t("Sf2e.AmmoCard.Creatures", "Creatures in the area") });
  const response = await foundry.applications.api.DialogV2.input({
    classes: [MODULE_ID, TOOLKIT_ID, "sf-window", "themed", "theme-dark"],
    window: { title: t("Sf2e.AmmoCard.Spend", "Spend ammunition"), icon: "fa-solid fa-gun" },
    content: field.toFormGroup({ stacked: true }, { name: "creatures", value: game.user.targets.size }).outerHTML,
    ok: { label: t("Sf2e.AmmoCard.Spend", "Spend ammunition"), icon: "fa-solid fa-gun", class: "sf-btn is-primary" },
    rejectClose: false,
  });
  const creatures = response?.creatures;
  return Number.isInteger(creatures) && creatures >= 0 ? creatures : null;
}

const warn = (text) => ui.notifications.warn(text);

async function spend(message) {
  const { type } = systemFlags(message).context;
  const creatures = type === "auto-fire" ? await askCreatures() : 1;
  // Read after the dialog: the weapon, the card or who may press it can change while it is open.
  const weapon = creatures === null ? null : pressableWeapon(message);
  if (!weapon || ammoFlag(message)) return;
  const { actor } = weapon;
  const loaded = totalRounds(weapon);
  const due = Math.min(areaShotCost({ actor, weapon, type, creatures, hasPrimary: false }).rounds, loaded);
  if (!due && creatures) {
    warn(t("Avail.NotEnoughAmmo", "Not enough ammunition loaded ({rounds} of {expend}).", { rounds: loaded, expend: areaFireExpend(weapon, type, actor) }));
    return;
  }

  const before = ammoSnapshot(weapon);
  let spent = 0;
  try {
    spent = await spendRounds(actor, weapon.id, due);
  } catch (error) {
    console.error(`${MODULE_ID} | The ammunition of ${weapon.name} could not be updated`, error);
  }
  // Some stacks may have been lowered before a failure: the card records what really left.
  const op = ammoRevertOp(before, ammoSnapshot(actor.items.get(weapon.id)));
  if (spent < due) warn(t("Exec.AmmoNotUpdated", "The ammunition could not be updated. Adjust it on the sheet."));
  if (due && !op) return;
  try {
    // Nothing comes back when another module refuses the update.
    if (!await message.setFlag(MODULE_ID, AMMO_FLAG, { by: "card", rounds: op?.rounds ?? 0, op })) throw new Error(t("Sf2e.AmmoCard.NotSaved", "the card was not updated"));
  } catch (error) {
    const warnings = [];
    if (op) await revertAmmo(op, { warnings });
    warnings.forEach(warn);
    throw error;
  }
}

async function undo(message) {
  const { op } = ammoFlag(message);
  const warnings = [];
  if (op) await revertAmmo(op, { warnings });
  if (warnings.length) warnings.forEach(warn);
  else await message.unsetFlag(MODULE_ID, AMMO_FLAG);
}

// Weapons with a press at work. The lock is not on the button: a card is drawn once per surface (log,
// notification, pop-out) and again on every update. It is not on the card either: two shots of one weapon
// pressed together would lower the same stack from the same count, and one of them would cost nothing.
const working = new Set();

async function press(message, work) {
  const weaponUuid = pressableWeapon(message)?.uuid;
  if (weaponUuid && !working.has(weaponUuid)) {
    working.add(weaponUuid);
    try {
      await work(message);
    } catch (error) {
      console.error(`${MODULE_ID} | The ammunition button failed`, error);
      ui.notifications.error(t("Sf2e.AmmoCard.Failed", "The ammunition could not be updated: {error}", { error: error?.message ?? error }));
    } finally {
      working.delete(weaponUuid);
    }
  }
  // When the weapon is gone or the feature is off, the button that was pressed goes too.
  drawAll();
}

function draw(message, html) {
  const { context } = systemFlags(message);
  // Missing when this user can't see the card's content.
  const buttons = AREA_FIRE_TYPES.has(context?.type) ? html.querySelector(".message-buttons") : null;
  if (!buttons) return;
  for (const part of buttons.querySelectorAll(`.${PART_CLASS}`)) part.remove();
  const spent = ammoFlag(message);
  const weapon = pressableWeapon(message);

  const add = (tag, text, className = "") => {
    const element = document.createElement(tag);
    element.className = `${PART_CLASS} ${className}`.trim();
    element.textContent = text;
    buttons.append(element);
    return element;
  };
  // No data-action: the system listens for it on every button of its cards.
  const addButton = (text, work) => {
    const button = add("button", text);
    button.type = "button";
    button.addEventListener("click", () => press(message, work));
  };

  // A planned shot that spent nothing, or not through Combater, has no figure to show.
  if (Number.isInteger(spent?.rounds)) {
    add("span", spent.rounds === 1
      ? t("Sf2e.AmmoCard.SpentOne", "1 round spent")
      : t("Sf2e.AmmoCard.SpentMany", "{n} rounds spent", { n: spent.rounds }), "effect-applied");
  }
  if (spent?.covers) {
    const [covered, creatures] = spent.covers;
    add("span", covered === 1
      ? t("Exec.AmmoCoversOne", "Ammunition covers 1 of {creatures} creatures: only 1 rolls the save, and the GM chooses which.", { creatures })
      : t("Exec.AmmoCoversMany", "Ammunition covers {covered} of {creatures} creatures: only {covered} roll the save, and the GM chooses which.", { covered, creatures }), "effect-applied");
  }
  if (spent?.by === "card") {
    if (weapon) addButton(t("Sf2e.AmmoCard.Undo", "Undo"), undo);
  } else if (!spent && weapon) {
    addButton(context.type === "area-fire"
      ? t("Sf2e.AmmoCard.SpendRounds", "Spend ammunition ({n})", { n: areaFireExpend(weapon, context.type, weapon.actor) })
      : t("Sf2e.AmmoCard.Spend", "Spend ammunition"), spend);
  }
}

function drawAll() {
  for (const html of document.querySelectorAll(".chat-message[data-message-id]")) {
    const message = game.messages.get(html.dataset.messageId);
    if (message) draw(message, html);
  }
}

export function registerAmmoCard() {
  Hooks.on("preCreateChatMessage", markPlannedCard);
  Hooks.on("renderChatMessageHTML", draw);
  // What decides who sees a button, on cards nothing else would draw again.
  for (const event of ["userConnected", "updateSetting", "deleteItem", "deleteToken"]) Hooks.on(event, drawAll);
}
