/**
 * After death (optional, setting continueAfterDeath): when a character gets the dead condition, the
 * chat offers its owner to go on — paid relife (the existing roll), or as a remnant of the
 * body / soul / personality trinity that kept the personality: a ba-zombie (body and personality),
 * an echo (personality only, in an anchor carried by someone) or an Ultra (soul and personality).
 * A remnant gets its 0. trait, leaves death with full life and rolls This Returned Is Changed; a 1
 * adds a mark of the Rotting God (the burden, or its next mark).
 */
import { ActorType } from './constants.mjs';
import { $fmt, $l10n } from './globalUtils.mjs';

const REMNANTS = {
  baZombie: 'Compendium.sdm.traits.Item.UKyjt0nAojh35BsX',
  echo: 'Compendium.sdm.traits.Item.049kCwkONPARNqqy',
  ultra: 'Compendium.sdm.traits.Item.2AyCXzmL3MHK615a'
};
const RETURNED_TABLE = 'Compendium.sdm.rolltables.RollTable.TkamaAvsUOaCV4k7';
const ROTTING_GOD_BURDEN = 'Compendium.sdm.burdens.Item.ZqRodhAHsB2CABqY';

const enabled = () => {
  try {
    return game.settings.get('sdm', 'continueAfterDeath') !== false;
  } catch {
    return true;
  }
};

/** A character just died: the Referee's game posts the card with "Continue as…". */
async function onDeadEffect(effect) {
  const actor = effect.parent;
  if (!enabled() || !(actor instanceof Actor) || actor.type !== ActorType.CHARACTER) return;
  if (!effect.statuses?.has?.('dead') || !game.users.activeGM?.isSelf) return;
  const esc = foundry.utils.escapeHTML;
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content:
      `<p>${$fmt('SDM.AfterDeath.Died', { name: esc(actor.name) })}</p>` +
      `<div class="sdm-after-death"><button type="button" class="sdm-primary" data-action="sdmContinueAfterDeath" data-actor-uuid="${esc(actor.uuid)}"><i class="fa-solid fa-ghost"></i> ${$l10n('SDM.AfterDeath.Continue')}</button></div>`
  });
}

/** A mark of the Rotting God: the burden, or its next mark (up to seven). */
async function addRottingGodMark(actor) {
  const burden = actor.items.find(item => item._stats?.compendiumSource === ROTTING_GOD_BURDEN || item.name === 'Marked by the Rotting God');
  if (burden) {
    const marks = burden.system.counters?.marks;
    if (marks) await burden.update({ 'system.counters.marks.value': Math.min((Number(marks.value) || 0) + 1, Number(marks.max) || 7) });
    return;
  }
  const source = await fromUuid(ROTTING_GOD_BURDEN);
  if (source) await actor.createEmbeddedDocuments('Item', [{ ...source.toObject(), _stats: { compendiumSource: source.uuid } }]);
}

/** Go on as a remnant: its trait, out of death with full life, then This Returned Is Changed. */
async function becomeRemnant(actor, key) {
  const source = await fromUuid(REMNANTS[key]);
  if (!source) return ui.notifications.warn($l10n('SDM.AfterDeath.Missing'));
  if (!actor.items.some(item => item.name === source.name)) {
    const data = source.toObject();
    delete data._id;
    delete data.folder;
    data._stats = { compendiumSource: source.uuid };
    await actor.createEmbeddedDocuments('Item', [data]);
  }
  for (const status of ['dead', 'unconscious']) {
    if (actor.statuses?.has?.(status)) await actor.toggleStatusEffect(status, { active: false });
  }
  await actor.update({ 'system.life.value': Number(actor.system.life?.max) || 1 });
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<p>${$fmt('SDM.AfterDeath.Returns', { name: foundry.utils.escapeHTML(actor.name), remnant: foundry.utils.escapeHTML(source.name) })}</p>`
  });
  const table = await fromUuid(RETURNED_TABLE);
  if (!table) return;
  const { results } = await table.draw({ displayChat: true });
  if (results?.some(result => Number(result.range?.[0]) === 1)) await addRottingGodMark(actor);
}

/** The card's button: its owner picks how to go on. */
async function continueAfterDeath(actor) {
  if (!actor?.isOwner) return ui.notifications.warn($fmt('SDM.Bond.NotOwner', { name: actor?.name ?? '' }));
  const button = (action, icon, label) => ({ action, icon, label: $l10n(label) });
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: $fmt('SDM.AfterDeath.Title', { name: actor.name }) },
    content: `<p>${$l10n('SDM.AfterDeath.Question')}</p>`,
    buttons: [
      button('relife', 'fa-solid fa-heart-pulse', 'SDM.AfterDeath.Relife'),
      button('baZombie', 'fa-solid fa-skull', 'SDM.AfterDeath.BaZombie'),
      button('echo', 'fa-solid fa-ghost', 'SDM.AfterDeath.Echo'),
      button('ultra', 'fa-solid fa-wind', 'SDM.AfterDeath.Ultra')
    ],
    rejectClose: false
  });
  if (!choice) return;
  if (choice === 'relife') return actor.performHudAction('relife', '', {}, false, false);
  return becomeRemnant(actor, choice);
}

function onRenderChatMessage(message, html) {
  html.querySelectorAll?.('[data-action="sdmContinueAfterDeath"]').forEach(button =>
    button.addEventListener('click', async event => {
      event.preventDefault();
      const actor = fromUuidSync(button.dataset.actorUuid);
      await continueAfterDeath(actor);
    })
  );
}

export function setupAfterDeath() {
  Hooks.on('createActiveEffect', onDeadEffect);
  Hooks.on('renderChatMessageHTML', onRenderChatMessage);
}
