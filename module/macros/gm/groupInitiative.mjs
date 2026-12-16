import { ActorType } from '../../helpers/constants.mjs';
import { $fmt, $l10n } from '../../helpers/globalUtils.mjs';
import { GROUP_KEYS, groupKeyOfCombatant } from '../../helpers/initiativeGroups.mjs';
import { INITIATIVE_TIE_SEED, newTieSeed } from '../../helpers/initiativeTies.mjs';

const PENDING_FLAG = 'initiativePending';
const ROTATION_FLAG = 'initiativeRotation';
/** Mixed palette slots in the stylesheet (sdm-init-mixed-1..4). */
const MIXED_COLOR_SLOTS = 4;
/** The core bulk roll buttons are individual initiative, beside the group initiative button. */
const INDIVIDUAL_ROLL_LABELS = {
  rollAll: 'SDM.CombatRollAllIndividual',
  rollNPC: 'SDM.CombatRollNPCIndividual'
};
const GROUP_LABELS = {
  players: 'SDM.InitiativeGroupPlayers',
  friendly: 'SDM.InitiativeGroupFriendly',
  neutral: 'SDM.InitiativeGroupNeutral',
  hostile: 'SDM.InitiativeGroupHostile',
  secret: 'SDM.InitiativeGroupSecret'
};
const applying = new Set();
/** Pending entries already announced to this client, by combat id. */
const announced = new Map();
/** Set while the engine writes initiative: the tracker keeps its bands through the transient state. */
let rollingGroups = 0;
/** Tie-break tenths taken by a roll that has not been written to the combat yet. */
let reservedTenths = new Set();

function safeDecimalAdd(base, decimal1, decimal2 = 0) {
  return (Math.round(base * 100) + Math.round(decimal1 * 100) + Math.round(decimal2 * 100)) / 100;
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function pendingGroups(combat) {
  const pending = combat?.getFlag('sdm', PENDING_FLAG);
  return Array.isArray(pending) ? pending : [];
}

/** Is this combatant rolling as part of a group: the engine rolling its side, or a pending group's player? */
export function isGroupInitiativeRoll(combatant) {
  if (rollingGroups > 0) return true;
  const pending = pendingGroups(combatant?.parent);
  return pending.some(
    entry => entry.roller === combatant?.id || entry.members?.includes(combatant?.id)
  );
}

/** A combatant's initiative, or null when it has none (Number(null) would be 0). */
export function initiativeOf(combatant) {
  const value = combatant?.initiative;
  if (value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** The base a group roll gives every member: its integer part and its tie-break tenths. */
function groupBaseOf(combatant) {
  const value = initiativeOf(combatant);
  if (value === null) return null;
  return `${Math.floor(value)}.${Math.floor((value * 10) % 10)}`;
}

/** A group is a group roll when its rolled members share one base: no individual values inside it. */
function groupIsCoherent(members) {
  const bases = new Set();
  for (const member of members) {
    const base = groupBaseOf(member);
    if (base === null) continue;
    bases.add(base);
    if (bases.size > 1) return false;
  }
  return true;
}

/** Groups holding individual values; an encounter with any of them was not rolled by group. */
function incoherentGroups(combat) {
  const groups = new Map();
  for (const combatant of combat?.combatants ?? []) {
    const key = groupKeyOfCombatant(combatant);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(combatant);
  }
  return [...groups].filter(([, members]) => !groupIsCoherent(members)).map(([key]) => key);
}

/** Who already rolled in each group's current cycle (old values stored a plain last-roller id). */
function readRotation(combat) {
  const raw = combat?.getFlag('sdm', ROTATION_FLAG);
  const rotation = {};
  if (!raw || typeof raw !== 'object') return rotation;
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string') rotation[key] = { used: [value], last: value };
    else if (value && typeof value === 'object' && !Array.isArray(value)) {
      rotation[key] = {
        used: Array.isArray(value.used) ? [...value.used] : [],
        last: `${value.last ?? ''}`
      };
    }
  }
  return rotation;
}

/**
 * A random token from this group that has not rolled in the current cycle. When every token has
 * rolled, a new cycle starts (avoiding the immediately previous roller when there is a choice).
 */
function pickRollerToken(tokens, state = { used: [], last: '' }) {
  const used = (state.used ?? []).filter(id => tokens.some(token => token.id === id));
  let candidates = tokens.filter(token => !used.includes(token.id));
  if (!candidates.length) {
    used.length = 0;
    candidates = [...tokens];
    if (tokens.length > 1 && state.last) {
      const others = candidates.filter(token => token.id !== state.last);
      if (others.length) candidates = others;
    }
  }
  if (!candidates.length) return null;
  const token = pickRandom(candidates);
  return { token, used: [...used, token.id], last: token.id };
}

/** The updates that give a group its value: one base plus a distinct hundredths digit each. */
function groupInitiativeUpdates({ missing, existingHundredths, base, tenths }, useTiebreaking) {
  const allowed = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(digit => !existingHundredths.has(digit / 100));
  const shuffled = allowed.sort(() => Math.random() - 0.5);

  return missing
    .map((token, index) => {
      const hundredths =
        shuffled.length === 0
          ? [1, 2, 3, 4, 5, 6, 7, 8, 9][index % 9] / 100
          : shuffled[index % shuffled.length] / 100;
      return {
        _id: token.combatant?.id,
        initiative: useTiebreaking ? safeDecimalAdd(base, tenths, hundredths) : base
      };
    })
    .filter(update => update._id);
}

/** The Referee's summary of the groups left waiting (a single group's reroll does not repeat it). */
function announceWaitingGroups(requested, pending) {
  const waiting = requested ? pending.filter(entry => requested.has(entry.group)) : pending;
  if (!waiting.length) return;
  const combat = game.combats.active;
  const names = waiting.map(entry => combat?.combatants.get(entry.roller)?.name).filter(Boolean);
  ui.notifications.info(
    names.length
      ? $fmt('SDM.InitiativePendingNotice', { names: names.join(', ') })
      : $l10n('SDM.InitiativePending')
  );
}

async function setPendingGroups(combat, groups) {
  if (!combat) return;
  if (groups.length) await combat.setFlag('sdm', PENDING_FLAG, groups);
  else if (combat.getFlag('sdm', PENDING_FLAG)) await combat.unsetFlag('sdm', PENDING_FLAG);
}

export function groupLabel(key) {
  return GROUP_LABELS[key] ? $l10n(GROUP_LABELS[key]) : '';
}

/**
 * The player whose token must roll hears about it once per pending group. The flag reaches every
 * client, so no socket is needed: only the roller's owners are told (the Referee keeps its own notice).
 */
function announcePending(combat) {
  if (!combat?.id) return;
  const pending = pendingGroups(combat);
  const seen = new Set(pending.map(entry => `${entry.group}:${entry.roller}`));
  const before = announced.get(combat.id) ?? new Set();
  announced.set(combat.id, seen);
  if (game.user.isGM) return;

  for (const entry of pending) {
    if (before.has(`${entry.group}:${entry.roller}`)) continue;
    const roller = combat.combatants.get(entry.roller);
    const actor = roller?.token?.actor ?? roller?.actor;
    if (!actor?.isOwner) continue;
    ui.notifications.info(
      $fmt('SDM.InitiativeRollYours', { group: groupLabel(entry.group), name: roller.name })
    );
  }
}

/** Set while the group engine creates its own combatants: their value comes from the roll itself. */
let creatingForGroupRoll = 0;

async function ensureCombatant(token) {
  if (token.combatant) return;
  creatingForGroupRoll += 1;
  try {
    await token.toggleCombatant();
  } finally {
    creatingForGroupRoll -= 1;
  }
}

export async function groupInitiative(options = {}) {
  if (!game.user.isGM) return;
  rollingGroups += 1;
  try {
    // While the engine rolls, no individual initiative button is live
    document
      .querySelectorAll('.combat-tracker button[data-action="rollInitiative"]')
      .forEach(button => button.remove());
    return await rollGroups(options);
  } finally {
    rollingGroups -= 1;
    if (!rollingGroups) {
      reservedTenths = new Set();
      refreshCombatTracker();
    }
  }
}

async function rollGroups({ reroll = false, groups: only = null } = {}) {
  // A single group can be rolled on its own (from its header in the tracker)
  const requested = Array.isArray(only) && only.length ? new Set(only) : null;
  const activeCombat = game.combats.active;
  let tokens = [];

  if (activeCombat) {
    const combatTokens = activeCombat.combatants
      .filter(c => c?.actor?.type !== ActorType.CARAVAN)
      .map(c => c.token);

    if (!reroll && !requested) {
      // An individually rolled encounter is repaired here, not skipped: only its mixed groups reroll
      const broken = incoherentGroups(activeCombat);
      if (broken.length) await groupInitiative({ reroll: true, groups: broken });

      const allRolled = activeCombat.combatants.contents.every(c => c.initiative != null);
      if (combatTokens.length > 0 && allRolled) return;
    }

    tokens = combatTokens;
  }

  if (tokens.length === 0) {
    tokens = canvas.tokens.controlled
      .filter(t => t?.actor?.type !== ActorType.CARAVAN)
      .map(t => t.document);
  }

  if (tokens.length === 0) {
    return ui.notifications.warn('SDM.GroupInitiativeErrorNoTokens', {
      localize: true,
      permanent: true
    });
  }

  const useTiebreaking = game.settings.get('sdm', 'initiativeTieBreak');
  const groupPlayersToFriendly = game.settings.get('sdm', 'groupPlayersToFriendlyTokens');
  const { FRIENDLY, NEUTRAL, HOSTILE, SECRET } = CONST.TOKEN_DISPOSITIONS;

  const groups = {
    players: [],
    friendly: [],
    neutral: [],
    hostile: [],
    secret: []
  };

  for (const token of tokens) {
    if (token.hasPlayerOwner) {
      if (groupPlayersToFriendly) {
        groups.friendly.push(token);
      } else {
        groups.players.push(token);
      }
    } else {
      switch (token.disposition) {
        case FRIENDLY:
          groups.friendly.push(token);
          break;
        case SECRET:
          groups.secret.push(token);
          break;
        case HOSTILE:
          groups.hostile.push(token);
          break;
        case NEUTRAL:
          groups.neutral.push(token);
          break;
      }
    }
  }

  // A rerolled group draws a tenths digit the groups it leaves alone are not using
  const usedTenths = new Set();
  for (const [key, group] of Object.entries(groups)) {
    if (reroll && (!requested || requested.has(key))) continue;
    for (const token of group) {
      const init = token.combatant?.initiative;
      if (init != null) {
        const tenths = Math.floor((init * 10) % 10);
        if (tenths > 0) usedTenths.add(tenths);
      }
    }
  }

  // One group alone: only its tokens are rolled
  if (requested) {
    for (const key of GROUP_KEYS) if (!requested.has(key)) groups[key] = [];
  }

  function getUniqueTenths() {
    const available = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(
      digit => !usedTenths.has(digit) && !reservedTenths.has(digit)
    );
    if (available.length === 0) {
      console.warn('All tenths digits are already used; using 0 as tie‑breaker.');
      return 0;
    }
    const shuffled = available.sort(() => Math.random() - 0.5);
    const chosen = shuffled[0];
    usedTenths.add(chosen);
    reservedTenths.add(chosen);
    return chosen / 10;
  }

  // Groups that are not being rolled keep their pending entry
  const pending = requested
    ? pendingGroups(activeCombat).filter(entry => !requested.has(entry.group))
    : [];
  // A pending group keeps its chosen roller; a settled one passes the turn to the next player
  const previousPending = new Map(pendingGroups(activeCombat).map(entry => [entry.group, entry]));
  const rotation = readRotation(activeCombat);
  let rotationChanged = false;

  // 1. Who rolls and who waits: no dice yet, so the waiting players are known first
  const rollQueue = [];
  let runCombat = activeCombat;
  let rollingAnything = false;

  for (const [groupKey, group] of Object.entries(groups)) {
    if (group.length === 0) continue;

    const existing = [];
    const missing = [];
    for (const token of group) {
      const hasInit = token.combatant?.initiative != null;
      if (hasInit && !reroll) {
        existing.push(token);
      } else {
        missing.push(token);
      }
    }
    if (missing.length === 0) continue;

    for (const token of missing) await ensureCombatant(token);
    runCombat = game.combats.active ?? runCombat;
    const members = missing.map(token => token.combatant).filter(Boolean);
    if (!runCombat || !members.length) continue;

    const existingHundredths = new Set();
    if (existing.length > 0 && !reroll) {
      // A group that already rolled keeps its base; the newcomers take its free hundredths
      const firstInit = existing[0].combatant.initiative;
      for (const token of existing) {
        existingHundredths.add(Math.floor((token.combatant.initiative * 100) % 10) / 100);
      }
      rollQueue.push({
        missing,
        existingHundredths,
        base: Math.floor(firstInit),
        tenths: Math.floor((firstInit * 10) % 10) / 10
      });
      rollingAnything = true;
      continue;
    }

    // Every token in the group can be its roller. Prefer one that has not rolled in this cycle,
    // picked at random; a player-owned roller waits for that player's dice, an NPC is rolled here.
    const rollerTokens = [...group];
    const previous = previousPending.get(groupKey);
    let roller = previous?.roller
      ? rollerTokens.find(token => token.combatant?.id === previous.roller) ?? null
      : null;
    let state = rotation[groupKey] ?? { used: [], last: '' };
    if (roller) {
      // A group still waiting keeps its roller (and counts as used for the cycle)
      if (!state.used.includes(roller.id)) {
        state = { used: [...state.used, roller.id], last: roller.id };
      }
      rotation[groupKey] = state;
      rotationChanged = true;
    } else {
      const picked = pickRollerToken(rollerTokens, state);
      if (!picked) continue;
      roller = picked.token;
      rotation[groupKey] = { used: picked.used, last: picked.last };
      rotationChanged = true;
    }

    if (roller.hasPlayerOwner) {
      // Keep the roller of a group that is still waiting; its result sets the whole group
      // A round reroll leaves last round's scores: clear them so the roller gets the dice button
      await runCombat.updateEmbeddedDocuments(
        'Combatant',
        members.map(member => ({ _id: member.id, initiative: null }))
      );
      pending.push({
        group: groupKey,
        roller: roller.combatant?.id ?? '',
        members: members.map(member => member.id),
        tokens: missing.map(token => token.id)
      });
      rollingAnything = true;
      continue;
    }

    // The digit is drawn now: a player rolling for its group must not take the same one meanwhile
    rollQueue.push({ missing, existingHundredths, roller, tenths: getUniqueTenths() });
    rollingAnything = true;
  }

  // 2. The players' dice buttons go live before the Referee's rolls land
  await setPendingGroups(runCombat, pending);
  announceWaitingGroups(requested, pending);

  // A full round roll draws a fresh random order for tied initiatives
  if (!requested && rollingAnything && !useTiebreaking && runCombat) {
    await runCombat.setFlag('sdm', INITIATIVE_TIE_SEED, newTieSeed());
  }

  // 3. Every side rolls together, then every group takes its value from its own roller
  if (runCombat && rollQueue.length) {
    const diceRolls = rollQueue.filter(item => item.roller);
    await Promise.all(
      diceRolls.map(item =>
        runCombat.rollInitiative([item.roller.combatant.id], {
          updateTurn: false,
          // The card names the whole group (hero dice on it change everyone's initiative)
          messageOptions: {
            flags: { sdm: { initiativeGroup: item.missing.map(token => token.id) } }
          }
        })
      )
    );
    // Let the 3D dice land before the groups show their values
    await Promise.all(diceRolls.map(item => waitForInitiativeAnimation(item.roller.id)));

    const updates = [];
    for (const item of rollQueue) {
      if (item.roller) item.base = Math.floor(Number(item.roller.combatant.initiative));
      updates.push(...groupInitiativeUpdates(item, useTiebreaking));
    }
    if (updates.length) await runCombat.updateEmbeddedDocuments('Combatant', updates);
  }

  if (runCombat && rotationChanged) {
    await runCombat.setFlag('sdm', ROTATION_FLAG, rotation);
  }

  if (!requested && runCombat?.started) {
    await runCombat.update({ turn: 0 });
  }
}

/* -------------------------------------------- */
/*  A combatant added mid-fight                 */
/* -------------------------------------------- */

/**
 * A token added to a fight in progress neither rolls nor waits for the group roll: an existing
 * group hands it the group's value, and a side that had not rolled yet is rolled as a group.
 */
async function onCombatantCreated(combatant) {
  if (!game.user.isGM || creatingForGroupRoll) return;
  const combat = combatant?.parent;
  if (!combat || combat !== game.combats.active || !combat.started) return;
  if (incoherentGroups(combat).length) return;

  const key = groupKeyOfCombatant(combatant);
  if (!key) return;

  // A group already waiting on its player takes the token into that same roll
  const waiting = pendingGroups(combat).find(entry => entry.group === key);
  if (waiting) {
    const members = [...new Set([...(waiting.members ?? []), combatant.id])];
    const tokens = [...new Set([...(waiting.tokens ?? []), combatant.tokenId])].filter(Boolean);
    const pending = pendingGroups(combat).map(entry =>
      entry.group === key ? { ...entry, members, tokens } : entry
    );
    await setPendingGroups(combat, pending);
    return;
  }

  const members = combat.combatants.filter(
    member => member.id !== combatant.id && groupKeyOfCombatant(member) === key
  );
  const sample = members.find(member => initiativeOf(member) !== null);

  // A side that had no initiative yet rolls its own group roll
  if (!sample) {
    await groupInitiative({ groups: [key] });
    return;
  }

  // Otherwise it joins the group: same base, and a hundredths digit no member of the group uses
  const value = initiativeOf(sample);
  const hundredths = allocateHundredths(members)[0] ?? 0;
  const base = Math.floor(value);
  const tenths = Math.floor((value * 10) % 10) / 10;
  const useTiebreaking = game.settings.get('sdm', 'initiativeTieBreak');
  await combatant.update({
    initiative: useTiebreaking ? safeDecimalAdd(base, tenths, hundredths) : base
  });
}

/* -------------------------------------------- */
/*  A player rolls for its group                */
/* -------------------------------------------- */

/** A tie-break tenths digit not used by any combatant in this combat. */
function drawUniqueTenths(combat) {
  const used = new Set();
  for (const combatant of combat.combatants) {
    const initiative = Number(combatant.initiative);
    if (!Number.isFinite(initiative)) continue;
    const tenths = Math.floor((initiative * 10) % 10);
    if (tenths > 0) used.add(tenths);
  }
  // A group still rolling has its digit reserved: it is not in the combat yet
  const available = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(
    digit => !used.has(digit) && !reservedTenths.has(digit)
  );
  if (!available.length) return 0;
  return pickRandom(available) / 10;
}

/** A distinct hundredths digit for each member of the group (their order inside the group). */
function allocateHundredths(members) {
  const used = new Set(
    members
      .map(member => Number(member.initiative))
      .filter(Number.isFinite)
      .map(initiative => Math.floor((initiative * 100) % 10))
      .filter(digit => digit > 0)
  );
  const available = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(digit => !used.has(digit));
  const pool = (available.length ? available : [1, 2, 3, 4, 5, 6, 7, 8, 9]).sort(() => Math.random() - 0.5);
  return members.map((_, index) => pool[index % pool.length] / 100);
}

/** The newest initiative chat card for a token (optionally only one not seen yet). */
function lastInitiativeMessage(tokenId, seen = null) {
  return (
    game.messages.contents.findLast(
      message =>
        message.getFlag?.('core', 'initiativeRoll') &&
        message.speaker?.token === tokenId &&
        (!seen || !seen.has(message.id))
    ) ?? null
  );
}

/** Wait for the roller's 3D dice (Dice So Nice), if any, before the group copies the value. */
async function waitForInitiativeAnimation(tokenId, seen = null) {
  let message = lastInitiativeMessage(tokenId, seen);
  if (!message) {
    message = await new Promise(resolve => {
      let timer;
      const finish = value => {
        clearTimeout(timer);
        Hooks.off('createChatMessage', handler);
        resolve(value);
      };
      const handler = msg => {
        if (!msg.getFlag?.('core', 'initiativeRoll') || msg.speaker?.token !== tokenId) return;
        finish(msg);
      };
      Hooks.on('createChatMessage', handler);
      timer = setTimeout(() => finish(null), 1500);
    });
  }
  if (message?.id) await game.dice3d?.waitFor3DAnimationByMessageID?.(message.id);
}

/** The player's roll stands for the whole group: base from it, the group's tie-break on everyone. */
async function applyPendingRoll(combat, entry, roller, rolled = null, seen = null) {
  if (applying.has(combat.id)) return;
  applying.add(combat.id);
  rollingGroups += 1;
  try {
    const members = entry.members.map(id => combat.combatants.get(id)).filter(Boolean);
    if (!members.length) return;
    await waitForInitiativeAnimation(roller.tokenId, seen);
    const value = Number(rolled ?? roller.initiative);
    const base = Math.floor(Number.isFinite(value) ? value : 0);
    const useTiebreaking = game.settings.get('sdm', 'initiativeTieBreak');
    const groupTieBreaker = useTiebreaking ? drawUniqueTenths(combat) : 0;
    const hundredths = allocateHundredths(members);
    const updates = members.map((member, index) => ({
      _id: member.id,
      initiative: useTiebreaking ? safeDecimalAdd(base, groupTieBreaker, hundredths[index]) : base
    }));
    await combat.updateEmbeddedDocuments('Combatant', updates);

    if (combat.started) await combat.update({ turn: 0 });
    const rest = pendingGroups(combat).filter(group => group.group !== entry.group);
    await setPendingGroups(combat, rest);
  } finally {
    rollingGroups -= 1;
    applying.delete(combat.id);
    if (!rollingGroups) {
      reservedTenths = new Set();
      refreshCombatTracker();
    }
  }
}

function onUpdateCombatant(combatant, changes) {
  if (!game.user.isGM || applying.has(combatant.parent?.id)) return;
  if (changes.initiative === undefined || changes.initiative === null) return;
  const combat = combatant.parent;
  const entry = pendingGroups(combat).find(group => group.members.includes(combatant.id));
  if (!entry) return;
  const seen = new Set(game.messages.contents.map(message => message.id));
  void applyPendingRoll(combat, entry, combatant, changes.initiative, seen);
}

/* -------------------------------------------- */
/*  Pending banner (the player waiting)         */
/* -------------------------------------------- */

const BANNER_ID = 'sdm-pending-initiative';

/** The pending groups this client waits on: its own roll, or a group it owns tokens in. */
function pendingForUser(combat) {
  if (!combat || game.user.isGM) return [];
  return pendingGroups(combat).flatMap(entry => {
    const roller = combat.combatants.get(entry.roller);
    if (!roller) return [];
    const ownsRoller = !!roller.actor?.isOwner;
    const ownsMember = entry.members.some(id => {
      const member = combat.combatants.get(id);
      return member && member.id !== entry.roller && member.actor?.isOwner;
    });
    return ownsRoller || ownsMember ? [{ entry, roller, ownsRoller }] : [];
  });
}

/** The player's own copy of the waiting state, with the dice button the tracker may not show. */
function updatePendingBanner(combat) {
  const existing = document.getElementById(BANNER_ID);
  if (!combat || combat.ended) {
    existing?.remove();
    return;
  }
  const waiting = pendingForUser(combat);
  if (!waiting.length) {
    existing?.remove();
    return;
  }
  const key = waiting.map(item => `${item.entry.group}:${item.entry.roller}`).join('|');
  if (existing?.dataset.sdmBannerKey === key) return;
  existing?.remove();
  if (!document.body) return;

  const banner = document.createElement('div');
  banner.id = BANNER_ID;
  banner.className = `sdm-pending-banner sdm-init-${waiting[0].entry.group}`;
  banner.dataset.sdmBannerKey = key;
  banner.setAttribute('role', 'status');
  banner.setAttribute('aria-live', 'polite');

  const title = document.createElement('div');
  title.className = 'sdm-pending-title';
  title.textContent = $l10n('SDM.InitiativeBannerTitle');
  banner.append(title);

  for (const { entry, roller, ownsRoller } of waiting) {
    const row = document.createElement('div');
    row.className = `sdm-pending-row sdm-init-${entry.group}`;

    const chip = document.createElement('span');
    chip.className = 'sdm-pending-chip';
    chip.setAttribute('aria-hidden', 'true');

    const group = document.createElement('strong');
    group.className = 'sdm-pending-group';
    group.textContent = groupLabel(entry.group);

    const label = document.createElement('span');
    label.className = 'sdm-pending-label';
    label.textContent = ownsRoller
      ? roller.name
      : $fmt('SDM.InitiativeBannerWaiting', { name: roller.name });

    row.append(chip, group, document.createTextNode(' — '), label);

    if (ownsRoller) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'sdm-pending-roll';
      button.textContent = $l10n('SDM.InitiativeRoll');
      button.setAttribute('aria-label', `${button.textContent}: ${groupLabel(entry.group)}`);
      button.addEventListener('click', async event => {
        event.preventDefault();
        button.disabled = true;
        try {
          await combat.rollInitiative([entry.roller]);
        } catch (error) {
          console.error('SDM | Rolling this group initiative failed', error);
          button.disabled = false;
        }
      });
      row.append(button);
    } else {
      row.classList.add('sdm-pending-row-waiting');
    }

    banner.append(row);
  }

  document.body.append(banner);
}

/* -------------------------------------------- */
/*  Referee overrides on the tracker            */
/* -------------------------------------------- */

/** Context menu hooks the tracker may answer to (the name derives from the app class). */
const CONTEXT_HOOKS = ['getCombatTrackerContextOptions', 'getCombatantContextOptions'];

/** The pending group whose roller this tracker row is. */
function pendingRollerAt(app, element) {
  const combat = app?.viewed ?? game.combat ?? game.combats.active;
  const id = element?.dataset?.combatantId;
  if (!combat || !id) return null;
  const entry = pendingGroups(combat).find(group => group.roller === id);
  return entry ? { combat, entry } : null;
}

/** A flag change does not re-render the tracker by itself; this keeps the header and banner in step. */
function refreshCombatTracker() {
  ui.combat?.render?.();
}

function onUpdateCombat(combat, changed) {
  announcePending(combat);
  updatePendingBanner(game.combats.active);
  const flags = changed?.flags?.sdm;
  if (flags && ('initiativePending' in flags || 'initiativeRotation' in flags))
    refreshCombatTracker();
}

/** The Referee rolls the dice the group's player has not rolled. */
async function rollForPending(combat, entry) {
  if (!game.user.isGM || !combat || !entry) return;
  await combat.rollInitiative([entry.roller]);
}

/** The Referee hands the group's roll to another of its tokens. */
async function changeRoller(combat, entry) {
  if (!game.user.isGM || !combat || !entry) return;
  const members = entry.members.map(id => combat.combatants.get(id)).filter(Boolean);
  if (members.length < 2) return;
  const chosen = members.find(member => member.id !== entry.roller) ?? members[0];
  const options = members
    .map(
      member =>
        `<option value="${member.id}"${member.id === chosen.id ? ' selected' : ''}>` +
        `${foundry.utils.escapeHTML(member.name)}</option>`
    )
    .join('');
  const data = await foundry.applications.api.DialogV2.input({
    window: { title: $l10n('SDM.InitiativeReassignRoller') },
    content: `<select name="roller" style="width:100%">${options}</select>`,
    rejectClose: false
  });
  if (!data?.roller || data.roller === entry.roller) return;
  const pending = pendingGroups(combat).map(group =>
    group.group === entry.group ? { ...group, roller: data.roller } : group
  );
  await setPendingGroups(combat, pending);
  refreshCombatTracker();
}

/** Adds the pending-group overrides to a tracker row's context menu. */
function onCombatantContextOptions(app, options) {
  if (!game.user.isGM || !Array.isArray(options)) return;
  const entryFor = element => pendingRollerAt(app, element);
  const items = [
    {
      label: $l10n('SDM.InitiativeRollForPlayer'),
      icon: 'fa-solid fa-dice-d20',
      visible: element => !!entryFor(element),
      onClick: (event, element) => {
        const found = entryFor(element);
        if (found) return rollForPending(found.combat, found.entry);
      }
    },
    {
      label: $l10n('SDM.InitiativeReassignRoller'),
      icon: 'fa-solid fa-people-arrows',
      visible: element => {
        const found = entryFor(element);
        return !!found && found.entry.members.length > 1;
      },
      onClick: (event, element) => {
        const found = entryFor(element);
        if (found) return changeRoller(found.combat, found.entry);
      }
    }
  ];
  for (const item of items) {
    if (!options.some(option => option.label === item.label)) options.push(item);
  }
}

/* -------------------------------------------- */
/*  Chat card and tracker marks                 */
/* -------------------------------------------- */

/** The combat an initiative roll belongs to (its speaker token). */
function combatForInitiativeMessage(message) {
  const { scene, token } = message.speaker ?? {};
  if (!token) return null;
  const holds = combat =>
    combat.combatants.some(combatant => combatant.tokenId === token && (!scene || combatant.sceneId === scene));
  return (game.combat && holds(game.combat) ? game.combat : null) ?? game.combats.find(holds) ?? null;
}

/** A player's initiative card names its whole pending group (hero dice on it change everyone). */
function onPreCreateInitiativeMessage(message) {
  if (!message.getFlag('core', 'initiativeRoll')) return;
  const combat = combatForInitiativeMessage(message);
  if (!combat) return;
  const pending = pendingGroups(combat);
  if (!pending.length) return;
  const { scene, token } = message.speaker ?? {};
  const combatant = combat.combatants.find(
    c => c.tokenId === token && (!scene || c.sceneId === scene)
  );
  if (!combatant) return;
  const entry = pending.find(group => group.members.includes(combatant.id));
  if (!entry) return;
  message.updateSource({ 'flags.sdm.initiativeGroup': entry.tokens });
}

/** A tooltip this module set on a tracker row is cleared before the next pass. */
function clearTrackerTooltip(row) {
  if (row.dataset.sdmInitTip === undefined) return;
  if (row.dataset.tooltip === row.dataset.sdmInitTip) delete row.dataset.tooltip;
  delete row.dataset.sdmInitTip;
}

function setTrackerTooltip(row, text) {
  row.dataset.tooltip = text;
  row.dataset.sdmInitTip = text;
}

/** Marks a tracker row with its state (the roller's dice, the waiting group's hourglass). */
function setStateMark(row, icon, tooltip) {
  const name = row.querySelector('.token-name .name') ?? row.querySelector('.token-name');
  if (!name) return;
  const mark = document.createElement('i');
  mark.className = `fa-solid ${icon} sdm-init-state`;
  mark.dataset.tooltip = tooltip;
  mark.setAttribute('aria-hidden', 'true');
  name.append(mark);
}

/** Who the group waits on, and for the Referee how far its roller cycle has gone. */
function rollerTooltip(combat, entry) {
  const name = combat?.combatants?.get(entry.roller)?.name ?? '';
  const tokens = Array.isArray(entry.tokens) ? entry.tokens : [];
  const used = (readRotation(combat)[entry.group]?.used ?? []).filter(id =>
    tokens.includes(id)
  ).length;
  if (game.user.isGM && used && tokens.length) {
    return $fmt('SDM.InitiativeWaitingRollerCycle', { name, used, total: tokens.length });
  }
  return $fmt('SDM.InitiativeWaitingRoller', { name });
}

/** An initiative value as the tracker shows it (5.76, or 5 when there is no tie-break). */
export function formatInitiative(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '';
  return Number.isInteger(number) ? String(number) : number.toFixed(2);
}

/** A group's state in words: who it waits on, or what it rolled. */
function groupStatus(combat, members, entry) {
  if (entry) {
    const name = combat?.combatants?.get(entry.roller)?.name ?? '';
    return { kind: 'waiting', text: $fmt('SDM.InitiativeWaitingOn', { name }) };
  }
  const rolled = members
    .map(member => initiativeOf(member.combatant))
    .filter(value => value !== null);
  if (!rolled.length) return { kind: 'ready', text: $l10n('SDM.InitiativeNeedsRoll') };
  if (rolled.length < members.length) {
    return { kind: 'partial', text: $l10n('SDM.InitiativePartiallyRolled') };
  }
  return {
    kind: 'rolled',
    value: rolled[0],
    text: $fmt('SDM.InitiativeRolled', { value: formatInitiative(rolled[0]) })
  };
}

/** A rolled initiative shown as a d6 and its value, with "Rolled {value}" on hover. */
function addRolledValue(parent, value) {
  const text = formatInitiative(value);
  const dice = document.createElement('span');
  dice.className = 'sdm-init-rolled-dice';
  for (let index = 0; index < 2; index++) {
    const icon = document.createElement('i');
    icon.className = 'fa-solid fa-dice-d6';
    icon.setAttribute('aria-hidden', 'true');
    dice.append(icon);
  }
  const number = document.createElement('span');
  number.textContent = text;
  parent.append(dice, number);
  parent.dataset.tooltip = $fmt('SDM.InitiativeRolled', { value: text });
}

/** How far the group's roller cycle has gone (the Referee only). */
function rotationProgress(combat, group, members) {
  if (!game.user.isGM) return null;
  const used = (readRotation(combat)[group]?.used ?? []).filter(id =>
    members.some(member => member.combatant.id === id)
  ).length;
  const total = members.length;
  if (!used || !total) return null;
  const label = document.createElement('span');
  label.className = 'sdm-init-rotation';
  label.textContent = `${used}/${total}`;
  label.dataset.tooltip = $fmt('SDM.InitiativeRotation', { used, total });
  return label;
}

/** The Referee's group actions: cancel a waiting roll, reroll the group, start its cycle over. */
function groupActionButton(icon, label, handler) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'sdm-init-action';
  button.dataset.tooltip = $l10n(label);
  button.setAttribute('aria-label', $l10n(label));
  const glyph = document.createElement('i');
  glyph.className = `fa-solid ${icon}`;
  glyph.setAttribute('aria-hidden', 'true');
  button.append(glyph);

  button.addEventListener('click', async event => {
    event.preventDefault();
    event.stopPropagation();
    button.disabled = true;
    try {
      await handler();
    } finally {
      refreshCombatTracker();
    }
  });
  return button;
}

function groupActions(combat, group, entry) {
  const actions = document.createElement('span');
  actions.className = 'sdm-init-actions';

  if (entry) {
    actions.append(
      groupActionButton('fa-xmark', 'SDM.InitiativeCancelPending', () =>
        dropPendingGroup(combat, group)
      )
    );
  } else {
    actions.append(
      groupActionButton('fa-arrows-rotate', 'SDM.InitiativeRerollGroup', () =>
        groupInitiative({ reroll: true, groups: [group] })
      )
    );
  }

  actions.append(
    groupActionButton('fa-arrow-rotate-right', 'SDM.InitiativeResetRotation', () =>
      resetGroupRotation(combat, group)
    )
  );
  return actions;
}

/** Stops waiting on the group's player; its tokens stay without initiative. */
async function dropPendingGroup(combat, group) {
  if (!game.user.isGM || !combat) return;
  const rest = pendingGroups(combat).filter(entry => entry.group !== group);
  await setPendingGroups(combat, rest);
}

/** A fresh roller cycle for this group (the next roll may pick any of its tokens). */
async function resetGroupRotation(combat, group) {
  if (!game.user.isGM || !combat) return;
  const rotation = readRotation(combat);
  delete rotation[group];
  await combat.setFlag('sdm', ROTATION_FLAG, rotation);
}

/** The band before a group's rows: colour, name, size, state and, for the Referee, its actions. */
function addGroupHeader(parent, first, group, members, combat, pending) {
  const header = document.createElement('li');
  header.className = `sdm-init-header sdm-init-${group}`;

  const chip = document.createElement('span');
  chip.className = 'sdm-init-chip';
  chip.setAttribute('aria-hidden', 'true');
  header.append(chip);

  const name = document.createElement('strong');
  name.className = 'sdm-init-group-name';
  name.textContent = groupLabel(group);
  header.append(name);

  const count = document.createElement('span');
  count.className = 'sdm-init-group-count';
  count.textContent = String(members.length);
  count.dataset.tooltip = $fmt('SDM.InitiativeGroupSize', { count: members.length });
  header.append(count);

  const entry = pending.find(item => item.group === group);
  const status = groupStatus(combat, members, entry);
  const state = document.createElement('span');
  state.className = `sdm-init-group-status sdm-init-group-status-${status.kind}`;
  if (status.kind === 'rolled') {
    state.classList.add('sdm-init-rolled-value');
    addRolledValue(state, status.value);
  } else {
    state.textContent = status.text;
    state.dataset.tooltip = status.text;
  }
  header.append(state);

  const rotation = rotationProgress(combat, group, members);
  if (rotation) header.append(rotation);

  if (game.user.isGM) header.append(groupActions(combat, group, entry));

  header.dataset.sdmInitStatus = status.kind;
  header.setAttribute('aria-label', `${groupLabel(group)}, ${members.length}: ${status.text}`);
  parent.insertBefore(header, first);
}

/** The band of tied sides mixed together: mixed name, size, d6 and the shared value. */
function addMixedHeader(parent, first, value, members, slot) {
  const header = document.createElement('li');
  header.className = `sdm-init-header sdm-init-mixed sdm-init-mixed-${slot}`;

  const chip = document.createElement('span');
  chip.className = 'sdm-init-chip';
  chip.setAttribute('aria-hidden', 'true');
  header.append(chip);

  const name = document.createElement('strong');
  name.className = 'sdm-init-group-name';
  name.textContent = $l10n('SDM.InitiativeMixed');
  header.append(name);

  const count = document.createElement('span');
  count.className = 'sdm-init-group-count';
  count.textContent = String(members.length);
  count.dataset.tooltip = $fmt('SDM.InitiativeGroupSize', { count: members.length });
  header.append(count);

  const status = document.createElement('span');
  status.className = 'sdm-init-group-status sdm-init-rolled-value';
  addRolledValue(status, value);
  header.append(status);

  header.dataset.sdmInitStatus = 'mixed';
  header.setAttribute(
    'aria-label',
    `${$l10n('SDM.InitiativeMixed')}, ${members.length}: ${formatInitiative(value)}`
  );
  parent.insertBefore(header, first);
}

/** Tracker: each disposition group gets a coloured stripe and header; only its roller looks pending. */
function onRenderCombatTracker(app, html) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root) return;
  const combat = app.viewed ?? game.combats.active;
  const pending = pendingGroups(combat);
  const groupClasses = GROUP_KEYS.map(key => `sdm-init-${key}`);
  const groups = new Map();

  // Headers are rebuilt from the rendered rows on every pass
  root.querySelectorAll('.sdm-init-header').forEach(header => header.remove());

  // The bulk roll buttons roll individual initiatives: name them so beside Group Initiative
  for (const [action, key] of Object.entries(INDIVIDUAL_ROLL_LABELS)) {
    const button = root.querySelector(`[data-action="${action}"]`);
    if (!button) continue;
    button.dataset.tooltip = key;
    button.setAttribute('aria-label', $l10n(key));
  }

  for (const row of root.querySelectorAll('.combatant[data-combatant-id]')) {
    row.classList.remove(
      ...groupClasses,
      'sdm-init-pending',
      'sdm-init-roller',
      'sdm-init-waiting'
    );
    row.querySelector('.sdm-init-state')?.remove();
    clearTrackerTooltip(row);
    const combatant = combat?.combatants?.get(row.dataset.combatantId);
    if (!combatant) continue;

    const key = groupKeyOfCombatant(combatant);
    if (!key) continue;
    row.classList.add(`sdm-init-${key}`);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ row, combatant });

    const entry = pending.find(group => group.members.includes(combatant.id) || group.roller === combatant.id);
    const isRoller = !!entry && combatant.id === entry.roller;
    // While the group engine rolls (a side's dice in flight), no individual roll button is live,
    // except the chosen roller's when a player rolls for its own pending group
    if (rollingGroups > 0 && !isRoller)
      row.querySelector('button[data-action="rollInitiative"]')?.remove();
    if (!entry) continue;

    // Only the chosen roller has the dice button: any other click would roll the group's value away
    if (!isRoller) {
      row.querySelector('button[data-action="rollInitiative"]')?.remove();
      row.classList.add('sdm-init-waiting');
      const name = combat?.combatants?.get(entry.roller)?.name ?? '';
      setStateMark(row, 'fa-hourglass-half', $fmt('SDM.InitiativeWaitingOn', { name }));
      continue;
    }

    // Only the chosen roller rolls for the group, and only its row looks pending
    row.classList.add('sdm-init-pending', 'sdm-init-roller');
    const tip =
      combatant.actor?.isOwner && !game.user.isGM
        ? $l10n('SDM.InitiativeYourTurn')
        : rollerTooltip(combat, entry);
    setTrackerTooltip(row, tip);
    setStateMark(row, 'fa-dice-d20', tip);
  }

  // Individually rolled combatants can be interleaved: the bands would not band anything
  // Mid-roll a group briefly holds mixed values; the bands stay put until the engine is done
  const grouped =
    rollingGroups > 0 ||
    [...groups.values()].every(members => groupIsCoherent(members.map(member => member.combatant)));
  if (!grouped) return;

  // Without tie-break decimals, coherent groups tied on the same value share one mixed band
  const mixedGroups = new Set();
  if (!game.settings.get('sdm', 'initiativeTieBreak')) {
    const byValue = new Map();
    for (const [group, members] of groups) {
      const combatants = members.map(member => member.combatant);
      if (!combatants.length) continue;
      const values = combatants.map(initiativeOf);
      if (values.some(value => value === null)) continue;
      const value = values[0];
      if (values.some(other => other !== value)) continue;
      if (!byValue.has(value)) byValue.set(value, []);
      byValue.get(value).push({ group, members });
    }

    let slot = 0;
    for (const entries of byValue.values()) {
      if (entries.length < 2) continue;
      const tied = entries.flatMap(entry => entry.members);
      const first = tied[0].row;
      if (!first?.parentElement) continue;
      const value = initiativeOf(tied[0].combatant);
      addMixedHeader(first.parentElement, first, value, tied, (slot % MIXED_COLOR_SLOTS) + 1);
      slot += 1;
      for (const entry of entries) mixedGroups.add(entry.group);
    }
  }

  for (const [group, members] of groups) {
    if (mixedGroups.has(group)) continue;
    const first = members[0].row;
    if (first.parentElement)
      addGroupHeader(first.parentElement, first, group, members, combat, pending);
  }
}

export function setupGroupInitiative() {
  Hooks.on('updateCombatant', onUpdateCombatant);
  Hooks.on('createCombatant', combatant => {
    onCombatantCreated(combatant).catch(error =>
      console.error('SDM | The new combatant could not join its group initiative', error)
    );
  });
  Hooks.on('updateCombat', onUpdateCombat);
  Hooks.on('preCreateChatMessage', onPreCreateInitiativeMessage);
  Hooks.on('renderCombatTracker', onRenderCombatTracker);
  // A waiting player who joins, or a combat that ends, changes what the banner shows
  Hooks.on('ready', () => updatePendingBanner(game.combats.active));
  Hooks.on('deleteCombat', () => updatePendingBanner(game.combats.active));
  for (const hook of CONTEXT_HOOKS) Hooks.on(hook, onCombatantContextOptions);
}
