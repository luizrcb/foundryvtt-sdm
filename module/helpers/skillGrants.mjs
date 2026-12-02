/**
 * Gear that grants a skill (system.skill_grant): a golem's skill lemma, a skill chip, a manual. While
 * it is carried (or readied, when it says so) its bearer is skilled in it: it is listed with the skill
 * traits in every roll's skill choice. Its rank goes up on a level-up only when it can be improved.
 *
 * Any gear can also say what removing it takes (system.removal_note: "Removing it takes 10 minutes"):
 * deleting it from an actor says so in the chat.
 */
import { ItemType } from './constants.mjs';
import { $fmt } from './globalUtils.mjs';

/** It grants its skill now: gear with the option on, carried (or readied, when it asks for that). */
export function grantsSkill(item) {
  const grant = item?.system?.skill_grant;
  if (item?.type !== ItemType.GEAR || !grant?.enabled) return false;
  if (grant.when === 'readied' && !item.system.readied) return false;
  return true;
}

/** The skill's name: its own, else the item's. */
export function grantedSkillName(item) {
  return `${item?.system?.skill_grant?.name ?? ''}`.trim() || `${item?.name ?? ''}`;
}

/** Its bonus: rank × the world's skill step (+3 skilled), plus any custom bonus. */
export function grantedSkillMod(item) {
  const grant = item?.system?.skill_grant ?? {};
  const step = Number(game.settings.get('sdm', 'skillModifierStep')) || 3;
  return (Number(grant.rank) || 0) * step + (Number(grant.bonus) || 0);
}

/** Gear whose skill a level-up can improve (below the highest rank). */
export function improvableGrants(actor, maxRank) {
  return (actor?.items ?? [])
    .filter(item => item.type === ItemType.GEAR && item.system?.skill_grant?.enabled && item.system.skill_grant.improvable)
    .map(item => {
      const rank = Number(item.system.skill_grant.rank) || 1;
      return rank < maxRank ? { item, from: rank, to: rank + 1, grant: true } : null;
    })
    .filter(Boolean);
}

/** Deleting an item that says what removing it takes: a chat line (from the one who deleted it). */
async function onDeleteItem(item, options, userId) {
  if (userId !== game.user.id || !(item.parent instanceof Actor)) return;
  const note = `${item.system?.removal_note ?? ''}`.trim();
  if (!note) return;
  const esc = foundry.utils.escapeHTML;
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: item.parent }),
    content: `<p>${$fmt('SDM.RemovalNote.Chat', { item: esc(item.name), note: esc(note) })}</p>`
  });
}

export function setupSkillGrants() {
  Hooks.on('deleteItem', onDeleteItem);
}
