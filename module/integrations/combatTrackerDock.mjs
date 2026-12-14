import { $fmt, $l10n } from '../helpers/globalUtils.mjs';
import { GROUP_KEYS, groupKeyOfCombatant } from '../helpers/initiativeGroups.mjs';
import { hidesBandWords, lifeBandOf } from '../helpers/lifeVisibility.mjs';
import { petMarkOf } from '../helpers/petVisuals.mjs';
import {
  formatInitiative,
  groupLabel,
  initiativeOf,
  pendingGroups
} from '../macros/gm/groupInitiative.mjs';

/**
 * The Carousel Combat Tracker ("combat-tracker-dock") draws one portrait per combatant. The system
 * gives those portraits its group marks: the group's colour edge, its size and state as badges, and
 * the pet paw. A carousel has no room for group bands, so the group's name, size and status go to
 * the portrait tooltip instead — with the token's wound status when it is shown to players — and
 * only the chosen roller keeps the dice button. Its controls also get the system's Group Initiative
 * button, next to Roll All.
 */

const MODULE_ID = 'combat-tracker-dock';
const BADGES_CLASS = 'sdm-dock-badges';
const PORTRAIT_CLASSES = [
  ...GROUP_KEYS.map(key => `sdm-init-${key}`),
  'sdm-dock-waiting',
  'sdm-dock-roller'
];

const esc = text => foundry.utils.escapeHTML(String(text ?? ''));

/** The combatants of a group in this combat. */
function membersOf(combat, group) {
  return combat.combatants.filter(combatant => groupKeyOfCombatant(combatant) === group);
}

/** The hovered token's wound band word, or '' when it is intact or kept hidden from players. */
function woundBandOf(actor) {
  if (!actor || hidesBandWords(actor)) return '';
  return lifeBandOf(actor.system?.life?.value, actor.system?.life?.max);
}

/** The group's line in the portrait tooltip: name, size, what it rolled or waits on, and the token's wound status. */
function groupTooltipLine(combat, group, members, entry, actor) {
  const parts = [
    esc(groupLabel(group)),
    esc($fmt('SDM.InitiativeGroupSize', { count: members.length }))
  ];

  if (entry) {
    const name = combat.combatants.get(entry.roller)?.name ?? '';
    parts.push(esc($fmt('SDM.InitiativeWaitingOn', { name })));
  } else {
    const rolled = members.map(member => initiativeOf(member)).find(value => value !== null);
    if (rolled !== undefined) {
      parts.push(esc($fmt('SDM.InitiativeRolled', { value: formatInitiative(rolled) })));
    }
  }

  const band = woundBandOf(actor);
  if (band) parts.push(esc($l10n(`SDM.LifeBand.${band}`)));

  const chip = `<span class="sdm-dock-chip sdm-init-${esc(group)}"></span>`;
  return `<div class="sdm-dock-group-tip">${chip}${parts.join(' · ')}</div>`;
}

/** Redraws the open carousel portraits of an actor after its life or wound status changes. */
function refreshPortraitsOf(actor) {
  if (!actor || !CONFIG.combatTrackerDock) return;
  const dock = ui.combatDock;
  if (!dock) return;
  for (const portrait of dock.portraits ?? []) {
    if (portrait?.actor?.id !== actor.id) continue;
    portrait.renderInner?.();
  }
}

function onActorLifeUpdated(actor, changed) {
  if (changed?.system?.life === undefined && changed?.system?.temporary_life === undefined) return;
  refreshPortraitsOf(actor);
}

function onEffectHideBand(effect, changed) {
  const matters = changed
    ? changed.system?.hideBand !== undefined || changed.disabled !== undefined
    : !!effect.system?.hideBand;
  if (!matters) return;
  const actor = effect.parent?.documentName === 'Actor' ? effect.parent : effect.parent?.actor;
  refreshPortraitsOf(actor);
}

/** Gives one portrait the marks of its group, inside or outside the bar (no card of its own). */
function decoratePortrait(portrait) {
  const element = portrait?.element;
  const combatant = portrait?.combatant;
  const combat = portrait?.combat;
  if (!element || !combatant || !combat) return;

  element.querySelectorAll(`:scope > .${BADGES_CLASS}`).forEach(badges => badges.remove());
  element.classList.remove(...PORTRAIT_CLASSES);
  if (element.classList.contains('hidden')) return;

  const group = groupKeyOfCombatant(combatant);
  if (!group) return;
  element.classList.add(`sdm-init-${group}`);

  const members = membersOf(combat, group);
  const entry = pendingGroups(combat).find(item => item.group === group);
  const isRoller = !!entry && entry.roller === combatant.id;

  const badges = document.createElement('div');
  badges.className = BADGES_CLASS;

  const pet = petMarkOf(combatant.actor);
  if (pet) {
    badges.insertAdjacentHTML(
      'beforeend',
      `<i class="fa-solid fa-paw sdm-dock-pet" data-tooltip="${esc(pet.tooltip)}" aria-hidden="true"></i>`
    );
  }

  if (entry) {
    if (isRoller) {
      element.classList.add('sdm-dock-roller');
    } else {
      element.classList.add('sdm-dock-waiting');
      // Only the chosen roller rolls for the group
      element.querySelector('.combatant-wrapper .roll-initiative')?.remove();
      const name = combat.combatants.get(entry.roller)?.name ?? '';
      const tip = esc($fmt('SDM.InitiativeWaitingOn', { name }));
      badges.insertAdjacentHTML(
        'beforeend',
        `<i class="fa-solid fa-hourglass-half sdm-dock-state" data-tooltip="${tip}" aria-hidden="true"></i>`
      );
    }
  }

  // The heroes' hero dice, where the core tracker has nothing to show
  const dice = combatant.actor?.system?.hero_dice;
  if (dice && Number.isFinite(Number(dice.value))) {
    const type = dice.dice_type || game.settings.get('sdm', 'defaultHeroDiceType') || 'd6';
    const tip = esc(`${$l10n('SDM.FieldHeroDice')} ${dice.value}/${dice.max}`);
    badges.insertAdjacentHTML(
      'beforeend',
      `<span class="sdm-dock-hero" data-tooltip="${tip}">` +
        `<i class="fa-solid fa-dice-${esc(type)}" aria-hidden="true"></i>` +
        `${Number(dice.value)}</span>`
    );
  }

  if (badges.childElementCount) element.append(badges);

  if (element.dataset.tooltip) {
    element.dataset.tooltip += groupTooltipLine(combat, group, members, entry, combatant.actor);
  }

  // The module's initiative is white text with a black shadow over a half-transparent white die;
  // on the art that is a grey smudge. Its computed value is drawn again here as one number, no
  // shadow, no die, inverting against whatever is behind it, applied inline so nothing overrides it
  element.querySelectorAll(':scope > .sdm-dock-initiative').forEach(plate => plate.remove());
  const moduleInitiative = element.querySelector('.portrait-initiative');
  const initiative = moduleInitiative
    ?.querySelector('.portrait-initiative-text')
    ?.textContent?.trim();
  if (moduleInitiative) moduleInitiative.style.display = 'none';
  if (initiative) {
    const number = document.createElement('span');
    number.className = 'sdm-dock-initiative';
    number.textContent = initiative;
    Object.assign(number.style, {
      position: 'absolute',
      top: 'calc(var(--combatant-portrait-size) * 0.04)',
      left: 'calc(var(--combatant-portrait-size) * 0.04)',
      zIndex: '4',
      color: '#fff',
      webkitTextStroke: '1px #000',
      fontSize: 'calc(var(--combatant-portrait-size) * 0.2)',
      fontWeight: '800',
      lineHeight: '1',
      textShadow: 'none',
      pointerEvents: 'none'
    });
    element.append(number);
  }

  // The roll die is a thin white outline at half opacity; a blur behind it fills the glyph and
  // turns it into a dark blob, so it stays white with only a soft shadow
  const roll = element.querySelector('.combatant-wrapper .roll-initiative');
  if (roll) {
    Object.assign(roll.style, {
      color: '#fff',
      opacity: '0.9',
      textShadow: 'none',
      filter: 'none'
    });
  }

  // The module fades the hover controls to 70% over the art; they become light discs with a dark
  // glyph here, at full strength
  element.querySelectorAll('.combatant-wrapper .combatant-buttons i').forEach(button =>
    Object.assign(button.style, {
      display: 'inline-flex',
      width: '1.7em',
      height: '1.7em',
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: '50%',
      background: 'rgba(255, 255, 255, 0.92)',
      color: '#191813',
      textShadow: 'none'
    })
  );
}

/** The system's Group Initiative button, beside the module's own roll controls. */
function addGroupInitiativeButton(element) {
  if (!game.user.isGM || !element) return;
  const controls = element.querySelector('.buttons-container.left');
  if (!controls || controls.querySelector('.sdm-dock-group')) return;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'icon ui-control fa-solid fa-people-group sdm-dock-group';
  button.dataset.tooltip = 'SDM.GMGroupInitiative';
  button.setAttribute('aria-label', $l10n('SDM.GMGroupInitiative'));
  button.addEventListener('click', async event => {
    event.preventDefault();
    event.stopPropagation();
    await game.sdm.api.gm.groupInitiative();
  });

  const rollAll = controls.querySelector('[data-action="roll-all"]');
  if (rollAll) rollAll.before(button);
  else controls.append(button);
}

/** Replaces the module's portrait class with one that adds the system's marks after each render. */
function patchPortraitClass(dock) {
  const Base = dock?.CombatantPortrait;
  if (!Base || Base.__sdmGroupMarks) return;

  class SdmCombatantPortrait extends Base {
    async renderInner(...args) {
      const result = await super.renderInner(...args);
      try {
        decoratePortrait(this);
      } catch (error) {
        console.error('SDM | A carousel portrait could not take its group marks', error);
      }
      return result;
    }
  }

  SdmCombatantPortrait.__sdmGroupMarks = true;
  dock.CombatantPortrait = SdmCombatantPortrait;
}

/**
 * The carousel is never subclassed: it derives its app id and template path from its class name.
 * Its render is caught here instead, and the button goes in beside its own controls.
 */
function onRenderApplication(app) {
  const Base = CONFIG.combatTrackerDock?.CombatDock;
  if (!Base || !(app instanceof Base)) return;
  try {
    addGroupInitiativeButton(app.element);
  } catch (error) {
    console.error('SDM | The carousel could not take the group initiative button', error);
  }
}

/** Called at init. The carousel builds its portraits itself, so the class is patched once it is ready. */
export function setupCombatTrackerDock() {
  Hooks.once(`${MODULE_ID}-init`, patchPortraitClass);
  // The module may have been initialised before the system
  if (CONFIG.combatTrackerDock) patchPortraitClass(CONFIG.combatTrackerDock);
  // And once more before the first encounter is drawn
  Hooks.once('ready', () => patchPortraitClass(CONFIG.combatTrackerDock));
  Hooks.on('renderApplicationV2', onRenderApplication);
  Hooks.on('updateActor', onActorLifeUpdated);
  Hooks.on('createActiveEffect', effect => onEffectHideBand(effect));
  Hooks.on('updateActiveEffect', onEffectHideBand);
  Hooks.on('deleteActiveEffect', effect => onEffectHideBand(effect));
}
