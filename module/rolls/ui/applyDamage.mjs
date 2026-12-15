/**
 * Damage card: apply the damage to the selected tokens in one click — full, half (rounded up),
 * double, or as healing. The same as the card's right-click menu.
 */
import { changeLifeOf } from '../../app/use-item.mjs';
import { noteLifeSource } from '../../integrations/systemHooks.mjs';
import { itemEffectSource } from '../../helpers/visualThemes.mjs';
import { damageTypeIcon, damageTypeInSentence, minimumOf, resistanceLabel, resolveDamage } from '../../helpers/damage.mjs';

const esc = text => foundry.utils.escapeHTML(String(text ?? ''));

/**
 * The kind of damage a card carries (flags.sdm.damageType), with the minimum of its roll: the target's
 * resistance to it is applied when the damage goes on. `{ type: '', ignores: '', minimum: 0 }` when the
 * roll has no type (the target's resistances are left alone).
 */
export function damageKindOfMessage(message) {
  const flags = message?.flags?.sdm ?? {};
  const type = `${flags.damageType ?? ''}`;
  if (!type) return { type: '', ignores: '', minimum: 0 };
  return { type, ignores: `${flags.damageIgnores ?? ''}`, minimum: minimumOf(message.rolls?.[0]) };
}

export function applyDamageHtml(total, source = '', effect = '', kind = {}, quiet = false) {
  const amount = Number(total) || 0;
  if (amount <= 0) return '';
  const theme = effect?.theme ?? '';
  const sound = effect?.sound ?? '';
  const damageSound = effect?.damageSound ?? '';
  const kindOf = effect?.kind ?? '';
  const features = (effect?.features ?? []).join(',');
  // What it is (optional), for the target's resistance when the button applies it
  const kindData =
    `${kind.type ? ` data-damage-type="${esc(kind.type)}"` : ''}` +
    `${kind.type && kind.ignores ? ` data-ignores="${esc(kind.ignores)}"` : ''}` +
    `${kind.type && kind.minimum ? ` data-min="${Number(kind.minimum) || 0}"` : ''}`;
  const button = (mode, label, tooltip, icon) =>
    `<button type="button" data-action="sdmApplyDamage" data-mode="${mode}" data-amount="${amount}" data-source="${esc(source)}" data-source-theme="${esc(theme)}" data-source-sound="${esc(sound)}" data-source-damage-sound="${esc(damageSound)}" data-source-kind="${esc(kindOf)}" data-source-features="${esc(features)}"${kindData}${quiet ? ' data-quiet="true"' : ''} data-tooltip="${esc(game.i18n.localize(tooltip))}"><i class="${icon}"></i> ${esc(label)}</button>`;
  return (
    `<div class="sdm-apply-damage">` +
    button('full', `−${amount}`, 'SDM.ChatContextDamage', 'fa-solid fa-heart-crack') +
    button('half', '½', 'SDM.ChatContextHalfDamage', 'fa-solid fa-heart-half-stroke') +
    button('double', '×2', 'SDM.ChatContextDoubleDamage', 'fa-solid fa-angles-up') +
    button('heal', `+${amount}`, 'SDM.Card.HealHint', 'fa-solid fa-heart') +
    `</div>`
  );
}

/**
 * Who a card's apply buttons (and its right-click menu) act on: the user's targeted tokens, else the
 * selected ones.
 */
export function damageTokens() {
  const targeted = [...(game.user.targets ?? [])];
  return targeted.length ? targeted : (canvas.tokens?.controlled ?? []);
}

/** The item behind a chat card (its name, theme, Sound and damage type), for the damage's impact. */
export function sourceOfMessage(message) {
  const flags = message?.flags?.sdm ?? {};
  const name = `${flags.attackItem?.name ?? flags.areaCard?.itemName ?? flags.source ?? ''}`.trim();
  if (!name) return '';
  return {
    name,
    theme: `${flags.sourceTheme ?? ''}`.trim(),
    sound: `${flags.sourceSound ?? ''}`.trim(),
    damageSound: `${flags.sourceDamageSound ?? ''}`.trim(),
    damageType: `${flags.damageType ?? ''}`.trim(),
    kind: `${flags.sourceKind ?? ''}`.trim(),
    features: [...(flags.sourceFeatures ?? [])],
    // The attack/power/area/damage card already played its own cue: the impact stays quiet
    quiet: !!(flags.attackItem || flags.power || flags.areaCard || flags.isDamageRoll)
  };
}

/**
 * Damage (or, multiplier −1, heal) the targeted tokens, else the selected ones. Only tokens the user
 * owns (the Referee: all): the others are left for the Referee, and a warning says how many.
 * A typed roll goes through each target's resistance, and the line the card keeps says which one.
 */
export async function applyToTokens(amount, multiplier = 1, source = '', kind = {}, { silent = false } = {}) {
  const tokens = damageTokens();
  if (!tokens.length)
    return ui.notifications.warn(game.i18n.localize('SDM.ChatContextNoTokensSelected'));
  const owned = tokens.filter(token => token.actor?.isOwner);
  const skipped = tokens.length - owned.length;
  if (skipped) ui.notifications.warn(game.i18n.format('SDM.ApplyNotOwned', { count: skipped }));
  const resisted = [];
  const applied = [];
  const results = await Promise.allSettled(
    owned.map(async token => {
      noteLifeSource(token.actor, source);
      // The chosen multiplier first (½, ×2), then the target's resistance (or none: the same as before)
      const { amount: dealt, mode } = kind.type
        ? resolveDamage(token.actor, { total: amount * multiplier, ...kind })
        : { amount: amount * multiplier, mode: '' };
      if (mode) resisted.push(`${token.actor.name}: ${dealt} (${resistanceLabel({ mode, value: kind.type })})`);
      await token.actor?.applyDamage(Math.abs(dealt), dealt < 0 ? -1 : 1, false, false, silent ? { silent: true } : {});
      applied.push({
        uuid: token.actor.uuid,
        name: token.actor.name,
        amount: Math.abs(dealt),
        heal: dealt < 0,
        ...(mode ? { mode } : {})
      });
    })
  );
  for (const result of results) {
    if (result.status === 'rejected') {
      console.warn('SDM | Damage could not be applied to a token (removed?)', result.reason);
    }
  }
  if (resisted.length) ui.notifications.info(resisted.join('; '));
  return applied.filter(entry => entry.amount > 0);
}

/**
 * One applied line: what it did, the resistance that changed the number ("6 damage applied to
 * Goblin (½ fire)"), and its Undo. The type on the card shows it in the line's color.
 */
function appliedLine(entry, type = '') {
  // What the target resisted (the card shows it here, once the damage has landed)
  const resisted = entry.mode && type ? ` (${resistanceLabel({ mode: entry.mode, value: type })})` : '';
  const text = entry.heal
    ? game.i18n.format('SDM.Card.Healed', { actor: entry.name, amount: entry.amount })
    : game.i18n.format('SDM.Card.DamageApplied', { amount: entry.amount, target: entry.name }) + resisted;
  const typeClass = !entry.heal && type ? ` sdm-damage-type sdm-dmg-${foundry.utils.escapeHTML(type)}` : '';
  const icon = entry.heal ? 'fa-solid fa-heart' : type ? damageTypeIcon(type) : 'fa-solid fa-heart-crack';
  return (
    `<div class="sdm-card-tag info sdm-auto-damage${typeClass}" data-line-id="${foundry.utils.randomID()}" data-target-uuid="${foundry.utils.escapeHTML(entry.uuid)}" data-amount="${entry.amount}"${entry.heal ? ' data-heal="1"' : ''}>` +
    `<i class="${foundry.utils.escapeHTML(icon)}"></i> ${foundry.utils.escapeHTML(text)}` +
    ` <button type="button" data-action="sdmUndoDamage"><i class="fa-solid fa-rotate-left"></i> ${foundry.utils.escapeHTML(game.i18n.localize('SDM.Card.Undo'))}</button></div>`
  );
}

/** Add the applied lines (with their Undo) to the message, when its author or the Referee applies it. */
async function recordApplied(message, applied, type = '') {
  const lines = applied.map(entry => appliedLine(entry, type)).join('');
  if (!lines) return;
  const div = document.createElement('div');
  div.innerHTML = message.content;
  // The card's own actions (not an area block's): the lines go just above its buttons
  const anchor = div.querySelector('.sdm-card > .sdm-card-actions') ?? div.querySelector('.sdm-card > .sdm-card-foot');
  if (anchor) anchor.insertAdjacentHTML('beforebegin', lines);
  else (div.querySelector('.message-content') ?? div).insertAdjacentHTML('beforeend', lines);
  await message.update({ content: div.innerHTML });
}

/**
 * Apply damage or healing from a chat card and leave what was applied on it, each line with its Undo.
 * Only the message's author or the Referee can change the card; for anyone else the change still
 * shows as the life card (it has no Undo).
 */
export async function applyCardDamage(message, amount, multiplier = 1, source = '', kind = {}) {
  const canRecord = !!message && (message.isAuthor || game.user.isGM);
  const applied = await applyToTokens(amount, multiplier, source, kind, { silent: canRecord });
  if (canRecord && applied.length) await recordApplied(message, applied, kind.type);
  return applied;
}

/**
 * Any other roll in the chat (/r 1d6, /r 3, a module's roll…): the same apply buttons, for whoever
 * rolled and the Referee. The system's own cards (.sdm-card) decide their buttons themselves.
 */
export function addApplyToPlainRolls(message, html) {
  if (!message.rolls?.length || !message.isContentVisible) return;
  // Not an initiative roll (nor a hero dice result on one)
  if (
    message.getFlag('sdm', 'hazardRoll') ||
    message.getFlag('core', 'initiativeRoll') ||
    message.getFlag('sdm', 'initiative') ||
    message.getFlag('sdm', 'heroFlags')?.sdm?.initiative
  )
    return;
  if (!(message.isAuthor || game.user.isGM)) return;
  // The system's cards decide their own buttons; an oracle's answer isn't damage
  if (html.querySelector('.sdm-card, .sdm-apply-damage, .oracle-result')) return;
  const total = Math.round(Number(message.rolls[0]?.total) || 0);
  const buttons = applyDamageHtml(total).replace(
    'class="sdm-apply-damage"',
    'class="sdm-apply-damage sdm-apply-plain"'
  );
  if (!buttons) return;
  // Right under the roll (above the hero dice button), as on the system's cards
  const rolls = html.querySelectorAll('.message-content .dice-roll');
  const last = rolls[rolls.length - 1];
  if (last) last.insertAdjacentHTML('afterend', buttons);
  else (html.querySelector('.message-content') ?? html).insertAdjacentHTML('beforeend', buttons);
}

/** renderChatMessageHTML: the buttons act on the targeted tokens, else the selected ones. */
export function bindApplyDamage(message, html) {
  html.querySelectorAll('[data-action="sdmApplyDamage"]').forEach(button =>
    button.addEventListener('click', async event => {
      event.preventDefault();
      const base = Number(button.dataset.amount) || 0;
      const mode = button.dataset.mode;
      const amount = mode === 'half' ? Math.ceil(base / 2) : mode === 'double' ? base * 2 : base;
      // Healing: a negative multiplier (applyDamage heals with it); the card's item carries its theme
      const source = {
        name: button.dataset.source ?? '',
        theme: button.dataset.sourceTheme ?? '',
        sound: button.dataset.sourceSound ?? '',
        damageSound: button.dataset.sourceDamageSound ?? '',
        damageType: button.dataset.damageType ?? '',
        kind: button.dataset.sourceKind ?? '',
        features: `${button.dataset.sourceFeatures ?? ''}`.split(',').filter(Boolean),
        quiet: button.dataset.quiet === 'true'
      };
      // What the roll was (optional): the target's resistance applies to it
      const kind = button.dataset.damageType
        ? { type: button.dataset.damageType, ignores: button.dataset.ignores ?? '', minimum: Number(button.dataset.min) || 0 }
        : {};
      await applyCardDamage(message, amount, mode === 'heal' ? -1 : 1, source, kind);
    })
  );
}

/** An undone line: what it did, struck through, then "· Undone" (the button goes). */
function markUndone(line) {
  line.querySelector('button')?.remove();
  const icon = line.querySelector('i');
  const text = line.textContent.trim();
  line.classList.add('undone');
  line.textContent = '';
  if (icon) line.append(icon, ' ');
  const struck = document.createElement('s');
  struck.textContent = text;
  // Its own span: the word stays whole when the line wraps
  const undone = document.createElement('span');
  undone.className = 'sdm-undone-label';
  undone.textContent = `· ${game.i18n.localize('SDM.Card.UndoneShort')}`;
  line.append(struck, undone);
}

/**
 * Damage applied automatically or from the card's buttons: its Undo gives the life back, for the one
 * who rolled and the Referee only; once used, the card says so (each line on its own).
 */
export function bindUndoDamage(message, html) {
  const undoneTargets = message.getFlag('sdm', 'damageUndoneTargets') ?? [];
  const undoneLines = message.getFlag('sdm', 'damageUndoneLines') ?? [];
  const lines = [...html.querySelectorAll('.sdm-auto-damage')];
  // Older lines say their target, not which line: how many there are tells whether that is enough
  const perTarget = new Map();
  for (const line of lines) perTarget.set(line.dataset.targetUuid, (perTarget.get(line.dataset.targetUuid) ?? 0) + 1);
  for (const line of lines) {
    const button = line.querySelector('[data-action="sdmUndoDamage"]');
    const target = fromUuidSync(line.dataset.targetUuid);
    const amount = Number(line.dataset.amount) || 0;
    // A hero dice correction that gave life back (lower total): its undo takes it again
    const gaveBack = line.dataset.heal === '1';
    const lineId = line.dataset.lineId;
    const undone = lineId
      ? undoneLines.includes(lineId)
      : perTarget.get(line.dataset.targetUuid) === 1 && undoneTargets.includes(line.dataset.targetUuid);
    if (message.getFlag('sdm', 'damageUndone') || undone) {
      markUndone(line);
      continue;
    }
    const allowed = game.user.isGM || message.author?.id === game.user.id;
    if (!allowed || !target) {
      button?.remove();
      continue;
    }
    button?.addEventListener('click', async event => {
      event.preventDefault();
      button.disabled = true;
      if (
        await changeLifeOf(target, amount, {
          heal: !gaveBack,
          reason: gaveBack ? 'FixUndone' : 'DamageUndone',
          // The card's own line already says it was undone
          silent: true
        })
      ) {
        // Only this line (older lines without an id keep the target's own mark)
        if (lineId) {
          const done = message.getFlag('sdm', 'damageUndoneLines') ?? [];
          await message.setFlag('sdm', 'damageUndoneLines', [...new Set([...done, lineId])]);
        } else {
          const done = message.getFlag('sdm', 'damageUndoneTargets') ?? [];
          await message.setFlag('sdm', 'damageUndoneTargets', [...done, target.uuid]);
        }
      } else button.disabled = false;
    });
  }
}

/**
 * Area damage with "Apply damage automatically" off: a button per token hit applies its share (or
 * heals it), Apply to all / Heal all everyone not done yet. What was applied stays on the card
 * (flags.sdm.areaApplied) as a line with an Undo. The roller uses them on the tokens they own, the
 * Referee on all ("Apply damage automatically" applies to anyone, through the Referee).
 */
export function bindAreaApply(message, html) {
  const box = html.querySelector('.sdm-area-apply');
  if (!box) return;
  const applied = message.getFlag('sdm', 'areaApplied') ?? [];
  const allowed = game.user.isGM || message.isAuthor;
  // The item the area came from: its theme and its own Sound, for the damage/healing sound
  // (an area card's item; else the damage roll's own source and type, on a damage card hitting an area)
  const card = message.getFlag('sdm', 'areaCard');
  const cardActor = card?.actor ? fromUuidSync(card.actor) : null;
  const cardItem = cardActor?.items?.get(card?.itemId) ?? null;
  const flags = message.flags?.sdm ?? {};
  const rolledType = `${flags.damageType ?? ''}`;
  const effectSource = cardItem
    ? { ...itemEffectSource(cardItem), ...(rolledType ? { damageType: rolledType } : {}), quiet: true }
    : flags.source || rolledType
      ? {
          name: `${flags.source ?? ''}`,
          theme: `${flags.sourceTheme ?? ''}`,
          sound: `${flags.sourceSound ?? ''}`,
          damageSound: `${flags.sourceDamageSound ?? ''}`,
          damageType: rolledType,
          kind: `${flags.sourceKind ?? ''}`,
          features: [...(flags.sourceFeatures ?? [])],
          quiet: true
        }
      : '';
  const shares = [...box.querySelectorAll('.sdm-area-share')];
  const pending = [];
  for (const share of shares) {
    const done = applied.find(entry => entry.uuid === share.dataset.targetUuid);
    if (!done) {
      // The roller applies to the tokens they own; the Referee to all
      const owned = !!fromUuidSync(share.dataset.targetUuid)?.isOwner;
      if (!allowed || !owned) share.querySelectorAll('button').forEach(button => button.remove());
      else pending.push(share);
      continue;
    }
    // Applied: what it did (and what kind of damage), and its Undo
    const target = fromUuidSync(done.uuid);
    const typeName = done.type ? damageTypeInSentence(done.type) : '';
    const text = done.heal
      ? game.i18n.format('SDM.AreaHealApplied', { amount: done.amount, target: target?.name ?? '' })
      : game.i18n.format(typeName ? 'SDM.Card.DamageAppliedType' : 'SDM.Card.DamageApplied', {
          amount: done.amount,
          target: target?.name ?? '',
          type: typeName
        });
    share.innerHTML =
      `<span class="sdm-card-tag info"><i class="fa-solid fa-${done.heal ? 'heart' : 'heart-crack'}"></i> ${esc(text)}` +
      (allowed
        ? ` <button type="button" data-action="sdmAreaUndo"><i class="fa-solid fa-rotate-left"></i> ${esc(game.i18n.localize('SDM.Card.Undo'))}</button>`
        : '') +
      `</span>`;
    share.querySelector('[data-action="sdmAreaUndo"]')?.addEventListener('click', async event => {
      event.preventDefault();
      event.currentTarget.disabled = true;
      if (
        target &&
        !(await changeLifeOf(target, done.amount, {
          heal: !done.heal,
          reason: done.heal ? '' : 'DamageUndone',
          // The area line already says it was undone
          silent: true
        }))
      )
        return;
      const now = message.getFlag('sdm', 'areaApplied') ?? [];
      await message.setFlag(
        'sdm',
        'areaApplied',
        now.filter(entry => entry.uuid !== done.uuid)
      );
    });
  }
  // Apply some: each share's damage (or heal), then the card keeps what was done
  const apply = async list => {
    const done = [];
    const type = `${effectSource?.damageType ?? ''}`;
    for (const { uuid, amount, heal, source = '' } of list) {
      const target = fromUuidSync(uuid);
      if (!target || amount <= 0) continue;
      // The card shows what was applied (and its Undo): no life-change card of its own
      if (await changeLifeOf(target, amount, { heal, reason: source, source: effectSource, silent: true }))
        done.push({ uuid, amount, heal, ...(type && !heal ? { type } : {}) });
    }
    if (done.length)
      await message.setFlag('sdm', 'areaApplied', [
        ...(message.getFlag('sdm', 'areaApplied') ?? []),
        ...done
      ]);
  };
  const shareOf = (share, heal) => {
    const button = share.querySelector(
      `[data-action="sdmAreaApplyDamage"]${heal ? '[data-heal="1"]' : ':not([data-heal])'}`
    );
    return button
      ? {
          uuid: share.dataset.targetUuid,
          amount: Number(button.dataset.amount) || 0,
          heal,
          source: button.dataset.source ?? ''
        }
      : null;
  };
  box.querySelectorAll('[data-action="sdmAreaApplyDamage"]').forEach(button =>
    button.addEventListener('click', async event => {
      event.preventDefault();
      box.querySelectorAll('button').forEach(b => (b.disabled = true));
      await apply([
        {
          uuid: button.dataset.targetUuid,
          amount: Number(button.dataset.amount) || 0,
          heal: button.dataset.heal === '1',
          source: button.dataset.source ?? ''
        }
      ]);
    })
  );
  const all = box.querySelector('.sdm-area-all');
  if (!allowed || !pending.length) all?.remove();
  all?.querySelectorAll('[data-action="sdmAreaApplyAll"]').forEach(button =>
    button.addEventListener('click', async event => {
      event.preventDefault();
      box.querySelectorAll('button').forEach(b => (b.disabled = true));
      const heal = button.dataset.heal === '1';
      await apply(pending.map(share => shareOf(share, heal)).filter(Boolean));
    })
  );
}

/**
 * Hero dice rolled for healing (from the sheet): Heal heals the roller (its owner or the Referee
 * click it); once healed, the card says so and the Referee can undo it.
 */
export function bindHeroHeal(message, html) {
  const box = html.querySelector('.sdm-hero-heal');
  if (!box) return;
  const actor = fromUuidSync(box.dataset.actorUuid);
  const amount = Number(box.dataset.amount) || 0;
  const healed = message.getFlag('sdm', 'heroHealed');
  if (healed) {
    const undone = message.getFlag('sdm', 'heroHealUndone');
    const line = document.createElement('div');
    line.className = 'sdm-card-tag good sdm-hero-healed';
    line.innerHTML = `<i class="fa-solid fa-heart"></i> `;
    line.append(game.i18n.format('SDM.Card.Healed', { amount, actor: actor?.name ?? '?' }));
    if (undone) markUndone(line);
    if (!undone && game.user.isGM && actor) {
      const undo = document.createElement('button');
      undo.type = 'button';
      undo.innerHTML = `<i class="fa-solid fa-rotate-left"></i> ${foundry.utils.escapeHTML(game.i18n.localize('SDM.Card.Undo'))}`;
      undo.addEventListener('click', async event => {
        event.preventDefault();
        undo.disabled = true;
        if (await changeLifeOf(actor, amount, { reason: 'HealUndone', silent: true }))
          await message.setFlag('sdm', 'heroHealUndone', true);
        else undo.disabled = false;
      });
      line.append(undo);
    }
    box.replaceWith(line);
    return;
  }
  const button = box.querySelector('[data-action="sdmHeroHeal"]');
  if (!actor || !(game.user.isGM || actor.isOwner)) {
    box.remove();
    return;
  }
  button?.addEventListener('click', async event => {
    event.preventDefault();
    button.disabled = true;
    // The card itself shows the healing (and its Undo): no life-change card
    if (!(await changeLifeOf(actor, amount, { heal: true, silent: true }))) {
      button.disabled = false;
      return;
    }
    // The message is the roller's: they (or the Referee) mark it healed; another owner just heals
    if (message.isOwner) await message.setFlag('sdm', 'heroHealed', true);
  });
}

/**
 * Every message says who can see it: blind (only the Referee sees the result), Referee only
 * (whispered to the Referees), to itself (a self roll: only the roller) or private (whispered to
 * others) — in the title of the system's cards, in the message's header for the others (plain rolls,
 * summons, splashes, hazard rolls…). Public messages show nothing.
 */
export function addVisibilityLabel(message, html) {
  if (html.querySelector('.sdm-visibility')) return;
  const whisper = message.whisper ?? [];
  let kind = '';
  if (message.blind) kind = 'blind';
  // The system whispered it to the Referees: with a single Referee that looks just like a self roll
  else if (message.flags?.sdm?.visibility === 'gm') kind = 'gm';
  else if (whisper.length === 1 && whisper[0] === message.author?.id) kind = 'self';
  else if (whisper.length && whisper.every(id => game.users.get(id)?.isGM)) kind = 'gm';
  else if (whisper.length) kind = 'private';
  if (!kind) return;
  const icon = { blind: 'fa-eye-slash', gm: 'fa-user-secret', self: 'fa-user', private: 'fa-user-secret' }[kind];
  const label = document.createElement('span');
  label.className = `sdm-visibility sdm-visibility-${kind}`;
  label.dataset.tooltip = game.i18n.localize(`SDM.Card.Visibility.${kind}Hint`);
  label.innerHTML = `<i class="fa-solid ${icon}"></i> ${esc(game.i18n.localize(`SDM.Card.Visibility.${kind}`))}`;
  const title = html.querySelector('.sdm-card .sdm-card-title');
  if (title) return title.append(label);
  const sender = html.querySelector('.message-header .message-sender');
  if (sender) sender.after(label);
  else html.querySelector('.message-header')?.prepend(label);
}
