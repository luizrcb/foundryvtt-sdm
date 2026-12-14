import { applyNpcProfile, getNpcProfile } from '../helpers/npcVariability.mjs';
import { applyFormAbilities, applyFormNumbers, dismissForm, itemFormOn, itemForms, takeItemForm } from '../helpers/forms.mjs';
import { applyBondAbilities, applyBondMirrorAway, applyBondPlayerXp, redirectBorrowed, redirectPlayerXp } from '../helpers/bonds.mjs';
import { featureEnabled } from '../helpers/features.mjs';
import { canLeaveLight, isLightSource, isLit, leaveLight, lightBlockedReason, lightItem, putOutLight } from '../helpers/lights.mjs';
import { blockedReason, isDormantEffect, showsUse, useItem } from '../app/use-item.mjs';
import { resetCounters } from '../helpers/counters.mjs';
import { canRefillUses } from '../helpers/itemUses.mjs';
import { empowerItem, getBoost, isEmpowered } from '../rolls/boost.mjs';
import { resolveEffectReferences } from '../helpers/effectReferences.mjs';
import { announce, noteLifeSource } from '../integrations/systemHooks.mjs';
import { skipsItsActor } from '../helpers/auras.mjs';
import { collectResistances, resistanceLabel } from '../helpers/damage.mjs';
import { planeAbility } from '../helpers/noosphere.mjs';
import {
  BASE_DEFENSE_VALUE,
  getLevel,
  getMaxLife,
  getNPCDataByLevel,
  getXpForLevel,
  MAX_ATTRIBUTE_VALUE,
  postConsumeSupplies,
  postLifeChange
} from '../helpers/actorUtils.mjs';
import {
  ActorType,
  DEFAULT_CARAVAN_ICON,
  DEFAULT_CHARACTER_ICON,
  DEFAULT_NPC_ICON,
  GearType,
  ItemType,
  SizeUnit,
  SLOTS_PER_SACK,
  TraitType
} from '../helpers/constants.mjs';
import { $fmt, $l10n, capitalizeFirstLetter, isNewFormulaBetter, safeEvaluate } from '../helpers/globalUtils.mjs';
import {
  BURDEN_ITEM_TYPES,
  checkIfItemIsAlsoAnArmor,
  convertSizeUnit,
  convertToCash,
  GEAR_ITEM_TYPES,
  UnarmedDamageItem,
  getSlotsTaken,
  onItemCreateActiveEffects,
  onItemUpdate
} from '../helpers/itemUtils.mjs';
import { mergeSimilarItems, splitStackIntoTwo } from '../helpers/stackUtils.mjs';
import { templatePath } from '../helpers/templates.mjs';
import { computeCaravanTransport } from '../helpers/transportUtils.mjs';
import { promptSplitStackFirstQty } from '../items/splitDialog.mjs';
import {
  animateItem,
  applyAnimatedWear,
  deanimateFallenCreature,
  deanimateItem,
  isAnimatable,
  isAnimatedNpc,
  isAnimationBlocked,
  isRideItem,
  requestAnimation,
  requestDeanimation
} from '../helpers/animatedItems.mjs';
import { addCashToActor, removeCashFromActor } from '../macros/gm/giveCash.mjs';
import { grantedSkillMod, grantedSkillName, grantsSkill } from '../helpers/skillGrants.mjs';
import { postDiceSummary } from '../macros/gm/giveHeroDice.mjs';
import { heroDieCounters, rechargeWithHeroDie, zeroLifeRescue } from '../helpers/onceAbilities.mjs';

const { renderTemplate } = foundry.applications.handlebars;
const { DialogV2 } = foundry.applications.api;

/**
 * Extend the base Actor document by defining a custom roll data structure which is ideal for the Simple system.
 * @extends {Actor}
 */
export class SdmActor extends Actor {
  static getDefaultArtwork(actorData) {
    let icon = DEFAULT_CHARACTER_ICON;

    if (actorData.type === ActorType.NPC) {
      icon = DEFAULT_NPC_ICON;
    }

    if (actorData.type === ActorType.CARAVAN) {
      icon = DEFAULT_CARAVAN_ICON;
    }

    return { img: icon, texture: { src: icon } };
  }

  async _preCreate(data, options, user) {
    await super._preCreate(data, options, user);
    const updates = {};

    let disposition = CONST.TOKEN_DISPOSITIONS.NEUTRAL;

    const tokenData = {
      name: data.name,
      displayName: CONST.TOKEN_DISPLAY_MODES.OWNER,
      displayBars: CONST.TOKEN_DISPLAY_MODES.OWNER,
      disposition: disposition,
      lockRotation: true,
      sight: {}
    };
    tokenData.sight.enabled = true;

    // NPCs created at a level (generators, spawned from items, by hand) start with that level's XP
    if (data.type === ActorType.NPC) {
      const level = parseInt(data.system?.level, 10) || 0;
      const xp = parseInt(data.system?.experience, 10) || 0;
      if (level > 0 && xp < getXpForLevel(level)) {
        this.updateSource({ 'system.experience': `${getXpForLevel(level)}` });
      }
    }

    if ([ActorType.CHARACTER, ActorType.CARAVAN].includes(data.type)) {
      tokenData.disposition = CONST.TOKEN_DISPOSITIONS.FRIENDLY;
      tokenData.actorLink = true;
    }

    updates.prototypeToken = tokenData;

    this.updateSource(updates);
  }

  /** @override */
  async _preUpdate(changes, options, user) {
    const result = await super._preUpdate(changes, options, user);
    if (result === false) return false;

    // A borrowed ability (a weapon's strength is its bearer's) changes on the one that has it
    if (this.type === ActorType.CHARACTER && user.id === game.user.id) {
      const redirected = redirectBorrowed(this, changes);
      if (redirected) {
        if (redirected.partner.isOwner) redirected.partner.update(redirected.update);
        else ui.notifications.warn(game.i18n.format('SDM.Bond.NotOwner', { name: redirected.partner.name }));
      }
    }

    // A weapon and its bearer: one Player XP pool, kept on the weapon (a change on the bearer goes to it)
    if (
      this.type === ActorType.CHARACTER &&
      user.id === game.user.id &&
      (user.isGM || options.sdmInvestXp || options.sdmReroll)
    ) {
      const xpRedirect = redirectPlayerXp(this, changes, { reset: !!options.sdmReroll });
      if (xpRedirect) {
        if (xpRedirect.partner.isOwner) xpRedirect.partner.update(xpRedirect.update, { sdmInvestXp: true });
        else ui.notifications.warn(game.i18n.format('SDM.Bond.NotOwner', { name: xpRedirect.partner.name }));
      }
    }

    // Only the Referee edits XP directly; players invest it (sdmInvestXp option) or reroll their
    // character (sdmReroll: XP back to a new character's)
    if (!user.isGM && !options.sdmInvestXp && !options.sdmReroll && changes.system) {
      for (const key of ['experience', 'player_experience']) {
        if (changes.system[key] !== undefined && `${changes.system[key]}` !== `${this.system[key]}`) {
          delete changes.system[key];
        }
      }
    }

    // The prototype token follows the actor's image (while it was the same) and name (an image or
    // name set on purpose for the prototype in the same update is left alone)
    const proto = this.prototypeToken;
    const { getProperty, setProperty } = foundry.utils;
    if (
      changes.img !== undefined &&
      changes.img !== this.img &&
      proto?.texture?.src === this.img &&
      getProperty(changes, 'prototypeToken.texture.src') === undefined
    ) {
      setProperty(changes, 'prototypeToken.texture.src', changes.img);
    }
    if (
      changes.name !== undefined &&
      changes.name !== this.name &&
      getProperty(changes, 'prototypeToken.name') === undefined
    ) {
      setProperty(changes, 'prototypeToken.name', changes.name);
    }

    // A token's own sheet always gives the token on the grid its new image
    if (this.isToken && this.token && changes.img !== undefined && changes.img !== this.img) {
      options.sdmTokenImg = changes.img;
    }

    // A linked actor's tokens on the grid take its new name, and its new image while their art was
    // the same (the actor's own image to compare against, before the update)
    if (!this.isToken && (changes.img !== undefined || changes.name !== undefined)) {
      options.sdmLookBefore = {
        img: this.img,
        // A prototype token passed in the same update (a summoned copy) is its own choice
        protoInUpdate: getProperty(changes, 'prototypeToken.texture.src') !== undefined
      };
    }

    // Character levels gained grant upgrades to choose (each level only once)
    if (
      this.type === ActorType.CHARACTER &&
      changes.system?.experience !== undefined &&
      changes.system?.upgrades_level === undefined
    ) {
      const xp = parseInt(safeEvaluate(`${changes.system.experience}`.trim()), 10) || 0;
      // Level 1 is the starting level: only levels from 2 on give an upgrade
      const newLevel = Math.max(getLevel(xp), 1);
      const granted = Math.max(this.system.upgrades_level ?? this.system.level ?? 0, 1);
      if (newLevel > granted) {
        changes.system.pending_upgrades = (this.system.pending_upgrades ?? 0) + (newLevel - granted);
        changes.system.upgrades_level = newLevel;
        options.sdmLevelUp = newLevel;
      } else if (newLevel < granted && this.system.upgrades_level !== null) {
        // XP taken back (undo): the upgrades of the lost levels that were not chosen go away
        changes.system.pending_upgrades = Math.max((this.system.pending_upgrades ?? 0) - (granted - newLevel), 0);
        changes.system.upgrades_level = newLevel;
      }
    }
    return result;
  }

  // Override the _onUpdate method to handle level changes
  /** @override */
  async _onUpdate(changed, options, userId) {
    await super._onUpdate(changed, options, userId);

    // A level gained (a character's pending upgrade): its own sound, once (the updating client's game)
    if (options.sdmLevelUp && userId === game.user.id) announce('levelUp', { actor: this, level: options.sdmLevelUp });

    // A token's own sheet renames the token on the grid too: the nameplate reads the token's name,
    // and Foundry copies it from the actor only when the token is created
    const token = this.token;
    if (token && userId === game.user.id && changed.name !== undefined && token.name !== this.name) {
      await token.update({ name: this.name });
    }

    // Its image too: the grid draws the token's own art, not the actor's portrait
    if (token && userId === game.user.id && options.sdmTokenImg !== undefined && token.texture.src !== options.sdmTokenImg) {
      await token.update({ 'texture.src': options.sdmTokenImg });
    }

    // A linked actor's tokens on the grid take its new name, and its new image while their art was
    // the same; the ones whose art was different are asked about (the prototype token follows in
    // _preUpdate)
    if (!this.isToken && userId === game.user.id && options.sdmLookBefore && !options.sdmForm) {
      const before = options.sdmLookBefore.img;
      const linked = game.scenes.contents.flatMap(scene =>
        scene.tokens.filter(t => t.actorLink && t.actorId === this.id)
      );
      const different = [];
      for (const linkedToken of linked) {
        const update = {};
        if (changed.img !== undefined) {
          if (linkedToken.texture.src === before) update['texture.src'] = this.img;
          else if (linkedToken.texture.src !== this.img) different.push(linkedToken);
        }
        if (changed.name !== undefined && linkedToken.name !== this.name) {
          update.name = this.name;
        }
        if (!foundry.utils.isEmpty(update)) await linkedToken.update(update);
      }
      // The prototype token's own art may differ too
      const protoDiffers = changed.img !== undefined &&
        !options.sdmLookBefore.protoInUpdate &&
        this.prototypeToken.texture.src !== this.img;
      if (different.length || protoDiffers) {
        const yes = await foundry.applications.api.DialogV2.confirm({
          window: { title: this.name },
          content: `<p>${$l10n('SDM.TokenArtUpdate')}</p>`,
          modal: true,
          rejectClose: false,
          yes: { label: $l10n('SDM.ButtonYes') },
          no: { label: $l10n('SDM.ButtonNo') }
        });
        if (yes) {
          for (const linkedToken of different) await linkedToken.update({ 'texture.src': this.img });
          if (protoDiffers) await this.update({ 'prototypeToken.texture.src': this.img });
        }
      }
    }

    const shouldPlayLevelUpSound = game.settings.get('sdm', 'shouldPlayLevelUpSoundFx');
    const levelUpSoundFx = game.settings.get('sdm', 'levelUpSoundFx');
    const properties = ['player_experience', 'debt', 'wealth', 'revenue', 'expense', 'experience'];
    const updates = {};

    for (const prop of properties) {
      if (changed.system?.[prop] !== undefined) {
        let value = safeEvaluate(`${changed.system[prop]}`.trim());
        value = parseInt(value, 10) || 0;
        updates[`system.${prop}`] = `${value.toString()}`;
      }
    }

    if (Object.keys(updates).length > 0) {
      await this.update(updates);
    }

    // Animated item that walked away: losing life notches or breaks the item
    if (
      this.type === ActorType.NPC &&
      changed.system?.life?.value !== undefined &&
      userId === game.user.id &&
      isAnimatedNpc(this)
    ) {
      await applyAnimatedWear(this);
    }
    // ...and at 0 life the creature turns back into the item (done by the active Referee)
    if (this.type === ActorType.NPC && changed.system?.life?.value !== undefined && isAnimatedNpc(this)) {
      await deanimateFallenCreature(this);
    }

    // NPC: gaining XP gains levels (stats from its source table, or the generic one)
    if (
      this.type === ActorType.NPC &&
      changed.system?.experience !== undefined &&
      userId === game.user.id &&
      !isAnimatedNpc(this)
    ) {
      const xp = parseInt(safeEvaluate(`${changed.system.experience}`.trim()), 10) || 0;
      const xpLevel = getLevel(xp);
      if (xpLevel > (this.system.level ?? 0)) await this.levelUpNpcTo(xpLevel);
    }

    if (changed.system?.experience !== undefined && this.type !== ActorType.NPC) {
      let resultingExperience = safeEvaluate(changed.system?.experience);
      resultingExperience = parseInt(resultingExperience, 10);
      const newLevel = getLevel(resultingExperience);

      if (shouldPlayLevelUpSound && newLevel > this.system.level) {
        foundry.audio.AudioHelper.play(
          {
            src: levelUpSoundFx,
            volume: 1,
            autoplay: true,
            loop: false
          },
          true
        );
      }

      const baseLife = getMaxLife(newLevel);

      const effectiveMaxLife = baseLife + this.system.life.bonus - this.system.life.imbued;
      const lifeAmountToIncrease = effectiveMaxLife - this.system.life.max; // Preserve lost health

      const maxHeroDice = Math.max(newLevel + this.system.hero_dice.bonus, 1);
      const maxBloodDice = Math.max(newLevel + this.system.blood_dice.bonus, 1);
      const currentHeroDiceSpent = this.system.hero_dice.max - this.system.hero_dice.value;
      const remainingHeroDice = maxHeroDice - currentHeroDiceSpent;

      await this.update({
        'system.experience': `${resultingExperience.toString()}`,
        'system.level': newLevel,
        'system.hero_dice.max': Math.max(maxHeroDice, 1),
        'system.hero_dice.value': Math.min(remainingHeroDice, maxHeroDice),
        'system.blood_dice.max': Math.max(maxBloodDice, 1),
        'system.life.base': baseLife,
        'system.life.value': this.system.life.value + lifeAmountToIncrease // Cap current health
      });
    }

    if (changed.system?.life?.value !== undefined) {
      if (changed.system?.life?.value > this.system.life.max) {
        await this.update({
          'system.life.value': this.system.life.max
        });
      }
    }

    if (changed.system?.borrowed_life?.value !== undefined) {
      if (changed.system?.borrowed_life?.value > this.system.borrowed_life.max) {
        await this.update({
          'system.borrowed_life.value': this.system.borrowed_life.max
        });
      }
    }

    if (changed.system?.temporary_life?.value !== undefined) {
      if (changed.system?.temporary_life?.value > this.system.temporary_life.max) {
        await this.update({
          'system.temporary_life.value': this.system.temporary_life.max
        });
      }
    }

    if (changed.system?.abilities) {
      const abilities = changed.system.abilities;

      // Iterate over updated abilities
      for (const [abilityKey, abilityData] of Object.entries(abilities)) {
        const systemAbility = this.system.abilities[abilityKey];
        if (abilityData.current !== undefined) {
          if (abilityData.current > systemAbility.base + systemAbility.bonus) {
            abilityData.current = systemAbility.base + systemAbility.bonus;
          }

          if (abilityData.current < 0) {
            abilityData.current = 0;
          }

          await this.update({
            [`system.abilities.${abilityKey}.current`]: abilityData.current
          });
        }

        if (abilityData.base !== undefined) {
          const updateData = {
            [`system.abilities.${abilityKey}.base`]: abilityData.base
          };

          if (abilityData.base + systemAbility.bonus < systemAbility.current) {
            abilityData.current = abilityData.base + systemAbility.bonus;
            updateData[`system.abilities.${abilityKey}.current`] = abilityData.current;
          }

          await this.update(updateData);
        }
      }
    }
  }

  /** @override */
  prepareData() {
    // Prepare data for the actor. Calling the super version of this executes
    // the following, in order: data reset (to clear active effects),
    // prepareBaseData(), prepareEmbeddedDocuments() (including active effects),
    // prepareDerivedData().
    super.prepareData();
  }

  /** @override */
  prepareBaseData() {
    super.prepareBaseData();
    // Data modifications in this step occur before processing embedded
    // documents or derived data.
  }

  prepareEmbeddedDocuments() {
    this._embeddedPreparation = true;
    super.prepareEmbeddedDocuments();
    delete this._embeddedPreparation;
  }

  /** Effects of usable items (consumables) only apply when the item is used, not while carried. */
  *allApplicableEffects() {
    for (const effect of super.allApplicableEffects()) {
      if (isDormantEffect(effect)) continue;
      // An aura's changes go to the tokens around (copies), not to its own actor unless "applies to self"
      if (skipsItsActor(effect, this)) continue;
      // While core collects token changes (see applyActiveEffects): only token-only effects
      if (this._sdmTokenEffectsOnly && !isTokenOnlyEffect(effect)) continue;
      yield effect;
    }
  }

  applyActiveEffects(phase) {
    // Token changes (token.light.* from item lights): core v14 routes them to the actor's tokens.
    // Let core handle the effects made only of token changes; the rest goes through our pipeline,
    // which skips token keys.
    this._sdmTokenEffectsOnly = true;
    try {
      super.applyActiveEffects(phase);
    } finally {
      this._sdmTokenEffectsOnly = false;
    }

    const overrides = {};
    const changes = [];
    const rollData = this.getRollData();
    const allEffects = this.allApplicableEffects();

    for (const effect of allEffects) {
      if (!effect.active) continue;

      changes.push(
        ...effect.system.changes
          .filter(c => (c.phase ?? 'initial') === phase)
          .map(change => {
            const c = foundry.utils.deepClone(change);
            c.effect = effect;
            c.priority = c.priority ?? c.mode * 10;
            return c;
          })
      );

      // Statuses only need to be collected once per prepare cycle.
      if (phase === 'initial') {
        for (const statusId of effect.statuses) this.statuses.add(statusId);
      }
    }

    changes.sort((a, b) => a.priority - b.priority);

    for (const change of changes) {
      if (!change.key || change.key.startsWith('token.')) continue;

      // @actor / @item / @items.<identifier or id> references
      const itemParent = change.effect?.parent;
      change.value = resolveEffectReferences(change.value, {
        actor: this,
        item: itemParent?.documentName === 'Item' ? itemParent : null,
        effect: change.effect
      });

      const applied = ActiveEffect.applyChange(this, change, { replacementData: rollData });
      Object.assign(overrides, applied);
    }

    foundry.utils.mergeObject(this.overrides, foundry.utils.expandObject(overrides));
  }

  /**
   * Defense from the size of readied armor (Armorborn, Redlander): per stone of each readied
   * armor (armor subtype or armor feature, not broken), sizes added up and rounded up per item
   * (0.5 → 1, 1.1 → 2; 1 sack = 10 stones).
   */
  getArmorStoneDefense() {
    const perStone = Number(this.system.armor_stone_defense) || 0;
    if (!perStone) return 0;
    const stones = this.items
      .filter(
        item =>
          item.type === ItemType.GEAR &&
          item.system.readied &&
          item.system.status !== 'broken' &&
          (item.system.type === GearType.ARMOR || item.system.features?.has?.('armor'))
      )
      .reduce((sum, item) => {
        const { value = 0, unit = SizeUnit.STONES } = item.system.size ?? {};
        if (!value || unit === SizeUnit.CASH) return sum;
        return sum + Math.ceil(convertSizeUnit(Number(value), unit, SizeUnit.STONES) - 1e-9);
      }, 0);
    return perStone * stones;
  }

  /** The character's unarmed damage dice go up by its unarmed damage steps (Ur-War Program: 1d3 → 1d4). */
  _applyUnarmedDamageSteps() {
    const steps = Math.trunc(Number(this.system.unarmed_damage_steps) || 0);
    if (steps <= 0) return;
    for (const item of this.items) {
      const isUnarmed =
        item._stats?.compendiumSource === UnarmedDamageItem || item.getFlag?.('sdm', 'fromCompendium') === UnarmedDamageItem;
      if (!isUnarmed || !item.system.weapon?.damage) continue;
      item.system.weapon.damage.base = item._adjustDamageStep(item.system.weapon.damage.base, 1, steps);
    }
  }

  _prepareCharacterData() {
    const data = this.system;
    this._applyUnarmedDamageSteps();

    data.armor = this.getArmor();
    data.ward = this.getWard();

    const baseDefense = game.settings.get('sdm', 'baseDefense') || BASE_DEFENSE_VALUE;
    const baseMentalDefense = game.settings.get('sdm', 'baseMentalDefense') || BASE_DEFENSE_VALUE;
    const baseSocialDefense = game.settings.get('sdm', 'baseSocialDefense') || BASE_DEFENSE_VALUE;

    const bonusDefense = (data.defense_bonus || 0) + this.getArmorStoneDefense();
    const mentalDefenseBonus = data.mental_defense_bonus || 0;
    const socialDefenseBonus = data.social_defense_bonus || 0;
    // 1. Calcular valores derivados
    const life = data.life;
    life.max = life.base + life.bonus - life.imbued;

    const borrowed = data.borrowed_life;
    if (borrowed.max_limit > 0) {
      borrowed.max = borrowed.max_limit;
    } else {
      borrowed.max = life.base + life.bonus;
    }

    // Hero dice: the level's own dice plus the extras (traits, burdens, effects)
    const heroDice = data.hero_dice;
    heroDice.max = Math.max(data.level + heroDice.bonus, 1);
    heroDice.value = Math.min(heroDice.value, heroDice.max);

    // Blood dice follow the same rule
    const bloodDice = data.blood_dice;
    bloodDice.max = Math.max(data.level + bloodDice.bonus, 1);
    bloodDice.value = Math.min(bloodDice.value, bloodDice.max);

    // 3. Processar atributos
    for (const [key, ability] of Object.entries(data.abilities)) {
      ability.full = ability.base + ability.bonus;
    }

    const agility = data.abilities['agi'];
    const charisma = data.abilities['cha'];

    const calculatedDefense = baseDefense + agility.current + data.armor + bonusDefense;
    // In the Noosphere the mind defends: a Dreamwalker's Thought takes the better of THO/AGI
    const calculatedMentalDefense =
      baseMentalDefense + planeAbility(this, 'tho') + data.ward + mentalDefenseBonus;
    const calculatedSocialDefense =
      baseSocialDefense + charisma.current + data.prestige + socialDefenseBonus;

    data.defense = Math.min(calculatedDefense, MAX_ATTRIBUTE_VALUE);
    data.mental_defense = Math.min(calculatedMentalDefense, MAX_ATTRIBUTE_VALUE);
    data.social_defense = Math.min(calculatedSocialDefense, MAX_ATTRIBUTE_VALUE);

    const estimatedWealth = this.getEstimatedWealth();

    const totalCash = this.getTotalCash();

    const { burdenPenalty, items, traits } = this.checkInventorySlots();

    this.system.burden_penalty = burdenPenalty || 0;
    this.system.item_slots_taken = items.slotsTaken;
    this.system.trait_slots_taken = traits.slotsTaken;
    this.system.packed_item_slots_taken = items.packedTaken;
    this.system.inventory_value = estimatedWealth;
    this.system.total_cash = totalCash;
    this.system.wealth = totalCash + estimatedWealth;
  }

  _prepareCaravanData() {
    const estimatedWealth = this.getEstimatedWealth();
    const totalCash = this.getTotalCash();

    //const currentCarriedWeight = this.getTotalCargoWeight();
    // const overloaded = currentCarriedWeight > this.maxWeight;

    this.system.inventory_value = estimatedWealth;
    this.system.total_cash = totalCash;
    this.system.wealth = totalCash + estimatedWealth;
    // this.system.overloaded = overloaded;

    if (game.settings.get('sdm', 'automateCaravanTransport')) {
      const mounts = this.items.filter(i => i.type === ItemType.MOUNT);
      const vehicles = this.items.filter(i => i.type === ItemType.VEHICLE);

      // Boatmaster: the crew's extra sacks on boats, added up
      const boatBonus = Object.values(this.system.crew ?? {}).reduce((sum, member) => {
        const actor = member?.id ? fromUuidSync(member.id) : null;
        return sum + (Number(actor?.system?.boat_capacity_bonus) || 0);
      }, 0);
      const result = computeCaravanTransport({ mounts, vehicles, boatBonus });

      this.system.capacity = result.capacity;

      // uncapped. Keep any active-effect change made to system.speed (applied before this step).
      const effectSpeedDelta = (this.system.speed || 0) - (this._source.system.speed || 0);
      this.system.speed = result.speedRaw + (this.system.speed_bonus || 0) + effectSpeedDelta;

      this.system.transport_breakdown = result.breakdown;
      this.system.transport_under_hauled = result.underHauled;
    }
  }

  _prepareNpcData() {
    // Defense: the typed value plus what it wears (readied armor, as for characters) and the effects'
    // bonuses (system.defense_bonus); mental and social attacks meet it plus their own bonuses. The
    // sheet edits the typed value.
    const data = this.system;
    const typed = Number(data.defense) || 0;
    data.defense = Math.max(typed + this.getArmor() + (Number(data.defense_bonus) || 0), 0);
    data.mental_defense = Math.max(typed + (Number(data.mental_defense_bonus) || 0), 0);
    data.social_defense = Math.max(typed + (Number(data.social_defense_bonus) || 0), 0);

    const { burdenPenalty, items } = this.checkInventorySlots();

    if (!this.id || this.inCompendium) {
      return;
    }

    this.system.item_slots_taken = items.slotsTaken;
    this.system.burden_penalty = burdenPenalty;
  }

  async _onCreateDescendantDocuments(parent, collection, documents, data, options, userId) {
    await super._onCreateDescendantDocuments(parent, collection, documents, data, options, userId);

    if (collection !== 'items') return;

    for (const item of documents) {
      await onItemCreateActiveEffects(item);
    }
  }

  get totalSacks() {
    return (this.system.capacity || 0) + (this.system.capacity_bonus || 0);
  }

  get maxSlots() {
    return Math.trunc(convertSizeUnit(this.totalSacks, SizeUnit.SACKS, SizeUnit.STONES));
  }

  getHighestFeatureValue(feature) {
    if (!feature) return 0;

    const itemsArray = this.items.contents;
    const equippedGearWithFeature = itemsArray.filter(
      item =>
        item.type === ItemType.GEAR &&
        item.system?.readied === true &&
        item.system?.features?.has(feature)
    );
    const maxFeature = Math.max(...equippedGearWithFeature.map(i => i.system[feature]?.value));
    return maxFeature;
  }

  getfeaturePropertyValues(feature) {
    if (!feature) return [];

    const itemsArray = this.items.contents;
    const equippedGearWithFeature = itemsArray.filter(
      item =>
        item.type === ItemType.GEAR &&
        item.system.readied === true &&
        item.system?.features?.has(feature)
    );
    const results = equippedGearWithFeature.reduce((acc, i) => {
      acc.push(i.system[feature].value);
      return acc;
    }, []);

    return results;
  }

  get resistances() {
    return collectResistances(this).declared.map(resistanceLabel);
  }

  get flare() {
    return this.getHighestFeatureValue('flare');
  }

  _checkCarriedWeight(item, updateData) {
    if (this.type === ActorType.NPC) {
      return true;
    }

    let itemSlots = getSlotsTaken(item?.system);

    if (updateData && !updateData.system) return true;

    let updateDataSlots = updateData ? getSlotsTaken(updateData?.system) : null;

    if (updateData && item.system.container) {
      const oldContainerId = item.system.container;
      const newContainerId = updateData.system?.container ?? oldContainerId;

      // Simulate merged system
      const simulatedSystem = foundry.utils.mergeObject(
        item.system.toObject(),
        updateData.system ?? {},
        { inplace: false }
      );

      const projectedSlots = getSlotsTaken(simulatedSystem);

      // If moving to different container
      if (newContainerId !== oldContainerId) {
        const newContainer = this.items.get(newContainerId);
        if (newContainer) {
          const siblings = this.items.filter(
            i => i.system.container === newContainerId && i.id !== item.id
          );

          const total = siblings.reduce((sum, i) => sum + i.slots_taken, 0);
          const projectedTotal = total + projectedSlots;

          if (projectedTotal > newContainer.system.capacity.max) {
            ui.notifications.error('Container capacity exceeded.');
            return false;
          }
        }
      }

      // If staying in same container
      if (newContainerId === oldContainerId) {
        const container = this.items.get(oldContainerId);
        if (container) {
          const siblings = this.items.filter(
            i => i.system.container === oldContainerId && i.id !== item.id
          );

          const total = siblings.reduce((sum, i) => sum + i.slots_taken, 0);
          const projectedTotal = total + projectedSlots;

          if (projectedTotal > container.system.capacity.max) {
            ui.notifications.error('Container capacity exceeded.');
            return false;
          }
        }
      }
    }

    if (updateData?.system?.is_hallmark && !this.canAddHallmarkItem()) {
      ui.notifications.error($fmt('SDM.ErrorHallmarkLimit', { target: this.name }));
      return false;
    }

    if (updateData && updateDataSlots <= itemSlots) {
      return true;
    }

    const slotsTaken = updateData ? updateDataSlots - itemSlots : itemSlots;
    const validWeight = this._checkActorWeightLimit(slotsTaken, item.type);

    if (!validWeight) {
      ui.notifications.error($fmt('SDM.ErrorWeightLimit', { target: this.name }));
      return false;
    }
    return true;
  }

  async _onUpdateDescendantDocuments(parent, collection, documents, changes, options, userId) {
    await super._onUpdateDescendantDocuments(
      parent,
      collection,
      documents,
      changes,
      options,
      userId
    );

    if (collection !== 'items') return;

    for (const item of documents) {
      const itemChanges = changes?.find(c => c._id === item.id);
      await onItemUpdate(item, itemChanges);
    }
  }

  async _onDeleteDescendantDocuments(parent, collection, documents, ids, options, userId) {
    await super._onDeleteDescendantDocuments(parent, collection, documents, ids, options, userId);

    if (collection !== 'items') return;

    for (const item of documents) {
      if (item.system.type === GearType.CONTAINER) {
        const contents = this.items.contents.filter(i => i.system.container === item.uuid);
        for (const contained of contents) {
          try {
            await contained.update({ 'system.container': '' });
          } catch (error) {
            console.log('Could not update item in container');
          }
        }
      }
    }
  }

  _checkActorWeightLimit(additionalSlots = 0, itemType) {
    if (this.type === ActorType.NPC) {
      return true;
    }
    const itemSlotsTaken = this.system.item_slots_taken;
    const actorItemSlots = this.system.item_slots;
    const traitSlotsTaken = this.system.trait_slots_taken;
    const actorTraitSlots = this.system.trait_slots;

    if (itemType === ItemType.GEAR) {
      if (itemSlotsTaken + additionalSlots <= actorItemSlots) return true;
    } else if (itemType === ItemType.TRAIT) {
      if (traitSlotsTaken + additionalSlots <= actorTraitSlots) return true;
    }

    const actorBurdenPenalty = this.system.burden_penalty || 0;
    const newBurdenPenalTy = additionalSlots + actorBurdenPenalty;
    const maxBurdenSlots = this.system.burden_slots;

    return newBurdenPenalTy <= maxBurdenSlots;
  }

  _validateContainerCapacity(containerId, { ignoreItemId = null, simulatedItem = null } = {}) {
    const container = fromUuidSync(containerId);
    if (!container) return true;

    const actor = container.parent;
    if (!actor) return true;

    const max = container.system.capacity?.max ?? 0;

    let total = 0;

    for (const item of actor.items) {
      if (item.system.container !== containerId) continue;
      if (item.id === ignoreItemId) continue;

      total += getSlotsTaken(item.system);
    }

    if (simulatedItem) {
      total += getSlotsTaken(simulatedItem);
    }

    return total <= max;
  }

  getTotalWeight() {
    switch (this.type) {
      case ActorType.CHARACTER:
      case ActorType.NPC:
        return this.getCarriedGearWeight() + this.getBodyWeight();
      case ActorType.CARAVAN:
        return this.getCarriedGearWeight();
      default:
        return 0;
    }
  }

  canAddHallmarkItem() {
    if (this.type !== ActorType.CHARACTER) {
      return true;
    }

    const itemsArray = this.items.contents;
    // A weapon character's form is its body, not one of its hallmarks
    const formId = this.flags?.sdm?.formItem;
    const hallmarkItems = itemsArray.filter(item => item.system.is_hallmark && item.id !== formId);

    return hallmarkItems.length < this.system.level;
  }

  getAvailableSkills() {
    const result = {};
    const itemsArray = this.items.contents;

    const skillTraits = itemsArray.filter(
      item =>
        (item.type === ItemType.GEAR && item.system.type === GearType.CORRUPTION) ||
        (item.type === ItemType.TRAIT &&
          (!item.system?.learning ||
            item.system?.learning?.required_successes === 0 ||
            item.system?.skill?.rank > 0 ||
            item.system?.learning?.required_successes === item.system?.learning?.sources))
    );
    const defaultModifierStep = game.settings.get('sdm', 'skillModifierStep');
    skillTraits.forEach(trait => {
      const mod = trait.system.type === TraitType.SKILL && trait.system.skill.modifier_final;
      const modifierStep = defaultModifierStep || trait.system.skill?.modifier_step || 3;

      result[trait.uuid] = {
        id: trait.uuid,
        name: trait.name,
        mod: mod || modifierStep,
        label: `${trait.name}${mod > 0 ? ` (+${mod})` : ''}`
      };
    });
    // Gear that grants a skill while carried (a skill lemma, a skill chip): skilled (+3) or its rank
    itemsArray.filter(grantsSkill).forEach(item => {
      const name = grantedSkillName(item);
      const mod = grantedSkillMod(item);
      result[item.uuid] = { id: item.uuid, name, mod, label: `${name}${mod > 0 ? ` (+${mod})` : ''}` };
    });
    return result;
  }

  getAllEffects() {
    let effects = Array.from(this.effects);

    const items = Array.from(
      this.items.filter(it => ['gear', 'trait', 'burden'].includes(it.type))
    );
    items.forEach(item => {
      const _eff = Array.from(item.effects);
      if (_eff.length > 0) {
        const mergedEffects = [...new Set([...effects, ..._eff])];
        effects = mergedEffects;
      }
    });

    effects = effects.filter(eff => eff.transfer || eff.parent === this);

    return effects;
  }

  checkInventorySlots() {
    const isNPC = this.type === ActorType.NPC;

    const items = { slotsTaken: 0, packedTaken: 0, slots: [] };
    const traits = { slotsTaken: 0, slots: [] };
    const burdens = { slotsTaken: 0, slots: [] };

    // Sort items (readied first, then by sort)
    const allItems = this.items.contents.sort((a, b) => {
      if (a.system.readied !== b.system.readied) return a.system.readied ? -1 : 1;
      return (a.sort || 0) - (b.sort || 0);
    });

    const totalPocketValue = allItems.reduce(
      (sum, item) => sum + (item.system.pocket?.value || 0),
      0
    );

    let itemSlotsLimit = isNPC
      ? Math.trunc(this.system.capacity * SLOTS_PER_SACK)
      : this.system.item_slots;
    let traitSlotsLimit = isNPC ? 7 : this.system.trait_slots;

    let burdenPenaltyBonus = this.system.burden_penalty_bonus || 0;
    let powerSlotsBonus = this.system.power_slots_bonus || 0;
    let petSlotsBonus = this.system.pet_slots_bonus || 0;
    let augmentSlotsBonus = this.system.augment_slots_bonus || 0;
    let afflictionSlotsBonus = this.system.affliction_slots_bonus || 0;
    let smallItemBonus = (this.system.small_item_slots_bonus || 0) + totalPocketValue;
    let weaponItemBonus = this.system.weapon_item_slots_bonus || 0;
    let packedItemBonus = this.system.packed_item_slots_bonus || 0;
    let readiedItemBonus = this.system.readied_item_slots_bonus || 0;
    const readiedArmorTakeNoSlots = !!this.system.readied_armor_take_no_slots;

    // Build container hierarchy
    const containerMap = new Map();
    const rootItems = [];
    for (const item of allItems) {
      if (item.system.container) {
        if (!containerMap.has(item.system.container)) containerMap.set(item.system.container, []);
        containerMap.get(item.system.container).push(item);
      } else {
        rootItems.push(item);
      }
    }

    // Process root items (containers and loose items)
    for (const item of rootItems) {
      const isGear = item.type === ItemType.GEAR;
      const isAffliction = item.system.type === GearType.AFFLICTION;
      const isPower = item.system.type === GearType.POWER;
      const isPet = item.system.type === GearType.PET;
      const isAugment = item.system.type === GearType.AUGMENT;
      const isWeapon = item.system.type === GearType.WEAPON;
      const isWard = item.system.type === GearType.WARD;
      const isArmor = item.system.type === GearType.ARMOR;
      const isSmallItem = item.system.size.unit === SizeUnit.SOAPS;
      const isReadied = !!item.system.readied;
      const isContainer = item.system.type === GearType.CONTAINER;

      let itemSlots = getSlotsTaken(item.system);

      // Bonuses only apply to non‑container items
      if (!isContainer) {
        if (isArmor && isReadied && readiedArmorTakeNoSlots) {
          itemSlots = 0;
        } else if (
          (isWeapon || isWard) &&
          isReadied &&
          readiedArmorTakeNoSlots &&
          !!checkIfItemIsAlsoAnArmor(item)
        ) {
          itemSlots = 0;
        } else if (isPower && powerSlotsBonus > 0) {
          powerSlotsBonus -= 1;
          itemSlots = 0;
        } else if (isPet && petSlotsBonus > 0) {
          petSlotsBonus -= 1;
          itemSlots = 0;
        } else if (isAugment && augmentSlotsBonus > 0) {
          augmentSlotsBonus -= 1;
          itemSlots = 0;
        } else if (isAffliction && afflictionSlotsBonus > 0) {
          afflictionSlotsBonus -= 1;
          itemSlots = 0;
        } else if (isGear && isWeapon && weaponItemBonus > 0) {
          weaponItemBonus -= 1;
          itemSlots = 0;
        } else if (isGear && isSmallItem && isReadied && smallItemBonus > 0) {
          smallItemBonus -= 1;
          itemSlots = 0;
        } else if (isReadied && readiedItemBonus > 0 && itemSlots === 1) {
          readiedItemBonus -= 1;
          itemSlots = 0;
        } else if (isGear && !isReadied && packedItemBonus > 0 && packedItemBonus >= itemSlots) {
          packedItemBonus -= itemSlots || 1;
          items.packedTaken += itemSlots || 1;
          itemSlots = 0;
        }
      }

      // Determine which list this root item belongs to
      let targetList = null;
      if (isGear) {
        if (isAffliction) burdenPenaltyBonus += 1;
        targetList = items.slotsTaken + itemSlots <= itemSlotsLimit ? items : burdens;
      } else if (item.type === ItemType.TRAIT) {
        if (isAffliction) burdenPenaltyBonus += 1;
        // A power trait mirrored from the weapon character shows here but takes no trait slot
        if (item.getFlag?.('sdm', 'bondMirror')) {
          traits.slots.push(item);
          continue;
        }
        targetList = traits.slotsTaken + itemSlots <= traitSlotsLimit ? traits : burdens;
      } else if (BURDEN_ITEM_TYPES.includes(item.type)) {
        targetList = burdens;
      }

      if (targetList) {
        targetList.slots.push(item);
        targetList.slotsTaken += itemSlots;

        // If this is a container, add its children to the same list (no slot cost)
        if (isContainer && containerMap.has(item.uuid)) {
          const children = containerMap.get(item.uuid);
          for (const child of children) {
            targetList.slots.push(child);
            // Children do not affect slotsTaken or bonuses
          }
        }
      }
    }

    return {
      items,
      burdens,
      traits,
      // A negative bonus ignores burdens, never more than there are
      burdenPenalty: Math.max(burdens.slotsTaken + burdenPenaltyBonus, 0)
    };
  }

  getBodyWeight() {
    const size = this.system.size || { value: 1, unit: SizeUnit.SACKS };
    return convertToCash(size.value, size.unit);
  }

  getCarriedGearWeight() {
    if (this.type === ActorType.CHARACTER || this.type === ActorType.NPC) {
      const slotsTakenWeight = convertToCash(this.system.item_slots_taken, SizeUnit.STONES);
      return slotsTakenWeight;
    }

    const itemsArray = this.items.contents;
    const filteredItems = itemsArray.filter(item => GEAR_ITEM_TYPES.includes(item.type));

    const carriedWeight = filteredItems.reduce((sum, item) => {
      const { size, quantity = 1 } = item.system;
      const { value: sizeValue = 1, unit: sizeUnit = SizeUnit.CASH } = size;
      const weightInCash = convertToCash(sizeValue * quantity, sizeUnit);
      return sum + weightInCash;
    }, 0);

    return carriedWeight;
  }

  getArmor() {
    // Filter for equipped armor items
    const itemsArray = this.items.contents;
    const equippedArmor = itemsArray.filter(
      item =>
        (item.type === ItemType.GEAR &&
          item.system.type === GearType.ARMOR &&
          item.system.readied) ||
        (item.system.features.has('armor') && item.system.readied)
    );
    const equippedWard = itemsArray.filter(
      item =>
        item.type === ItemType.GEAR && item.system.type === GearType.WARD && item.system.readied
    );

    const equippedArmorValue = equippedArmor.reduce(
      (sum, item) => sum + (item.system.armor.value || 0),
      0
    );

    // const equippedWardArmorBonus = equippedWard.reduce(
    //   (sum, item) => sum + (item.system.armor.value || 0),
    //   0
    // );

    const crampingItems = itemsArray.filter(item => {
      return (
        item.system.features.has('cramping') &&
        ([GearType.AFFLICTION, GearType.AUGMENT, GearType.CORRUPTION, GearType.PET].includes(
          item.system.type
        ) ||
          (item.system.readied &&
            [
              '',
              GearType.ARMOR,
              GearType.POWER,
              GearType.POWER_ALBUM,
              GearType.WARD,
              GearType.WEAPON
            ].includes(item.system.type)))
      );
    });

    const crampingPenalty = crampingItems.length * -1;

    const armorBonus = this.system.armor_bonus || 0;

    return equippedArmorValue + armorBonus + crampingPenalty;
  }

  getWard() {
    const itemsArray = this.items.contents;
    const equippedWard = itemsArray.filter(
      item =>
        (item.type === ItemType.GEAR &&
          item.system.type === GearType.WARD &&
          item.system.readied) ||
        (item.type === ItemType.GEAR && item.system.type === GearType.ARMOR && item.system.readied)
    );
    const equippedWardValue = equippedWard.reduce(
      (sum, item) => sum + (item.system.ward.value || 0),
      0
    );

    const wardBonus = this.system.ward_bonus || 0;

    return equippedWardValue + wardBonus;
  }

  getCaravanCapacity() {
    if (this.type !== ActorType.CARAVAN) {
      return;
    }

    const totalCapacityInSacks = this.system.capacity + this.system.capacity_bonus;
    const maxCarryWeight = convertToCash(totalCapacityInSacks, SizeUnit.SACKS);

    return carryCapacity;
  }

  getEstimatedWealth() {
    const itemsArray = this.items.contents.filter(
      item => [ItemType.GEAR].includes(item.type) && item.system.size.unit !== SizeUnit.CASH
    );

    const estimatedWealth = itemsArray.reduce((acc, item) => {
      return acc + (item?.system?.cost || 0) * (item?.system.quantity || 1);
    }, 0);

    return estimatedWealth;
  }

  getTotalCash() {
    const itemsArray = this.items.contents.filter(item => item.system.size.unit === SizeUnit.CASH);

    const totalCash = itemsArray.reduce((acc, item) => {
      return acc + (item.system.size.value || 1) * item.system.quantity;
    }, 0);

    return totalCash;
  }

  async addCash(amount = 0) {
    if (amount < 0) return;

    await addCashToActor(this, amount);
  }

  async removeCash(amount = 0) {
    const availableCash = this.getTotalCash();

    if (availableCash < amount) return;

    await removeCashFromActor(this, amount);
  }

  async consumeSupplies() {
    if (this.type !== ActorType.CARAVAN) {
      return;
    }

    const itemsArray = this.items.contents;

    const supplyItems = itemsArray.filter(
      item => item.type === ItemType.GEAR && item.system.type === '' && item.system.is_supply
    );

    const animalSupplies = supplyItems.filter(item => item.system.supply_type === 'animal');
    const humanSupplies = supplyItems.filter(item => item.system.supply_type === 'human');
    const machineSupplies = supplyItems.filter(item => item.system.supply_type === 'machine');
    const undeadSupplies = supplyItems.filter(item => item.system.supply_type === 'undead');

    const totalAnimalSupplies = animalSupplies.reduce((acc, item) => {
      return acc + item.system.quantity;
    }, 0);

    const totalHumanSupplies = humanSupplies.reduce((acc, item) => {
      return acc + item.system.quantity;
    }, 0);

    const totalMachineSupplies = machineSupplies.reduce((acc, item) => {
      return acc + item.system.quantity;
    }, 0);

    const totalUndeadSupplies = undeadSupplies.reduce((acc, item) => {
      return acc + item.system.quantity;
    }, 0);

    const templateData = {
      totalAnimalSupplies,
      totalHumanSupplies,
      totalMachineSupplies,
      totalUndeadSupplies,
      weeklySupply: this.system.supply
    };

    const data = await DialogV2.wait({
      window: { title: game.i18n.localize('SDM.ConsumeSupply') },
      position: {
        width: 850
      },
      content: await renderTemplate(
        templatePath('/actor/caravan/consume-supply-dialog'),
        templateData
      ),
      buttons: [
        {
          action: 'ok',
          label: game.i18n.localize('SDM.ConsumeSupply'),
          icon: 'fa-solid fa-drumstick-bite',
          onClick: (event, button) =>
            new foundry.applications.ux.FormDataExtended(button.form).object
        },
        { action: 'cancel', label: game.i18n.localize('SDM.BackgroundCancel') }
      ],
      rejectClose: false
    });

    if (!data) return;
    // Parse requested amounts (clamp to >= 0, integers)
    const animalToConsume = Math.max(0, parseInt(data.consumeAnimal, 10) || 0);
    const humanToConsume = Math.max(0, parseInt(data.consumeHuman, 10) || 0);
    const machineToConsume = Math.max(0, parseInt(data.consumeMachine, 10) || 0);
    const undeadToConsume = Math.max(0, parseInt(data.consumeUndead, 10) || 0);

    if (animalToConsume === 0 && humanToConsume === 0 && machineToConsume === 0 && undeadToConsume)
      return;

    // Sort by cost asc (undefined -> 0)
    const byCostAsc = (a, b) => Number(a.system?.cost ?? 0) - Number(b.system?.cost ?? 0);

    const animalSorted = animalSupplies.slice().sort(byCostAsc);
    const humanSorted = humanSupplies.slice().sort(byCostAsc);
    const machineSorted = machineSupplies.slice().sort(byCostAsc);
    const undeadSorted = undeadSupplies.slice().sort(byCostAsc);

    const updates = [];
    const deletions = [];

    // Aggregate tracker: key = `${name}|||${img}`
    const consumedMap = new Map();

    // Effects buffer to batch-create on actor
    const effectsToCreate = [];

    /**
     * Clone an ActiveEffect from an item and adapt it for the actor.
     * - clears _id
     * - sets origin to the actor
     * - disables transfer (we're placing it directly on actor)
     * - ensures a readable name
     */
    function makeActorEffectData(effectDoc, itemName) {
      const data = effectDoc.toObject();
      delete data._id;
      data.origin = this.uuid; // actor origin
      data.transfer = false; // ensure it's actor-owned, not transferred
      data.disabled = false; // apply enabled
      if (!data.name) data.name = itemName;
      return data;
    }

    /**
     * Consume `amount` units across `items` (sorted by cost asc).
     * Also clones item Active Effects to the actor: one copy per unit consumed.
     */
    function consumeFromItems(items, amount) {
      let remaining = amount;
      if (remaining <= 0 || !items.length) return 0;

      for (const it of items) {
        if (remaining <= 0) break;

        const qty = Math.max(0, Number(it.system?.quantity ?? 0));
        if (qty <= 0) continue;

        const take = Math.min(qty, remaining);
        if (take <= 0) continue;

        const newQty = qty - take;

        // Queue update/delete
        if (newQty > 0) {
          updates.push({ _id: it.id, system: { quantity: newQty } });
        } else {
          deletions.push(it.id);
        }

        // Aggregate consumed summary
        const key = `${it.name}|||${it.img ?? ''}`;
        const prev = consumedMap.get(key);
        consumedMap.set(key, {
          name: it.name,
          img: it.img ?? '',
          quantity: (prev?.quantity || 0) + take
        });

        // Copy the item's active effects to the actor (one per unit consumed)
        const itemEffects = it.effects?.contents ?? [];
        if (itemEffects.length) {
          for (let n = 0; n < take; n++) {
            for (const ef of itemEffects) {
              effectsToCreate.push(makeActorEffectData.call(this, ef, it.name));
            }
          }
        }

        remaining -= take;
      }

      return amount - remaining; // actually consumed
    }

    // Consume per category (cost-ascending)
    consumeFromItems.call(this, animalSorted, animalToConsume);
    consumeFromItems.call(this, humanSorted, humanToConsume);
    consumeFromItems.call(this, machineSorted, machineToConsume);
    consumeFromItems.call(this, undeadSorted, undeadToConsume);

    // Apply item updates/deletions in batches
    if (updates.length) await this.updateEmbeddedDocuments('Item', updates);
    if (deletions.length) await this.deleteEmbeddedDocuments('Item', deletions);

    // Create all copied Active Effects on the actor in one batch
    if (effectsToCreate.length) {
      await this.createEmbeddedDocuments('ActiveEffect', effectsToCreate);
    }

    // Build a final array you can log/use for chat, etc.
    const consumedSummary = Array.from(consumedMap.values());

    if (!consumedSummary.length) return;

    await postConsumeSupplies(this, consumedSummary);
    announce('consumeSupply', { actor: this, summary: consumedSummary });
  }

  /**
   * Consume 1 unit from an item on this actor.
   * - Decrements system.quantity by 1 (if stackable); if it reaches 0 (or item is non-stackable), deletes the item.
   * - Copies all Active Effects from the item to the actor (enabled, non-transfer, origin set).
   *
   * @param {Item} item - The item document belonging to this actor.
   */
  async consumeSupply(item) {
    if (!item || item.parent !== this) return;

    // 1) Prepare actor-owned effects cloned from the item
    const effectsToCreate = [];
    const itemEffects = item.effects?.contents ?? [];
    for (const ef of itemEffects) {
      const data = ef.toObject();
      delete data._id;
      // Prefer item as origin (so you can trace where it came from)
      data.origin = item.uuid ?? this.uuid;
      data.transfer = false; // place directly on actor
      data.disabled = false; // apply enabled
      // Optional provenance:
      // data.flags = foundry.utils.mergeObject({ sdm: { sourceItemId: item.id } }, data.flags || {}, { inplace: false });
      effectsToCreate.push(data);
    }

    // 2) Apply effects first (so even if the item is deleted, the effects still land)
    if (effectsToCreate.length) {
      await this.createEmbeddedDocuments('ActiveEffect', effectsToCreate);
    }

    // 3) Decrement quantity or delete the item
    const hasStacks = Number.isFinite(Number(item.system?.quantity));
    const currentQty = hasStacks ? Number(item.system.quantity) : 1;
    const newQty = hasStacks ? Math.max(0, currentQty - 1) : 0;

    if (hasStacks && newQty > 0) {
      await this.updateEmbeddedDocuments('Item', [{ _id: item.id, system: { quantity: newQty } }]);
    } else {
      await this.deleteEmbeddedDocuments('Item', [item.id]);
    }
    announce('consumeSupply', { actor: this, item });
  }

  /**
   * Raise an NPC to a level: stats come from the table the NPC was created from
   * (the generic table when there is none) and never go down.
   * @param {number} targetLevel
   * @param {object} [options]
   * @param {boolean} [options.syncExperience]  Also raise XP to the minimum for that level
   */
  async levelUpNpcTo(targetLevel, { syncExperience = false } = {}) {
    if (this.type !== ActorType.NPC) return;
    const npcData = this.system;
    // Custom table: only the level changes, the Referee updates the stats
    // An individual profile (optional NPC variability) applies on top of the table
    const entry = applyNpcProfile(getNPCDataByLevel(npcData.createdFromTable || '', targetLevel), getNpcProfile(this));
    const update = { 'system.level': targetLevel };
    if (entry) {
      const life = Math.max(npcData.life.max, entry.Life ?? 0);
      Object.assign(update, {
        'system.life.value': life,
        'system.life.max': life,
        'system.morale': Math.max(npcData.morale, entry.Mor ?? 0),
        // The typed defense (without the effects' bonuses)
        'system.defense': Math.max(Number(this._source.system.defense) || 0, entry.Def ?? 0),
        'system.bonus': Math.max(npcData.bonus, entry.Bon ?? 0),
        'system.damage': isNewFormulaBetter(npcData.damage, entry.Dmg) ? entry.Dmg : npcData.damage
      });
    }

    if (syncExperience) {
      const minXp = getXpForLevel(targetLevel);
      const currentXp = parseInt(npcData.experience, 10) || 0;
      if (currentXp < minXp) update['system.experience'] = `${minXp}`;
    }

    await this.update(update);
    ui.notifications.info($fmt('SDM.NPCLevelUp', { name: this.name, level: targetLevel }));
  }

  /**
   * Move an item out of its container to the loose items, like dropping it on
   * empty inventory space. On a caravan it stays in the same sack.
   * @param {Item} item
   */
  async removeItemFromContainer(item) {
    if (!item?.system.container) return;
    const sackOf = i => Number(i.getFlag('sdm', 'sackIndex') ?? 0);
    const peers = this.items.filter(
      i => i.id !== item.id && (this.type !== ActorType.CARAVAN || sackOf(i) === sackOf(item))
    );
    const maxSort = peers.reduce((max, i) => Math.max(max, i.sort || 0), 0);
    const update = { 'system.container': '', sort: maxSort + 100 };
    if (this.type !== ActorType.CARAVAN) update['system.readied'] = false;
    await item.update(update);
    if (typeof this.sheet?._rebuildInventorySort === 'function') await this.sheet._rebuildInventorySort();
  }

  _getItemListContextOptions() {
    return [
      {
        label: 'SDM.Item.View',
        icon: '<i class="fa-solid fa-eye"></i>',
        onClick: async (event, target) => {
          const document = this.sheet._getEmbeddedDocument(target);
          await document.sheet.render({ force: true });
        }
      },
      {
        label: 'SDM.Animation.Animate',
        icon: '<i class="fa-solid fa-ghost"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          return (
            game.user.isGM &&
            isAnimatable(item) &&
            !isRideItem(item) &&
            !item.system.animation?.active &&
            !isAnimationBlocked(item)
          );
        },
        onClick: async (event, target) => {
          await animateItem(this.sheet._getEmbeddedDocument(target), { app: this.sheet });
        }
      },
      {
        label: 'SDM.Animation.Request',
        icon: '<i class="fa-solid fa-hand"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          return (
            !game.user.isGM &&
            item?.isOwner &&
            isAnimatable(item) &&
            !isRideItem(item) &&
            !item.system.animation?.active &&
            !isAnimationBlocked(item)
          );
        },
        onClick: async (event, target) => requestAnimation(this.sheet._getEmbeddedDocument(target))
      },
      {
        label: 'SDM.Animation.Deanimate',
        icon: '<i class="fa-solid fa-box"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          return game.user.isGM && isAnimatable(item) && !isRideItem(item) && !!item.system.animation?.active;
        },
        onClick: async (event, target) => {
          await deanimateItem(this.sheet._getEmbeddedDocument(target));
        }
      },
      // Rides (mounts and vehicles) take the field: Deploy / Recall, no cost
      {
        label: 'SDM.Ride.Deploy',
        icon: '<i class="fa-solid fa-flag"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          return game.user.isGM && isRideItem(item) && !item.system.animation?.active && !isAnimationBlocked(item);
        },
        onClick: async (event, target) => {
          await animateItem(this.sheet._getEmbeddedDocument(target), { app: this.sheet });
        }
      },
      {
        label: 'SDM.Ride.Request',
        icon: '<i class="fa-solid fa-hand"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          return (
            !game.user.isGM &&
            item?.isOwner &&
            isRideItem(item) &&
            !item.system.animation?.active &&
            !isAnimationBlocked(item)
          );
        },
        onClick: async (event, target) => requestAnimation(this.sheet._getEmbeddedDocument(target))
      },
      {
        label: 'SDM.Ride.Deanimate',
        icon: '<i class="fa-solid fa-house-flag"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          return game.user.isGM && isRideItem(item) && !!item.system.animation?.active;
        },
        onClick: async (event, target) => {
          await deanimateItem(this.sheet._getEmbeddedDocument(target));
        }
      },
      // Players who own an animated item (or a deployed ride) ask the Referee to turn it back
      {
        label: 'SDM.Animation.DeanimateRequest',
        icon: '<i class="fa-solid fa-box"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          return !game.user.isGM && item?.isOwner && isAnimatable(item) && !isRideItem(item) && !!item.system.animation?.active;
        },
        onClick: async (event, target) => requestDeanimation(this.sheet._getEmbeddedDocument(target))
      },
      {
        label: 'SDM.Ride.DeanimateRequest',
        icon: '<i class="fa-solid fa-house-flag"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          return !game.user.isGM && item?.isOwner && isRideItem(item) && !!item.system.animation?.active;
        },
        onClick: async (event, target) => requestDeanimation(this.sheet._getEmbeddedDocument(target))
      },
      {
        label: 'SDM.Item.SplitItems',
        icon: '<i class="fa-solid fa-arrows-split-up-and-left"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          return item.type === ItemType.GEAR && item.parent && item.system.quantity > 1;
        },
        onClick: async (event, target) => {
          const item = this.sheet._getEmbeddedDocument(target);
          const firstQty = await promptSplitStackFirstQty(item);
          if (firstQty == null) return; // user canceled
          await splitStackIntoTwo(item, firstQty);
        }
      },
      {
        label: 'SDM.Item.MergeItems',
        icon: '<i class="fa-solid fa-code-merge"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          return item.type === ItemType.GEAR && item.parent && this.canMergeItem(item);
        },
        onClick: async (event, target) => {
          const item = this.sheet._getEmbeddedDocument(target);
          await mergeSimilarItems(item);
        }
      },
      {
        label: 'SDM.Item.ConsumeSupply',
        icon: '<i class="fa-solid fa-drumstick-bite"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          return (
            item.type === ItemType.GEAR &&
            !item.system.type &&
            item.system.is_supply &&
            item.parent &&
            item.parent?.type === ActorType.CARAVAN
          );
        },
        onClick: async (event, target) => {
          const item = this.sheet._getEmbeddedDocument(target);
          await this.consumeSupply(item);
        }
      },
      {
        label: 'SDM.Item.Unpack',
        icon: '<i class="fa-solid fa-box-archive"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          // Only readied: a packed item takes an action to ready first
          return (
            item.type === ItemType.GEAR &&
            !item.system.type &&
            item.system.starting_kit &&
            item.system.packed_remaining_items > 0 &&
            item.system.status !== 'broken' &&
            !!item.system.readied
          );
        },
        onClick: async (event, target) => {
          await this.sheet.unpackStartingKitItem(target);
        }
      },
      {
        label: 'SDM.Use.Action',
        icon: '<i class="fa-solid fa-hand-holding-medical"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          // Only readied: a packed item takes an action to ready first (a trait is always at hand)
          return (
            this.type !== ActorType.CARAVAN &&
            !!item?.isOwner &&
            showsUse(item) &&
            (item.type === 'trait' || !!item.system?.readied) &&
            !blockedReason(item)
          );
        },
        onClick: async (event, target) => {
          await useItem(this.sheet._getEmbeddedDocument(target));
        }
      },
      {
        label: 'SDM.Light.Light',
        icon: '<i class="fa-solid fa-fire-flame-curved"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          return this.type !== ActorType.CARAVAN && !!item?.isOwner && isLightSource(item) && !isLit(item) && !lightBlockedReason(item);
        },
        onClick: async (event, target) => {
          await lightItem(this.sheet._getEmbeddedDocument(target));
        }
      },
      {
        label: 'SDM.Light.PutOut',
        icon: '<i class="fa-solid fa-fire-extinguisher"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          return !!item?.isOwner && isLit(item);
        },
        onClick: async (event, target) => {
          const item = this.sheet._getEmbeddedDocument(target);
          await putOutLight(this, { itemId: item.id });
        }
      },
      {
        // A lit item left on the map, on the square of the actor's token in the scene being viewed
        label: 'SDM.Light.LeaveHere',
        icon: '<i class="fa-solid fa-hand-holding"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          return !!item?.isOwner && canLeaveLight(item) && !!this.getActiveTokens(false, true).some(t => t.parent === canvas?.scene);
        },
        onClick: async (event, target) => {
          const item = this.sheet._getEmbeddedDocument(target);
          const token = this.getActiveTokens(false, true).find(t => t.parent === canvas?.scene);
          await leaveLight(item, token);
        }
      },
      {
        label: 'SDM.Once.Recharge',
        icon: '<i class="fa-solid fa-dice"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          return this.isOwner && featureEnabled('counters') && heroDieCounters(item).length > 0;
        },
        onClick: async (event, target) => {
          await rechargeWithHeroDie(this.sheet._getEmbeddedDocument(target));
        }
      },
      {
        label: 'SDM.Counter.ResetAll',
        icon: '<i class="fa-solid fa-rotate-left"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          return this.isOwner && featureEnabled('counters') && Object.keys(item?.system?.counters ?? {}).length > 0;
        },
        onClick: async (event, target) => {
          await resetCounters(this.sheet._getEmbeddedDocument(target));
        }
      },
      {
        label: 'SDM.Form.Take',
        icon: '<i class="fa-solid fa-paw"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          return this.isOwner && itemForms(item).some(effect => effect.disabled);
        },
        onClick: async (event, target) => {
          await takeItemForm(this.sheet._getEmbeddedDocument(target));
        }
      },
      {
        label: 'SDM.Form.End',
        icon: '<i class="fa-solid fa-person-walking-arrow-loop-left"></i>',
        visible: target => this.isOwner && itemFormOn(this.sheet._getEmbeddedDocument(target)),
        onClick: async () => {
          await dismissForm(this);
        }
      },
      {
        label: 'SDM.Item.UsageRoll',
        icon: '<i class="fa-solid fa-arrow-rotate-right"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          if (item.system.resources === 'run_out') return false;
          return this.isOwner && item.system.features.has('replenish');
        },
        onClick: async (event, target) => {
          const item = this.sheet._getEmbeddedDocument(target);
          await item.usageRoll(item.system.replenish.value, { applyResult: true });
        }
      },
      {
        label: 'SDM.Item.AddOneCharge',
        icon: '<i class="fa-solid fa-circle-plus"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          if (item.system.charges.max === 0) return false;
          return (
            this.isOwner &&
            item.system.features.has('charges') &&
            item.system.charges.value < item.system.charges.max
          );
        },
        onClick: async (event, target) => {
          const item = this.sheet._getEmbeddedDocument(target);
          await item.updateCurrentCharges(1);
        }
      },
      {
        label: 'SDM.Item.RemoveOneCharge',
        icon: '<i class="fa-solid fa-circle-minus"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          if (item.system.charges.max === 0) return false;
          return (
            this.isOwner && item.system.features.has('charges') && item.system.charges.value > 0
          );
        },
        onClick: async (event, target) => {
          const item = this.sheet._getEmbeddedDocument(target);
          await item.updateCurrentCharges(-1);
        }
      },
      {
        label: 'SDM.Boost.Empower',
        icon: '<i class="fa-solid fa-bolt"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          return this.isOwner && !!getBoost(item)?.lasts && !isEmpowered(item) && item.system.status !== 'broken';
        },
        onClick: async (event, target) => empowerItem(this.sheet._getEmbeddedDocument(target))
      },
      {
        label: 'SDM.Item.Recharge',
        icon: '<i class="fa-solid fa-battery-full"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          if (
            item.system.size.unit === SizeUnit.CASH ||
            item.type !== ItemType.GEAR ||
            item.system.type === GearType.CORRUPTION ||
            item.system.type === GearType.AFFLICTION ||
            item.system.type === GearType.PET ||
            item.system.type === GearType.CONTAINER
          )
            return false;
          return this.isOwner && (item.system.resources !== '' || refillsCharges(item) || canRefillUses(item));
        },
        onClick: async (event, target) => {
          const item = this.sheet._getEmbeddedDocument(target);
          const { rechargeItem } = await import('../rolls/triggers.mjs');
          await rechargeItem(item);
        }
      },
      {
        label: 'SDM.Item.RunningLow',
        icon: '<i class="fa-solid fa-battery-quarter"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          if (
            item.system.size.unit === SizeUnit.CASH ||
            item.type !== ItemType.GEAR ||
            item.system.type === GearType.CORRUPTION ||
            item.system.type === GearType.AFFLICTION ||
            item.system.type === GearType.PET ||
            item.system.type === GearType.CONTAINER
          )
            return false;
          return this.isOwner && item.system.resources === '';
        },
        onClick: async (event, target) => {
          const item = this.sheet._getEmbeddedDocument(target);
          await item.toggleItemResources('running_low');
        }
      },
      {
        label: 'SDM.Item.RunOut',
        icon: '<i class="fa-solid fa-battery-empty"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          if (
            item.system.size.unit === SizeUnit.CASH ||
            item.type !== ItemType.GEAR ||
            item.system.type === GearType.CORRUPTION ||
            item.system.type === GearType.AFFLICTION ||
            item.system.type === GearType.PET ||
            item.system.type === GearType.CONTAINER
          )
            return false;
          return this.isOwner && item.system.resources !== 'run_out';
        },
        onClick: async (event, target) => {
          const item = this.sheet._getEmbeddedDocument(target);
          await item.toggleItemResources('run_out');
        }
      },
      {
        label: 'SDM.Item.Repair',
        icon: '<i class="fa-solid fa-hammer"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          if (
            item.system.size.unit === SizeUnit.CASH ||
            item.type === ItemType.BURDEN ||
            item.system.type === GearType.CORRUPTION ||
            item.system.type === GearType.AFFLICTION ||
            item.system.type === GearType.PET ||
            item.system.type === GearType.CONTAINER
          )
            return false;
          if (item.type === ItemType.TRAIT && item.system.type !== GearType.POWER) return false;
          return this.isOwner && item.system.status !== '';
        },
        onClick: async (event, target) => {
          const item = this.sheet._getEmbeddedDocument(target);
          await item.toggleItemStatus('repair');
        }
      },
      {
        label: 'SDM.Item.Notched',
        icon: '<i class="fa-solid fa-circle-dot"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          if (
            item.system.size.unit === SizeUnit.CASH ||
            item.type === ItemType.BURDEN ||
            item.system.type === GearType.CORRUPTION ||
            item.system.type === GearType.AFFLICTION ||
            item.system.type === GearType.PET ||
            item.system.type === GearType.CONTAINER
          )
            return false;
          if (item.type === ItemType.TRAIT && item.system.type !== GearType.POWER) return false;
          return this.isOwner && item.system.status === '';
        },
        onClick: async (event, target) => {
          const item = this.sheet._getEmbeddedDocument(target);
          await item.toggleItemStatus();
        }
      },
      {
        label: 'SDM.Item.Broken',
        icon: '<i class="fa-solid fa-ban"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          if (
            item.system.size.unit === 'cash' ||
            item.type === 'burden' ||
            item.system.type === GearType.CORRUPTION ||
            item.system.type === GearType.AFFLICTION ||
            item.system.type === GearType.PET ||
            item.system.type === GearType.CONTAINER
          )
            return false;
          if (item.type === 'trait' && item.system.type !== 'power') return false;
          return this.isOwner && item.system.status === 'notched';
        },
        onClick: async (event, target) => {
          const item = this.sheet._getEmbeddedDocument(target);
          await item.toggleItemStatus();
        }
      },
      {
        label: 'SDM.Item.RemoveFromContainer',
        icon: '<i class="fa-solid fa-box-open"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          return this.isOwner && !!item?.system.container?.trim();
        },
        onClick: async (event, target) => {
          const item = this.sheet._getEmbeddedDocument(target);
          await this.removeItemFromContainer(item);
        }
      },
      {
        label: 'SDM.Item.Share',
        icon: '<i class="fa-solid fa-share-from-square"></i>',
        onClick: async (event, target) => {
          const item = this.sheet._getEmbeddedDocument(target);
          await item.sendToChat({ actor: this, collapsed: false });
        }
      },
      {
        label: 'SDM.Item.Delete',
        icon: '<i class="fa-solid fa-trash"></i>',
        visible: () => this.isOwner,
        onClick: async (event, target) => {
          const document = this.sheet._getEmbeddedDocument(target);
          await document.deleteDialog();
        }
      },

      {
        label: 'SDM.Item.ContainerDelete',
        icon: '<i class="fa-solid fa-folder-minus"></i>',
        visible: target => {
          const item = this.sheet._getEmbeddedDocument(target);
          return this.isOwner && item.system.type === GearType.CONTAINER;
        },
        onClick: async (event, target) => {
          const document = this.sheet._getEmbeddedDocument(target);
          const containedItems = this.items.contents.filter(
            i => i.system.container === document.uuid
          );
          const deleted = await document.deleteDialog({
            window: {
              title: `${$fmt('SDM.DeleteContainerConfirmation', { doc: document.name })}`
            }
          });

          if (deleted) {
            for (let contained of containedItems) {
              await contained.delete();
            }
          }
        }
      }
    ];
  }

  isMergeBlocked(item) {
    return (
      this?.type === ActorType.CARAVAN &&
      !!item?.system?.is_supply &&
      item?.system?.size?.unit === SizeUnit.SACKS
    );
  }

  canMergeItem(item, opts = {}) {
    return this.getMergeableSiblings(item, opts).length > 0;
  }

  getMergeableSiblings(item, opts = {}) {
    if (!item) throw new Error('getMergeableSiblings: missing item.');
    if (item.parent && item.parent !== this) return [];

    const caseSensitive = opts.caseSensitive ?? true;
    const ignoreRule = opts.ignoreCaravanSacksRule ?? false;

    // Block merging entirely for caravan sack supplies, unless explicitly overridden
    if (!ignoreRule && this.isMergeBlocked(item)) return [];

    const keyName = caseSensitive ? v => v : v => (v ?? '').toLowerCase();
    const nameKey = keyName(item.name);
    const typeKey = item.type;
    const sysTypeKey = item.system?.type ?? '';

    function isStackable(i) {
      return Number.isFinite(Number(i?.system?.quantity));
    }

    // Only stackable items
    const siblings = this.items.contents.filter(i => {
      if (i.id === item.id) return false;

      if (!isStackable(i) || !isStackable(item)) return false;

      // Apply the same block rule to each candidate
      if (!ignoreRule && this.isMergeBlocked(this, i)) return false;

      const sameName = keyName(i.name) === nameKey;
      const sameType = i.type === typeKey;
      const sameSysType = (i.system?.type ?? '') === sysTypeKey;

      return sameName && sameType && sameSysType;
    });

    return siblings;
  }

  /**
   * @override
   * Augment the actor source data with additional dynamic data that isn't
   * handled by the actor's DataModel. Data calculated in this step should be
   * available both inside and outside of character sheets (such as if an actor
   * is queried and has a roll executed directly from it).
   */
  prepareDerivedData() {
    super.prepareDerivedData();
    // In a form: its ability scores replace the character's own
    if (this.type === ActorType.CHARACTER) applyFormAbilities(this);
    // A weapon and its bearer: the abilities each lacks are the other's, and one Player XP pool
    if (this.type === ActorType.CHARACTER) applyBondAbilities(this);
    if (this.type === ActorType.CHARACTER) applyBondPlayerXp(this);
    // The weapon out on the grid: the bearer's copies of its gear wait (not readied)
    if (this.type === ActorType.CHARACTER) applyBondMirrorAway(this);
    if (this.type === ActorType.CHARACTER) this._prepareCharacterData();
    if (this.type === ActorType.NPC) this._prepareNpcData();
    if (this.type === ActorType.CARAVAN) this._prepareCaravanData();
    // In a form: its defense, speed and bonus (typed, or the NPC's) replace the actor's own
    if (this.type === ActorType.CHARACTER || this.type === ActorType.NPC) applyFormNumbers(this);
  }

  /**
   *
   * @override
   * Augment the actor's default getRollData() method by appending the data object
   * generated by the its DataModel's getRollData(), or null. This polymorphic
   * approach is useful when you have actors & items that share a parent Document,
   * but have slightly different data preparation needs.
   */
  getRollData() {
    return { ...super.getRollData(), ...(this.system.getRollData?.() ?? null) };
  }

  async updateHeroDice(usedHeroDice = 0, shouldUseTouristDice = true) {
    // normalize input
    usedHeroDice = Number(usedHeroDice || 0);
    if (usedHeroDice <= 0) return;

    // current values (safe defaults)
    const currentHero = Math.max(0, Number(this.system?.hero_dice?.value ?? 0));
    const touristEnabled = Boolean(this.system?.tourist_dice?.enabled);
    const currentTourist =
      touristEnabled && shouldUseTouristDice
        ? Math.max(0, Number(this.system?.tourist_dice?.value ?? 0))
        : 0;

    // calculate deductions
    const deductFromTourist = Math.min(currentTourist, usedHeroDice);
    const remainingAfterTourist = usedHeroDice - deductFromTourist;
    const deductFromHero = Math.min(currentHero, remainingAfterTourist);

    // prepare update payload
    const updates = {};
    if (deductFromTourist > 0)
      updates['system.tourist_dice.value'] = currentTourist - deductFromTourist;
    if (deductFromHero > 0) updates['system.hero_dice.value'] = currentHero - deductFromHero;

    // nothing to update (e.g. actor has no dice) -> exit
    if (Object.keys(updates).length === 0) return;

    await this.update(updates);
  }

  async updateResourceDice(resource, delta = 0) {
    if (!resource || delta === 0) return;
    if (!(resource in this.system)) return;

    const current = this.system[resource]?.value ?? 0;
    const min = 0;
    const max = this.system[resource]?.max;

    const newValue = Math.min(Math.max(current + delta, min), max);

    if (newValue === current) return;

    await this.update({
      [`system.${resource}.value`]: newValue
    });
  }

  async updateBloodDice(usedBloodDice = 0) {
    return this.updateResourceDice('blood_dice', -usedBloodDice);
  }

  async addOneBloodDie() {
    const current = Math.max(0, this.system.blood_dice?.value || 0);
    const newBloodDiceValue = Math.min(current + 1, this.system.blood_dice.max);
    const adjustment = newBloodDiceValue > current ? 1 : 0;
    const resource = 'blood_dice';

    const chatCardData = {
      actor: this,
      adjustment,
      after: newBloodDiceValue,
      befor: current,
      resource
    };

    const dialogData = [
      {
        adjustment,
        character: this.id,
        operation: 'increment',
        resource
      }
    ];

    if (adjustment > 0) {
      await postDiceSummary([chatCardData], dialogData, { eventLabel: $l10n('SDM.Damage') });
    }

    await this.update({
      'system.blood_dice.value': newBloodDiceValue
    });
  }

  async applyDamage(damageValue = 0, multiplier = 1, temporaryOnly = false, skipFlare = false, lifeCard = {}) {
    const life = this.system.life;
    const tempLife = this.system.temporary_life;
    const bloodClad = !!this.system.blood_dice?.enabled;

    const flare = Number(this.flare) || 0;

    if (!damageValue || !Number.isNumeric(damageValue)) return;

    // Net amount: positive = damage, negative = healing
    let netAmount = damageValue * multiplier;

    // --- FLARE PROMPT ---
    // If we have flare and are taking damage, ask whether to cap damage at the flare value.
    let flared = false;
    if (!skipFlare && flare > 0 && netAmount > flare) {
      const DialogV2 = foundry.applications.api.DialogV2;
      const useFlare = await DialogV2.confirm({
        window: { title: $l10n('SDM.UseFlareTitle') },
        content: `<p>${$fmt('SDM.UseFlarePrompt', { actor: this.name, flare })}</p>`,
        yes: { label: $l10n('SDM.ButtonYes') },
        no: { label: $l10n('SDM.ButtonNo') },
        rejectClose: false
      });

      if (useFlare) {
        flared = true;
        netAmount = flare;
        damageValue = flare;
      }
    }

    // --- SUNDER PROMPT ---
    // A readied shield that may be destroyed to negate one attack (the "sunder" feature): the whole
    // damage is negated and the shield ends broken (the Referee may remove it for good)
    if (!skipFlare && !flared && netAmount > 0) {
      const shield = this.items.find(
        item =>
          item.type === 'gear' &&
          item.system?.readied &&
          item.system?.status !== 'broken' &&
          item.system?.features?.has?.('sunder')
      );
      if (shield) {
        const DialogV2 = foundry.applications.api.DialogV2;
        const useSunder = await DialogV2.confirm({
          window: { title: $l10n('SDM.UseSunderTitle') },
          content: `<p>${$fmt('SDM.UseSunderPrompt', { actor: this.name, item: foundry.utils.escapeHTML(shield.name) })}</p>`,
          yes: { label: $l10n('SDM.ButtonYes') },
          no: { label: $l10n('SDM.ButtonNo') },
          rejectClose: false
        });
        if (useSunder) {
          netAmount = 0;
          damageValue = 0;
          if (shield.isOwner) await shield.update({ 'system.status': 'broken' });
        }
      }
    }

    // Sunder negated the whole hit: nothing changed, nothing to show
    if (!netAmount) return;

    // Helper clamps (in case your environment doesn't have Math.clamp)
    const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
    const beforeLife = Number(life.value) || 0;
    const hasTempField = typeof tempLife !== 'undefined' && 'enabled' in tempLife;
    const tempEnabled = !!tempLife?.enabled;
    const beforeTemp = tempEnabled ? Number(tempLife.value ?? 0) : 0;
    const tempMax = tempEnabled ? Number(tempLife.max ?? beforeTemp) : 0;
    const outcomeFor = (afterLife, afterTemp) => ({
      beforeLife,
      afterLife,
      beforeTemp,
      afterTemp: tempEnabled ? afterTemp : 0,
      tempEnabled,
      tempMax,
      lifeMax: Number(life.max ?? 0)
    });

    // --- DAMAGE PATH (netAmount > 0) ---
    if (netAmount > 0) {
      let remainingDamage = netAmount;
      let newTempValue = Number(tempLife?.value ?? 0);
      let newLifeValue = beforeLife;

      // If temporary life is enabled and > 0, consume it first
      if (tempEnabled && newTempValue > 0) {
        const takenFromTemp = Math.min(newTempValue, remainingDamage);
        newTempValue = clamp(newTempValue - takenFromTemp, 0, tempLife.max ?? newTempValue);
        remainingDamage -= takenFromTemp;
      }

      // Any remaining damage reduces real life (skipped when temporaryOnly — overflow discarded)
      if (!temporaryOnly && remainingDamage > 0) {
        newLifeValue = clamp(newLifeValue - remainingDamage, 0, life.max);
      }

      // If multiplier === 1 and some damage was applied (same visible as before), keep adding blood die
      if (multiplier === 1 && netAmount && bloodClad) {
        await this.addOneBloodDie();
      }

      // Falling to 0 life: Fake Out (the blow didn't connect) or Second Chance (1 life instead)
      if (newLifeValue <= 0 && beforeLife > 0 && this.type === ActorType.CHARACTER) {
        const rescue = await zeroLifeRescue(this);
        if (rescue?.ignore) return;
        if (rescue?.life) newLifeValue = Math.min(rescue.life, life.max);
      }

      // Build update object (include temp only if the system has it)
      const updateData = { 'system.life.value': newLifeValue };
      if (hasTempField) {
        updateData['system.temporary_life.value'] = newTempValue;
      }

      // Its source, for the damage sound's theme (taken off by the actor update)
      noteLifeSource(this, lifeCard?.source || lifeCard?.reason || '');
      await this.update(updateData);
      // After the actual outcome (temporary life, Fake Out, Second Chance): the card shows the real result
      await postLifeChange(this, damageValue, multiplier, { ...lifeCard, outcome: outcomeFor(newLifeValue, newTempValue) });
      return;
    }

    // --- HEALING PATH (netAmount < 0) ---
    if (netAmount < 0) {
      let remainingHeal = Math.abs(netAmount);
      let newLifeValue = beforeLife;
      let newTempValue = Number(tempLife?.value ?? 0);

      if (temporaryOnly) {
        // Only heal temporary life, capped at its max — overflow discarded
        if (tempEnabled) {
          const max = tempLife.max ?? newTempValue;
          const healToTemp = Math.min(remainingHeal, max - newTempValue);
          newTempValue = clamp(newTempValue + healToTemp, 0, max);
        }
      } else {
        // First heal real life up to its max
        if (newLifeValue < life.max) {
          const healToLife = Math.min(remainingHeal, life.max - newLifeValue);
          newLifeValue = clamp(newLifeValue + healToLife, 0, life.max);
          remainingHeal -= healToLife;
        }

        // Any overflow can go to temporary life (if enabled)
        if (remainingHeal > 0 && tempEnabled) {
          const max = tempLife.max ?? newTempValue;
          const healToTemp = Math.min(remainingHeal, max - newTempValue);
          newTempValue = clamp(newTempValue + healToTemp, 0, max);
          remainingHeal -= healToTemp;
        }
      }

      // Update the document (include temp only if the system has it)
      const updateData = { 'system.life.value': newLifeValue };
      if (hasTempField) {
        updateData['system.temporary_life.value'] = newTempValue;
      }

      noteLifeSource(this, lifeCard?.source || lifeCard?.reason || '');
      await this.update(updateData);
      await postLifeChange(this, damageValue, multiplier, { ...lifeCard, outcome: outcomeFor(newLifeValue, newTempValue) });
      return;
    }
  }

  async increaseExtraDaysTallied(factor = 1) {
    if (this.type !== ActorType.CARAVAN) return;
    const extraDays = this.system.extraDays;
    const nextExtraDays = extraDays + factor > 7 ? 0 : extraDays + factor;

    await this.update({ 'system.extraDays': nextExtraDays });
    let signal = factor > 0 ? '+' : '';
    ui.notifications.info($fmt('SDM.ExtraDaysTalliedChanged', { value: `${nextExtraDays}` }));
  }

  async performHudAction(action, identifier = '', args = {}, isShift = false, isCtrl = false) {
    // Resolve composite strings like "ability|str"
    let actionType = action || '';
    let actionKey = identifier || '';
    if (typeof actionType === 'string' && actionType.includes('|')) {
      const parts = actionType.split('|').map(s => s.trim());
      actionType = parts[0] || '';
      actionKey = parts[1] || '';
    }

    actionType = actionType || '';
    actionKey = actionKey || '';
    // Prepare a fake event object compatible with sheet handlers
    const fakeEvent = {
      preventDefault: () => {},
      stopPropagation: () => {},
      shiftKey: !!isShift,
      ctrlKey: !!isCtrl,
      // dataset and target will be provided by the constructed fakeTarget below when needed
      currentTarget: {},
      target: {}
    };

    // Helper to create a fake target element with dataset and closest()
    const makeFakeTarget = (dataset = {}, closestReturn = null) => {
      return {
        dataset,
        closest: selector => {
          // If caller provided a closestReturn object, return it; otherwise try default selector mapping
          if (closestReturn) return closestReturn;
          // default behavior for item elements: find li[data-document-class]
          if (selector && selector.includes('[data-document-class')) {
            return { dataset: dataset };
          }
          return null;
        }
      };
    };

    try {
      // Mapping from actionType to sheet handler name and how to build dataset/closestReturn
      const mapping = {
        ability: {
          handler: '_onRoll',
          dataset: {
            action: 'ability',
            ability: actionKey,
            type: 'ability',
            label: $l10n(CONFIG.SDM.abilities[actionKey])
          }
        },
        save: {
          handler: '_onRollSavingThrow',
          dataset: { action: 'save', ability: actionKey, rollTarget: args?.rollTarget, saveAgainst: args?.saveAgainst }
        },
        attack: {
          handler: '_onRoll',
          dataset: {
            action: 'roll',
            type: 'attack',
            attack: actionKey,
            label: $l10n(
              `SDM.Attack${actionKey !== 'attack' ? capitalizeFirstLetter(actionKey) : ''}`
            )
          }
        },
        reaction: {
          handler: '_onReactionRoll',
          dataset: { action: 'reaction', reaction: actionKey }
        },
        defeat: {
          handler: '_onDefeatRoll',
          dataset: { action: 'defeat', reaction: actionKey }
        },
        corruption: {
          handler: '_onCorruptionRoll',
          dataset: { action: 'corruption', reaction: actionKey }
        },
        roll: { handler: '_onRoll', dataset: { action: 'roll', roll: actionKey } },
        rollNPCDamage: {
          handler: '_onRollNPCDamage',
          dataset: { action: 'rollNPCDamage', damage: actionKey, label: $l10n('SDM.Damage'), multiplier: args?.multiplier ?? '', targetUuid: args?.targetUuid ?? '', areaTargets: args?.areaTargets ?? '', areaSaved: args?.areaSaved ?? '', areaPass: args?.areaPass ?? '' }
        },
        rollNPCMorale: {
          handler: '_onRollNPCMorale',
          dataset: { action: 'rollNPCMorale', label: $l10n('SDM.Morale') }
        },
        heroichealing: {
          handler: '_onHeroHealing',
          dataset: { action: 'heroicHealing', index: actionKey }
        },
        bloodDiceRoll: {
          handler: '_onBloodDiceRoll',
          dataset: { action: 'bloodDiceRoll', index: actionKey }
        },
        touristDiceRoll: {
          handler: '_onTouristDiceRoll',
          dataset: { action: 'touristDiceRoll', index: actionKey }
        },
        item: {
          handler: '_onRoll',
          dataset: { action: 'roll', type: actionType, label: args.label, tooltip: args.tooltip, multiplier: args?.multiplier ?? '', targetUuid: args?.targetUuid ?? '', areaTargets: args?.areaTargets ?? '', areaSaved: args?.areaSaved ?? '', areaPass: args?.areaPass ?? '', castOnAttack: args?.castOnAttack ?? '', overchargedOnAttack: args?.overchargedOnAttack ?? '', unpaidOnAttack: args?.unpaidOnAttack ?? '', melee: args?.melee ?? '' },
          closestReturn: { dataset: { documentClass: 'Item', itemId: actionKey } }
        },
        transferCash: {
          handler: '_onTransferItem',
          dataset: { action: 'roll', type: actionType },
          closestReturn: { dataset: { documentClass: 'Item', itemId: actionKey } }
        },
        openPetSheet: {
          handler: '_onOpenPetSheet',
          dataset: { action: 'roll', type: actionType },
          closestReturn: { dataset: { documentClass: 'Item', itemId: actionKey } }
        },
        groupChase: {
          handler: '_onGroupChaseRoll'
        },
        relife: {
          handler: '_onRelifeRoll',
          dataset: { action: 'relife', reaction: actionKey }
        }
      };

      // Normalize mapping key (allow synonyms)
      const normalizedKey = actionType.replace(/\s+/g, '');
      const finalKey = ['power', 'power_album', 'damage'].includes(normalizedKey)
        ? 'item'
        : normalizedKey;
      const mapEntry = mapping[finalKey] || null;

      // If no mapping found, try to handle composite defaults (like 'ability|str' already parsed)
      if (!mapEntry) {
        // fallback: if it looks like item id (hex) handle as item
        if (/^[0-9a-f]{8,}$/i.test(actionKey)) {
          return await this.performHudAction('item', actionKey, isShift, isCtrl);
        }
        // fallback to ability
        return await this.performHudAction('ability', actionKey, isShift, isCtrl);
      }

      // If sheet class is found, instantiate a lightweight sheet and call the handler

      const sheet = this.sheet.constructor;
      const fakeTarget = makeFakeTarget(mapEntry.dataset, mapEntry.closestReturn);
      fakeEvent.currentTarget = fakeTarget;
      fakeEvent.target = fakeTarget;
      fakeEvent.button = args?.button ?? 1;

      // Call the handler if present
      if (typeof sheet[mapEntry.handler] === 'function') {
        return await sheet[mapEntry.handler].call(this.sheet, fakeEvent, fakeTarget);
      }
    } catch (err) {
      console.error('performHudAction: error while mapping or executing action', err);
      ui.notifications?.error?.('Action failed (see console)');
      return null;
    }
  }
}

/** Recharge also fills charges: true when a charged item (not replenish) is below its maximum. */
function refillsCharges(item) {
  const { features, charges } = item.system;
  if (!features.has('charges') || features.has('replenish')) return false;
  const max = Number(charges?.max) || 0;
  return max > 0 && (Number(charges?.value) || 0) < max;
}

/** An effect whose changes all target the token (token.*), like the light from an item or power. */
function isTokenOnlyEffect(effect) {
  const changes = effect.system?.changes ?? [];
  return changes.length > 0 && changes.every(change => change.key?.startsWith('token.'));
}
