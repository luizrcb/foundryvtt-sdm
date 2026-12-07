import { $fmt, $l10n } from '../helpers/globalUtils.mjs';
import { GROUP_KEYS, groupKeyOfCombatant } from '../helpers/initiativeGroups.mjs';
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
 * the portrait tooltip instead, and only the chosen roller keeps the dice button. Its controls also
 * get the system's Group Initiative button, next to Roll All.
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

/** The group's line in the portrait tooltip: name, size, and what it rolled or who it waits on. */
function groupTooltipLine(combat, group, members, entry) {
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

  const chip = `<span class="sdm-dock-chip sdm-init-${esc(group)}"></span>`;
  return `<div class="sdm-dock-group-tip">${chip}${parts.join(' · ')}</div>`;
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

  if (members.length > 1) {
    const tip = esc($fmt('SDM.InitiativeGroupSize', { count: members.length }));
    badges.insertAdjacentHTML(
      'beforeend',
      `<span class="sdm-dock-count" data-tooltip="${tip}">${members.length}</span>`
    );
  }

  if (badges.childElementCount) element.append(badges);

  if (element.dataset.tooltip) {
    element.dataset.tooltip += groupTooltipLine(combat, group, members, entry);
  }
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

/** Replaces the carousel class with one that carries the Group Initiative button. */
function patchDockClass(dock) {
  const Base = dock?.CombatDock;
  if (!Base || Base.__sdmGroupButton) return;

  class SdmCombatDock extends Base {
    _onRender(context, options) {
      super._onRender(context, options);
      try {
        addGroupInitiativeButton(this.element);
      } catch (error) {
        console.error('SDM | The carousel could not take the group initiative button', error);
      }
    }
  }

  SdmCombatDock.__sdmGroupButton = true;
  dock.CombatDock = SdmCombatDock;
}

function patchClasses() {
  const dock = CONFIG.combatTrackerDock;
  if (!dock) return;
  patchPortraitClass(dock);
  patchDockClass(dock);
}

/** Called at init. The carousel builds its own classes, so they are patched once it is ready. */
export function setupCombatTrackerDock() {
  Hooks.once(`${MODULE_ID}-init`, patchClasses);
  // The module may have been initialised before the system
  if (CONFIG.combatTrackerDock) patchClasses();
  // And once more before the first encounter is drawn
  Hooks.once('ready', patchClasses);
}
