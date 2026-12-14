import { SdmActor } from '../documents/actor.mjs';
import { TILE_SENSES } from '../canvas/detectionModes.mjs';
import { $l10n } from '../helpers/globalUtils.mjs';
import { templatePath } from '../helpers/templates.mjs';
import { featureEnabled } from '../helpers/features.mjs';
import { bindTriggerDrops, triggerEditorContext } from '../sheets/item-sheet.mjs';
import { carriesSeeInvisible, visionModeChoices, visionSenseChoices } from '../helpers/vision.mjs';
import { damageTypeChoices } from '../helpers/damage.mjs';
import { bindTagInputs, setTag, tagAxes, tagChips } from '../helpers/tags.mjs';
import { grantableFromCreature } from '../helpers/forms.mjs';

const { ActiveEffectConfig } = foundry.applications.sheets;
const { renderTemplate } = foundry.applications.handlebars;

export default class SdmActiveEffectConfig14 extends ActiveEffectConfig {
  static DEFAULT_OPTIONS = {
    ...super.DEFAULT_OPTIONS,
    classes: ['sheet', 'active-effect-sheet'],
    position: { width: 650 },
    form: { closeOnSubmit: false, submitOnClose: true, submitOnChange: true },
    actions: {
      addTrigger: SdmActiveEffectConfig14.#onAddTrigger,
      removeTrigger: SdmActiveEffectConfig14.#onRemoveTrigger,
      removeTag: SdmActiveEffectConfig14.#onRemoveTag
    }
  };

  // Item mods get a Triggers tab (before the footer)
  static PARTS = (() => {
    const { footer, ...parts } = foundry.utils.mergeObject(
      super.PARTS,
      {
        // The effect's own sheet says the same as the lists: where the effect applies
        header: {
          template: templatePath('app/active-effect/header')
        },
        details: {
          template: templatePath('app/active-effect/details'),
          scrollable: ['']
        },
        changes: {
          template: templatePath('app/active-effect/changesv14'),
          scrollable: ['ol[data-changes]']
        }
      },
      { inplace: false }
    );
    return {
      ...parts,
      triggers: { template: templatePath('app/active-effect/triggers'), scrollable: [''] },
      form: { template: templatePath('app/active-effect/form'), scrollable: [''] },
      vision: { template: templatePath('app/active-effect/vision'), scrollable: [''] },
      footer
    };
  })();

  static TABS = foundry.utils.mergeObject(
    super.TABS,
    {
      sheet: {
        tabs: [
          ...super.TABS.sheet.tabs,
          { id: 'triggers', icon: 'fa-solid fa-bolt', label: 'SDM.Trigger.Title' },
          { id: 'form', icon: 'fa-solid fa-paw', label: 'SDM.Form.Title' },
          { id: 'vision', icon: 'fa-solid fa-eye', label: 'SDM.Vision.Title' }
        ]
      }
    },
    { inplace: false }
  );

  /** A mod on an item (with roll triggers on): its triggers can be edited here. */
  get showsTriggers() {
    const parent = this.document.parent;
    // In a compendium a mod effect has no parent item yet: its triggers are edited there too
    return (parent?.documentName === 'Item' || !parent) && !!this.document.system?.isItemMod && featureEnabled('triggers');
  }

  /** Vision: on any effect that can reach an actor (not item mods, not aura copies). */
  get showsVision() {
    const parent = this.document.parent;
    return !this.document.system?.isItemMod && !this.document.getFlag('sdm', 'fromAura') && !!this.document.system?.schema?.fields?.vision && ['Actor', 'Item'].includes(parent?.documentName);
  }

  /** A form: on any effect that can reach an actor (not item mods, not aura copies). */
  get showsForm() {
    const parent = this.document.parent;
    return !this.document.system?.isItemMod && !this.document.getFlag('sdm', 'fromAura') && !!this.document.system?.schema?.fields?.form && ['Actor', 'Item'].includes(parent?.documentName);
  }

  _configureRenderParts(options) {
    const parts = super._configureRenderParts(options);
    if (!this.showsTriggers) delete parts.triggers;
    if (!this.showsForm) delete parts.form;
    if (!this.showsVision) delete parts.vision;
    return parts;
  }

  _prepareTabs(group) {
    const tabs = super._prepareTabs(group);
    if (group === 'sheet' && !this.showsTriggers) delete tabs.triggers;
    if (group === 'sheet' && !this.showsForm) delete tabs.form;
    if (group === 'sheet' && !this.showsVision) delete tabs.vision;
    return tabs;
  }

  /** Mod triggers: the whole list is saved (never one element by path). */
  static async #onAddTrigger() {
    const triggers = foundry.utils.duplicate(this.document.system.triggers ?? []);
    triggers.push({ roll: 'attack', attack: '', ability: '', power: '', condition: 'success', value: '13', text: '' });
    await this.document.update({ 'system.triggers': triggers });
  }

  static async #onRemoveTrigger(event, target) {
    const triggers = foundry.utils.duplicate(this.document.system.triggers ?? []);
    triggers.splice(parseInt(target.dataset.index, 10), 1);
    await this.document.update({ 'system.triggers': triggers });
  }

  /** A tag chip's ×: the tag goes off the form's list. */
  static async #onRemoveTag(event, target) {
    event.preventDefault();
    event.stopPropagation();
    await setTag(this.document, target.closest('.sdm-tags')?.dataset.path, target.dataset.tag, true);
  }

  async _preparePartContext(partId, context, options) {
    context = await super._preparePartContext(partId, context, options);
    if (partId === 'triggers') {
      const item = this.document.parent;
      const triggers = this.document.system.triggers ?? [];
      Object.assign(context, triggerEditorContext(item, triggers), {
        tab: context.tabs?.triggers,
        system: this.document.system,
        item,
        editable: this.isEditable,
        isGM: game.user.isGM
      });
    }
    if (partId === 'vision') {
      const vision = this.document.system.vision ?? {};
      const fromStatus = carriesSeeInvisible(this.document);
      Object.assign(context, {
        tab: context.tabs?.vision,
        vision,
        visionModes: visionModeChoices(),
        // A status-carried sense (the Sees invisible condition) is shown on, and can't be unticked: the
        // status gives it either way (helpers/vision)
        visionSenses: visionSenseChoices().map(sense => {
          const given = fromStatus && sense.id === 'seeInvisibility';
          return { ...sense, checked: !!vision.senses?.[sense.id] || given, locked: given };
        })
      });
    }
    if (partId === 'form') {
      const form = this.document.system.form ?? {};
      const named = uuid => ({ uuid, name: fromUuidSync(uuid)?.name ?? uuid });
      const parent = this.document.parent;
      const formItem = parent?.documentName === 'Item' ? parent : null;
      const formActor = parent?.documentName === 'Actor' ? parent : (formItem?.actor ?? null);
      const formCounters = { '': $l10n('SDM.Form.CostNone') };
      for (const [key, counter] of Object.entries(formItem?.system?.counters ?? {})) {
        formCounters[key] = `${$l10n('SDM.Form.CostItem')}: ${counter.label || key}`;
      }
      for (const [key, counter] of Object.entries(formActor?.system?.counters ?? {})) {
        formCounters[`actor:${key}`] = `${$l10n('SDM.Form.CostActor')}: ${counter.label || key}`;
      }
      Object.assign(context, {
        tab: context.tabs?.form,
        form,
        formTags: tagChips(form.tags),
        formCounters,
        formGrants: (form.grants ?? []).map(named),
        // Becoming a creature with no Grants list: its attacks and traits, each one ticked to be granted
        formCreatureItems:
          form.creature && !(form.grants ?? []).length
            ? ((await fromUuid(form.creature))?.items?.contents ?? [])
                .filter(grantableFromCreature)
                .map(item => ({ id: item.id, name: item.name, checked: !(form.skip ?? []).includes(item.id) }))
            : [],
        formCreature: form.creature ? named(form.creature) : null,
        formKeeps: { everything: 'SDM.Form.Keeps.everything', mind: 'SDM.Form.Keeps.mind', nothing: 'SDM.Form.Keeps.nothing' },
        formPowers: { usable: 'SDM.Form.Powers.usable', off: 'SDM.Form.Powers.off' },
        formUses: { fresh: 'SDM.Form.Uses.fresh', remembered: 'SDM.Form.Uses.remembered' },
        formValues: { set: 'SDM.Form.Values.set', add: 'SDM.Form.Values.add' },
        formSpeeds: CONFIG.SDM.reverseSpeedValues,
        formAbilities: Object.entries(CONFIG.SDM.abilities).map(([key, label]) => ({ key, label, value: form.abilities?.[key] ?? '' })),
        editable: this.isEditable
      });
    }
    if (partId === 'details') {
      context.fields.isItemMod = this.document.system.schema.fields.isItemMod;
      context.fields.modType = this.document.system.schema.fields.modType;
      context.fields.modCost = this.document.system.schema.fields.modCost;
      context.fields.modCostPerCapacity = this.document.system.schema.fields.modCostPerCapacity;
      context.fields.isHallmarkUpgrade = this.document.system.schema.fields.isHallmarkUpgrade;
      // Aura: on effects that reach an actor (actor effects and item effects transferred to the bearer)
      context.fields.aura = this.document.system.schema.fields.aura?.fields;
      context.fields.roundDamage = this.document.system.schema.fields.roundDamage?.fields;
      context.fields.turnHeal = this.document.system.schema.fields.turnHeal?.fields;
      context.fields.activeWhile = this.document.system.schema.fields.activeWhile;
      // What it resists while it lasts (actor effects, transferred item effects, mods on an item)
      context.fields.resistances = this.document.system.schema.fields.resistances?.fields;
      context.canResistances = !!context.fields.resistances && !this.document.getFlag('sdm', 'fromAura');
      // Its bearer's wound status stays hidden while it lasts (helpers/lifeVisibility.mjs)
      context.fields.hideBand = this.document.system.schema.fields.hideBand;
      context.resistanceTypes = Object.entries(damageTypeChoices({ groups: true })).map(([value, label]) => ({ value, label }));
      // The creature tags an aura reaches (the same list as the sheets)
      context.tagOptions = tagAxes().flatMap(axis => axis.tags).map(tag => ({ value: tag.slug, label: tag.label }));
      // The Noosphere: effects that open the way in or only belong to the plane
      context.fields.noosphereAccess = this.document.system.schema.fields.noosphereAccess;
      context.fields.noosphereOnly = this.document.system.schema.fields.noosphereOnly;
      const parent = this.document.parent;
      context.canNoosphere =
        !this.document.getFlag('sdm', 'fromAura') &&
        !this.document.system?.isItemMod &&
        (parent?.documentName === 'Actor' || !!this.document.transfer);
      context.canAura = !!context.fields.aura && !this.document.getFlag('sdm', 'fromAura') && (parent?.documentName === 'Actor' || this.document.transfer);
      // The senses the aura's area is drawn for (its Sentidos, helpers/auras.mjs): none ticked, everyone
      context.auraSenses = [...TILE_SENSES]
        .map(id => ({ id, label: CONFIG.Canvas.detectionModes?.[id]?.label ?? id }))
        .sort((a, b) => game.i18n.localize(a.label).localeCompare(game.i18n.localize(b.label), game.i18n.lang))
        .map(sense => ({ ...sense, checked: !!this.document.getFlag('sdm', `senses.${sense.id}`) }));
      context.itemModTypes = Object.entries(CONFIG.SDM.itemModType).map(([k, value]) => ({
        value: k,
        label: $l10n(value)
      }));
    }
    return context;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);

    return context;
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    // Mod triggers: drops on the Table and Summon fields
    bindTriggerDrops(this.element);
    this.#bindFormDrops();
    // Tag chips (the form's tags): Enter adds one, × removes it
    bindTagInputs(this.element, this.document);
  }

  /** Form tab: items dropped on Grants join it, an NPC dropped on Creature becomes it; × removes them. */
  #bindFormDrops() {
    const root = this.element;
    const drop = (selector, accepts, apply) =>
      root.querySelectorAll(selector).forEach(zone => {
        zone.addEventListener('dragover', event => event.preventDefault());
        zone.addEventListener('drop', async event => {
          event.preventDefault();
          event.stopPropagation();
          const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
          if (!accepts(data) || !data.uuid) return;
          await apply(data.uuid);
        });
      });
    drop('.sdm-form-grants', data => data?.type === 'Item', async uuid => {
      const grants = [...(this.document.system.form?.grants ?? [])];
      if (!grants.includes(uuid)) grants.push(uuid);
      await this.document.update({ 'system.form.grants': grants });
    });
    drop('.sdm-form-creature', data => data?.type === 'Actor', uuid => this.document.update({ 'system.form.creature': uuid }));
    root.querySelectorAll('[data-form-remove-grant]').forEach(button =>
      button.addEventListener('click', async event => {
        event.preventDefault();
        const grants = (this.document.system.form?.grants ?? []).filter(uuid => uuid !== button.dataset.formRemoveGrant);
        await this.document.update({ 'system.form.grants': grants });
      })
    );
    root.querySelectorAll('[data-form-skip]').forEach(box =>
      box.addEventListener('change', async event => {
        event.stopPropagation();
        const id = box.dataset.formSkip;
        const skip = new Set(this.document.system.form?.skip ?? []);
        if (box.checked) skip.delete(id);
        else skip.add(id);
        await this.document.update({ 'system.form.skip': [...skip] });
      })
    );
    root.querySelector('[data-form-remove-creature]')?.addEventListener('click', async event => {
      event.preventDefault();
      await this.document.update({ 'system.form.creature': '' });
    });
  }

  async _renderChange(context) {
    const { change, index } = context;

    if (typeof change.value !== 'string') change.value = JSON.stringify(change.value);
    Object.assign(
      change,
      ['key', 'type', 'value', 'phase', 'priority'].reduce((paths, fieldName) => {
        paths[`${fieldName}Path`] = `system.changes.${index}.${fieldName}`;
        return paths;
      }, {})
    );

    const characterProperties = CONFIG.SDM.characterPropertiesToActiveEffects.map(item => ({
      value: item,
      label: _loc(`SDM.ActorEffectsLabel.${item}`)
    }));

    const itemProperties = CONFIG.SDM.itemPropertiesToActiveEffects.map(item => ({
      value: item,
      label: _loc(`SDM.ItemEffectsLabel.${item}`)
    }));

    const isTransfer = this.document.transfer === true;
    const isActorEffect = !!(this.document?.parent && this.document?.parent instanceof SdmActor);

    const selectableKeys = isTransfer || isActorEffect ? characterProperties : itemProperties;
    context.selectableKeys = selectableKeys;

    return (
      CONFIG.ActiveEffect.changeTypes[change.type]?.render?.(context) ??
      renderTemplate(templatePath('app/active-effect/change'), context)
    );
  }

  _configureRenderParts(options) {
    const parts = super._configureRenderParts(options);

    delete parts.footer;

    return parts;
  }
}
