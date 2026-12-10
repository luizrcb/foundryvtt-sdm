/**
 * World triggers (Referee, WTF tab): rules of the table, not of an item.
 *  - On a roll: any roll posted to chat (by characters, NPCs or anyone; attacks, checks and saves,
 *    saves, damage, or any), with the item triggers' conditions (natural 13, total 20+, all dice max…).
 *  - On a counter: a table counter reaching a value, going up or down, full, empty.
 * Actions: play a sound for everyone, change a table counter, a chat line, draw from a roll table,
 * hero dice for the roller or every character, run a macro.
 *
 * Everything runs on the active Referee's game only (one run per roll, whoever rolled). Hero dice
 * result cards don't fire them: only the roll's own dice count. A trigger that changes a counter can
 * fire counter triggers, at most MAX_DEPTH steps deep (no endless loops).
 */
import { TRIGGERS_SETTING, counterValue, parseCounterRef } from './tableCounterStore.mjs';
import { setTableCounter, stepTableCounter } from './tableCounters.mjs';
import { $fmt, $l10n } from './globalUtils.mjs';
import { numberValue } from './formulas.mjs';
import { ActorType } from './constants.mjs';
import { changeMatches, rollMatches } from '../rolls/triggers.mjs';

const MAX_DEPTH = 3;
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));

export const WorldTriggerOn = Object.freeze({ ROLL: 'roll', COUNTER: 'counter' });
export const ROLL_KINDS = ['any', 'attack', 'save', 'check', 'damage'];
// NPCs can be narrowed: allies (a friendly token) or not, crew of a players' caravan or not
export const ROLLERS = ['all', 'character', 'npc', 'npcAlly', 'npcOther', 'npcCrew', 'npcNotCrew'];
export const ROLL_CONDITIONS = ['natural', 'naturalAtLeast', 'naturalAtMost', 'total', 'totalAtLeast', 'totalAtMost', 'die', 'max', 'min', 'matching', 'success', 'failure'];
export const COUNTER_CONDITIONS = ['total', 'totalAtLeast', 'totalAtMost', 'full', 'empty', 'changes', 'increases', 'decreases'];
export const ACTION_TYPES = ['sound', 'counter', 'chat', 'table', 'heroDice', 'macro'];
/** Conditions that need a number. */
export const VALUE_CONDITIONS = ['natural', 'naturalAtLeast', 'naturalAtMost', 'total', 'totalAtLeast', 'totalAtMost', 'die'];

export function cleanAction(raw = {}) {
  const type = ACTION_TYPES.includes(raw.type) ? raw.type : 'sound';
  const volume = Number(raw.volume);
  return {
    type,
    src: `${raw.src ?? ''}`.trim(),
    volume: Number.isFinite(volume) ? Math.min(Math.max(volume, 0), 1) : 0.8,
    counter: parseCounterRef(raw.counter) ?? '',
    mode: raw.mode === 'set' ? 'set' : 'step',
    amount: `${raw.amount ?? ''}`.trim(),
    text: `${raw.text ?? ''}`,
    whisper: !!raw.whisper,
    uuid: `${raw.uuid ?? ''}`.trim(),
    to: raw.to === 'all' ? 'all' : 'roller'
  };
}

export function cleanTrigger(raw = {}) {
  const on = raw.on === WorldTriggerOn.COUNTER ? WorldTriggerOn.COUNTER : WorldTriggerOn.ROLL;
  const conditions = on === WorldTriggerOn.COUNTER ? COUNTER_CONDITIONS : ROLL_CONDITIONS;
  return {
    id: raw.id || foundry.utils.randomID(),
    name: `${raw.name ?? ''}`.trim(),
    enabled: raw.enabled !== false,
    on,
    who: ROLLERS.includes(raw.who) ? raw.who : 'all',
    kind: ROLL_KINDS.includes(raw.kind) ? raw.kind : 'any',
    condition: conditions.includes(raw.condition) ? raw.condition : conditions[0],
    value: `${raw.value ?? ''}`.trim(),
    counter: parseCounterRef(raw.counter) ?? '',
    once: !!raw.once,
    actions: (Array.isArray(raw.actions) ? raw.actions : Object.values(raw.actions ?? {})).map(cleanAction)
  };
}

export function worldTriggers() {
  try {
    const list = game.settings.get('sdm', TRIGGERS_SETTING);
    return Array.isArray(list) ? list.map(cleanTrigger) : [];
  } catch {
    return [];
  }
}

export async function saveWorldTriggers(list) {
  return game.settings.set('sdm', TRIGGERS_SETTING, list.map(cleanTrigger));
}

/* ---------- Rolls ---------- */

function isActiveGM() {
  return game.user === game.users.activeGM;
}

/** What a chat roll is, for the trigger's filter: attack, save, check (other d20 rolls), damage, or null. */
function rollKindOf(message, roll) {
  const flag = key => message.getFlag('sdm', key);
  if (flag('isDamageRoll')) return 'damage';
  const kind = flag('triggerCheck')?.kind;
  if (kind === 'attack' || kind === 'save') return kind;
  if ((roll?.dice ?? []).some(die => die.faces === 20)) return 'check';
  return null;
}

/** "Checks and saves" takes saves too. */
function kindMatches(wanted, kind) {
  if (wanted === 'any') return true;
  if (wanted === 'check') return kind === 'check' || kind === 'save';
  return wanted === kind;
}

/** Success or failure of a roll, when its card knows: an attack against a target, a save against its target number. */
function successOf(message, roll) {
  const check = message.getFlag('sdm', 'triggerCheck');
  if (!check) return null;
  if (typeof check.success === 'boolean') return check.success;
  const target = Number(check.target);
  if (check.kind === 'save' && check.target !== undefined && Number.isFinite(target)) return Number(roll.total) >= target;
  return null;
}

/** The roller's disposition: its token's on the card (else its prototype token's). */
function dispositionOf(actor, message) {
  const scene = game.scenes.get(message?.speaker?.scene);
  const token = scene?.tokens?.get(message?.speaker?.token) ?? actor?.token ?? null;
  return Number(token?.disposition ?? actor?.prototypeToken?.disposition ?? CONST.TOKEN_DISPOSITIONS.NEUTRAL);
}

/** On the crew of a caravan that a player owns (the actor, or the world actor an unlinked token copies). */
function isPlayerCrew(actor) {
  if (!actor) return false;
  const ids = new Set([actor.uuid, actor.baseActor?.uuid, actor.id && `Actor.${actor.id}`].filter(Boolean));
  return game.actors.some(
    caravan =>
      caravan.type === ActorType.CARAVAN &&
      caravan.hasPlayerOwner &&
      Object.values(caravan.system?.crew ?? {}).some(member => member?.id && ids.has(member.id))
  );
}

function rollerMatches(who, actor, message = null) {
  if (who === 'all') return true;
  if (who === 'character') return actor?.type === ActorType.CHARACTER;
  if (actor?.type !== ActorType.NPC) return false;
  if (who === 'npc') return true;
  if (who === 'npcAlly') return dispositionOf(actor, message) === CONST.TOKEN_DISPOSITIONS.FRIENDLY;
  if (who === 'npcOther') return dispositionOf(actor, message) !== CONST.TOKEN_DISPOSITIONS.FRIENDLY;
  if (who === 'npcCrew') return isPlayerCrew(actor);
  if (who === 'npcNotCrew') return !isPlayerCrew(actor);
  return false;
}

async function onChatMessage(message) {
  if (!isActiveGM()) return;
  if (message.getFlag('sdm', 'isHeroResult')) return;
  const rolls = message.rolls ?? [];
  if (!rolls.length) return;
  const triggers = worldTriggers().filter(t => t.enabled && t.on === WorldTriggerOn.ROLL);
  if (!triggers.length) return;
  const actor = message.speakerActor ?? null;
  const scene = game.scenes.get(message.speaker?.scene) ?? null;
  const fired = [];
  for (const trigger of triggers) {
    if (!rollerMatches(trigger.who, actor, message)) continue;
    const roll = rolls.find(r => {
      if (!kindMatches(trigger.kind, rollKindOf(message, r))) return false;
      return rollMatches({ condition: trigger.condition, value: trigger.value }, r, { success: successOf(message, r) }, null);
    });
    if (roll) fired.push({ trigger, roll });
  }
  if (!fired.length) return;
  // Let the 3D dice (Dice So Nice) land first: what the trigger does comes after the roll is seen
  await game.dice3d?.waitFor3DAnimationByMessageID?.(message.id);
  for (const { trigger, roll } of fired) await runWorldTrigger(trigger, { actor, message, roll, scene, depth: 0 });
}

/* ---------- Counters ---------- */

/** After a table counter changed (setTableCounter / resets): the counter triggers watching it. */
export async function onTableCounterChanged({ counter, before, now, depth = 0 }) {
  if (!game.user.isGM) return;
  const triggers = worldTriggers().filter(t => t.enabled && t.on === WorldTriggerOn.COUNTER && t.counter === counter.key);
  if (!triggers.length) return;
  if (depth >= MAX_DEPTH) {
    console.warn(`SDM | World triggers stopped: counters changed each other ${MAX_DEPTH} times in a row.`);
    return;
  }
  for (const trigger of triggers) {
    const max = counter.max ?? null;
    if (!changeMatches({ condition: trigger.condition, value: trigger.value, once: trigger.once }, before, now, max, null)) continue;
    await runWorldTrigger(trigger, { depth: depth + 1, counter: { ...counter, before } });
  }
}

/* ---------- Actions ---------- */

/** Run a trigger's actions (also from the editor's Test button). */
export async function runWorldTrigger(trigger, context = {}) {
  for (const action of trigger.actions ?? []) {
    try {
      await runAction(cleanAction(action), trigger, context);
    } catch (error) {
      console.error(`SDM | World trigger "${trigger.name}" failed`, error);
    }
  }
}

async function runAction(action, trigger, { actor = null, message = null, roll = null, scene = null, depth = 0 } = {}) {
  switch (action.type) {
    case 'sound':
      if (action.src) await foundry.audio.AudioHelper.play({ src: action.src, volume: action.volume, autoplay: true, loop: false }, true);
      return;
    case 'counter': {
      if (!action.counter) return;
      const amount = numberValue(action.amount || (action.mode === 'set' ? '0' : '1'), { actor });
      if (amount === null) return;
      if (action.mode === 'set') await setTableCounter(action.counter, amount, { depth });
      else await stepTableCounter(action.counter, amount, { depth });
      return;
    }
    case 'chat': {
      if (!action.text.trim()) return;
      // @world.<key> becomes the counter's value now (an unknown key stays as written)
      const text = action.text.replace(/@world\.([\w-]+?)(?:\.value)?(?![\w-])/g, (full, key) => {
        const value = counterValue(key);
        return value === null ? full : String(value);
      });
      const content = `<div class="sdm-world-trigger-chat">${esc(text).replace(/\n/g, '<br>')}</div>`;
      await ChatMessage.create({
        content,
        speaker: { alias: trigger.name || $l10n('SDM.WorldTriggers') },
        ...(action.whisper
          ? { whisper: ChatMessage.getWhisperRecipients('GM').map(u => u.id), flags: { sdm: { visibility: 'gm' } } }
          : {})
      });
      return;
    }
    case 'table': {
      const table = action.uuid ? await fromUuid(action.uuid) : null;
      if (table instanceof RollTable) await table.draw();
      return;
    }
    case 'heroDice': {
      const amount = numberValue(action.amount || '1', { actor }) ?? 0;
      if (!amount) return;
      const actors = action.to === 'all'
        ? [...new Set(game.users.filter(u => !u.isGM && u.character?.type === ActorType.CHARACTER).map(u => u.character))]
        : actor?.type === ActorType.CHARACTER ? [actor] : [];
      if (actors.length) await game.sdm.api.gm.giveHeroDice({ resourceName: 'hero_dice', actor: actors, delta: amount });
      return;
    }
    case 'macro': {
      const macro = action.uuid ? await fromUuid(action.uuid) : null;
      if (macro instanceof Macro) await macro.execute({ actor, message, roll, trigger, scene });
      return;
    }
  }
}

/** A short line for the editor and the API: "natural 13", "world.hours reaches 13". */
export function describeWorldTrigger(trigger) {
  const condition = $fmt(`SDM.Trigger.Condition.${trigger.condition}`, { value: trigger.value });
  if (trigger.on === WorldTriggerOn.COUNTER) return `@world.${trigger.counter || '?'}: ${condition}`;
  return condition;
}

export function setupWorldTriggers() {
  Hooks.on('createChatMessage', message => {
    onChatMessage(message).catch(error => console.error('SDM | World triggers failed', error));
  });
}
