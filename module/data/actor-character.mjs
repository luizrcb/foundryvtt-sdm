import { MAX_CARRY_WEIGHT_CASH, UNENCUMBERED_THRESHOLD_CASH } from '../helpers/actorUtils.mjs';
import { DieScale, RollMode } from '../helpers/constants.mjs';
import { getDefaultAbility } from '../helpers/globalUtils.mjs';

import SdmActorBase from './base-actor.mjs';

export default class SdmCharacter extends SdmActorBase {
  static LOCALIZATION_PREFIXES = [...super.LOCALIZATION_PREFIXES, 'SDM.Actor.Character'];

  static defineSchema() {
    const fields = foundry.data.fields;
    const requiredInteger = { required: true, nullable: false, integer: true };
    const schema = super.defineSchema();

    schema.initiative = new fields.StringField({
      required: false,
      blank: true,
      initial: '',
      validate: v => !v || foundry.dice.Roll.validate(v),
      validationError: game.i18n.localize('SDM.ErrorValidationRollFormula')
    });

    schema.initiative_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.defeat = new fields.SchemaField({
      roll_bonus: new fields.NumberField({
        ...requiredInteger,
        initial: 0
      }),
      roll_mode: new fields.StringField({
        nullable: false,
        required: true,
        blank: false,
        initial: RollMode.NORMAL,
        choices: CONFIG.SDM.rollMode
      })
    });

    schema.corruption = new fields.SchemaField({
      roll_bonus: new fields.NumberField({
        ...requiredInteger,
        initial: 0
      }),
      roll_mode: new fields.StringField({
        nullable: false,
        required: true,
        blank: false,
        initial: RollMode.NORMAL,
        choices: CONFIG.SDM.rollMode
      })
    });

    schema.base_damage_multiplier = new fields.NumberField({
      ...requiredInteger,
      initial: 2
    });

    schema.damage_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.armor_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.readied_armor_take_no_slots = new fields.BooleanField({
      initial: false
    });

    // Extra sacks this character fits on a caravan's boats (Boatmaster: its level)
    schema.boat_capacity_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    // Steps the Unarmed Damage item's dice go up (Ur-War Program: one step, 1d3 → 1d4)
    schema.unarmed_damage_steps = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    // Defense per stone of readied armor (Armorborn, Redlander: +1 each, they stack)
    schema.armor_stone_defense = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.defense = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.defense_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.mental_defense = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.mental_defense_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.social_defense = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.social_defense_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.ward_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.prestige = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.trait_slots_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.item_slots_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    // allows having extra SOAP sized readied items
    schema.small_item_slots_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.weapon_item_slots_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.packed_item_slots_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.readied_item_slots_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.burden_slots_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.power_slots_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.pet_slots_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.augment_slots_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.affliction_slots_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.reaction_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.group_chase_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

     schema.relife_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    // Rest gives back no life (a ba-zombie: only necromancy, embalming oils, stitches and repairs do);
    // set by an effect (system.rest_no_life, override true)
    schema.rest_no_life = new fields.BooleanField({ required: true, initial: false });

    // bonus to all saving throw rolls
    schema.all_save_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.save_target = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    // in CASH
    schema.carry_weight = new fields.SchemaField({
      unencumbered: new fields.NumberField({
        ...requiredInteger,
        initial: UNENCUMBERED_THRESHOLD_CASH
      }),
      max: new fields.NumberField({ ...requiredInteger, initial: MAX_CARRY_WEIGHT_CASH })
    });

    schema.item_slots_taken = new fields.NumberField({
      ...requiredInteger,
      initial: 0,
      min: 0
    });

    schema.packed_item_slots_taken = new fields.NumberField({
      ...requiredInteger,
      initial: 0,
      min: 0
    });

    schema.trait_slots_taken = new fields.NumberField({
      ...requiredInteger,
      initial: 0,
      min: 0
    });

    schema.burden_penalty = new fields.NumberField({
      ...requiredInteger,
      initial: 0,
      min: 0
    });

    // Negative ignores burdens (You Go: −1 for a day); the penalty itself never goes below 0
    schema.burden_penalty_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    // character experience
    schema.experience = new fields.StringField({ required: true, initial: '0' });
    schema.player_experience = new fields.StringField({ required: true, initial: '0' });
    // Level-up upgrades waiting to be chosen (one per level gained)
    schema.pending_upgrades = new fields.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 });
    // Highest level that already granted its upgrade (null: not tracked yet, use the current level)
    schema.upgrades_level = new fields.NumberField({ required: false, nullable: true, integer: true, initial: null });

    schema.life = new fields.SchemaField({
      value: new fields.NumberField({
        ...requiredInteger,
        initial: 4,
        min: 0
      }),
      base: new fields.NumberField({ ...requiredInteger, initial: 4, min: 0 }),
      max: new fields.NumberField({ ...requiredInteger, initial: 4, min: 0 }),
      min: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0, max: 0 }),
      bonus: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      imbued: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 })
    });

    schema.borrowed_life = new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      value: new fields.NumberField({
        ...requiredInteger,
        initial: 0,
        min: 0
      }),
      max: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      max_limit: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      bonus: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      imbued: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 })
    });

    schema.temporary_life = new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      value: new fields.NumberField({
        ...requiredInteger,
        initial: 0,
        min: 0
      }),
      max: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      bonus: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      imbued: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 })
    });

    schema.level = new fields.NumberField({ ...requiredInteger, min: 0, initial: 0, max: 9 });
    schema.friends = new fields.StringField({ required: false, blank: true, initial: '' });
    schema.foes = new fields.StringField({ required: false, blank: true, initial: '' });
    schema.likes = new fields.StringField({ required: false, blank: true, initial: '' });
    schema.species = new fields.StringField({ required: false, blank: true, initial: '' });
    schema.looks = new fields.StringField({ required: false, blank: true, initial: '' });

    schema.debt = new fields.StringField({ require: true, initial: '0' });

    schema.wealth = new fields.StringField({ require: true, initial: '0' });

    schema.inventory_value = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.total_cash = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.revenue = new fields.StringField({ require: true, initial: '0' });
    schema.expense = new fields.StringField({ require: true, initial: '0' });

    schema.hero_dice = new fields.SchemaField({
      value: new fields.NumberField({
        ...requiredInteger,
        initial: 1,
        min: 0
      }),
      max: new fields.NumberField({
        ...requiredInteger,
        initial: 1,
        min: 1
      }),
      min: new fields.NumberField({
        ...requiredInteger,
        initial: 0,
        min: 0,
        max: 0
      }),
      dice_type: new fields.StringField({
        required: false,
        blank: true,
        choices: DieScale.reduce((acc, die) => {
          acc[die] = die;
          return acc;
        }, {})
      }),
      bonus: new fields.NumberField({
        ...requiredInteger,
        initial: 0
      })
    });

    schema.tourist_dice = new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      value: new fields.NumberField({
        ...requiredInteger,
        initial: 0,
        min: 0
      }),
      max: new fields.NumberField({
        ...requiredInteger,
        initial: 0,
        min: 0
      }),
      min: new fields.NumberField({
        ...requiredInteger,
        initial: 0,
        min: 0,
        max: 0
      }),
      dice_type: new fields.StringField({
        required: true,
        blank: false,
        initial: 'd6',
        choices: DieScale.reduce((acc, die) => {
          acc[die] = die;
          return acc;
        }, {})
      }),
      bonus: new fields.NumberField({
        ...requiredInteger,
        initial: 0
      })
    });

    schema.blood_dice = new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      value: new fields.NumberField({
        ...requiredInteger,
        initial: 1,
        min: 0
      }),
      max: new fields.NumberField({
        ...requiredInteger,
        initial: 1,
        min: 1
      }),
      min: new fields.NumberField({
        ...requiredInteger,
        initial: 0,
        min: 0,
        max: 0
      }),
      dice_type: new fields.StringField({
        required: true,
        blank: false,
        initial: 'd6',
        choices: DieScale.reduce((acc, die) => {
          acc[die] = die;
          return acc;
        }, {})
      }),
      bonus: new fields.NumberField({
        ...requiredInteger,
        initial: 0
      })
    });

    schema.attack_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0
    });

    schema.melee = new fields.SchemaField({
      bonus: new fields.NumberField({
        ...requiredInteger,
        initial: 0
      }),
      favorite_skill: new fields.DocumentUUIDField({ required: false, blank: true, initial: '' }),
      // Weapon, power or power album the attack is usually made with (preselected in the attack dialog)
      favorite_item: new fields.StringField({ required: false, blank: true, initial: '' }),
      default_ability: getDefaultAbility('str'),
      roll_mode: new fields.StringField({
        nullable: false,
        required: true,
        blank: false,
        initial: RollMode.NORMAL,
        choices: CONFIG.SDM.rollMode
      })
    });

    schema.ranged = new fields.SchemaField({
      bonus: new fields.NumberField({
        ...requiredInteger,
        initial: 0
      }),
      favorite_skill: new fields.DocumentUUIDField({ required: false, blank: true, initial: '' }),
      // Weapon, power or power album the attack is usually made with (preselected in the attack dialog)
      favorite_item: new fields.StringField({ required: false, blank: true, initial: '' }),
      default_ability: getDefaultAbility('agi'),
      roll_mode: new fields.StringField({
        nullable: false,
        required: true,
        blank: false,
        initial: RollMode.NORMAL,
        choices: CONFIG.SDM.rollMode
      })
    });

    schema.power_cost = new fields.NumberField({
      required: true,
      nullable: false,
      initial: 2
    });

    schema.power_cost_bonus = new fields.NumberField({
      ...requiredInteger,
      initial: 0,
      min: 0
    });

    schema.oldtech = new fields.SchemaField({
      bonus: new fields.NumberField({
        ...requiredInteger,
        initial: 0
      }),
      favorite_skill: new fields.DocumentUUIDField({ required: false, blank: true, initial: '' }),
      // Weapon, power or power album the attack is usually made with (preselected in the attack dialog)
      favorite_item: new fields.StringField({ required: false, blank: true, initial: '' }),
      default_ability: getDefaultAbility('tho'),
      roll_mode: new fields.StringField({
        nullable: false,
        required: true,
        blank: false,
        initial: RollMode.NORMAL,
        choices: CONFIG.SDM.rollMode
      })
    });

    schema.fantascience = new fields.SchemaField({
      bonus: new fields.NumberField({
        ...requiredInteger,
        initial: 0
      }),
      favorite_skill: new fields.DocumentUUIDField({ required: false, blank: true, initial: '' }),
      // Weapon, power or power album the attack is usually made with (preselected in the attack dialog)
      favorite_item: new fields.StringField({ required: false, blank: true, initial: '' }),
      default_ability: getDefaultAbility('cha'),
      roll_mode: new fields.StringField({
        nullable: false,
        required: true,
        blank: false,
        initial: RollMode.NORMAL,
        choices: CONFIG.SDM.rollMode
      })
    });

    // Iterate over abilities names and create a new SchemaField for each.
    schema.abilities = new fields.SchemaField(
      Object.keys(CONFIG.SDM.abilities).reduce((obj, ability) => {
        obj[ability] = new fields.SchemaField({
          base: new fields.NumberField({
            ...requiredInteger,
            initial: 0,
            min: 0
          }),
          full: new fields.NumberField({
            ...requiredInteger,
            initial: 0,
            min: 0
          }),
          current: new fields.NumberField({
            ...requiredInteger,
            initial: 0,
            min: 0
          }),
          bonus: new fields.NumberField({
            ...requiredInteger,
            initial: 0
          }),
          roll_bonus: new fields.NumberField({
            ...requiredInteger,
            initial: 0
          }),
          save_bonus: new fields.NumberField({
            ...requiredInteger,
            initial: 0
          }),
          roll_mode: new fields.StringField({
            nullable: false,
            required: true,
            blank: false,
            initial: RollMode.NORMAL,
            choices: CONFIG.SDM.rollMode
          }),
          // Shown faded on the sheet: the character doesn't really have it (a weapon's body, a
          // bearer's mind). Set by an effect (system.abilities.<key>.faded, override true)
          faded: new fields.BooleanField({ required: true, initial: false })
        });
        return obj;
      }, {})
    );

    schema.speed = new fields.NumberField({
      required: true,
      nullable: false,
      integer: true,
      initial: 0,
      choices: CONFIG.SDM.reverseSpeedValues
    });

    return schema;
  }

  prepareDerivedData() {
    for (const key in this.abilities) {
      // Handle abilities label localization.
      this.abilities[key].label = game.i18n.localize(CONFIG.SDM.abilities[key]) ?? key;
    }


    this.save_target = this.save_target || game.settings.get('sdm', 'defaultSaveValue') || 13;
  }


  get item_slots() {
    const baseItemSlots = game.settings.get('sdm', 'baseItemSlots') || 7;
    // Never below 0 (a weapon carries no items: its effect takes them all away)
    // A borrowed strength (a weapon's, its bearer's) carries nothing for it
    const str = this.abilities['str'].borrowed ? 0 : this.abilities['str'].current;
    return Math.max(0, baseItemSlots + str + this.item_slots_bonus);
  }

  get trait_slots() {
    const baseTraitSlots = game.settings.get('sdm', 'baseTraitSlots') || 7;
    const tho = this.abilities['tho'].borrowed ? 0 : this.abilities['tho'].current;
    return baseTraitSlots + tho + this.trait_slots_bonus;
  }

  get burden_slots() {
    const baseBurdenSlots = game.settings.get('sdm', 'baseBurdenSlots') || 20;
    return baseBurdenSlots + this.burden_slots_bonus;
  }

  getRollData() {
    const data = {};

    if (this.abilities) {
      for (let [k, v] of Object.entries(this.abilities)) {
        data[k] = foundry.utils.deepClone(v);
      }
    }

    data.life = this.life;
    data.level = this.level;
    data.hero_dice = this.hero_dice;
    data.initiative_bonus = this.initiative_bonus;
    data.burden_penalty = this.burden_penalty || 0;
    data.burden_penalty_bonus = this.burden_penalty_bonus;
    data.item_slots = this.item_slots;
    data.item_slots_taken = this.item_slots_taken;
    data.packed_item_slots_bonus = this.packed_item_slots_bonus;
    data.readied_item_slots_bonus = this.readied_item_slots_bonus;
    data.trait_slots = this.trait_slots;
    data.trait_slots_taken = this.trait_slots_taken;
    data.burden_slots = this.burden_slots;
    data.system = this;
    return data;
  }
}
