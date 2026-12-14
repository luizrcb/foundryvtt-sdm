import { $l10n } from '../helpers/globalUtils.mjs';
import { damageTypeChoices } from '../helpers/damage.mjs';
import { defineTriggersField } from '../data/triggers-field.mjs';
import { defineResistancesField } from '../data/resistance-field.mjs';
import { TagField } from '../data/tag-field.mjs';

/** Aura reach: a zone band of the scene, or a distance of its own. */
export const AURA_BANDS = {
  close: 'SDM.RangeClose',
  short: 'SDM.RangeShort',
  medium: 'SDM.RangeMedium',
  custom: 'SDM.Aura.CustomDistance'
};
/** An aura's light: none, the aura's own reach, a light preset, or custom. */
export const AURA_LIGHTS = {
  none: 'SDM.Light.Preset.none',
  reach: 'SDM.Aura.LightReach',
  torch: 'SDM.Light.Preset.torch',
  lantern: 'SDM.Light.Preset.lantern',
  candle: 'SDM.Light.Preset.candle',
  glow: 'SDM.Light.Preset.glow',
  custom: 'SDM.Light.Preset.custom'
};
export const ROUND_DAMAGE_TARGETS = {
  inside: 'SDM.RoundDamage.Inside',
  lastFoe: 'SDM.RoundDamage.LastFoe'
};
/** What an aura spends of its item (charges, uses, a usage roll or quantity): never, each round, or when it fires. */
export const AURA_SPENDS = {
  '': 'SDM.Aura.SpendNone',
  round: 'SDM.Aura.SpendRound',
  fires: 'SDM.Aura.SpendFires'
};
export const AURA_DISPOSITIONS = {
  allies: 'SDM.Aura.Allies',
  enemies: 'SDM.Aura.Enemies',
  any: 'SDM.Aura.Any'
};

/** An effect that is on only while its actor's life is so (blank: always). */
export const ACTIVE_WHILE = {
  '': 'SDM.ActiveWhile.always',
  hurt: 'SDM.ActiveWhile.hurt',
  belowHalf: 'SDM.ActiveWhile.belowHalf',
  zero: 'SDM.ActiveWhile.zero'
};

export class SDMActiveEffectData extends foundry.data.ActiveEffectTypeDataModel {
  static defineSchema() {
    const fields = foundry.data.fields;
    return {
      ...super.defineSchema(),
      isItemMod: new fields.BooleanField({ required: true, initial: false, label: $l10n('SDM.IsItemMod') }),
      // A mod's roll triggers: they join its item's while it is installed (and enabled)
      triggers: defineTriggersField(),
      modType: new fields.StringField({ blank: true, required: false, initial: '', choices: CONFIG.SDM.itemModType, label: $l10n('SDM.ItemModType') }),
      // A mod gained as a hallmark level upgrade: it does not use one of the item's mod slots
      isHallmarkUpgrade: new fields.BooleanField({
        required: true,
        initial: false,
        label: $l10n('SDM.IsHallmarkUpgrade'),
        hint: $l10n('SDM.IsHallmarkUpgradeHint')
      }),
      // Cost of the mod (customization cost = mod cost × number of upgrades, or the item cost if higher)
      modCost: new fields.NumberField({
        required: true,
        nullable: false,
        integer: true,
        min: 0,
        initial: 0,
        label: $l10n('SDM.ItemModCost'),
        hint: $l10n('SDM.ItemModCostHint')
      }),
      // Ride mods priced per capacity ("€500/cap"): the cost is modCost × the ride's capacity
      modCostPerCapacity: new fields.BooleanField({
        required: true,
        initial: false,
        label: $l10n('SDM.ItemModCostPerCapacity'),
        hint: $l10n('SDM.ItemModCostPerCapacityHint')
      }),
      // Aura: the effect radiates from its actor's tokens to other tokens in range (see helpers/auras.mjs)
      aura: new fields.SchemaField({
        enabled: new fields.BooleanField({ required: true, initial: false, label: $l10n('SDM.Aura.Enabled'), hint: $l10n('SDM.Aura.EnabledHint') }),
        // A zone band of the scene (close / short / medium) or a distance of its own
        band: new fields.StringField({ required: true, initial: 'close', choices: AURA_BANDS, label: $l10n('SDM.Aura.Band') }),
        // A reach of its own in grid spaces (squares or hexes beyond the token's edge); distance (world unit)
        // is the older way, still read when spaces is 0
        spaces: new fields.NumberField({ required: true, nullable: false, min: 0, initial: 0, label: $l10n('SDM.Aura.Spaces'), hint: $l10n('SDM.Aura.SpacesHint') }),
        distance: new fields.NumberField({ required: true, nullable: false, min: 0, initial: 0, label: $l10n('SDM.Aura.Distance') }),
        disposition: new fields.StringField({ required: true, initial: 'allies', choices: AURA_DISPOSITIONS, label: $l10n('SDM.Aura.Disposition') }),
        // …and only the tokens with one of these creature tags (a holy aura that burns the undead)
        tags: new fields.SetField(new TagField({ blank: false }), { label: $l10n('SDM.Tag.Targets'), hint: $l10n('SDM.Aura.TagsHint') }),
        applyToSelf: new fields.BooleanField({ required: true, initial: false, label: $l10n('SDM.Aura.ApplyToSelf'), hint: $l10n('SDM.Aura.ApplyToSelfHint') }),
        canStack: new fields.BooleanField({ required: true, initial: false, label: $l10n('SDM.Aura.CanStack'), hint: $l10n('SDM.Aura.CanStackHint') }),
        bestFormula: new fields.StringField({ required: true, blank: true, initial: '', label: $l10n('SDM.Aura.BestFormula'), hint: $l10n('SDM.Aura.BestFormulaHint') }),
        evaluateOnSource: new fields.BooleanField({ required: true, initial: true, label: $l10n('SDM.Aura.EvaluateOnSource'), hint: $l10n('SDM.Aura.EvaluateOnSourceHint') }),
        walls: new fields.BooleanField({ required: true, initial: true, label: $l10n('SDM.Aura.Walls'), hint: $l10n('SDM.Aura.WallsHint') }),
        combatOnly: new fields.BooleanField({ required: true, initial: false, label: $l10n('SDM.Aura.CombatOnly') }),
        spend: new fields.StringField({ required: true, blank: true, initial: '', choices: AURA_SPENDS, label: $l10n('SDM.Aura.Spend'), hint: $l10n('SDM.Aura.SpendHint') }),
        showRadius: new fields.BooleanField({ required: true, initial: false, label: $l10n('SDM.Aura.ShowRadius'), hint: $l10n('SDM.Aura.ShowRadiusHint') }),
        // The ring's animation (a Sequencer path): empty = the effect's theme
        animation: new fields.StringField({ required: true, blank: true, initial: '', label: $l10n('SDM.VisualAnimation') }),
        color: new fields.ColorField({ required: false, nullable: true, initial: null, label: $l10n('SDM.Aura.Color') }),
        // Light from the source token (not the copies): the aura's reach, a light preset, or one of its own
        // (bright / dim in grid spaces from the token's middle); its color is the aura's
        lightPreset: new fields.StringField({ required: true, initial: 'none', choices: AURA_LIGHTS, label: $l10n('SDM.Aura.Light'), hint: $l10n('SDM.Aura.LightHint') }),
        lightBright: new fields.NumberField({ required: true, nullable: false, min: 0, initial: 2, label: $l10n('SDM.Aura.LightBright') }),
        lightDim: new fields.NumberField({ required: true, nullable: false, min: 0, initial: 4, label: $l10n('SDM.Aura.LightDim') }),
        lightAnimation: new fields.StringField({
          required: true,
          blank: true,
          initial: '',
          label: $l10n('SDM.Aura.LightAnimation'),
          choices: () => ({ '': '', ...Object.fromEntries(Object.entries(CONFIG.Canvas.lightAnimations ?? {}).map(([key, value]) => [key, value.label ?? key])) })
        })
      }),
      // Vision (helpers/vision.mjs): while on, its actor's tokens see this way (a vision mode, a sight
      // range in spaces, extra senses); when no effect gives any, their own vision comes back
      vision: new fields.SchemaField({
        enabled: new fields.BooleanField({ required: true, initial: false }),
        mode: new fields.StringField({ required: true, blank: true, initial: '' }),
        range: new fields.NumberField({ required: true, nullable: true, min: 0, initial: null }),
        senses: new fields.SchemaField({
          feelTremor: new fields.BooleanField({ initial: false }),
          // The core's sight that sees invisible bodies (and a tile's invisible ink); the Sees invisible
          // condition gives it (helpers/conditions), so the two places grant the same sense
          seeInvisibility: new fields.BooleanField({ initial: false }),
          senseInvisibility: new fields.BooleanField({ initial: false }),
          seeAll: new fields.BooleanField({ initial: false }),
          senseAll: new fields.BooleanField({ initial: false }),
          // The system's own (canvas/detectionModes): sound, heat in the dark, current in the dark,
          // without sight, and blood
          echolocation: new fields.BooleanField({ initial: false }),
          thermalVision: new fields.BooleanField({ initial: false }),
          emVision: new fields.BooleanField({ initial: false }),
          blindsight: new fields.BooleanField({ initial: false }),
          bloodSense: new fields.BooleanField({ initial: false }),
          // The other plane of the Noosphere (helpers/noosphere.mjs)
          seesNoosphere: new fields.BooleanField({ initial: false }),
          seesMaterial: new fields.BooleanField({ initial: false })
        })
      }),
      // A form (shapeshifting, helpers/forms.mjs): while on, its actor takes its look, its granted items
      // and its temporary life, and sets its own gear aside as the form says
      form: new fields.SchemaField({
        enabled: new fields.BooleanField({ required: true, initial: false }),
        // Creature tags while the form is on (animal, undead…): added to the actor's (helpers/tags.mjs)
        tags: new fields.SetField(new TagField({ required: true, blank: false })),
        // The look: shown name, token image, scale and size in squares (blank / 0: unchanged), the portrait too
        name: new fields.StringField({ required: true, blank: true, initial: '' }),
        img: new fields.StringField({ required: true, blank: true, initial: '' }),
        scale: new fields.NumberField({ required: true, nullable: true, min: 0, initial: null }),
        size: new fields.NumberField({ required: true, nullable: true, min: 0, initial: null }),
        portrait: new fields.BooleanField({ required: true, initial: false }),
        // Becomes a creature: an NPC's look, and its attacks and traits when Grants is empty
        creature: new fields.StringField({ required: true, blank: true, initial: '' }),
        // Without an NPC: the form's own defense, speed, attack bonus (NPCs) and ability scores as numbers
        // or formulas (@rank, @level…) (blank: unchanged). With the NPC it becomes: blank takes its own.
        // Values: set them, or add them as a difference to the actor's.
        values: new fields.StringField({ required: true, blank: false, initial: 'set', choices: ['set', 'add'] }),
        defense: new fields.StringField({ required: true, blank: true, initial: '' }),
        speed: new fields.NumberField({ required: true, nullable: true, integer: true, initial: null }),
        // The NPC's attack bonus in the form (NPCs)
        bonus: new fields.StringField({ required: true, blank: true, initial: '' }),
        abilities: new fields.SchemaField(
          Object.fromEntries(
            Object.keys(CONFIG.SDM.abilities).map(key => [key, new fields.StringField({ required: true, blank: true, initial: '' })])
          )
        ),
        // What it takes from that NPC: its life (as temporary life, when none is set), defense, attack
        // bonus (NPCs in the form), its own damage (a natural attack) and speed
        take: new fields.SchemaField({
          life: new fields.BooleanField({ initial: true }),
          defense: new fields.BooleanField({ initial: true }),
          bonus: new fields.BooleanField({ initial: true }),
          damage: new fields.BooleanField({ initial: true }),
          speed: new fields.BooleanField({ initial: true }),
          // The NPC token's vision (helpers/vision.mjs)
          vision: new fields.BooleanField({ initial: true })
        }),
        // Items added while it lasts (uuids), their uses fresh each time or remembered
        grants: new fields.ArrayField(new fields.StringField({ required: true, blank: false })),
        // Added to granted weapons' damage (claws, bites): a formula, @rank being the trait's rank
        grantDamage: new fields.StringField({ required: true, blank: true, initial: '' }),
        // The creature's attacks and traits left out (their ids), when they are what it grants
        skip: new fields.ArrayField(new fields.StringField({ required: true, blank: false })),
        uses: new fields.StringField({ required: true, blank: false, initial: 'fresh', choices: ['fresh', 'remembered'] }),
        // What of its own the user keeps: everything, the mind only (gear set aside, but pets,
        // afflictions, powers and shapebound gear), nothing
        keeps: new fields.StringField({ required: true, blank: false, initial: 'mind', choices: ['everything', 'mind', 'nothing'] }),
        powers: new fields.StringField({ required: true, blank: false, initial: 'usable', choices: ['usable', 'off'] }),
        // Temporary life (a formula on the user); ends when it runs out
        tempLife: new fields.StringField({ required: true, blank: true, initial: '' }),
        endsAtZero: new fields.BooleanField({ required: true, initial: false }),
        // Starting it spends this counter (the item's, or the bearer's with "actor:"): the item's
        // uses counter if it is that one, else it counts down; without enough left, it does not start
        counter: new fields.StringField({ required: true, blank: true, initial: '' }),
        counter_cost: new fields.StringField({ required: false, nullable: true, blank: true, initial: '1' }),
        // While the form is on, its bearer can enter the Noosphere (helpers/noosphere.mjs)
        noosphere: new fields.BooleanField({
          initial: false,
          label: $l10n('SDM.Form.Noosphere'),
          hint: $l10n('SDM.Form.NoosphereHint')
        })
      }),
      // Damage at the start of each combat round: to the tokens in its aura, or to the last foe its actor attacked
      roundDamage: new fields.SchemaField({
        formula: new fields.StringField({ required: true, blank: true, initial: '', label: $l10n('SDM.RoundDamage.Formula'), hint: $l10n('SDM.RoundDamage.FormulaHint') }),
        target: new fields.StringField({ required: true, initial: 'inside', choices: ROUND_DAMAGE_TARGETS, label: $l10n('SDM.RoundDamage.Target') }),
        // What its damage is (the target's resistance applies): blank or '' uses the item's
        damageType: new fields.StringField({
          required: true,
          blank: true,
          initial: '',
          choices: () => damageTypeChoices({ blank: true }),
          label: $l10n('SDM.RoundDamage.DamageType'),
          hint: $l10n('SDM.RoundDamage.DamageTypeHint')
        })
      }),
      // Life at the start of each of its actor's turns in combat (regeneration), unless it has one of
      // these conditions (helpers/turn-heal.mjs)
      turnHeal: new fields.SchemaField({
        formula: new fields.StringField({ required: true, blank: true, initial: '', label: $l10n('SDM.TurnHeal.Formula'), hint: $l10n('SDM.TurnHeal.FormulaHint') }),
        blockedBy: new fields.SetField(new fields.StringField({ blank: false }), { label: $l10n('SDM.TurnHeal.BlockedBy'), hint: $l10n('SDM.TurnHeal.BlockedByHint') })
      }),
      // Only while its actor is hurt, below half life or at 0 life (Rockblood): otherwise it is off
      activeWhile: new fields.StringField({ required: true, blank: true, initial: '', choices: ACTIVE_WHILE, label: $l10n('SDM.ActiveWhile.Label'), hint: $l10n('SDM.ActiveWhile.Hint') }),
      // What its bearer resists while it lasts, by damage type or group (helpers/damage.mjs)
      resistances: defineResistancesField(),
      // Its bearer's wound status stays off the token, the tracker and the cards for the players, while
      // it lasts (helpers/lifeVisibility.mjs)
      hideBand: new fields.BooleanField({
        initial: false,
        label: $l10n('SDM.EffectHideBand.Label'),
        hint: $l10n('SDM.EffectHideBand.Hint')
      }),
      // The Noosphere (helpers/noosphere.mjs): an active effect that opens the way in, and one that is
      // switched on only while its bearer is in the plane
      noosphereAccess: new fields.BooleanField({
        initial: false,
        label: $l10n('SDM.Noosphere.AccessEffect'),
        hint: $l10n('SDM.Noosphere.AccessEffectHint')
      }),
      noosphereOnly: new fields.BooleanField({
        initial: false,
        label: $l10n('SDM.Noosphere.OnlyEffect'),
        hint: $l10n('SDM.Noosphere.OnlyEffectHint')
      })
    };
  }

  /** Old forms kept defense and ability scores as numbers; they are formulas now (and may be blank). */
  static migrateData(source) {
    const form = source?.form;
    if (form) {
      for (const key of ['defense', 'grantDamage']) {
        if (typeof form[key] === 'number') form[key] = `${form[key]}`;
        else if (form[key] === null || form[key] === undefined) form[key] = '';
      }
      for (const key of Object.keys(form.abilities ?? {})) {
        const value = form.abilities[key];
        if (typeof value === 'number') form.abilities[key] = `${value}`;
        else if (value === null || value === undefined) form.abilities[key] = '';
      }
    }
    return super.migrateData(source);
  }

  /**
   * Suppressed while its "Active while" doesn't hold (core: suppressed effects don't apply). Null when
   * it has none, so core's expired state still decides.
   */
  get isSuppressed() {
    const when = this.activeWhile;
    if (!when) return null;
    const actor = this.parent?.target;
    const life = actor?.system?.life;
    if (!life) return null;
    const value = Number(life.value) || 0;
    const max = Number(life.max) || 0;
    const holds = when === 'hurt' ? value < max : when === 'belowHalf' ? value < max / 2 : when === 'zero' ? value <= 0 : true;
    return holds ? null : true;
  }

  /** The effect's filters in the compendium browser (the Effects tab): what it is for and what it does. */
  static get compendiumBrowserFilters() {
    const filters = new Map();
    const filled = (value) => !!`${value ?? ''}`.trim();

    filters.set('effectMod', { label: 'SDM.FILTERS.EffectMod', type: 'boolean', config: { keyPath: 'system.isItemMod' } });
    filters.set('modType', { label: 'SDM.FILTERS.ModType', type: 'set', config: { keyPath: 'system.modType', choices: CONFIG.SDM.itemModType } });
    filters.set('modCost', { label: 'SDM.FILTERS.ModCost', type: 'range', config: { keyPath: 'system.modCost' } });
    filters.set('effectForm', { label: 'SDM.FILTERS.EffectForm', type: 'boolean', config: { keyPath: 'system.form.enabled' } });
    filters.set('effectVision', { label: 'SDM.FILTERS.EffectVision', type: 'boolean', config: { keyPath: 'system.vision.enabled' } });
    filters.set('effectSense', {
      label: 'SDM.FILTERS.EffectSense',
      type: 'set',
      config: {
        // A record of switches: on when one of the ticked senses is on
        keyPath: 'system.vision.senses',
        choices: {
          feelTremor: 'DETECTION.FeelTremor',
          echolocation: 'SDM.Vision.echolocation',
          thermalVision: 'SDM.Vision.thermalVision',
          emVision: 'SDM.Vision.emVision',
          blindsight: 'SDM.Vision.blindsight',
          bloodSense: 'SDM.Vision.bloodSense',
          seesNoosphere: 'SDM.Vision.seesNoosphere'
        }
      }
    });
    filters.set('visionRange', { label: 'SDM.FILTERS.VisionRange', type: 'range', config: { keyPath: 'system.vision.range' } });
    // What its changes do to a stat: a bonus or penalty (add), a set value, a multiplication…
    filters.set('changeType', {
      label: 'SDM.FILTERS.ChangeType',
      type: 'set',
      config: {
        test: (entry, chosen) => (entry.system?.changes ?? []).some(change => chosen.includes(change.type)),
        choices: {
          add: 'SDM.FILTERS.Change.add',
          multiply: 'SDM.FILTERS.Change.multiply',
          override: 'SDM.FILTERS.Change.override',
          upgrade: 'SDM.FILTERS.Change.upgrade',
          downgrade: 'SDM.FILTERS.Change.downgrade'
        }
      }
    });
    filters.set('effectAura', { label: 'SDM.FILTERS.EffectAura', type: 'boolean', config: { keyPath: 'system.aura.enabled' } });
    filters.set('auraBand', { label: 'SDM.FILTERS.AuraBand', type: 'set', config: { keyPath: 'system.aura.band', choices: AURA_BANDS } });
    filters.set('auraDisposition', { label: 'SDM.FILTERS.AuraDisposition', type: 'set', config: { keyPath: 'system.aura.disposition', choices: AURA_DISPOSITIONS } });
    filters.set('roundDamage', { label: 'SDM.FILTERS.RoundDamage', type: 'boolean', config: { test: entry => filled(entry.system?.roundDamage?.formula) } });
    filters.set('turnHeal', { label: 'SDM.FILTERS.TurnHeal', type: 'boolean', config: { test: entry => filled(entry.system?.turnHeal?.formula) } });
    filters.set('effectResists', {
      label: 'SDM.FILTERS.EffectResists',
      type: 'boolean',
      config: { test: entry => ['immune', 'minimum', 'half', 'double'].some(mode => entry.system?.resistances?.[mode]?.size > 0) }
    });
    // The conditions it applies while on (blinded, prone…): core keeps them on the effect itself
    filters.set('appliesCondition', { label: 'SDM.FILTERS.AppliesCondition', type: 'boolean', config: { test: entry => (entry.statuses?.length ?? 0) > 0 } });
    filters.set('temperature', {
      label: 'SDM.FILTERS.Temperature',
      type: 'set',
      config: {
        keyPath: 'flags.sdm.temperature',
        choices: {
          boiling: 'SDM.FILTERS.TemperatureBoiling',
          warm: 'SDM.FILTERS.TemperatureWarm',
          cool: 'SDM.FILTERS.TemperatureCool',
          gelid: 'SDM.FILTERS.TemperatureGelid',
          neutral: 'SDM.FILTERS.TemperatureNeutral'
        }
      }
    });
    filters.set('blood', {
      label: 'SDM.FILTERS.Blood',
      type: 'set',
      config: {
        keyPath: 'flags.sdm.blood',
        choices: {
          fresh: 'SDM.FILTERS.BloodFresh',
          covered: 'SDM.FILTERS.BloodCovered',
          dried: 'SDM.FILTERS.BloodDried',
          none: 'SDM.FILTERS.BloodNone'
        }
      }
    });
    filters.set('em', {
      label: 'SDM.FILTERS.Em',
      type: 'set',
      config: {
        keyPath: 'flags.sdm.em',
        choices: {
          active: 'SDM.FILTERS.EmActive',
          faint: 'SDM.FILTERS.EmFaint',
          none: 'SDM.FILTERS.EmNone'
        }
      }
    });
    return filters;
  }
}
