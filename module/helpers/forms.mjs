import { numberValue, resolveFormula, rollAmount } from './formulas.mjs';
import { $fmt, $l10n } from './globalUtils.mjs';
import { ActorType, GearType, ItemType } from './constants.mjs';
import { VISION_SENSES } from './vision.mjs';
import { getUsesCounter, spendUsesUpdate } from './itemUses.mjs';
import { announce } from '../integrations/systemHooks.mjs';

/**
 * Shapeshifting: a form is an effect marked Form (its Form tab) that changes what a creature is while
 * it is on, for characters and NPCs alike, and undoes itself when it ends.
 *
 * - Look: the tokens take the form's image, scale, size and shown name (the portrait too, if ticked);
 *   a creature dropped on the form gives its look and its attacks and traits when the form has none.
 * - Numbers: the effect's own changes, as any effect.
 * - Life: the form's temporary life (a formula), taken before the user's life; optionally the form ends
 *   when it runs out.
 * - Granted items (claws, bite, a trait): copies added while it lasts, marked with the form, no slots;
 *   their uses fresh each time or remembered.
 * - Keeps: everything, the mind only (own gear set aside, but pets, afflictions, powers and
 *   shapebound gear) or nothing (all own gear set aside). Set-aside items stay in the inventory, unreadied.
 * - One form at a time: a new one ends the old one. The Referee's game does the work.
 */

const ACTIVE_FLAG = 'form'; // on the actor: { effect, saved: { tokens, prototype, portrait }, setAside, traitEffects, tempLife }
const GRANT_FLAG = 'fromForm';
const SET_ASIDE_FLAG = 'formSetAside';
const USES_FLAG = 'formUses';
const TEMP_LIFE_FLAG = 'formTempLife';
const SHAPEBOUND = 'shapebound'; // gear feature: the form leaves it readied
// The form's own values: changing them while the form is on recomputes its numbers
const FORM_NUMBER_PATHS = ['system.form.defense', 'system.form.speed', 'system.form.bonus', 'system.form.values', 'system.form.creature', 'system.form.take'];

const esc = text => foundry.utils.escapeHTML(String(text ?? ''));
const isActiveGM = () => game.user.isGM && game.users.activeGM?.isSelf;

/** The actor an effect applies to (an actor's own, or one transferred from its item). */
function effectActor(effect) {
  const parent = effect?.parent;
  if (parent?.documentName === 'Actor') return parent;
  if (parent?.documentName === 'Item' && effect.transfer) return parent.actor ?? null;
  return null;
}

/** A form effect that is on: marked Form, not disabled or suppressed, applying to an actor. */
export function isForm(effect) {
  return !!effect?.system?.form?.enabled;
}
function formIsOn(effect) {
  return isForm(effect) && !effect.disabled && !effect.isSuppressed && !!effectActor(effect);
}

/** The item a form effect belongs to (a trait that can be taken as a form), or null. */
function formItem(effect) {
  return effect?.parent?.documentName === 'Item' ? effect.parent : null;
}

/** The trait's rank, starting at 1: an unranked trait is one rank, not zero. */
function formRank(effect) {
  return Math.max(1, Math.trunc(Number(formItem(effect)?.system?.skill?.rank) || 0));
}

/** A form number (defense, an ability score): a number or a formula reading @rank and the item/actor. */
function formNumber(formula, effect, actor) {
  const rank = formRank(effect);
  return numberValue(withRank(formula, rank), { item: formItem(effect), actor, data: { rank } });
}

/** The form's own speed (picked from the speed list), or null when blank. */
function formSpeed(form) {
  const value = Number(form.speed);
  if (form.speed === null || form.speed === undefined || `${form.speed}`.trim() === '' || !Number.isFinite(value)) return null;
  return value;
}

/** A formula with @rank and the trait's skill rank already replaced (a rank of 0 reads as 1). */
function withRank(formula, rank) {
  return `${formula ?? ''}`
    .replace(/@item\.(?:system\.)?skill\.rank\b/g, String(rank))
    .replace(/@rank\b/g, String(rank))
    .trim();
}

/** Add granted damage to a weapon copy, keeping its own bonus. */
function addGrantDamage(data, formula) {
  const damage = data?.system?.weapon?.damage;
  if (!damage) return;
  const current = `${damage.bonus ?? ''}`.trim();
  const combined = [current, formula].filter(Boolean).join(' + ');
  if (combined && foundry.dice.Roll.validate(combined)) damage.bonus = combined;
}

/** The actor's current form effect, or null. */
export function currentForm(actor) {
  const id = actor?.getFlag?.('sdm', ACTIVE_FLAG)?.effect;
  if (!id) return null;
  return fromUuidSync(id) ?? null;
}

/** The tokens of an actor: its own (unlinked) or every linked one on every scene. */
function actorTokens(actor) {
  if (actor.isToken) return actor.token ? [actor.token] : [];
  return game.scenes.contents.flatMap(scene => scene.tokens.filter(token => token.actorLink && token.actorId === actor.id));
}

/** The actor's tokens on the viewed scene (the ones a form's look and its sound are about). */
function formTokens(actor) {
  return actorTokens(actor).filter(token => token.parent === canvas?.scene);
}

/** The creature the form makes its user into (an NPC dropped on it), or null. */
async function formCreature(form) {
  if (!form.creature) return null;
  const creature = await fromUuid(form.creature);
  return creature?.documentName === 'Actor' ? creature : null;
}

/** The look a form gives: image, scale, size and name (from the form, else its creature). */
function formLook(effect, form, creature) {
  const proto = creature?.prototypeToken;
  return {
    img: form.img || proto?.texture?.src || '',
    scale: Number(form.scale) > 0 ? Number(form.scale) : 0,
    size: Number(form.size) > 0 ? Number(form.size) : creature ? Number(proto?.width) || 0 : 0,
    name: form.name || creature?.name || ''
  };
}

/** A creature's item a form can grant: its traits, attacks and powers. */
export function grantableFromCreature(item) {
  return item.type === ItemType.TRAIT || (item.type === ItemType.GEAR && [GearType.WEAPON, GearType.POWER].includes(item.system?.type));
}

/** The items a form grants: its Grants list, else (becoming a creature) the creature's attacks and traits not left out. */
async function grantedSources(form, creature) {
  const sources = [];
  for (const uuid of form.grants ?? []) {
    const item = await fromUuid(uuid);
    if (item?.documentName === 'Item') sources.push(item);
  }
  if (!sources.length && creature) {
    const skip = new Set(form.skip ?? []);
    for (const item of creature.items) if (grantableFromCreature(item) && !skip.has(item.id)) sources.push(item);
  }
  return sources;
}

/** The user's own items the form sets aside (unreadied while it lasts), `source` being the item it comes from. */
function itemsToSetAside(actor, form, source = null) {
  const keeps = form.keeps || 'mind';
  if (keeps === 'everything') return [];
  return actor.items.filter(item => {
    // The item the form comes from stays: unreadying it switches its effect (the form) off
    if (item === source) return false;
    if (item.getFlag('sdm', GRANT_FLAG) || item.type !== ItemType.GEAR || !item.system?.readied) return false;
    // Shapebound gear stays with its bearer
    if (item.system.features?.has?.(SHAPEBOUND)) return false;
    if (keeps === 'nothing') return true;
    // Mind only: every piece of gear goes; pets and afflictions stay, and so do powers (and their
    // albums) unless the form says they can't be used
    const type = item.system?.type;
    if ([GearType.PET, GearType.AFFLICTION].includes(type)) return false;
    if ([GearType.POWER, GearType.POWER_ALBUM].includes(type)) return form.powers === 'off';
    return true;
  });
}

/* -------------------------------------------- */
/*  Starting and ending (the Referee's game)    */
/* -------------------------------------------- */

/** Now, as an effect's start; in combat, counted on its user's turns (core takes whoever's turn it is). */
function formStart(effect) {
  const start = effect.constructor.getEffectStart();
  const combat = game.combat?.started ? game.combat : null;
  const combatant = combat?.getCombatantsByActor(effectActor(effect) ?? '')?.[0];
  if (combatant) Object.assign(start, { combatant: combatant.id, initiative: combatant.initiative ?? null });
  return start;
}

/**
 * The numbers the actor's data preparation applies while the form is on (applyFormNumbers): the form's
 * own defense, speed and (an NPC) attack bonus, else what it takes from the creature it becomes.
 * The form's own values win over the creature's; without one they are the whole of it (blank:
 * unchanged; "add" treats them as a difference). Ability scores are for characters, the bonus for NPCs.
 */
async function formNumbers(effect, actor, creature = null) {
  const form = effect.system.form;
  const being = creature ?? (await formCreature(form));
  const take = form.take ?? {};
  const numbers = {};
  const defense = formNumber(form.defense, effect, actor);
  const speed = formSpeed(form);
  const bonus = actor.type === ActorType.NPC ? formNumber(form.bonus, effect, actor) : null;
  if (being) {
    const taken = (value, on) => (on !== false && Number.isFinite(Number(value)) ? Number(value) : null);
    numbers.defense = defense ?? taken(being.system?.defense, take.defense);
    numbers.speed = speed ?? taken(being.system?.speed, take.speed);
    // The attack bonus is an NPC's (a character's attacks do not use one)
    numbers.bonus = actor.type === ActorType.NPC ? bonus ?? taken(being.system?.bonus, take.bonus) : null;
    for (const [key, value] of Object.entries(numbers)) if (value === null) delete numbers[key];
    // Its token's vision (helpers/vision.mjs): mode, range (scene units) and extra senses. A creature
    // that sees through a sense (a bat's echolocation) has no sight range: its look reaches as far as
    // the sense does
    const sight = being.prototypeToken?.sight;
    if (take.vision !== false && sight?.enabled) {
      const modes = being.prototypeToken.detectionModes ?? {};
      const senses = VISION_SENSES.filter(id => modes[id]?.enabled);
      const senseRange = Math.max(0, ...senses.map(id => Number(modes[id]?.range) || 0).filter(Number.isFinite));
      numbers.vision = { mode: sight.visionMode || '', range: Number(sight.range) || senseRange, senses };
    }
    return numbers;
  }
  // The form's own values (blank: unchanged); numbers or formulas on the trait (@rank) and actor.
  // "Set" replaces them; "add" treats them as a difference.
  numbers.mode = form.values === 'add' ? 'add' : 'set';
  if (defense !== null) numbers.defense = defense;
  if (speed !== null) numbers.speed = speed;
  if (bonus !== null) numbers.bonus = bonus;
  if (actor.type === ActorType.CHARACTER) {
    const abilities = {};
    for (const [key, formula] of Object.entries(form.abilities ?? {})) {
      const value = formNumber(formula, effect, actor);
      if (value !== null) abilities[key] = value;
    }
    if (Object.keys(abilities).length) numbers.abilities = abilities;
  }
  return numbers;
}

async function startForm(effect) {
  const actor = effectActor(effect);
  if (!actor) return;
  const active = actor.getFlag('sdm', ACTIVE_FLAG);
  if (active?.effect === effect.uuid) return;
  // The look to come back to is the one from before the first form: switching must not save the old
  // form's look as the original one
  const previous = active?.saved ? { ...active.saved, tokens: savedTokens(active.saved.tokens) } : null;
  // One form at a time: the old one ends (its effect goes)
  if (active?.effect) {
    const old = fromUuidSync(active.effect);
    await endForm(actor);
    if (old && old.uuid !== effect.uuid) await removeFormEffect(old);
  }
  // Its duration counts from now (core sets a start only when an actor's own effect is created: a
  // form from an item would never expire, and one taken again would count from long ago)
  if (effect.isTemporary) await effect.update({ start: formStart(effect) });
  const form = effect.system.form;
  const item = formItem(effect);
  const rank = formRank(effect);
  const grantDamage = resolveFormula(withRank(form.grantDamage, rank), { item, actor }).trim();
  const creature = await formCreature(form);
  const look = formLook(effect, form, creature);

  // The look: every token, the prototype token of a linked actor, and the portrait if asked
  // Tokens kept as a list: a uuid as a key would be split at its dots when the flag is saved
  const saved = previous ?? { tokens: [], prototype: null, portrait: null };
  for (const token of actorTokens(actor)) {
    if (!previous) saved.tokens.push({ uuid: token.uuid, src: token.texture.src, scaleX: token.texture.scaleX, scaleY: token.texture.scaleY, width: token.width, height: token.height, name: token.name });
    await token.update(lookUpdate(look), { sdmForm: true });
  }
  if (!actor.isToken && !previous) {
    const proto = actor.prototypeToken;
    saved.prototype = { src: proto.texture.src, scaleX: proto.texture.scaleX, scaleY: proto.texture.scaleY, width: proto.width, height: proto.height, name: proto.name };
  }
  const actorUpdate = {};
  if (!actor.isToken) Object.assign(actorUpdate, Object.fromEntries(Object.entries(lookUpdate(look)).map(([k, v]) => [`prototypeToken.${k}`, v])));
  if (form.portrait && look.img) {
    if (!previous) saved.portrait = actor.img;
    actorUpdate.img = look.img;
  }

  // Own gear set aside (unreadied: their effects off, out of the attack lists); not the item it comes from
  const aside = itemsToSetAside(actor, form, item);
  if (aside.length) await actor.updateEmbeddedDocuments('Item', aside.map(item => ({ _id: item.id, 'system.readied': false, [`flags.sdm.${SET_ASIDE_FLAG}`]: true })));

  // Granted items: copies marked with the form (uses fresh or remembered)
  const remembered = form.uses === 'remembered' ? actor.getFlag('sdm', USES_FLAG)?.[formKey(effect)] ?? {} : {};
  const sources = await grantedSources(form, creature);
  const take = form.take ?? {};
  // The NPC's own damage: a natural attack while in the form
  const natural = creature && take.damage !== false && foundry.dice.Roll.validate(`${creature.system?.damage ?? ''}`.trim()) ? naturalAttack(creature) : null;
  if (sources.length || natural) {
    const data = sources.map(source => {
      const copy = source.toObject();
      delete copy._id;
      foundry.utils.setProperty(copy, `flags.sdm.${GRANT_FLAG}`, effect.uuid);
      if (copy.type === ItemType.GEAR) copy.system.readied = true;
      // Claws and bites: the form's granted damage scales with the trait's rank
      const isWeapon = copy.system?.type === GearType.WEAPON || (copy.system?.features ?? []).includes('weapon');
      if (grantDamage && isWeapon) addGrantDamage(copy, grantDamage);
      const kept = remembered[source.name];
      if (kept) {
        if (kept.charges !== undefined) foundry.utils.setProperty(copy, 'system.charges.value', kept.charges);
        for (const [key, value] of Object.entries(kept.counters ?? {})) foundry.utils.setProperty(copy, `system.counters.${key}.value`, value);
      }
      return copy;
    });
    if (natural) {
      foundry.utils.setProperty(natural, `flags.sdm.${GRANT_FLAG}`, effect.uuid);
      if (grantDamage) addGrantDamage(natural, grantDamage);
      data.push(natural);
    }
    await actor.createEmbeddedDocuments('Item', data, { sdmKeepReadied: true, sdmFormGrant: true });
  }
  // The numbers while in the form (read in the actor's data preparation): the form's own defense, speed
  // and (an NPC) attack bonus, else what it takes from the creature
  const numbers = await formNumbers(effect, actor, creature);

  // Temporary life (a formula, read on the user)
  let tempLife = 0;
  // None set: the NPC's life, when the form takes it
  const lifeFormula = `${form.tempLife ?? ''}`.trim() || (creature && take.life !== false ? `${Number(creature.system?.life?.max) || 0}` : '');
  if (lifeFormula && lifeFormula !== '0') {
    tempLife = Math.max((await rollAmount(withRank(lifeFormula, rank), { item, actor, data: { rank } })).total, 0);
    if (tempLife > 0 && actor.system?.temporary_life && 'enabled' in actor.system.temporary_life) {
      await actor.createEmbeddedDocuments('ActiveEffect', [
        {
          name: $fmt('SDM.Form.TempLifeEffect', { form: effect.name }),
          img: effect.img || 'icons/svg/regen.svg',
          origin: effect.uuid,
          transfer: false,
          system: {
            changes: [
              { key: 'system.temporary_life.enabled', type: 'override', value: true, phase: 'initial', priority: null },
              { key: 'system.temporary_life.max', type: 'add', value: tempLife, phase: 'initial', priority: null }
            ]
          },
          flags: { sdm: { [TEMP_LIFE_FLAG]: effect.uuid } }
        }
      ]);
      const temp = actor.system.temporary_life;
      actorUpdate['system.temporary_life.value'] = Math.min((Number(temp.value) || 0) + tempLife, Math.max(Number(temp.max) || 0, 0));
    }
  }

  actorUpdate[`flags.sdm.${ACTIVE_FLAG}`] = {
    effect: effect.uuid,
    name: effect.name,
    img: look.img || effect.img,
    saved,
    numbers,
    tags: [...(form.tags ?? [])],
    endsAtZero: !!form.endsAtZero && tempLife > 0
  };
  await actor.update(actorUpdate, { sdmForm: true });
  announce('formTake', { tokens: formTokens(actor), actor, form: effect.name, item });
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<p><i class="fa-solid fa-paw"></i> ${$fmt('SDM.Form.Started', { actor: esc(saved.prototype?.name || actor.name), form: esc(effect.name) })}${tempLife ? ` ${esc($fmt('SDM.Form.TempLife', { amount: tempLife }))}` : ''}</p>`
  });
}

/** The NPC's own damage as a weapon while in the form ("Wolf: 1d6"), close range. */
function naturalAttack(creature) {
  return {
    name: $fmt('SDM.Form.NaturalAttack', { creature: creature.name }),
    type: ItemType.GEAR,
    img: creature.img || 'icons/svg/claw.svg',
    system: { type: GearType.WEAPON, readied: true, weapon: { damage: { base: `${creature.system.damage}`.trim() } } }
  };
}

/** The ability scores the actor's form sets, applied before its data preparation (defense, slots, etc. use them). */
export function applyFormAbilities(actor) {
  const numbers = actor?.flags?.sdm?.[ACTIVE_FLAG]?.numbers;
  const abilities = numbers?.abilities;
  if (!abilities) return;
  const add = numbers.mode === 'add';
  for (const [key, value] of Object.entries(abilities)) {
    const ability = actor.system.abilities?.[key];
    if (!ability || !Number.isFinite(value)) continue;
    ability.current = add ? Math.max(0, (Number(ability.current) || 0) + value) : Math.max(0, value);
  }
}

/** The numbers the actor's form sets or adds (defense, speed, bonus), applied at the end of its data preparation. */
export function applyFormNumbers(actor) {
  const numbers = actor?.flags?.sdm?.[ACTIVE_FLAG]?.numbers;
  if (!numbers) return;
  const data = actor.system;
  const add = numbers.mode === 'add';
  if (Number.isFinite(numbers.defense)) data.defense = add ? data.defense + numbers.defense : numbers.defense;
  if (Number.isFinite(numbers.speed)) data.speed = add ? data.speed + numbers.speed : numbers.speed;
  if (Number.isFinite(numbers.bonus)) data.bonus = add ? data.bonus + numbers.bonus : numbers.bonus;
}

/**
 * The Form tab of the form that is on changed: its numbers are recomputed and stored, and the actor's
 * data preparation applies them (the Referee's game, as starting and ending a form).
 */
export async function refreshFormNumbers(effect) {
  if (!isActiveGM() || !formIsOn(effect)) return;
  const actor = effectActor(effect);
  if (!actor || actor.getFlag('sdm', ACTIVE_FLAG)?.effect !== effect.uuid) return;
  const numbers = await formNumbers(effect, actor);
  await actor.update({ [`flags.sdm.${ACTIVE_FLAG}.numbers`]: numbers }, { sdmForm: true });
}

/** The form's tags changed while it is on: what the actor is (helpers/tags.mjs) follows on. */
async function refreshFormTags(effect) {
  if (!isActiveGM() || !formIsOn(effect)) return;
  const actor = effectActor(effect);
  if (!actor || actor.getFlag('sdm', ACTIVE_FLAG)?.effect !== effect.uuid) return;
  await actor.update({ [`flags.sdm.${ACTIVE_FLAG}.tags`]: [...(effect.system.form.tags ?? [])] }, { sdmForm: true });
}

function lookUpdate(look) {
  const update = {};
  if (look.img) update['texture.src'] = look.img;
  if (look.scale) Object.assign(update, { 'texture.scaleX': look.scale, 'texture.scaleY': look.scale });
  if (look.size) Object.assign(update, { width: look.size, height: look.size });
  if (look.name) update.name = look.name;
  return update;
}

/** A key for a form's remembered uses: its name (copies of the same form share it). */
const formKey = effect => (effect?.name || 'form').slugify?.() ?? effect?.name ?? 'form';

/**
 * The saved token looks as [{ uuid, src, ... }]. Forms started before the list was used kept them
 * by uuid, split at its dots ({ Scene: { id: { Token: { id: look } } } }): rebuilt from the path.
 */
function savedTokens(tokens) {
  if (Array.isArray(tokens)) return tokens.filter(t => t?.uuid);
  const found = [];
  const walk = (node, path) => {
    if (!node || typeof node !== 'object') return;
    if ('src' in node) return found.push({ uuid: path.join('.'), ...node });
    for (const [key, value] of Object.entries(node)) walk(value, [...path, key]);
  };
  walk(tokens, []);
  return found;
}

async function endForm(actor) {
  const active = actor?.getFlag('sdm', ACTIVE_FLAG);
  if (!active) return;
  const effect = fromUuidSync(active.effect);
  const saved = active.saved ?? {};

  // The look back
  for (const { uuid, ...look } of savedTokens(saved.tokens)) {
    const token = fromUuidSync(uuid);
    if (!token) continue;
    await token.update({ 'texture.src': look.src, 'texture.scaleX': look.scaleX, 'texture.scaleY': look.scaleY, width: look.width, height: look.height, name: look.name }, { sdmForm: true });
  }
  const update = { [`flags.sdm.${ACTIVE_FLAG}`]: new foundry.data.operators.ForcedDeletion() };
  if (saved.prototype) {
    const p = saved.prototype;
    Object.assign(update, { 'prototypeToken.texture.src': p.src, 'prototypeToken.texture.scaleX': p.scaleX, 'prototypeToken.texture.scaleY': p.scaleY, 'prototypeToken.width': p.width, 'prototypeToken.height': p.height, 'prototypeToken.name': p.name });
  }
  if (saved.portrait) update.img = saved.portrait;

  // Granted items go (their uses remembered when the form says so)
  const granted = actor.items.filter(item => item.getFlag('sdm', GRANT_FLAG) === active.effect);
  if (granted.length) {
    if (effect?.system?.form?.uses === 'remembered') {
      const uses = {};
      for (const item of granted) {
        uses[item.name] = {
          charges: item.system?.charges?.value,
          counters: Object.fromEntries(Object.entries(item.system?.counters ?? {}).map(([key, counter]) => [key, counter.value]))
        };
      }
      update[`flags.sdm.${USES_FLAG}.${formKey(effect)}`] = uses;
    }
    await actor.deleteEmbeddedDocuments('Item', granted.map(item => item.id), { sdmFormGrant: true });
  }
  // Set-aside gear readied again
  const aside = actor.items.filter(item => item.getFlag('sdm', SET_ASIDE_FLAG));
  if (aside.length) await actor.updateEmbeddedDocuments('Item', aside.map(item => ({ _id: item.id, 'system.readied': true, [`flags.sdm.${SET_ASIDE_FLAG}`]: new foundry.data.operators.ForcedDeletion() })));
  // Its temporary life goes (what is left of it is capped by the lower maximum)
  const lifeEffects = actor.effects.filter(e => e.getFlag('sdm', TEMP_LIFE_FLAG) === active.effect).map(e => e.id);
  if (lifeEffects.length) await actor.deleteEmbeddedDocuments('ActiveEffect', lifeEffects);
  await actor.update(update, { sdmForm: true });
  const temp = actor.system?.temporary_life;
  if (temp && (Number(temp.value) || 0) > (Number(temp.max) || 0)) await actor.update({ 'system.temporary_life.value': Math.max(Number(temp.max) || 0, 0) });
  announce('formEnd', { tokens: formTokens(actor), actor, form: active.name ?? '', item: formItem(fromUuidSync(active.effect)) });
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<p><i class="fa-solid fa-paw"></i> ${$fmt('SDM.Form.Ended', { actor: esc(actor.name), form: esc(active.name ?? '') })}</p>`
  });
}

/** The form's effect goes (an actor's own is deleted; one from an item is switched off). */
async function removeFormEffect(effect) {
  if (!effect) return;
  try {
    if (effect.parent?.documentName === 'Actor') await effect.delete();
    else await effect.update({ disabled: true });
  } catch (error) {
    console.warn('SDM | Could not remove the form effect', error);
  }
}

/** End the actor's form (its End form button): the form's effect goes, and with it the form. */
export async function dismissForm(actor) {
  const effect = currentForm(actor);
  if (!game.user.isGM && !actor?.isOwner) return;
  if (effect) {
    if (game.user.isGM || effect.isOwner) return removeFormEffect(effect);
  }
  if (game.user.isGM) return endForm(actor);
}

/* -------------------------------------------- */
/*  Hooks                                       */
/* -------------------------------------------- */

async function onEffectChanged(effect, changes) {
  if (!isActiveGM() || !isForm(effect)) return;
  const actor = effectActor(effect);
  if (!actor) return;
  const current = actor.getFlag('sdm', ACTIVE_FLAG)?.effect;
  try {
    // Switched on again after it expired: no longer expired (the update starts the form)
    if (changes && 'disabled' in changes && !effect.disabled && effect.duration?.expired && current !== effect.uuid) {
      await effect.update({ 'duration.expired': false, start: formStart(effect) });
      return;
    }
    if (formIsOn(effect)) await startForm(effect);
    else if (current === effect.uuid) {
      await endForm(actor);
      // Its duration ran out: the effect goes too (one from an item is switched off, to be taken again)
      if (effect.duration?.expired) await removeFormEffect(effect);
    }
  } catch (error) {
    console.error('SDM | Form failed', error);
  }
}

async function onEffectDeleted(effect) {
  if (!isActiveGM()) return;
  const parent = effect.parent;
  const actor = parent?.documentName === 'Actor' ? parent : parent?.actor;
  if (actor && actor.getFlag('sdm', ACTIVE_FLAG)?.effect === effect.uuid) await endForm(actor);
}

/** Its temporary life ran out: a form that ends then ends. */
async function onUpdateActor(actor, changes) {
  if (!isActiveGM() || foundry.utils.getProperty(changes, 'system.temporary_life.value') === undefined) return;
  const active = actor.getFlag('sdm', ACTIVE_FLAG);
  if (!active?.endsAtZero || (Number(actor.system.temporary_life?.value) || 0) > 0) return;
  const effect = fromUuidSync(active.effect);
  if (effect) await removeFormEffect(effect);
  else await endForm(actor);
}

/** The sheet: a banner with the form (and End form); granted items marked, set-aside items faded. */
function onRenderActorSheet(app, html) {
  const actor = app.document ?? app.actor;
  const active = actor?.getFlag?.('sdm', ACTIVE_FLAG);
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root) return;
  root.querySelector('.sdm-form-banner')?.remove();
  if (active) {
    const content = root.querySelector('.window-content') ?? root;
    const temp = actor.system?.temporary_life;
    const banner = document.createElement('div');
    banner.className = 'sdm-form-banner';
    banner.innerHTML =
      `${active.img ? `<img src="${esc(active.img)}" alt="" />` : '<i class="fa-solid fa-paw"></i>'}` +
      `<span class="sdm-form-name">${esc($fmt('SDM.Form.Banner', { form: active.name ?? '' }))}</span>` +
      (temp?.enabled ? `<span class="sdm-form-life" data-tooltip="${esc($l10n('SDM.TemporaryLife'))}"><i class="fa-solid fa-heart"></i> ${Number(temp.value) || 0}</span>` : '') +
      (actor.isOwner ? `<button type="button" class="sdm-form-end"><i class="fa-solid fa-person-walking-arrow-loop-left" inert></i> ${esc($l10n('SDM.Form.End'))}</button>` : '');
    banner.querySelector('.sdm-form-end')?.addEventListener('click', event => {
      event.preventDefault();
      dismissForm(actor);
    });
    content.prepend(banner);
  }
  for (const row of root.querySelectorAll('[data-item-id]')) {
    const item = actor?.items?.get(row.dataset.itemId);
    if (!item) continue;
    if (item.getFlag('sdm', GRANT_FLAG)) row.classList.add('sdm-form-granted');
    // The item whose form its bearer is in: a paw by its name
    if (active && fromUuidSync(active.effect)?.parent === item && !row.querySelector('.sdm-form-source')) {
      const mark = document.createElement('i');
      mark.className = 'fa-solid fa-paw sdm-form-source';
      mark.dataset.tooltip = $fmt('SDM.Form.Banner', { form: active.name ?? '' });
      (row.querySelector('.item-name') ?? row).append(mark);
    }
    if (item.getFlag('sdm', SET_ASIDE_FLAG)) row.classList.add('sdm-form-set-aside');
  }
}

/**
 * Granted items belong to the form: they can't be given, traded or dropped (no copy anywhere else),
 * and players can't delete them; the form adds and removes them itself.
 */
function onPreCreateGranted(item, data, options, userId) {
  if (options?.sdmFormGrant || !foundry.utils.getProperty(data, `flags.sdm.${GRANT_FLAG}`)) return;
  if (userId === game.user.id) ui.notifications.warn($fmt('SDM.Form.GrantedStays', { item: item.name }));
  return false;
}

function onPreDeleteGranted(item, options, userId) {
  if (options?.sdmFormGrant || !item.getFlag('sdm', GRANT_FLAG) || game.users.get(userId)?.isGM) return;
  if (userId === game.user.id) ui.notifications.warn($fmt('SDM.Form.GrantedStays', { item: item.name }));
  return false;
}

/**
 * A form with a counter cost: starting it spends the counter (the item's, or the bearer's when the
 * reference is "actor:<key>"); without enough left, the form does not start.
 */
function onPreUpdateFormEffect(effect, changes) {
  const form = effect.system?.form;
  if (!form?.enabled || changes.disabled !== false || !effect.disabled) return;
  const ref = `${form.counter ?? ''}`.trim();
  if (!ref) return;
  const parent = effect.parent;
  const item = parent?.documentName === 'Item' ? parent : null;
  const actor = parent?.documentName === 'Actor' ? parent : (item?.actor ?? null);
  const cost = Math.max(Math.trunc(Number(numberValue(form.counter_cost, { item, actor })) || 0), 0);
  if (!cost) return;
  const fromActor = ref.startsWith('actor:');
  const key = fromActor ? ref.slice(6) : ref;
  const holder = fromActor ? actor : (item ?? actor);
  const counter = holder?.system?.counters?.[key];
  if (!counter) {
    console.warn(`SDM | Form "${form.name || effect.name}": counter "${ref}" not found`);
    return;
  }
  const noCost = () => {
    ui.notifications.warn($fmt('SDM.Form.NoCost', { form: form.name || effect.name, counter: counter.label || key }));
    return false;
  };
  // The item's uses counter follows its mode (left or spent); any other counter counts down
  if (item && holder === item && getUsesCounter(item)?.key === key) {
    const update = spendUsesUpdate(item, cost);
    if (!update) return noCost();
    item.update(update);
    return;
  }
  const value = Number(counter.value) || 0;
  if (value < cost) return noCost();
  holder.update({ [`system.counters.${key}.value`]: value - cost });
}

export function setupForms() {
  Hooks.on('preUpdateActiveEffect', onPreUpdateFormEffect);
  Hooks.on('preCreateItem', onPreCreateGranted);
  Hooks.on('preDeleteItem', onPreDeleteGranted);
  Hooks.on('createActiveEffect', onEffectChanged);
  Hooks.on('updateActiveEffect', (effect, changes) => {
    if ('disabled' in changes || foundry.utils.hasProperty(changes, 'system.form.enabled') || foundry.utils.hasProperty(changes, 'duration.expired')) {
      return onEffectChanged(effect, changes);
    }
    // Its values changed while it is on: the numbers it makes change with them
    if (FORM_NUMBER_PATHS.some(path => foundry.utils.hasProperty(changes, path))) return refreshFormNumbers(effect);
    // Its tags changed while it is on: so does what the actor is
    if (foundry.utils.hasProperty(changes, 'system.form.tags')) return refreshFormTags(effect);
  });
  Hooks.on('deleteActiveEffect', onEffectDeleted);
  Hooks.on('updateActor', onUpdateActor);
  Hooks.on('renderActorSheetV2', onRenderActorSheet);
  Hooks.on('renderTokenHUD', onRenderTokenHUD);
  Hooks.on('updateToken', onUpdateTokenLook);
}

/**
 * A token's image or name changed (a form taken or ended): its combatants show the new one. Core
 * takes them from the token only when the combatant is prepared; one with its own image or name
 * set is left alone.
 */
function onUpdateTokenLook(token, changes) {
  if (!foundry.utils.hasProperty(changes, 'texture.src') && !('name' in changes)) return;
  let changed = false;
  for (const combat of game.combats) {
    for (const combatant of combat.combatants) {
      if (combatant.tokenId !== token.id || combatant.sceneId !== token.parent?.id) continue;
      if (combatant._source.img && combatant._source.name) continue;
      combatant.reset();
      changed = true;
    }
  }
  if (changed) ui.combat?.render();
}

/* -------------------------------------------- */
/*  Forms an item carries (a trait, a hide)     */
/* -------------------------------------------- */

/** The forms an item gives its bearer (its form effects applied to the bearer, switched off until taken). */
export function itemForms(item) {
  if (!item?.actor) return [];
  return (item.effects?.contents ?? []).filter(effect => isForm(effect) && effect.transfer);
}

/** The bearer is in one of this item's forms now. */
export function itemFormOn(item) {
  const current = currentForm(item?.actor);
  return !!current && current.parent === item;
}

/** Take one of the item's forms (picked when it has several): its effect is switched on. */
export async function takeItemForm(item) {
  const forms = itemForms(item).filter(effect => effect.disabled || currentForm(item.actor) !== effect);
  return takeOneForm(forms, item.name);
}

/** Switch on one of these form effects, picked in a small dialog when there are several. */
export async function takeOneForm(forms, title) {
  if (!forms.length) return;
  let effect = forms[0];
  if (forms.length > 1) {
    const options = forms.map(f => `<option value="${esc(f.uuid)}">${esc(f.name)}</option>`).join('');
    const uuid = await foundry.applications.api.DialogV2.prompt({
      window: { title, icon: 'fa-solid fa-paw' },
      content: `<div class="form-group"><label>${esc($l10n('SDM.Form.Title'))}</label><select name="form">${options}</select></div>`,
      ok: { label: 'SDM.Form.Take', icon: 'fa-solid fa-paw', callback: (event, button) => button.form.elements.form.value },
      rejectClose: false
    });
    if (!uuid) return;
    effect = forms.find(f => f.uuid === uuid) ?? effect;
  }
  if (!game.users.activeGM) return ui.notifications.warn($l10n('SDM.ErrorNoActiveGM'));
  await effect.update({ disabled: false });
}

/** The forms the actor can take now: its own switched-off form effects and those its items give. */
export function availableForms(actor) {
  const forms = [];
  for (const effect of actor?.allApplicableEffects?.() ?? []) {
    if (isForm(effect) && effect.disabled && effect.isOwner) forms.push(effect);
  }
  return forms;
}

/* -------------------------------------------- */
/*  Token HUD: end the form, or take one        */
/* -------------------------------------------- */

const HUD_CLASS = 'sdm-form-hud';

function onRenderTokenHUD(hud, html) {
  const token = hud?.document ?? hud?.object?.document;
  const actor = token?.actor;
  if (!actor?.isOwner) return;
  const current = currentForm(actor);
  const inForm = !!actor.getFlag('sdm', ACTIVE_FLAG);
  const forms = inForm ? [] : availableForms(actor);
  if (!inForm && !forms.length) return;
  const root = html?.querySelectorAll ? html : html?.[0];
  if (!root || root.querySelector(`.${HUD_CLASS}`)) return;

  const label = inForm
    ? $fmt('SDM.Form.EndNamed', { form: current?.name ?? actor.getFlag('sdm', ACTIVE_FLAG)?.name ?? '' })
    : forms.length === 1 ? $fmt('SDM.Form.TakeNamed', { form: forms[0].name }) : $l10n('SDM.Form.Take');
  const button = document.createElement('button');
  button.type = 'button';
  button.classList.add('control-icon', HUD_CLASS);
  if (inForm) button.classList.add('active');
  button.dataset.tooltip = label;
  button.setAttribute('aria-label', label);
  button.innerHTML = '<i class="fa-solid fa-paw" inert></i>';
  button.addEventListener('click', async event => {
    event.preventDefault();
    event.stopPropagation();
    hud.close?.();
    if (inForm) await dismissForm(actor);
    else await takeOneForm(forms, actor.name);
  });
  (root.querySelector('.col.right') ?? root).append(button);
}

/** The actor's form now: { effect, name, img } (effect: null when its effect is gone), or null. */
export function formNow(actor) {
  const active = actor?.getFlag?.('sdm', ACTIVE_FLAG);
  if (!active) return null;
  return { effect: currentForm(actor), name: active.name ?? '', img: active.img ?? '' };
}

/** Granted copies take no slots (itemUtils). */
export function isFormGranted(item) {
  return !!item?.getFlag?.('sdm', GRANT_FLAG);
}
