import { itemRollTriggers, renderTriggers, runTriggerActions } from '../rolls/triggers.mjs';
import { getPowerCost } from '../helpers/powerCost.mjs';
import { powerCardData } from '../helpers/singleUsePowers.mjs';
import { resolveEffectReferences } from '../helpers/effectReferences.mjs';
import { getLevel } from '../helpers/actorUtils.mjs';
import {
  healAnimatedCreature,
  isWearImproved,
  SYNC_OPTION,
  syncAnimationLevel
} from '../helpers/animatedItems.mjs';
import { createChatMessage } from '../helpers/chatUtils.mjs';
import { applyChromatypeDice } from '../helpers/diceTheme.mjs';
import {
  ActorType,
  BURDEN_TYPE_ICONS,
  DEFAULT_AFFLICTION_ICON,
  DEFAULT_BURDEN_ICON,
  DEFAULT_GEAR_ICON,
  DEFAULT_MOUNT_ICON,
  DEFAULT_TRAIT_ICON,
  DEFAULT_VEHICLE_ICON,
  GEAR_TYPE_ICONS,
  GearType,
  ItemStatusType,
  ItemType,
  SizeUnit,
  TRAIT_TYPE_ICONS,
  TraitType
} from '../helpers/constants.mjs';
import { $fmt, $l10n, capitalizeFirstLetter, safeEvaluate, formatNumber } from '../helpers/globalUtils.mjs';
import { ALBUM_FEATURE_MAX_POWERS, getDescriptionExcerpt, isUnarmedDamageItem, itemModLimit, lastChargeUpdate, getSlotsTaken, hasPowerAlbum, UnarmedDamageItem } from '../helpers/itemUtils.mjs';
import { canHoldTwoHanded, handsTaken, handsUsed, oneHandedGrip, twoHandedGrip } from '../helpers/hands.mjs';
import { templatePath } from '../helpers/templates.mjs';
import { damageTypeLabel } from '../helpers/damage.mjs';
import { isBondMirror, isWeaponForm } from '../helpers/bonds.mjs';
import { applyUsesResources } from '../helpers/itemUses.mjs';
import { migrateItemEffectsData } from '../helpers/effects.mjs';
import { renderUsageResult } from '../rolls/ui/renderResults.mjs';
import { DEFAULT_MAX_POWERS } from '../settings.mjs';
import { announce } from '../integrations/systemHooks.mjs';

const { renderTemplate } = foundry.applications.handlebars;

/**
 * Extend the basic Item with some very simple modifications.
 * @extends {Item}
 */
/** "vessel: can carry up to a dozen drinkable doses" — doses are tracked as charges. */
const VESSEL_DOSES = 12;

/**
 * When an item has the vessel feature, make sure it also has the charges feature and a
 * dose capacity. Returns the system patch to apply, or null when nothing changes.
 * @param {Iterable<string>} features  Resulting features of the item
 * @param {number} chargesMax          Resulting charges.max of the item
 */
function vesselChargesPatch(features, chargesMax) {
  const set = new Set(features ?? []);
  if (!set.has('vessel')) return null;
  const patch = {};
  if (!set.has('charges')) patch.features = [...set, 'charges'].sort();
  if (!(Number(chargesMax) > 0)) patch['charges.max'] = VESSEL_DOSES;
  return Object.keys(patch).length ? patch : null;
}

/**
 * Announce an item's wear (its own sounds and the Sound rules). A wear left by a usage roll waits for
 * that roll's 3D dice to settle (Dice So Nice), so the running low / run out cue doesn't play over it.
 */
function announceItemWear(item, wear, message = null) {
  const cue = () => announce('itemWear', { item, actor: item.actor ?? null, wear });
  const dice = game.dice3d;
  if (!message?.id || typeof dice?.waitFor3DAnimationByMessageID !== 'function') return cue();
  dice.waitFor3DAnimationByMessageID(message.id).then(cue, cue);
}

export class SdmItem extends Item {
  /**
   * Older data: an action's single `effect` moves into its `effects` list (triggers, the Use actions,
   * a mod's triggers), and a Use that relied on copying every effect of the item names the one it
   * had (see migrateItemEffectsData).
   */
  static migrateData(source, options) {
    const data = super.migrateData(source, options) ?? source;
    migrateItemEffectsData(data);
    return data;
  }

  static getDefaultArtwork(itemData) {
    // The item's kind, then its subtype (a weapon is a sword, an armor a shield, a skill…)
    let icon = DEFAULT_GEAR_ICON;

    if (itemData.type === ItemType.GEAR) {
      icon = GEAR_TYPE_ICONS[itemData.system?.type] ?? DEFAULT_GEAR_ICON;
    }

    if (itemData.type === ItemType.TRAIT) {
      icon = TRAIT_TYPE_ICONS[itemData.system?.type] ?? DEFAULT_TRAIT_ICON;
    }

    if (itemData.type === ItemType.BURDEN) {
      icon = BURDEN_TYPE_ICONS[itemData.system?.type] ?? DEFAULT_BURDEN_ICON;
    }

    if (itemData.type === ItemType.MOUNT) {
      icon = DEFAULT_MOUNT_ICON;
    }

    if (itemData.type === ItemType.VEHICLE) {
      icon = DEFAULT_VEHICLE_ICON;
    }

    return { img: icon };
  }

  async _preCreate(data, options, userId) {
    // if (userId !== game.user.id) return;
    const result = await super._preCreate(data, options, userId);
    if (result === false) return false;

    const vesselPatch = vesselChargesPatch(this.system.features, this.system.charges?.max);
    if (vesselPatch) {
      this.updateSource(
        Object.fromEntries(Object.entries(vesselPatch).map(([k, v]) => [`system.${k}`, v]))
      );
    }

    const actor = this.parent;
    if (!actor) return result;

    // ---- ALWAYS validate container ----
    const containerId = data?.system?.container;
    if (containerId) {
      const simulatedSystem = foundry.utils.mergeObject(this.system.toObject(), data.system ?? {}, {
        inplace: false
      });

      const ok = actor._validateContainerCapacity(containerId, {
        simulatedItem: simulatedSystem
      });

      if (!ok) return false;
    }

    const hallMarkItem = data?.system?.is_hallmark;
    if (hallMarkItem && !actor?.canAddHallmarkItem()) {
      ui.notifications.error($fmt('SDM.ErrorHallmarkLimit', { target: this.actor.name }));
      return false;
    }

    // ---- Only skip splitting logic, NOT validation ----
    if (options?._sdmFromSplit) return result;

    // ---- Split logic below ----

    if (actor.type !== ActorType.CARAVAN) return result;

    const isSupply = !!(data?.system?.is_supply ?? this.system?.is_supply);
    const unit = data?.system?.size?.unit ?? this.system?.size?.unit;
    const qty = Number(data?.system?.quantity ?? this.system?.quantity ?? 1) || 1;

    if (!(isSupply && unit === SizeUnit.SACKS && qty > 1)) return result;

    this.updateSource({ 'system.quantity': 1, 'system.readied': false });

    const singlesToCreate = qty - 1;
    const base = this.toObject();
    delete base._id;

    foundry.utils.setProperty(base, 'system.quantity', 1);
    foundry.utils.setProperty(base, 'system.readied', false);

    const clones = Array.from({ length: singlesToCreate }, () => foundry.utils.duplicate(base));

    if (clones.length) {
      await actor.createEmbeddedDocuments('Item', clones, { _sdmFromSplit: true });
    }

    return result;
  }

  async _preUpdate(changes, options, user) {
    const result = await super._preUpdate(changes, options, user);
    if (result === false) return false;

    // Uses kept in a counter: running low / run out follow its value
    applyUsesResources(this, changes);

    // A stack thrown down to 0 (run out) gets more: no longer run out
    const quantity = foundry.utils.getProperty(changes, 'system.quantity');
    if (
      quantity > 0 &&
      !(Number(this.system.quantity) > 0) &&
      this.system.resources === 'run_out' &&
      foundry.utils.getProperty(changes, 'system.resources') === undefined &&
      !this.system.features?.has?.('replenish') &&
      !this.system.features?.has?.('charges') &&
      !this.system.uses?.counter
    ) {
      foundry.utils.setProperty(changes, 'system.resources', '');
    }

    // Repaired or recharged: the animated creature gets back to full life (after the update)
    if (!options[SYNC_OPTION] && isWearImproved(this, changes)) options.sdmHealCreature = true;

    // Gear gaining the album feature starts with a few power slots (a power album keeps its own)
    const rawFeatures = changes.system?.features;
    const albumFeatures = rawFeatures instanceof Set ? [...rawFeatures] : rawFeatures;
    if (
      this.type === ItemType.GEAR &&
      Array.isArray(albumFeatures) &&
      albumFeatures.includes('album') &&
      !this._source.system.features?.includes?.('album') &&
      (changes.system.type ?? this.system.type) !== GearType.POWER_ALBUM &&
      changes.system.max_powers === undefined
    ) {
      changes.system.max_powers = ALBUM_FEATURE_MAX_POWERS;
    }

    // Hands: a feature or a type change re-derives them (two-handed: 2, hands free: 0…), unless the
    // update gives a number of its own (one edited by hand or set by an effect — helpers/hands.mjs)
    const handsFeatures = changes.system?.features;
    const handsType = changes.system?.type;
    if (handsFeatures !== undefined || handsType !== undefined) {
      const next = new Set(
        handsFeatures instanceof Set ? handsFeatures : Array.isArray(handsFeatures) ? handsFeatures : this.system.features
      );
      const featuresChanged =
        next.size !== this.system.features.size || [...next].some(feature => !this.system.features.has(feature));
      const typeChanged = handsType !== undefined && handsType !== this.system.type;
      if (featuresChanged || typeChanged) {
        const given = foundry.utils.getProperty(changes, 'system.hands');
        // A number other than the one already prepared is someone's own: it stays
        if (given === undefined || Number(given) === Number(this.system.hands)) changes.system.hands = null;
      }
    }

    // The sheet shows the hands the gear takes (the derived number when it has none of its own):
    // saving it unchanged must not turn the derivation into a stored number
    if (
      changes.system?.hands !== undefined &&
      this._source.system.hands == null &&
      Number(changes.system.hands) === Number(this.system.hands)
    ) {
      delete changes.system.hands;
    }

    // A stowed or dropped weapon is not held: its grip with both hands is let go
    if (changes.system?.readied === false && this.system.weapon?.two_handed) {
      foundry.utils.setProperty(changes, 'system.weapon.two_handed', false);
    }

    // Attributes edited by hand are kept: the table no longer fills them on the first animation
    if (changes.system?.attributes !== undefined && !options[SYNC_OPTION]) {
      foundry.utils.setProperty(changes, 'system.animation.filled', true);
    }

    // Hallmark levels gained grant upgrades to choose (each level only once). The weapon
    // character's form never keeps upgrades of its own: the character's level-up dialog offers them.
    if (changes.system?.hallmark?.experience !== undefined && this.system.hallmark && !options.sdmFormSync && !isWeaponForm(this)) {
      const xp = parseInt(safeEvaluate(`${changes.system.hallmark.experience}`.trim()), 10) || 0;
      const newLevel = getLevel(xp);
      const hallmark = this.system.hallmark;
      const granted = hallmark.upgrades_level ?? hallmark.level ?? 0;
      if (newLevel > granted && (user.isGM || options.sdmInvestXp)) {
        changes.system.hallmark.pending_upgrades = (hallmark.pending_upgrades ?? 0) + (newLevel - granted);
        changes.system.hallmark.upgrades_level = newLevel;
      } else if (newLevel < granted && hallmark.upgrades_level !== null && (user.isGM || options.sdmInvestXp)) {
        // XP taken back (undo): the upgrades of the lost levels that were not chosen go away
        changes.system.hallmark.pending_upgrades = Math.max((hallmark.pending_upgrades ?? 0) - (granted - newLevel), 0);
        changes.system.hallmark.upgrades_level = newLevel;
      }
    }

    // Only the Referee edits hallmark XP directly; players invest it (sdmInvestXp option)
    if (!user.isGM && !options.sdmInvestXp && !options.sdmFormSync && changes.system?.hallmark?.experience !== undefined) {
      delete changes.system.hallmark.experience;
    }

    // The weapon character's form: its hallmark level/XP follow the character, it is always
    // readied (it is the character's body) and always one
    if (isWeaponForm(this)) {
      if (changes.system?.is_hallmark === false) delete changes.system.is_hallmark;
      if (changes.system?.readied === false) changes.system.readied = true;
      if (changes.system?.hallmark?.experience !== undefined && !options.sdmFormSync) {
        delete changes.system.hallmark.experience;
      }
    }

    // An implant stays in its bearer's body: it is always readied (a broken one is set aside until
    // repaired, as any broken gear)
    if (
      this.type === ItemType.GEAR &&
      this.system.features?.has?.('implant') &&
      changes.system?.readied === false &&
      changes.system?.status !== ItemStatusType.BROKEN
    ) {
      changes.system.readied = true;
    }

    // Adding the vessel feature turns on charges with a dozen doses
    const newFeatures = changes.system?.features;
    if (newFeatures !== undefined && !this.system.features.has('vessel')) {
      const chargesMax = changes.system?.charges?.max ?? this.system.charges?.max;
      const vesselPatch = vesselChargesPatch(newFeatures, chargesMax);
      if (vesselPatch?.features) changes.system.features = vesselPatch.features;
      if (vesselPatch?.['charges.max'] !== undefined) {
        foundry.utils.setProperty(changes, 'system.charges.max', vesselPatch['charges.max']);
      }
    }

    const actor = this.parent;
    if (!actor) return result;

    if (changes.system?.is_hallmark && !actor?.canAddHallmarkItem()) {
      ui.notifications.error($fmt('SDM.ErrorHallmarkLimit', { target: this.actor.name }));
      return false;
    }

    if (this.system.type === GearType.CONTAINER) {
      if (
        changes.system?.capacity?.max !== undefined &&
        changes.system?.capacity?.max < this.system.container_taken
      ) {
        // TODO ADD notification error message here
        return false;
      }
    }

    // Only care about container logic if container-related fields change
    const affectsContainer =
      changes.system?.container !== undefined ||
      changes.system?.size !== undefined ||
      changes.system?.quantity !== undefined;

    if (!affectsContainer) return result;

    const mergedSystem = foundry.utils.mergeObject(this.system.toObject(), changes.system ?? {}, {
      inplace: false
    });

    const newContainer = mergedSystem.container;

    if (newContainer) {
      const ok = actor._validateContainerCapacity(newContainer, {
        ignoreItemId: this.id,
        simulatedItem: mergedSystem
      });

      if (!ok) return false;
      // TODO ADD notification error message here
    }

    return true;
  }

  async _onUpdate(changed, options, userId) {
    await super._onUpdate(changed, options, userId);

    // Hallmark XP: normalize the value and recalculate the hallmark level (no level-up sound)
    if (changed?.system?.hallmark?.experience !== undefined && userId === game.user.id) {
      let value = safeEvaluate(`${changed.system.hallmark.experience}`.trim());
      value = parseInt(value, 10) || 0;
      const update = {};
      if (`${value}` !== `${changed.system.hallmark.experience}`) {
        update['system.hallmark.experience'] = `${value}`;
      }
      const level = getLevel(value);
      if (level !== this.system.hallmark.level) update['system.hallmark.level'] = level;
      if (Object.keys(update).length) await this.update(update);
    }

    if (options?.sdmHealCreature && userId === game.user.id) await healAnimatedCreature(this);

    // Animated items: the creature follows the item's level
    if (
      userId === game.user.id &&
      !options?.[SYNC_OPTION] &&
      (changed?.system?.hallmark?.level !== undefined ||
        changed?.system?.attributes?.level !== undefined ||
        changed?.system?.animation?.damageSource !== undefined ||
        changed?.system?.animation?.table !== undefined)
    ) {
      await syncAnimationLevel(this, {
        damageSourceChanged: changed?.system?.animation?.damageSource !== undefined
      });
    }

    if (changed?.system?.max_powers !== undefined) {
      if (changed.system?.max_powers < this.system.powers.length) {
        await this.update({
          'system.max_powers': this.system.powers.length
        });
      }
    }

    if (changed?.system?.type !== undefined) {
      if (this.type === ItemType.TRAIT && changed.system.type !== GearType.POWER) {
        await this.update({
          'system.is_hallmark': false
        });
      }
    }

    if (changed?.system?.size && changed?.system?.size?.unit === SizeUnit.CASH) {
      await this.update({
        'system.is_hallmark': false
      });
    }

    if (changed?.system?.charges?.value !== undefined) {
      if (changed.system?.charges?.value > this.system.charges.max) {
        await this.update({
          'system.charges.value': this.system.charges.max
        });
      }
    }

    if (changed?.system?.charges?.max !== undefined) {
      if (changed.system?.charges?.max < this.system.charges.value) {
        await this.update({
          'system.charges.max': this.system.charges.value
        });
      }
    }
  }

  async _onCreate(data, options, userId) {
    if (data.type !== ItemType.GEAR) return;
    // Only the client that created it prepares the item: the others may not be allowed to update it
    // (an item inside an unlinked token's ActorDelta, for instance)
    if (userId !== game.user.id) return;
    // Items created ready to use (e.g. what an animated item gives its creature) keep their state
    if (options?.sdmKeepReadied) return;

    if (this.getFlag?.('sdm', 'fromCompendium') === UnarmedDamageItem) return;
    let readiedStatus = false;

    const createdFeatures =
      data.system?.features instanceof Set ? data.system.features : new Set(data.system?.features ?? []);
    // Unarmed Damage is always ready and an implant always stays in the body
    if (data._stats.compendiumSource === UnarmedDamageItem || createdFeatures.has('implant')) {
      readiedStatus = true;
    }

    const updateData = { 'system.readied': readiedStatus };

    const defaultMaxPowers = game.settings.get('sdm', 'defaultMaxPowers') || DEFAULT_MAX_POWERS;
    updateData['system.max_powers'] = defaultMaxPowers;
    await this.update(updateData);
  }

  /**
   * Apply this ActiveEffect to a provided Actor.
   * @param {Item} item                   The Actor to whom this effect should be applied
   * @param {EffectChangeData} change       The change data being applied
   * @returns {Record<string, *>}           An object of property paths and their updated values.
   */

  apply(item, change) {
    let field;
    const changes = {};
    if (change.key?.startsWith('system.')) {
      if (item.system instanceof foundry.abstract.DataModel) {
        field = item.system.schema.getField(change.key.slice(7));
      }
    } else field = item.schema.getField(change.key);
    if (field) changes[change.key] = this.constructor.applyField(actor, change, field);
    // else this._applyLegacy(item, change, changes);
    return changes;
  }

  /**
   * Augment the basic Item data model with additional dynamic data.
   */
  prepareData() {
    // As with the actor class, items are documents that can have their data
    // preparation methods overridden (such as prepareBaseData()).
    super.prepareData();
    if (this.system.features.size) {
      this.system.features = new Set([...this.system.features].sort());
    }
    // Unarmed Damage is always at hand: it cannot be unequipped
    if (isUnarmedDamageItem(this)) this.system.readied = true;
    // An implant never leaves the body: always readied (a broken one until repaired)
    if (this.type === ItemType.GEAR && this.system.features?.has?.('implant') && this.system.status !== ItemStatusType.BROKEN) {
      this.system.readied = true;
    }
  }

  /**
   * Enable Active Effects on Item
   */
  prepareEmbeddedDocuments() {
    super.prepareEmbeddedDocuments();
    this.applyActiveEffects();
  }

  /**
   * An object that tracks which tracks the changes to the data model which were applied by active effects
   * @type {object}
   */
  overrides = this.overrides ?? {};

  /**
   * Apply any transformations to the Item data which are caused by ActiveEffects.
   */
  applyActiveEffects() {
    const overrides = {};
    const changes = [];
    const rollData = this.getRollData();

    for (const effect of this.allApplicableEffects()) {
      if (!effect.active) continue;
      changes.push(
        ...effect.system.changes.map(change => {
          const c = foundry.utils.deepClone(change);
          c.effect = effect;
          c.priority = c.priority ?? c.mode * 10;
          return c;
        })
      );
      // Items have no status set of their own (an effect with a condition, e.g. Sees invisible on Eerie Sense, is for the bearer)
      if (this.statuses instanceof Set) for (const statusId of effect.statuses) this.statuses.add(statusId);
    }
    changes.sort((a, b) => a.priority - b.priority);

    for (const change of changes) {
      if (!change.key) continue;

      let currentVal = overrides[change.key];
      if (currentVal === undefined) {
        currentVal = foundry.utils.getProperty(this, change.key);
      }

      const isDamageKey =
        change.key === 'system.weapon.damage.base' ||
        change.key === 'system.weapon.damage.versatile' ||
        // A ride's (or animated item's) creature damage: Osteoliths, one step up
        change.key === 'system.attributes.damage';

      const isAreaKey = change.key === 'system.area.value';
      const isWeaponRangeKey = change.key === 'system.weapon.range';
      const isRangeKey = change.key === 'system.range.value';
      const isSizeValueKey = change.key === 'system.size.value';
      const isSizeUnitKey = change.key === 'system.size.unit';

      if (isDamageKey && (change.type === 'upgrade' || change.type === 'downgrade')) {
        const direction = change.type === 'upgrade' ? 1 : -1;
        let steps = 1;
        const isUnarmedItem =
          this._stats.compendiumSource === UnarmedDamageItem ||
          this.getFlag?.('sdm', 'fromCompendium') === UnarmedDamageItem;

        if (isUnarmedItem && currentVal === '1d3') {
          steps = 2;
        }

        change.value = this._adjustDamageStep(currentVal, direction, steps);
        change.type = 'override';
      } else if (isDamageKey && change.type === 'custom' && change.value === 'boost') {
        change.value = this._addDieBonus(currentVal);
        change.type = 'override';
      } else if (isAreaKey && change.type === 'upgrade') {
        change.value = this._upgradeArea(currentVal);
        change.type = 'override';
      } else if ((isRangeKey || isWeaponRangeKey) && change.type === 'upgrade') {
        change.value = this._upgradeRange(currentVal);
        change.type = 'override';
      } else if (isSizeValueKey && change.type === 'downgrade') {
        if (this.system.size.unit === SizeUnit.STONES) {
          change.value = Math.max(currentVal - 1, 1);
          change.type = 'override';
        }
      } else if (isSizeUnitKey && change.type === 'downgrade') {
        change.value = this._downgradeSizeUnit(currentVal);
        change.type = 'override';
      }

      // @actor / @item / @items.<identifier or id> references
      change.value = resolveEffectReferences(change.value, { actor: this.actor, item: this, effect: change.effect });

      // A ride's supply is text ("1", "0.5", "necro"): a ride mod adds to or multiplies a number
      // (Big Treads ×2, Hover Wheels +1, Dendric Fur ×½); a supply that isn't a number is left alone
      if (change.key === 'system.supply' && (change.type === 'add' || change.type === 'multiply')) {
        const current = parseFloat(currentVal);
        const delta = parseFloat(change.value);
        if (!Number.isFinite(current) || !Number.isFinite(delta)) continue;
        const next = change.type === 'add' ? current + delta : current * delta;
        change.value = String(Math.max(Math.round(next * 100) / 100, 0));
        change.type = 'override';
      }

      // Slots: an item with no override takes its slots from its size; adding to or multiplying
      // the override starts from those slots (Featherweight −1, a bulky mod ×2)
      if (change.key === 'system.slots_override' && (change.type === 'add' || change.type === 'multiply')) {
        let current = Number(currentVal);
        if (currentVal === undefined || currentVal === null || currentVal === '' || !Number.isFinite(current) || current < 0) {
          const saved = this.system.slots_override;
          this.system.slots_override = undefined;
          current = getSlotsTaken(this.system);
          this.system.slots_override = saved;
        }
        const delta = Number(change.value);
        if (!Number.isFinite(delta)) continue;
        const next = change.type === 'add' ? current + delta : current * delta;
        change.value = String(Math.max(Math.ceil(next), 0));
        change.type = 'override';
      }

      const applied = ActiveEffect.applyChange(this, change, { replacementData: rollData });
      Object.assign(overrides, applied);
    }

    this.overrides = foundry.utils.expandObject(overrides);
  }

  /**
   * Adjust die size by one or more steps in a damage expression.
   * @param {string} expr - Original expression (e.g., "2d6+3")
   * @param {number} dir  - +1 for upgrade, -1 for downgrade
   * @param {number} steps - Number of steps to move (default 1)
   * @returns {string} Modified expression
   */
  _adjustDamageStep(expr, dir, steps = 1) {
    const dieSteps = ['d3', 'd4', 'd6', 'd8', 'd10', 'd12', 'd20']; // extend as needed
    const stepMap = {};
    dieSteps.forEach((die, idx) => (stepMap[die] = idx));

    const stepCount = Number.isFinite(Number(steps)) ? Math.trunc(Number(steps)) : 1;

    const delta = dir * stepCount;

    return expr.replace(/(\d+)d(\d+)/g, (match, count, die) => {
      const currentDie = `d${die}`;
      const idx = stepMap[currentDie];
      if (idx === undefined) return match; // unknown die

      const newIdx = Math.min(Math.max(idx + delta, 0), dieSteps.length - 1);

      return `${count}${dieSteps[newIdx]}`;
    });
  }

  _upgradeArea(areaValue) {
    if (!areaValue) areaValue = 'single';
    const keys = Object.keys(CONFIG.SDM.areaValues);
    const index = keys.indexOf(areaValue);

    // If key not found, or already at the last one, return current
    if (index === -1 || index === keys.length - 1) {
      return areaValue;
    }

    return keys[index + 1];
  }

  _upgradeRange(rangeValue) {
    if (!rangeValue) rangeValue = 'close'
    const keys = Object.keys(CONFIG.SDM.rangeType);
    const index = keys.indexOf(rangeValue);

    if (index === -1 || index === keys.length - 1) {
      return rangeValue;
    }

    return keys[index + 1];
  }

  _downgradeSizeUnit = (unit) => {
    const  DOWNGRADE = { [SizeUnit.SACKS]: SizeUnit.STONES, [SizeUnit.STONES]: SizeUnit.SOAPS };
    return DOWNGRADE[unit] ?? unit
  };

  /**
   * Add a flat bonus equal to the total number of dice in the expression.
   * @param {string} expr - Dice expression (e.g., "2d6+3" or "1d4+1d6")
   * @returns {string}     Modified expression with the bonus applied
   */
  _addDieBonus(expr) {
    // 1. Count all dice (sum of counts before each 'd')
    let totalDice = 0;
    const diceRegex = /(\d+)d/g;
    let match;
    while ((match = diceRegex.exec(expr)) !== null) {
      totalDice += parseInt(match[1], 10);
    }

    // No dice → nothing to add
    if (totalDice === 0) return expr;

    // 2. Look for a trailing modifier (e.g., "+3" or "-5")
    const modifierMatch = expr.match(/([+-]\d+)$/);
    if (modifierMatch) {
      // Combine the bonus with the existing modifier
      return expr.replace(/([+-]\d+)$/, match => {
        const oldVal = parseInt(match, 10);
        const newVal = oldVal + totalDice;
        // Ensure the sign is present
        return (newVal >= 0 ? '+' : '') + newVal;
      });
    } else {
      // No trailing modifier → append the bonus
      return expr + '+' + totalDice;
    }
  }

  /**
   * Get all ActiveEffects that may apply to this Item.
   * @yields {ActiveEffect}
   * @returns {Generator<ActiveEffect, void, void>}
   */
  *allApplicableEffects(returnAll = false) {
    const effects = this.effects;

    // Lets first apply Active Effects embedded in this item, to this Item
    for (const effect of this.effects) {
      // Only use effects that aren't transfered to the Actor
      if (returnAll || !effect.transfer) yield effect;
    }
  }

  /**
   * Retrieve the list of ActiveEffects that are embedded on this Item, or on its Mods
   * @type {ActiveEffect[]}
   */
  get allEffects() {
    const effects = [];
    for (const effect of this.allApplicableEffects(true)) {
      effects.push(effect);
    }
    return effects;
  }

  getCostTitle(addParentheses = true) {
    if (this.system.cost) {
      const costFrequency = this.system.cost_frequency;
      const costValue = (this.system.cost || 0) * (this.system.quantity || 1);
      const frequencyLabel = costFrequency
        ? `/${$l10n(`SDM.Frequency${capitalizeFirstLetter(costFrequency)}`)}`
        : '';
      const costTitle = `${$l10n('SDM.CashSymbol')}${formatNumber(costValue)}${frequencyLabel}`;
      if (!addParentheses) return ` ${costTitle}`;
      return ` (${costTitle})`;
    }
    return '';
  }

  getSizeTitle() {
    //this.system?.size?.unit === SizeUnit.CASH
  }

  getSlotsTaken() {
    return getSlotsTaken(this.system);
  }

  getNameTitle() {
    const status = this.system.status;
    const statusTitle = status
      ? `(${$l10n(`SDM.ItemStatus${capitalizeFirstLetter(status)}`)})`
      : '';

    return `${statusTitle} ${this.name}`;
  }

  /** Mods that use the item's mod slots (a mod gained as a hallmark upgrade does not). */
  get itemModEffects() {
    return this.effects.filter(e => e.system.isItemMod && !e.system.isHallmarkUpgrade);
  }

  get installedMods() {
    return this.itemModEffects.length;
  }

  /** Hallmark level + 1; a ride (mount, vehicle): its level + 1. */
  get maxItemMods() {
    return itemModLimit(this);
  }

  getArmorTitle() {
    const armorData = this.system?.armor;
    const armorValueLabel = `${$l10n('SDM.ArmorValue')}: ${armorData?.value}`;
    const armorTypeLabel = `${$l10n('SDM.ArmorType')}: ${
      $l10n(CONFIG.SDM.armorType[armorData?.type]) ?? ''
    }`;
    let title = `${this.getNameTitle()}${this.getCostTitle()}<br/>${armorValueLabel} ${armorTypeLabel}`;

    if (this.system.features.has('weapon')) {
      title += this.getWeaponTitle(false, false);
    }

    return title;
  }

  getPetTitle() {
    let title = `${$l10n(`TYPES.Item.${this.system.type}`)}: ${this.getNameTitle()}`;
    if (!this.system.pet) return title;

    // Still in the compendium: it comes to the world when the item joins an actor
    if (this.system.pet.startsWith('Compendium.')) {
      const entry = fromUuidSync(this.system.pet);
      if (entry) return `${title}<br><br><em>${$fmt('SDM.Pet.FromCompendium', { name: entry.name })}</em>`;
    }
    const petDocument = fromUuidSync(this.system.pet);
    // Not loaded (deleted, or in a compendium): keep the title, say the pet isn't found
    if (!petDocument || !petDocument.system) return `${title}<br><br><em>${$l10n('SDM.Item.PetNotFound')}</em>`;

    if (petDocument.type === ActorType.NPC) {
      const { level, defense, morale, bonus, life = {}, damage, capacity } = petDocument.system;
      title += `<br><br><b>${$l10n('SDM.FieldLevel')}:</b> ${level} <b>${$l10n('SDM.FieldCapacity')}:</b> ${capacity} <b>${$l10n('SDM.FieldLifeMax')}:</b> ${life.value}/${life.max} <b>${$l10n('SDM.Morale')}:</b> ${morale}<br>`;
      title += `<b>${$l10n('SDM.FieldDefense')}:</b> ${defense} <b>${$l10n('SDM.FieldBonus')}:</b> ${bonus} <b>${$l10n('SDM.Damage')}:</b> ${damage}${petDocument.system.damage_type ? ` (${damageTypeLabel(petDocument.system.damage_type)})` : ''}`;
    } else {
      const { level, defense, life = {} } = petDocument.system;
      title += `<br><br><b>${$l10n('SDM.FieldLevel')}:</b> ${level} <b>${$l10n('SDM.FieldLifeMax')}:</b> ${life.value}/${life.max} <b>${$l10n('SDM.FieldDefense')}:</b> ${defense} `;
    }

    return title;
  }

  getSubtypeTitle() {
    const title = `${$l10n(`TYPES.Item.${this.system.type}`)}: ${this.getNameTitle()}${this.getCostTitle()}`;
    return title;
  }

  getWardTitle() {
    const wardData = this.system?.ward;
    const wardValueLabel = `${$l10n('SDM.WardValue')}: ${wardData?.value}`;
    const armorValueLabel = `${$l10n('SDM.ArmorValue')}: ${wardData?.armor}`;
    const wardTypeLabel = `${$l10n('SDM.WardType')}: ${
      $l10n(CONFIG.SDM.wardType[wardData?.type]) ?? ''
    }`;
    let title = `${this.getNameTitle()}${this.getCostTitle()}<br/>${wardValueLabel}${
      wardData?.armor ? ` ${armorValueLabel}` : ''
    } ${wardTypeLabel}`;

    if (this.system.features.has('weapon')) {
      title += this.getWeaponTitle(false, false);
    }

    return title;
  }

  getDefaultAbilityLabel(power) {
    const defaultAbility = power ? power.default_ability : this.system.default_ability;
    return `(+${$l10n(CONFIG.SDM.abilityAbbreviations[defaultAbility])})`;
  }

  getDefaultTitle() {
    let title = '';

    switch (this.type) {
      case 'gear':
        if (this.system?.size?.unit === SizeUnit.CASH) {
          title = `${capitalizeFirstLetter($l10n('SDM.UnitCash'))}: ${$l10n(
            'SDM.CashSymbol'
          )}${formatNumber(this.system.quantity * (this.system.size.value || 1))}`;
        } else {
          let remainingItems = '';
          if (!this.system.type && this.system.starting_kit) {
            remainingItems = `<br>${$l10n('SDM.GearStartingKitRemainingItems')}: ${this.system.packed_remaining_items}`;
          }
          title = `${$l10n('TYPES.Item.gear')}: ${this.getNameTitle()}${this.getCostTitle()}${remainingItems}`;
        }
        break;
      case 'trait':
        title = `${$l10n('TYPES.Item.trait')}: ${this.getNameTitle()}${this.getCostTitle()}`;
        break;
      case 'burden':
        title = `${$l10n('TYPES.Item.burden')}: ${this.getNameTitle()}${this.getCostTitle()}`;
        break;
    }

    return title;
  }

  getPowerShortTitle(powerData, actorPowerCost = 2, powerCostBonus = 0, overcharge = false) {
    const powerName = powerData.name || this.name;
    const powerLevel = powerData?.level;

    const powerCost = getPowerCost({ power_cost: actorPowerCost, power_cost_bonus: powerCostBonus }, powerData, overcharge);
    let title = `${powerName} (${$l10n('SDM.Cost').toLowerCase()}: ${powerCost})`;
    return title;
  }

  getPowerTitle(powerData, actorPowerCost = 2, powerCostBonus = 0) {
    const powerLevel = powerData?.level;
    const powerCost = getPowerCost({ power_cost: actorPowerCost, power_cost_bonus: powerCostBonus }, powerData);
    const powerName = powerData.name || this.getNameTitle();

    let title = `<b>${powerName}</b>${!powerData?.name ? this.getCostTitle() : ''} (${$l10n('SDM.Cost').toLowerCase()}: ${powerCost})${powerData.is_dangerous ? ` (<b>${$l10n('SDM.ItemFeature.dangerousAbbr')}</b>)` : ''}<br/>`;

    const powerLabel = `${$l10n('SDM.PowerLevelAbbr')}: ${powerLevel}`;
    const rangeLabel = `${$l10n('SDM.PowerRangeAbbr')}: ${powerData?.range}`;
    const targetLabel = `${$l10n('SDM.PowerTargetAbbr')}: ${powerData?.target}`;
    const durationLabel = `${$l10n('SDM.PowerDurationAbbr')}: ${powerData?.duration}`;
    // The overcharge text is rich text: its paragraphs would open blank lines in the tooltip
    const overchargeText = `${powerData?.overcharge ?? ''}`.replace(/<\/?p[^>]*>/gi, ' ').replace(/\s+/g, ' ').trim();
    const overchargeLabel = `${$l10n('SDM.PowerOverchargeAbbr')}: ${overchargeText}`;
    let rollLabel = `${$l10n('SDM.PowerRollFormulaAbbr')}: ${powerData?.roll_formula}`;

    if (powerData?.damage_type) rollLabel += ` (${damageTypeLabel(powerData.damage_type)})`;

    if (powerData?.default_ability) {
      rollLabel += ` ${this.getDefaultAbilityLabel(powerData)}`;
    }

    title += `${powerLabel}, ${rangeLabel}, ${targetLabel}, ${durationLabel}${powerData?.roll_formula ? `, ${rollLabel}` : ''}`;
    title += powerData?.overcharge ? `<br/>${overchargeLabel}` : '';

    return title;
  }

  getPowerAlbumTitle(actorPowerCost = 2, powerCostBonus = 0) {
    let title = `${$l10n('SDM.PowerAlbum')}: <b>${this.getNameTitle()}</b>${this.getCostTitle()}<br/><br/>`;

    if (!this.system.powers.length) {
      title += `<i class="fa-solid fa-spider"></i> ${$l10n('SDM.NoPowers')} <i class="fa-solid fa-spider"></i>`;
      return title;
    }

    this.system.powers.forEach((power, index) => {
      title += `${index + 1}) ${this.getPowerTitle(power, actorPowerCost, powerCostBonus)}<br/><br>`;
    });

    return title;
  }

  getSkillTitle() {
    const skillMod = this.system?.skill?.modifier_final;
    const skillRank = this.system?.skill?.rank;

    if (skillMod === 0) return this.name;
    const allMods = { ...CONFIG.SDM.skillMod, ...CONFIG.SDM.extraSkillMod };
    const skillModLabel = $l10n(allMods[skillRank]);
    const title = `${$l10n('SDM.SkillMod')}: +${skillMod} ${skillModLabel}`;

    return title;
  }

  getWeaponTitle(includeName = true, includeCost = true) {
    const data = this.system;
    const weaponData = data?.weapon;

    let title = `${includeName ? this.getNameTitle() : ''}${includeCost ? this.getCostTitle() : ''}<br/>${$l10n('SDM.Damage')}: ${weaponData?.damage.base}`;

    if (!data.features.has('two_handed') && (weaponData?.versatile || data.features.has('versatile'))) {
      title += `/${weaponData?.damage.versatile}`;
    }

    // What its damage is, when it has a type
    const damageType = `${weaponData?.damage?.type ?? ''}`;
    if (damageType) title += ` (${damageTypeLabel(damageType)})`;

    if (data?.default_ability) {
      title += ` ${this.getDefaultAbilityLabel()}`;
    }

    const rangeLabel = $l10n(CONFIG.SDM.rangeType[weaponData?.range]) ?? '';

    title += ` ${$l10n('SDM.WeaponRange')}: ${rangeLabel}`;

    return title;
  }

  footerTitleFunction(system) {
    if (!system.features.size) return '';

    let footer = '<br><br>';
    footer += `<strong>${$l10n('SDM.ItemTabFeatures')}:</strong> `;

    const featureStrings = [];

    for (let feature of system.features) {
      let str = $l10n('SDM.ItemFeature.' + feature + 'Abbr');
      if (['area', 'replenish', 'flare', 'pocket', 'resistant'].includes(feature)) {
        if (feature === 'area') {
          str = str.replace(
            '#',
            $l10n('SDM.Area' + capitalizeFirstLetter(system[feature].value) + 'Abbr')
          );
        } else if (feature === 'range') {
          str = str.replace(
            '#',
            $l10n('SDM.Range' + capitalizeFirstLetter(system[feature].value))
          );
        } else {
          str = str.replace('#', system[feature].value);
        }
      }
      featureStrings.push(str);
    }

    footer += featureStrings.join(', ');
    return footer;
  }

  getInventoryTitle() {
    let title = '';
    const data = this.system;

    const getInventoryItemTitle = {
      [GearType.ARMOR]: () => this.getArmorTitle(),
      [TraitType.POWER]: (system, actorSystem) =>
        this.getPowerTitle(system.power, actorSystem.power_cost, actorSystem.power_cost_bonus),
      [GearType.POWER_ALBUM]: (system, actorSystem) =>
        this.getPowerAlbumTitle(actorSystem.power_cost, actorSystem.power_cost_bonus),
      [TraitType.SKILL]: () => this.getSkillTitle(),
      [GearType.WEAPON]: () => this.getWeaponTitle(),
      [GearType.WARD]: () => this.getWardTitle(),
      [GearType.CORRUPTION]: () => this.getSubtypeTitle(),
      [GearType.AFFLICTION]: () => this.getSubtypeTitle(),
      [GearType.AUGMENT]: () => this.getSubtypeTitle(),
      [GearType.PET]: () => this.getPetTitle(),
      [GearType.CONTAINER]: () => this.getSubtypeTitle(),
      '': () => this.getDefaultTitle()
    };

    const titleFunction = getInventoryItemTitle[data.type];
    title = titleFunction(this.system, this.actor.system);
    // Gear with the album feature also lists its powers
    if (data.type !== GearType.POWER_ALBUM && hasPowerAlbum(this) && data.powers?.length) {
      title += '<br/><br/>';
      data.powers.forEach((power, index) => {
        title += `${index + 1}) ${this.getPowerTitle(power, this.actor.system.power_cost, this.actor.system.power_cost_bonus)}<br/><br/>`;
      });
    }
    // A short excerpt of the description (powers and power albums already show their own text)
    if (![TraitType.POWER, GearType.POWER_ALBUM].includes(data.type)) {
      const excerpt = getDescriptionExcerpt(data.description);
      if (excerpt) title += `${title ? '<br><br>' : ''}<em>${excerpt}</em>`;
    }
    // No blank lines piled up before the features (each part ends with its own breaks)
    title = title.replace(/(\s*<br\s*\/?>)+\s*$/i, '');
    title += this.footerTitleFunction(this.system);
    return title;
  }

  getInventoryName() {}

  async getItemChatCard({
    collapsed = false,
    displayWeight = true,
    actor = null,
    overcharged = false
  }) {
    let type = this.system.type ? this.system.type : this.type;

    let costSubtitle = `${$l10n('SDM.CashSymbol')}${formatNumber(this.system.cost)}`;

    let weightSubtitle = `${this.system.size.value} ${$l10n(`SDM.Unit.${this.system.size.unit}.abbr`)}`;

    if (this.system.size.unit === SizeUnit.CASH) {
      type = SizeUnit.CASH;
      costSubtitle = `${$l10n('SDM.CashSymbol')}${formatNumber(this.system.quantity * (this.system.size.value || 1))}`;
      weightSubtitle = '';
    }

    if ([ItemType.TRAIT, ItemType.BURDEN].includes(this.type)) {
      weightSubtitle = '';
      costSubtitle = '';
    }

    // mounts/vehicles: no weight (supply is shown in its place); hide a zero cost
    const isTransport = [ItemType.MOUNT, ItemType.VEHICLE].includes(this.type);
    if (isTransport) {
      weightSubtitle = '';
      if (!this.system.cost) costSubtitle = '';
    }

    let isDangerous = false;
    let finalPowerCost = 0;
    if (actor && this.system.type === GearType.POWER) {
      const powerData = this.system.power;
      const powerLevel = powerData.level ?? 0;

      const cost = getPowerCost(actor.system, powerData, overcharged);

      const actorLevel = actor.system?.level ?? 0;
      finalPowerCost = cost;
      isDangerous = actorLevel < cost;
    }

    const context = {
      config: CONFIG.SDM,
      item: this,
      // What its damage is (a weapon's): shown next to the formula on the card
      damageType: damageTypeLabel(`${this.system?.weapon?.damage?.type ?? ''}`),
      type,
      costSubtitle,
      weightSubtitle: displayWeight ? weightSubtitle : '',
      isDangerous,
      collapsed,
      finalPowerCost,
      isTransport
    };

    return await renderTemplate(templatePath('chat/item-card'), context);
  }

  async sendToChat({
    actor,
    flavor = '',
    collapsed = false,
    displayWeight = true,
    blindGMRoll = false,
    overcharged = false
  }) {
    const content = await this.getItemChatCard({ collapsed, displayWeight, actor, overcharged });

    const chatMessageData = {
      actor,
      content,
      flavor: flavor || game.user.name
    };
    // A power's card carries the power, to catch it by dragging the card into an album
    const power = powerCardData(this);
    if (power) chatMessageData.flags = { sdm: { power } };

    if (blindGMRoll) {
      chatMessageData.rollMode = CONST.DICE_ROLL_MODES.BLIND;
    }

    return createChatMessage(chatMessageData);
  }

  async toggleReadied() {
    const BROKEN_ITEM_READIED = false;

    if (this.system.container) return false;
    // Unarmed Damage is always ready: no unequipping it; nor is an implant (it is in the body)
    if (isUnarmedDamageItem(this) || (this.type === ItemType.GEAR && this.system.features?.has?.('implant'))) {
      return false;
    }

    let nextValue = this.system.broken ? BROKEN_ITEM_READIED : !this.system.readied;

    if (!this.parent || (this.parent && this.parent?.type === ActorType.CARAVAN)) {
      nextValue = false;
    } else if (nextValue && this.type === ItemType.GEAR) {
      await this.#makeRoomForHands();
    }

    await this.update({ 'system.readied': nextValue });
    // Ready (equipped): its own cue, when it has one (unreadying is silent)
    if (nextValue) announce('equip', { item: this, actor: this.actor ?? null });
  }

  /**
   * A versatile weapon held with both hands or let go with one: it takes both hands and always rolls
   * its versatile damage (helpers/hands.mjs). The weapon has to be readied. When the other hand is
   * busy, the same offer to stow what is in it comes first; a "no" keeps the grip, in red.
   */
  async toggleTwoHandedGrip() {
    if (!canHoldTwoHanded(this)) return false;
    const next = !this.system.weapon?.two_handed;
    // Both hands: the one more it needs may be taken (the weapon or shield in it is stowed first);
    // a trait's one-handed grip takes no extra hand for it
    if (next) await this.#makeRoomForHands(oneHandedGrip(this) ? 0 : 1);
    await this.update({ 'system.weapon.two_handed': next });
  }

  /**
   * Equipping this item would take more hands than the actor has: offer to unequip only what is
   * needed — what is armed first when a weapon or shield comes in, the rest of the gear first when
   * it is a tool, a book or a lantern — with hallmarks and the bearer's mirrored weapon last. A
   * versatile weapon held with both hands is offered as holding one hand (it stays in use) before
   * stowing anything. A "no" keeps the change anyway: the sheet shows it in red and rolls suggest
   * disadvantage.
   * @param {number} [extraHands]  Hands it will take on top of its own (a grip with both hands)
   */
  async #makeRoomForHands(extraHands = 0) {
    const actor = this.parent;
    // What it takes once the update lands: an item coming in is not readied yet (the hands in use
    // count it already when it is)
    const already = this.system.readied ? handsTaken(this) : 0;
    const taken = handsTaken(this) + extraHands;
    const over = handsUsed(actor) - already + taken - (Number(actor?.system?.hands) || 0);
    if (!actor || taken <= 0 || over <= 0) return;

    // What is held to fight with: a weapon (its feature included) or armor that takes a hand (a
    // shield). A readied tome, lantern or tool is gear, even when its type is a ward.
    const isArmed = item => {
      const system = item.system ?? {};
      return (
        system.type === GearType.WEAPON ||
        !!system.features?.has?.('weapon') ||
        (system.type === GearType.ARMOR && handsTaken(item) > 0)
      );
    };
    const isProtected = item => !!item.system?.is_hallmark || isBondMirror(item);
    const incomingArmed = isArmed(this);
    const candidates = actor.items
      .filter(
        item =>
          item !== this &&
          item.type === ItemType.GEAR &&
          item.system?.readied &&
          handsTaken(item) > 0 &&
          !isWeaponForm(item)
      )
      .sort((a, b) => {
        // The protected (hallmarks, the bearer's mirror) last; then what the item coming in is:
        // arming frees a hand from what is armed (a swap), anything else from the rest of the gear
        // (stow the other tool, keep the sword); then the smaller ones, so the fewest hands go
        if (isProtected(a) !== isProtected(b)) return isProtected(a) ? 1 : -1;
        if (isArmed(a) !== isArmed(b)) return isArmed(a) === incomingArmed ? -1 : 1;
        return handsTaken(a) - handsTaken(b) || (a.sort || 0) - (b.sort || 0);
      });
    if (!candidates.length) return;

    // What to give up to make room: a versatile weapon held with both hands first lets one hand go
    // (it stays in use); what it cannot free is stowed — unless that is not enough, and stowing all
    // of it is the only way (the weapon held with both hands included)
    const fill = ({ release = false } = {}) => {
      const plan = { stowed: [], released: [], freed: 0 };
      for (const item of candidates) {
        if (plan.freed >= over) break;
        if (release && twoHandedGrip(item)) {
          // The hand it lets go (two hands to the one it takes held with one); none with a
          // trait's one-handed grip, which already takes one hand
          const freed = handsTaken(item) - handsTaken(item, { grip: false });
          if (freed > 0) {
            plan.released.push(item);
            plan.freed += freed;
            continue;
          }
        }
        plan.stowed.push(item);
        plan.freed += handsTaken(item);
      }
      return plan;
    };
    let plan = fill({ release: true });
    if (plan.freed < over) plan = fill();

    const { stowed, released } = plan;
    if (!stowed.length && !released.length) return;

    const esc = foundry.utils.escapeHTML;
    const withHands = item => `${esc(item.name)} (${handsTaken(item)})`;
    const stowedList = stowed.map(withHands).join(', ');
    const releasedList = released.map(item => esc(item.name)).join(', ');
    const content = !released.length
      ? `<p>${$fmt('SDM.HandsEquipPrompt', { item: esc(this.name), hands: taken, items: stowedList })}</p>`
      : !stowed.length
        ? `<p>${$fmt('SDM.HandsGripPrompt', { item: esc(this.name), hands: taken, items: releasedList })}</p>`
        : `<p>${$fmt('SDM.HandsGripEquipPrompt', { item: esc(this.name), hands: taken, grip: releasedList, items: stowedList })}</p>`;
    // What the "yes" does: stow, hold one hand, or both
    const yes = !released.length
      ? 'SDM.HandsUnequip'
      : !stowed.length
        ? 'SDM.HandsHoldOne'
        : 'SDM.HandsUnequipAndHold';
    const confirm = await foundry.applications.api.DialogV2.confirm({
      window: { title: $l10n('SDM.Hands') },
      content,
      yes: { label: $l10n(yes) },
      no: { label: $l10n('SDM.HandsKeepOver') },
      rejectClose: false
    });
    if (!confirm) return;
    await actor.updateEmbeddedDocuments('Item', [
      ...stowed.map(item => ({ _id: item.id, 'system.readied': false })),
      ...released.map(item => ({ _id: item.id, 'system.weapon.two_handed': false }))
    ]);
  }

  async toggleIsHallmark() {
    // A copy mirrored from the weapon keeps the weapon's own hallmark (it is not a hallmark here);
    // the weapon character's form is its body and is always one
    if (isBondMirror(this) || isWeaponForm(this)) return;
    if (this.system.is_hallmark && this.system.hallmark) {
      const currentExperience = parseInt(this.system.hallmark.experience);
      if (currentExperience > 0) {
        ui.notifications.error($l10n('SDM.ErrorHallmarkExperience'));
        return;
      }
    }

    if (
      (!this.parent && !game.user.isGM) ||
      (this.parent && this.parent?.type === ActorType.CARAVAN)
    ) {
      return;
    }

    if (!this.system.is_hallmark && this.parent && this.parent?.type === ActorType.CHARACTER) {
      const characterCurrentHallmarks = this.parent.items.contents.filter(
        item => item.system.is_hallmark
      );
      if (characterCurrentHallmarks.length >= this.parent.system.level) {
        ui.notifications.error($fmt('SDM.ErrorHallmarkLimit', { target: this.parent.name }));
        return;
      }
    }

    await this.update({ 'system.is_hallmark': !this.system.is_hallmark });
  }

  /**
   * Roll 1d20 against the replenish score. With `applyResult` the item is marked (running low / run
   * out) before its triggers act, so a trigger can undo it ("spend 3 life to reload").
   */
  async usageRoll(target = 0, { applyResult = false, options = {} } = {}) {
    let roll = new Roll('1d20');
    roll = await roll.evaluate();
    const label = `[${$l10n('SDM.Item.UsageRoll')}] ${this.name}`;
    const speaker = ChatMessage.getSpeaker({ actor: this.actor });
    // Usage roll triggers of this item ("backfires on a natural 1", "on run out…")
    const fired = itemRollTriggers(this, 'usage', roll, { usageTarget: Number(target) || 0 });
    const message = await renderUsageResult(
      { roll, label, target },
      { fromHeroDice: false, speaker, extraHtml: renderTriggers(fired) }
    );
    if (applyResult) await this.applyUsageResult(roll?.total, target, options, message);
    if (fired.length) await runTriggerActions(fired, { actor: this.actor });
    return roll;
  }

  /**
   * Mark the item from a usage roll: natural 13 → running low (always); at or under the score →
   * run out. Its wear's sound plays once the roll's 3D dice settle.
   */
  async applyUsageResult(total, target = Number(this.system.replenish?.value) || 0, options = {}, message = null) {
    const runningLow = total === 13;
    if (runningLow ? this.system.resources !== '' : total > target || this.system.resources === 'run_out') return;
    const wear = runningLow ? 'running_low' : 'run_out';
    await this.update({ 'system.resources': wear }, options);
    announceItemWear(this, wear, message);
  }

  /**
   * Using a replenish item: running low means one use left, so that use runs it out (no roll);
   * otherwise the usage roll decides (13 → running low, at or under the score → run out).
   */
  async spendUsage(options = {}) {
    const target = Number(this.system.replenish?.value) || 0;
    if (this.system.resources === 'running_low') {
      await this.update({ 'system.resources': 'run_out' }, options);
      announceItemWear(this, 'run_out');
      // The last use runs it out without a roll: its "runs out" triggers still fire
      const fired = itemRollTriggers(this, 'usage', { total: 0, dice: [] }, { usageTarget: Math.max(target, 1) }).filter(
        ({ trigger }) => trigger.condition === 'runOut'
      );
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: this.actor }),
        content: `<p><i class="fa-solid fa-battery-empty"></i> ${$fmt('SDM.Item.LastUse', { name: this.name })}</p>${renderTriggers(fired)}`
      });
      if (fired.length) await runTriggerActions(fired, { actor: this.actor });
      return;
    }
    await this.usageRoll(target, { applyResult: true, options });
  }

  async toggleItemStatus(action = '') {
    const isRepair = action === 'repair';
    const status = this.system.status;
    const readied = this.system.readied;

    let nextStatus;

    if (status === '' && !isRepair) {
      nextStatus = ItemStatusType.NOTCHED;
    } else if (status === ItemStatusType.NOTCHED) {
      nextStatus = isRepair ? '' : ItemStatusType.BROKEN;
    } else if (status === ItemStatusType.BROKEN && isRepair) {
      nextStatus = ItemStatusType.NOTCHED;
    }

    if (nextStatus === undefined) return; // sem mudança

    await this.update({
      'system.status': nextStatus,
      'system.readied': nextStatus === ItemStatusType.BROKEN ? false : readied
    });
    const wear =
      nextStatus === ItemStatusType.BROKEN
        ? 'break'
        : nextStatus === ItemStatusType.NOTCHED
          ? isRepair
            ? 'repair'
            : 'notch'
          : 'repair';
    announce('itemWear', { item: this, actor: this.actor ?? null, wear });
  }

  async toggleItemResources(resources = '') {
    const before = this.system.resources;
    await this.update({
      'system.resources': resources
    });
    if (resources === before) return;
    const wear =
      resources === 'running_low' ? 'running_low' : resources === 'run_out' ? 'run_out' : resources === '' ? 'recharge' : '';
    if (wear) announce('itemWear', { item: this, actor: this.actor ?? null, wear });
  }

  async updateCurrentCharges(difference = 0) {
    const newCurrentCharges = Math.clamp(
      this.system.charges.value + difference,
      0,
      this.system.charges.max
    );

    // A consumable spent down to 0 charges has run out (replenish items leave charges alone;
    // on other items charges may count something else)
    const features = this.system.features;
    const runOut =
      difference < 0 &&
      newCurrentCharges === 0 &&
      features?.has?.('consumable') &&
      !features.has('replenish');

    // Adding a charge back to a run-out item (not replenish, whose run out comes from the usage
    // roll): running low, or nothing if that charge fills it up
    let resources = lastChargeUpdate(this, newCurrentCharges)['system.resources'];
    if (runOut) resources = 'run_out';
    else if (
      difference > 0 &&
      newCurrentCharges > 0 &&
      this.system.resources !== '' &&
      !features?.has?.('replenish')
    ) {
      // Running low is only the last charge (of several): 1 left → running low; more, or full → normal
      resources = newCurrentCharges === 1 && this.system.charges.max > 1 ? 'running_low' : '';
    }

    const beforeResources = this.system.resources;
    await this.update({
      'system.charges.value': newCurrentCharges,
      ...(resources !== undefined ? { 'system.resources': resources } : {})
    });
    if (difference > 0) {
      announce('itemWear', { item: this, actor: this.actor ?? null, wear: 'recharge' });
    } else if (difference < 0 && beforeResources !== this.system.resources) {
      if (this.system.resources === 'run_out') announce('itemWear', { item: this, actor: this.actor ?? null, wear: 'run_out' });
      else if (this.system.resources === 'running_low') announce('itemWear', { item: this, actor: this.actor ?? null, wear: 'running_low' });
    }
  }

  /**
   * Prepare a data object which defines the data schema used by dice roll commands against this Item
   * @override
   */
  getRollData() {
    // Starts off by populating the roll data with a shallow copy of `this.system`
    const rollData = { ...this.system };

    // Quit early if there's no parent actor
    if (!this.actor) return rollData;

    // If present, add the actor's roll data
    rollData.actor = this.actor.getRollData();

    return rollData;
  }

  /**
   * Handle clickable rolls.
   * @param {Event} event   The originating click event
   * @private
   */
  async roll(event, damageMode = '') {
    const item = this;

    // Initialize chat data.
    const speaker = ChatMessage.getSpeaker({ actor: this.actor });
    const rollMode = game.settings.get('core', 'messageMode');
    const itemTypeLabel = game.i18n.localize(`TYPES.Item.${item.type}`);
    let label = `[${itemTypeLabel}] ${item.name}`;

    // Retrieve roll data.
    const rollData = this.getRollData();
    const { formula = '', damage, actor, versatile } = rollData;
    let finalRoll;

    if (formula) {
      finalRoll = formula;
    } else {
      finalRoll = damage?.base || '';
      if (versatile && damageMode === 'versatile' && damage.versatile) {
        finalRoll = damage.versatile;
        label += ` (${game.i18n.localize('SDM.FeatureVersatile')})`;
      }
    }

    // Invoke the roll and submit it to chat.
    const roll = new Roll(finalRoll, actor);
    await roll.evaluate();
    // If you need to store the value first, uncomment the next line.

    await applyChromatypeDice(roll).toMessage({
      speaker: speaker,
      rollMode: rollMode,
      flavor: label
    });
  }
}
