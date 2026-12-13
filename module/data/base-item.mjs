import { GearType } from '../helpers/constants.mjs';
import { VISUAL_THEMES } from '../helpers/visualThemes.mjs';
import { defineCountersField } from './counters-field.mjs';
import { $l10n } from '../helpers/globalUtils.mjs';
import { getSlotsTaken, isUnarmedDamageItem } from '../helpers/itemUtils.mjs';
import { defaultHandsFor, twoHandedGrip } from '../helpers/hands.mjs';
import HallmarkBaseDataModel from './hallmark-base-data.mjs';
import ItemSizeDataModel from './item-size.mjs';
import NPCBaseDataModel from './npc-base-data.mjs';
import { defineResistancesField } from './resistance-field.mjs';
import { TagField } from './tag-field.mjs';

export default class SdmItemBase extends foundry.abstract.TypeDataModel {
  /** @inheritDoc */
  static migrateData(source) {
    // Animation damage source: the automatic option used to be stored as a blank string. Only a
    // blank value is migrated: updates also pass through here, and an update of another animation
    // field (filled, table…) has no damage source, which must not reset the one chosen to automatic
    if (source?.animation && 'damageSource' in source.animation && !source.animation.damageSource) {
      source.animation.damageSource = 'auto';
    }
    // Triggers: "reaches its maximum" merged into "is full"
    if (Array.isArray(source?.triggers)) {
      for (const trigger of source.triggers) {
        if (!trigger) continue;
        if (trigger.condition === 'counterMax') trigger.condition = 'full';
        // Numbers became formulas (counter references)
        for (const key of ['value', 'counter_step', 'charges_amount']) {
          if (typeof trigger[key] === 'number') trigger[key] = String(trigger[key]);
        }
      }
    }
    return super.migrateData(source);
  }

  static defineSchema() {
    const fields = foundry.data.fields;
    const schema = {};
    // also known as equipped
    schema.readied = new fields.BooleanField({ initial: false });

    // Hands it takes while readied (2: two-handed, 1: a weapon, 0: worn gear). Empty: the one its
    // type and features give (helpers/hands.mjs); set by hand or an effect (a one-handed mod).
    schema.hands = new fields.NumberField({
      required: false,
      nullable: true,
      integer: true,
      initial: null,
      min: 0,
      max: 99
    });

    schema.categories = new fields.SetField(
      new fields.StringField({ required: true, blank: false, nullable: false })
    );

    // Its visual theme (fire, cold, healing…): empty = guessed from its name, description and
    // categories (helpers/visualThemes.mjs)
    schema.visualTheme = new fields.StringField({
      required: true,
      blank: true,
      initial: '',
      choices: ['', ...VISUAL_THEMES],
      label: $l10n('SDM.VisualTheme')
    });

    schema.status = new fields.StringField({
      required: false,
      nullable: true,
      blank: true,
      initial: '',
      choices: CONFIG.SDM.itemStatus
    });

    schema.resources = new fields.StringField({
      required: false,
      nullable: true,
      blank: true,
      initial: '',
      choices: CONFIG.SDM.itemResources
    });

    // Counters the item keeps (kills, skulls, hits…), keyed by a slug of their name; effects read
    // them as @item.counters.<key>.value. Separate from charges (ammunition, battery, uses).
    schema.counters = defineCountersField();

    // Uses kept in one of the counters instead of charges (uses left, or uses spent up to its max)
    schema.uses = new fields.SchemaField({
      counter: new fields.StringField({ required: true, blank: true, initial: '' }),
      mode: new fields.StringField({ required: true, blank: false, initial: 'left', choices: ['left', 'spent'] })
    });

    // The item can still make its damage roll while run out (it is still a plain weapon)
    schema.works_when_run_out = new fields.BooleanField({ required: true, initial: false });

    schema.charges = new fields.SchemaField({
      value: new fields.NumberField({
        required: true,
        nullable: false,
        initial: 0,
        min: 0
      }),
      max: new fields.NumberField({ requied: true, nullable: false, initial: 0, min: 0 })
    });

    schema.replenish = new fields.SchemaField({
      value: new fields.NumberField({
        required: true,
        nullable: false,
        integer: true,
        initial: 0,
        min: 0
      }),
      // Attacks with the item make the usage roll (off: replenish is spent only by Use, lighting…)
      on_attack: new fields.BooleanField({ required: true, initial: true })
    });

    schema.area = new fields.SchemaField({
      value: new fields.StringField({
        required: false,
        blank: true,
        nullable: true,
        initial: ''
      }),
      // Shape of the area placed on the map (helpers/areas.mjs) and whether it takes the vehicle sizes
      shape: new fields.StringField({ required: true, blank: false, initial: 'circle', choices: ['circle', 'cone', 'line', 'square', 'ring', 'emanation'] }),
      vehicle: new fields.BooleanField({ required: true, initial: false }),
      // Who the area hits: everyone inside, or only enemies / allies of the one placing it
      affects: new fields.StringField({ required: true, blank: false, initial: 'everyone', choices: ['everyone', 'enemies', 'allies'] }),
      // Only targets with one of these creature tags are in it (a blast against the undead); none: all
      tags: new fields.SetField(new TagField({ blank: false })),
      // Lingers on the map: whoever stands in it has the item's effects (rounds: 0 = until removed)
      linger: new fields.BooleanField({ required: true, initial: false }),
      rounds: new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
      // A size of its own, across, in the world unit (0: by small / medium / large)
      across: new fields.NumberField({ required: true, nullable: false, min: 0, initial: 0 }),
      // A line's width or a ring's wall, in the world unit (0: one square)
      width: new fields.NumberField({ required: true, nullable: false, min: 0, initial: 0 }),
      // A lingering area that moves with its user's token
      follows: new fields.BooleanField({ required: true, initial: false }),
      // Resolved by an attack against each defense, or by a save of each one inside
      resolve: new fields.StringField({ required: true, blank: false, initial: 'attack', choices: ['attack', 'save'] }),
      save_ability: new fields.StringField({ required: true, blank: true, initial: '' }),
      save_difficulty: new fields.StringField({ required: true, blank: true, initial: '' }),
      save_target: new fields.NumberField({ required: true, nullable: false, integer: true, min: 1, initial: 13 }),
      // A passed save: avoids it, halves the damage, or shortens the effect (1 round)
      save_pass: new fields.StringField({ required: true, blank: false, initial: 'avoid', choices: ['avoid', 'half', 'shorter'] }),
      // A lingering area each round: damage (none, the item's own, a formula), also when someone enters
      // it, and a condition (for some rounds; 0 = until removed); with the area's save when it has one
      round_damage: new fields.StringField({ required: true, blank: false, initial: 'none', choices: ['none', 'item', 'formula'] }),
      round_formula: new fields.StringField({ required: true, blank: true, initial: '' }),
      round_enter: new fields.BooleanField({ required: true, initial: false }),
      round_condition: new fields.StringField({ required: true, blank: true, initial: '' }),
      round_condition_rounds: new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 1 }),
      // A lingering area's light (none, its reach, a light preset): an ambient light in it, or the user's
      // token when it follows the user
      light: new fields.StringField({ required: true, blank: false, initial: 'none', choices: ['none', 'reach', 'torch', 'lantern', 'candle', 'glow'] }),
      // Its animation (a Sequencer database path): empty = the item's theme (helpers/visualThemes.mjs)
      animation: new fields.StringField({ required: true, blank: true, initial: '', label: $l10n('SDM.VisualAnimation') })
    });

    schema.range = new fields.SchemaField({
      value: new fields.StringField({
        required: false,
        blank: true,
        nullable: true,
        initial: ''
      })
    });

    // Attack bonus of attacks made with this item (the attack dialog's With): 0, raised by the item's
    // own effects and mods (not transferred to the bearer), e.g. Blood Drinker, a Precision mod
    schema.attack_bonus = new fields.NumberField({ required: true, nullable: false, initial: 0 });

    // Saves the item's features allow (entangling, petrifying, heat): standard (''), easy or hard
    schema.feature_save = new fields.StringField({ required: true, blank: true, initial: '', choices: ['', 'veryEasy', 'easy', 'hard', 'veryHard', 'target'] });
    // "Target…": the exact save target
    schema.feature_save_target = new fields.NumberField({ required: true, nullable: false, integer: true, initial: 13, min: 1 });
    // Vorpal: the natural attack roll that decapitates (default 20)
    schema.vorpal_natural = new fields.NumberField({ required: true, nullable: false, integer: true, initial: 20, min: 1, max: 20 });

    schema.flare = new fields.SchemaField({
      value: new fields.NumberField({
        required: true,
        nullable: false,
        integer: true,
        initial: 0,
        min: 0
      })
    });

    schema.pocket = new fields.SchemaField({
      value: new fields.NumberField({
        required: true,
        nullable: false,
        integer: true,
        initial: 0,
        min: 0
      })
    });

    schema.draining = new fields.SchemaField({
      value: new fields.StringField({ required: true, blank: true, initial: '0' })
    });

    // Vital: life the weapon takes from its user each time it is used (1 by default)
    schema.vital = new fields.SchemaField({
      value: new fields.StringField({ required: true, blank: true, initial: '1' })
    });

    schema.resistant = new fields.SchemaField({
      value: new fields.StringField({
        required: true,
        nullable: false,
        initial: ''
      })
    });

    // What it resists, by damage type or group (half, minimum, double, immune): the older
    // "resistant" feature above is still read as half (helpers/damage.mjs)
    schema.resistances = defineResistancesField();

    schema.cost = new fields.NumberField({
      required: false,
      nullable: true,
      integer: true,
      initial: 0
    });

    schema.cost_frequency = new fields.StringField({
      required: false,
      nullable: true,
      blank: true,
      initial: '',
      choices: CONFIG.SDM.frequency
    });

    schema.description = new fields.HTMLField();

    // Notes only shown to GMs on the item sheet
    schema.gm_notes = new fields.HTMLField();

    schema.quantity = new fields.NumberField({
      required: true,
      integer: true,
      initial: 1,
      min: 0
    });

    schema.slots_override = new fields.NumberField({
      required: false,
      initial: undefined
    });

    schema.size = new fields.EmbeddedDataField(ItemSizeDataModel);

    schema.features = new fields.SetField(
      new fields.StringField({ required: true, blank: false, nullable: false }),
      {
        min: 0
      }
    );

    schema.attributes = new fields.EmbeddedDataField(NPCBaseDataModel);

    // Animated items (feature "animated"): the NPC that represents the item when it comes to life
    schema.animation = new fields.SchemaField({
      table: new fields.StringField({ required: true, blank: true, initial: '' }),
      mode: new fields.StringField({
        required: true,
        initial: 'energy',
        choices: { energy: 'SDM.Animation.ModeEnergy', walks: 'SDM.Animation.ModeWalks' }
      }),
      actor: new fields.StringField({ required: true, blank: true, initial: '' }),
      active: new fields.BooleanField({ required: true, initial: false }),
      // Turn back into the item when the combat it fights in ends
      endWithCombat: new fields.BooleanField({ required: true, initial: false }),
      // The creature's token is linked to its actor (unlinked: each token is a creature of its own)
      linked: new fields.BooleanField({ required: true, initial: true }),
      // Charges spent each time the item is animated (0: animating is free)
      chargeCost: new fields.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
      // Items with replenish: each animation is a use (usage roll; running low: last use)
      usageRoll: new fields.BooleanField({ required: true, initial: false }),
      // The creature's own size (weight) and speed
      size: new fields.SchemaField({
        value: new fields.NumberField({ required: true, initial: 1, min: 0 }),
        unit: new fields.StringField({ required: true, initial: 'sacks' })
      }),
      speed: new fields.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
      // Weapons: where the creature's damage comes from ('' = automatic)
      damageSource: new fields.StringField({
        required: true,
        blank: false,
        initial: 'auto',
        choices: {
          auto: 'SDM.Animation.DamageAuto',
          weapon: 'SDM.Animation.DamageWeapon',
          creature: 'SDM.Animation.DamageCreature'
        }
      }),
      // false until the attributes are filled from the table or edited by the Referee
      filled: new fields.BooleanField({ required: true, initial: false })
    });

    // Once-per-session abilities the system runs (with a counter of the item: used up at its max):
    // Second Chance (fall to 1 life instead of 0), Fake Out (spend a hero die: the blow that took
    // you to 0 didn't connect), Recast (cast the power again for free, from its chat card)
    schema.once_ability = new fields.StringField({
      required: true,
      blank: true,
      initial: '',
      choices: ['', 'secondChance', 'fakeOut', 'recast']
    });

    schema.is_hallmark = new fields.BooleanField({
      required: true,
      initial: false
    });

    schema.hallmark = new fields.EmbeddedDataField(HallmarkBaseDataModel);

    return schema;
  }

  /** @inheritDoc */
  prepareBaseData() {
    // Unarmed Damage never takes a hand; otherwise no number given by hand (an effect's change comes
    // later): the one its type and features give
    if (isUnarmedDamageItem(this.parent) || this.features?.has?.('natural') || this.hands === null) {
      this.hands = defaultHandsFor(this.parent?.type, this, this.parent);
    }
  }

  /** Hands it takes while readied, its own number or the one its type and features give. */
  get hands_taken() {
    if (isUnarmedDamageItem(this.parent) || this.features?.has?.('natural')) return 0;
    // Held with both hands (a versatile weapon)
    if (twoHandedGrip(this.parent)) return 2;
    return Number.isFinite(this.hands)
      ? Math.max(0, Math.trunc(this.hands))
      : defaultHandsFor(this.parent?.type, this, this.parent);
  }

  get container_taken() {
    const parent = this.parent?.parent;
    if (!parent) return 0;

    if (this.type !== GearType.CONTAINER) return 0;

    return parent.items
      .filter(i => i.type === 'gear' && i.system?.container === this.parent.uuid)
      .reduce((sum, i) => sum + getSlotsTaken(i.system, true), 0);
  }

  get slots_taken() {
    return getSlotsTaken(this);
  }

  /**
   * Compendium browser filters shared by mounts and vehicles.
   * @param {Map} filters
   * @param {object} [options]
   * @param {boolean} [options.automatic=false] add the vehicle-only "automatic" filter
   */
  static addTransportFilters(filters, { automatic = false } = {}) {
    filters.set('transportType', {
      label: 'SDM.FILTERS.TransportType',
      type: 'set',
      config: {
        keyPath: 'type',
        sort: false,
        choices: () => ({
          mount: $l10n('TYPES.Item.mount'),
          vehicle: $l10n('TYPES.Item.vehicle')
        })
      }
    });

    filters.set('transportLevel', {
      label: 'SDM.FILTERS.TransportLevel',
      type: 'range',
      config: { keyPath: 'system.level', min: 0 }
    });

    filters.set('transportCapacity', {
      label: 'SDM.FILTERS.TransportCapacity',
      type: 'range',
      config: { keyPath: 'system.capacity', min: 0 }
    });

    filters.set('transportSpeed', {
      label: 'SDM.FILTERS.TransportSpeed',
      type: 'range',
      config: { keyPath: 'system.speed' }
    });

    if (automatic) {
      filters.set('transportAutomatic', {
        label: 'SDM.FILTERS.TransportAutomatic',
        type: 'boolean',
        config: { keyPath: 'system.automatic' }
      });
    }
  }

  static addCommonFilters(filters) {
    filters.set('cost', {
      label: 'SDM.FILTERS.Cost',
      type: 'range',
      config: {
        keyPath: 'system.cost',
        min: 0
      }
    });

    filters.set('sizeValue', {
      label: 'SDM.FILTERS.SizeValue',
      type: 'range',
      config: {
        keyPath: 'system.size.value',
        min: 0
      }
    });

    filters.set('sizeUnit', {
      label: 'SDM.FILTERS.SizeUnit',
      type: 'set',
      config: {
        keyPath: 'system.size.unit',
        sort: false,
        choices: () =>
          Object.fromEntries(Object.entries(CONFIG.SDM.sizeUnits).map(([k, v]) => [k, $l10n(v)]))
      }
    });

    filters.set('startingKit', {
      label: 'SDM.FILTERS.StartingKit',
      type: 'boolean',
      config: { keyPath: 'system.starting_kit' }
    });

    filters.set('supplyType', {
      label: 'SDM.FILTERS.SupplyType',
      type: 'set',
      config: {
        keyPath: 'system.supply_type',
        sort: false,
        choices: () =>
          Object.fromEntries(Object.entries(CONFIG.SDM.SupplyType).map(([k, v]) => [k, $l10n(v)]))
      }
    });

    filters.set('paths', {
      label: 'SDM.FILTERS.Paths',
      type: 'set',
      config: {
        keyPath: 'system.categories',
        multiple: true,
        sort: true,
        choices: () =>
          Object.fromEntries(CONFIG.SDM.paths.map(c => [c, $l10n(`SDM.Category.${c}`)]))
      }
    });

    filters.set('features', {
      label: 'SDM.FILTERS.Features',
      type: 'set',
      config: {
        keyPath: 'system.features',
        multiple: false,
        sort: true,
        choices: () => {
          return Object.fromEntries(
            [...CONFIG.SDM.features].map(f => [f, $l10n(`SDM.ItemFeature.${f}`)])
          );
        }
      }
    });

    filters.set('categories', {
      label: 'SDM.FILTERS.Categories',
      type: 'set',
      config: {
        keyPath: 'system.categories',
        multiple: true,
        sort: true,
        choices: () =>
          Object.fromEntries(CONFIG.SDM.categories.map(c => [c, $l10n(`SDM.Category.${c}`)]))
      }
    });
  }
}
