import { ActorType, GearType, ItemType } from './constants.mjs';
import { counterMax, counterReset } from './counters.mjs';
import { $fmt, $l10n } from './globalUtils.mjs';
import { announce } from '../integrations/systemHooks.mjs';

/**
 * Once-per-session abilities (H6). Counters can reset when the Referee starts a new session, and
 * some can be recharged with a hero die. Items with a once ability (`system.once_ability`) keep
 * its use in one of their counters (used up at its maximum):
 * - Second Chance: falling to 0 life, you fall to 1 instead.
 * - Fake Out: falling to 0 life, spend a hero die and the blow didn't connect (asked to its owner).
 * - Recast: cast a power again for free, from its chat card.
 */

const FAKE_OUT_QUERY = 'sdm.fakeOut';
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));

/** The counter that keeps a once ability's use: one with a maximum ("used" first). */
function useCounter(item) {
  const entries = Object.entries(item?.system?.counters ?? {}).filter(([, c]) => {
    const max = counterMax(c, item);
    return max !== null && max > 0;
  });
  return entries.find(([key]) => key === 'used') ?? entries[0] ?? null;
}

/** The item's once ability can be used now (its counter is below its maximum; none: always). */
function available(item) {
  const entry = useCounter(item);
  if (!entry) return true;
  const max = counterMax(entry[1], item);
  return (Number(entry[1].value) || 0) < max;
}

async function markUsed(item) {
  const entry = useCounter(item);
  if (!entry) return;
  const [key, counter] = entry;
  const max = counterMax(counter, item);
  await item.update({ [`system.counters.${key}.value`]: Math.min((Number(counter.value) || 0) + 1, max) });
}

/** Items of the actor with that once ability: traits, burdens, and readied gear. */
function onceItems(actor, ability) {
  return (actor?.items ?? []).filter(
    item => item.system?.once_ability === ability && (item.type !== ItemType.GEAR || item.system.readied)
  );
}

function chat(actor, text) {
  return ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<p><i class="fa-solid fa-star"></i> ${text}</p>` });
}

/* -------------------------------------------- */
/*  Falling to 0 life                           */
/* -------------------------------------------- */

/**
 * A character is about to fall to 0 life (actor.applyDamage, on the client applying it). Fake Out
 * first (its owner chooses to spend a hero die: nothing happens), then Second Chance (1 life).
 * @returns {Promise<{ignore?: boolean, life?: number}|null>}
 */
export async function zeroLifeRescue(actor) {
  if (actor?.type !== ActorType.CHARACTER) return null;
  const fakeOut = onceItems(actor, 'fakeOut').find(available);
  if (fakeOut && (Number(actor.system.hero_dice?.value) || 0) > 0 && (await askFakeOut(actor, fakeOut))) {
    await actor.updateHeroDice(1);
    await markUsed(fakeOut);
    await chat(actor, $fmt('SDM.Once.FakeOutChat', { actor: esc(actor.name), item: esc(fakeOut.name) }));
    return { ignore: true };
  }
  const second = onceItems(actor, 'secondChance').find(available);
  if (second) {
    await markUsed(second);
    await chat(actor, $fmt('SDM.Once.SecondChanceChat', { actor: esc(actor.name), item: esc(second.name) }));
    return { life: 1 };
  }
  return null;
}

/** Ask the character's player (or, without one connected, this user) whether to use Fake Out. */
async function askFakeOut(actor, item) {
  const player = game.users.find(user => user.active && !user.isGM && user.character?.id === actor.id) ??
    game.users.find(user => user.active && !user.isGM && actor.testUserPermission(user, 'OWNER'));
  if (player && player.id !== game.user.id) {
    try {
      return !!(await player.query(FAKE_OUT_QUERY, { actorUuid: actor.uuid, itemUuid: item.uuid }, { timeout: 60 * 1000 }));
    } catch {
      return false;
    }
  }
  return confirmFakeOut(actor, item);
}

function confirmFakeOut(actor, item) {
  return foundry.applications.api.DialogV2.confirm({
    window: { title: item.name, icon: 'fa-solid fa-star' },
    content: `<p>${$fmt('SDM.Once.FakeOutAsk', { actor: esc(actor.name), item: esc(item.name) })}</p>`,
    rejectClose: false
  });
}

async function onFakeOutQuery({ actorUuid, itemUuid }) {
  const actor = await fromUuid(actorUuid);
  const item = await fromUuid(itemUuid);
  if (!actor || !item) return false;
  return !!(await confirmFakeOut(actor, item));
}

/* -------------------------------------------- */
/*  Recast                                      */
/* -------------------------------------------- */

/** A power's chat card: a Recast button for its caster's owner while Recast is available. */
function onRenderChatMessage(message, html) {
  const power = message.getFlag?.('sdm', 'power');
  if (!power || html.querySelector('.sdm-recast')) return;
  const actor = ChatMessage.getSpeakerActor(message.speaker);
  if (!actor?.isOwner) return;
  const recast = onceItems(actor, 'recast').find(available);
  if (!recast) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'sdm-recast';
  button.dataset.tooltip = $l10n('SDM.Once.RecastHint');
  button.innerHTML = `<i class="fa-solid fa-rotate-right"></i> ${esc($fmt('SDM.Once.RecastButton', { item: recast.name }))}`;
  button.addEventListener('click', async event => {
    event.preventDefault();
    if (!available(recast)) return;
    const cast = await recastPower(actor, power);
    if (cast === false) return;
    await markUsed(recast);
    await chat(actor, $fmt('SDM.Once.RecastChat', { actor: esc(actor.name), item: esc(recast.name), power: esc(power.name) }));
  });
  const where = html.querySelector('.sdm-card .sdm-card-foot') ?? html.querySelector('.message-content');
  where?.append(button);
}

/** Cast the card's power again, free: the power item of that name, or the album holding it. */
async function recastPower(actor, power) {
  const name = `${power.name ?? ''}`.trim().toLowerCase();
  const powerItem = actor.items.find(item => item.system?.type === GearType.POWER && item.name.trim().toLowerCase() === name);
  const album = powerItem
    ? null
    : actor.items.find(item => (item.system?.powers ?? []).some(p => `${p?.name ?? ''}`.trim().toLowerCase() === name));
  const target = powerItem ?? album;
  if (!target) {
    ui.notifications.warn($fmt('SDM.Once.RecastMissing', { power: power.name }));
    return false;
  }
  const { castPowerFree } = await import('../rolls/triggers.mjs');
  await castPowerFree(target, actor, album ? power.name : '');
  return true;
}

/* -------------------------------------------- */
/*  New session, recharge with a hero die       */
/* -------------------------------------------- */

/** The Referee starts a new session: every counter that resets each session goes back, and each player character gets 1 hero die. */
export async function newSession() {
  if (!game.user.isGM) return;
  const { resetCounters } = await import('./counters.mjs');
  const has = doc => Object.values(doc.system?.counters ?? {}).some(counter => counter.reset_each === 'session');
  const actors = new Set(game.actors);
  for (const scene of game.scenes) for (const token of scene.tokens) if (!token.actorLink && token.actor) actors.add(token.actor);
  let count = 0;
  for (const actor of actors) {
    if (has(actor)) count += await resetCounters(actor, { each: 'session' });
    for (const item of actor.items) if (has(item)) count += await resetCounters(item, { each: 'session' });
  }
  for (const item of game.items) if (has(item)) count += await resetCounters(item, { each: 'session' });
  const { resetTableCounters } = await import('./tableCounters.mjs');
  count += await resetTableCounters('session');
  ui.notifications.info($fmt('SDM.Once.NewSessionDone', { count }));
  const characters = game.actors.filter(actor => actor.type === ActorType.CHARACTER);
  if (characters.length) await game.sdm.api.gm.giveHeroDice({ resourceName: 'hero_dice', actor: characters, delta: 1 });
}

/** The length of a game day in seconds (the calendar's, else 86400). */
function daySeconds() {
  const days = game.time?.calendar?.days;
  return days?.hoursPerDay && days?.minutesPerHour && days?.secondsPerMinute
    ? days.hoursPerDay * days.minutesPerHour * days.secondsPerMinute
    : 86400;
}

/** The Referee moves world time one day forward: day counters, doses and timed effects follow. */
export async function newDay() {
  if (!game.user.isGM) return;
  await game.time.advance(daySeconds());
  ui.notifications.info($l10n('SDM.Once.NewDayDone'));
}

/** The calendar day number of a world time, to count date jumps (leap years included). */
function calendarDayNumber(time) {
  const calendar = game.time?.calendar;
  if (!calendar?.timeToComponents || !calendar?.componentsToTime) return Math.floor(time / daySeconds());
  const c = calendar.timeToComponents(time);
  return calendar.componentsToTime({ year: c.year, day: c.day });
}

/** Whole calendar days between two world times. */
function daysBetween(before, after) {
  return Math.round((calendarDayNumber(after) - calendarDayNumber(before)) / daySeconds());
}

let restingWeek = false;
let pendingWeekRest = false;
let skippingDayTally = false;

/** One week of rest: the players' characters get the dialog, the NPCs rest (silently without an owner). */
async function restWeek() {
  if (restingWeek) {
    pendingWeekRest = true;
    return;
  }
  restingWeek = true;
  try {
    const { requestRest, restActorSilently } = await import('../app/rest.mjs');
    // Each player's main character: the rest dialog on their own client (as if they had clicked Rest)
    const handled = new Set();
    for (const user of game.users) {
      const actor = user.character;
      if (user.isGM || !user.active || !actor) continue;
      handled.add(actor.uuid);
      requestRest(actor, user);
    }

    // NPCs: the rest dialog for an active owner; a silent rest for the others
    const npcs = new Set(game.actors.filter(actor => actor.type === ActorType.NPC));
    for (const scene of game.scenes) {
      for (const token of scene.tokens) if (!token.actorLink && token.actor?.type === ActorType.NPC) npcs.add(token.actor);
    }
    for (const actor of npcs) {
      if (handled.has(actor.uuid)) continue;
      const owner = game.users.find(user => !user.isGM && user.active && actor.testUserPermission(user, 'OWNER'));
      if (owner) requestRest(actor, owner);
      else await restActorSilently(actor);
    }
  } finally {
    restingWeek = false;
    if (pendingWeekRest) {
      pendingWeekRest = false;
      await restWeek();
    }
  }
}

/** The Referee moves world time one week forward; the updateWorldTime hook triggers the rest. */
export async function newWeek() {
  if (!game.user.isGM) return;
  // The week button doesn't add days to the day tally (only days passed one by one do).
  skippingDayTally = true;
  try {
    await game.time.advance(daySeconds() * 7);
  } finally {
    skippingDayTally = false;
  }
  ui.notifications.info($l10n('SDM.Once.NewWeekDone'));
}

/** Days passed add up; at 7 a week is complete and the Referee gets the rest card. */
async function addDaysToTally(days, notify) {
  const tally = Number(game.settings.get('sdm', 'dayTally')) || 0;
  const total = tally + Math.max(0, Math.floor(days));
  const weeks = Math.floor(total / 7);
  await game.settings.set('sdm', 'dayTally', total % 7);
  if (weeks > 0 && notify) await postWeekTally(weeks);
}

/** The Referee's card: a week (or more) added up from the days that passed; the button rests. */
async function postWeekTally(weeks) {
  const text = weeks > 1
    ? $fmt('SDM.Once.DaysWeekTallySeveral', { count: weeks })
    : $l10n('SDM.Once.DaysWeekTally');
  const whisper = ChatMessage.getWhisperRecipients('GM').map(user => user.id);
  await ChatMessage.create({
    whisper,
    content:
      `<p><i class="fa-solid fa-calendar-week"></i> ${text}</p>` +
      `<div class="sdm-week-tally"><button type="button" class="sdm-primary" data-action="sdmWeekTallyRest"><i class="fa-solid fa-bed"></i> ${$l10n('SDM.Once.DaysWeekTallyRest')}</button></div>`,
    flags: { sdm: { weekTally: weeks, visibility: 'gm' } }
  });
}

/** The rest card's button (the Referee's): the same week of rest as the New week button. */
async function onWeekTallyRest(event) {
  event.preventDefault();
  if (!game.user.isGM) return;
  const button = event.currentTarget;
  if (button instanceof HTMLButtonElement) button.disabled = true;
  await restWeek();
}

function onRenderWeekTally(message, html) {
  if (!message.getFlag('sdm', 'weekTally')) return;
  html.querySelectorAll?.('[data-action="sdmWeekTallyRest"]').forEach(button =>
    button.addEventListener('click', onWeekTallyRest)
  );
}

/**
 * A calendar advance: the days passed add to the day tally (the week button doesn't), and a jump of
 * a week or more triggers one week's rest (larger jumps rest once; extra rests are manual).
 */
function onWorldTimeAdvanced(worldTime, delta) {
  if (!delta || delta <= 0) return;
  if (game.users.activeGM?.id !== game.user.id) return;
  const days = daysBetween(worldTime - delta, worldTime);
  if (days <= 0) return;
  if (!skippingDayTally) {
    // A jump of a week or more already rests (below); its days don't also post the rest card.
    addDaysToTally(days, days < 7).catch(error => console.error('SDM | Day tally failed', error));
  }
  if (days < 7) return;
  restWeek().catch(error => console.error('SDM | Week rest failed', error));
}

/** Counters of the item that a hero die can recharge, used (not at their reset value). */
export function heroDieCounters(item) {
  return Object.entries(item?.system?.counters ?? {}).filter(
    ([, counter]) => counter.hero_die && (Number(counter.value) || 0) !== counterReset(counter, item)
  );
}

/** Spend a hero die of the item's owner: its hero-die counters go back to their reset value. */
export async function rechargeWithHeroDie(item) {
  const actor = item?.actor;
  if (!actor?.isOwner) return;
  if ((Number(actor.system.hero_dice?.value) || 0) < 1) {
    ui.notifications.warn($fmt('SDM.ErrorActorNoHeroDice', { actor: actor.name }));
    return;
  }
  const entries = heroDieCounters(item);
  if (!entries.length) return;
  await actor.updateHeroDice(1);
  await item.update(Object.fromEntries(entries.map(([key, counter]) => [`system.counters.${key}.value`, counterReset(counter, item)])));
  announce('itemWear', { item, actor, wear: 'recharge' });
  await chat(actor, $fmt('SDM.Once.RechargedChat', { actor: esc(actor.name), item: esc(item.name) }));
}

export function setupOnceAbilities() {
  CONFIG.queries[FAKE_OUT_QUERY] = onFakeOutQuery;
  Hooks.on('renderChatMessageHTML', onRenderChatMessage);
  Hooks.on('renderChatMessageHTML', onRenderWeekTally);
  Hooks.on('updateWorldTime', onWorldTimeAdvanced);
}

