/**
 * A door's Sentidos (canvas/detectionModes, canvas/visibility): a normal door can say which senses find
 * it, and its control is then drawn only for the clients whose tokens find it with one of them. None
 * ticked: an ordinary door, drawn for everyone. A secret door stays the core's (the Referee's alone),
 * so the fieldset only shows for an ordinary door; the wall itself always blocks for everyone.
 */
import { TILE_SENSES } from '../canvas/detectionModes.mjs';
import { $l10n } from '../helpers/globalUtils.mjs';

const esc = text => foundry.utils.escapeHTML(String(text ?? ''));
const isDoor = value => Number(value) === CONST.WALL_DOOR_TYPES.DOOR;

/** The fieldset of sense checkboxes for a wall (its flags.sdm.senses), hidden unless it is a door. */
function sensesFieldset(wall) {
  const rows = [...TILE_SENSES]
    .map(id => ({ id, label: CONFIG.Canvas.detectionModes?.[id]?.label ?? id }))
    .sort((a, b) => game.i18n.localize(a.label).localeCompare(game.i18n.localize(b.label), game.i18n.lang))
    .map(
      ({ id, label }) =>
        `<div class="form-group"><label>${esc(game.i18n.localize(label))}</label>` +
        `<div class="form-fields"><input type="checkbox" name="flags.sdm.senses.${id}"${wall.getFlag('sdm', `senses.${id}`) ? ' checked' : ''}/></div></div>`
    )
    .join('');
  const fieldset = document.createElement('fieldset');
  fieldset.className = 'sdm-wall-senses';
  fieldset.innerHTML = `<legend>${esc($l10n('SDM.Wall.SensesTab'))}</legend><p class="hint">${esc($l10n('SDM.Wall.SensesHint'))}</p>${rows}`;
  return fieldset;
}

/** The Wall config with the door's Sentidos (only a normal door has them). */
function onRenderWallConfig(app, element) {
  const root = element instanceof HTMLElement ? element : element?.[0];
  const wall = app.document;
  if (!root || !wall || root.querySelector('.sdm-wall-senses')) return;
  // Inside the body's form (not after the footer button): the standard form lays out the fields
  const body = root.querySelector('.standard-form') ?? root.querySelector('form') ?? root;
  const fieldset = sensesFieldset(wall);
  body.append(fieldset);
  // The door type may change in the form: a secret door or a plain wall has no Sentidos
  const door = body.querySelector('select[name="door"]');
  const sync = () => {
    fieldset.hidden = !isDoor(door?.value ?? wall.door);
  };
  door?.addEventListener('change', sync);
  sync();
}

export function setupWallSenses() {
  Hooks.on('renderWallConfig', onRenderWallConfig);
}
