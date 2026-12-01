/**
 * Creatures → Actor data (type npc). Book shapes:
 *  - labelled blocks (UVG 2E bestiary, Biomantica, Our Golden Age): "Level: 7 / Life: 120 (+20 per
 *    level)", "Defense:", "Morale:", "Attack: … +4 bonus, 2d12 damage", Appearance, Voice, Wants…;
 *  - Pananthropy "IN ATTRIBUTE" blocks (keys without colons, two columns);
 *  - shorthand in running text: "violet detectives (L2, educated, physick)", filled from the level
 *    table (UVG 2E p202 / Vastlands "Generic Synthesized Creature").
 */
import { escapeHtml, flow } from './normalize.mjs';
import { findFormula, guessDamageType, isNameLike, parseSpeed, statsForLevel, toFormula } from './tokens.mjs';
import { triggersFromText } from './triggers.mjs';

const BLOCK_KEYS = ['Number', 'Level', 'Life', 'Appearance', 'Voice', 'Wants', 'Ethics', 'Intelligence', 'Defense', 'Move', 'Morale', 'Attack', 'Special', 'Treasure'];
const PAN_KEYS = ['Level', 'Life', 'Morale', 'Defense', 'Bonus', 'Damage', 'Special', 'Number', 'Aspect', 'Call', 'Desire', 'Ethic', 'Mind', 'Spoils'];
const BIO_KEYS = ['Number', 'Appearance', 'Voice', 'Wants', 'Ethics', 'Intelligence', 'Move', 'Special', 'Treasure', 'Aspect', 'Call', 'Desire', 'Ethic', 'Mind', 'Spoils'];
const LABEL = /^([A-Z][A-Za-z ]{1,28}?)\s*:\s*(.*)$/;

/** The average of a die roll ("1d20" → 10, "2d4" → 5). */
function averageOf(dice) {
  const m = String(dice).match(/(\d*)d(\d+)/);
  if (!m) return Number(dice) || 0;
  return Math.floor((Number(m[1] || 1) * (Number(m[2]) + 1)) / 2);
}

/** Speed step from a Move text ("Slow. Treads…", "Fast running") — the first speed word. */
function speedFromMove(move = '') {
  const m = String(move).toLowerCase().match(/\b(very very slow|very slow|slow|fast|very fast)\b/);
  return m ? parseSpeed(m[1]) : null;
}

/** Bonus and damage from an Attack text (first alternative), and its damage type. */
function parseAttack(text = '', level = 1) {
  const out = {};
  const first = String(text).split(/\bor\s+(?=\+\d)|;\s*/)[0];
  const bonus = first.match(/\+(\d+)/) ?? text.match(/\+(\d+)/);
  const levelBonus = text.match(/\blevel\s*\+\s*(\d+)/i);
  if (levelBonus) out.bonus = level + Number(levelBonus[1]);
  else if (bonus) out.bonus = Number(bonus[1]);
  const damage = first.match(/(\d*d\d+\*?(?:\s*[+-]\s*\d+)?)\s*(?:[a-z]+\s+)?damage/i) ?? text.match(/(\d*d\d+\*?(?:\s*[+-]\s*\d+)?)/);
  if (damage) out.damage = toFormula(damage[1]);
  const type = guessDamageType(first);
  if (type) out.damage_type = type;
  return out;
}

/** Actor data from collected fields. */
function buildNpc(name, fields, { lore = '', shorthand = null } = {}) {
  const warnings = [];
  let level = 1;
  const levelText = fields.Level ?? '';
  const lm = levelText.match(/^\s*(\d*d\d+|\d+)/);
  if (lm) {
    if (/d/.test(lm[1])) { level = averageOf(lm[1]); warnings.push('levelRolled'); }
    else level = Number(lm[1]);
  } else warnings.push('noLevel');
  const base = statsForLevel(level);
  const system = { level, life: { value: base.life, max: base.life }, morale: base.morale, defense: base.defense, bonus: base.bonus, damage: base.damage };

  // Life: "120 (+20 per level)", "50 (9 per level)", "11 per level", "20 (+5 per level)"
  const lifeText = fields.Life ?? (levelText.match(/Life:\s*(.+)$/i)?.[1] ?? '');
  const life = lifeText.match(/^\s*(\d+)\b(?!\s*per)/);
  const perLevel = lifeText.match(/(\d+)\s*per level/i);
  if (life) system.life = { value: Number(life[1]), max: Number(life[1]) };
  else if (perLevel) system.life = { value: Number(perLevel[1]) * Math.max(level, 1), max: Number(perLevel[1]) * Math.max(level, 1) };
  else warnings.push('lifeFromLevel');

  const def = String(fields.Defense ?? '').match(/^\s*(\d+)/);
  if (def) system.defense = Number(def[1]);
  else if (fields.Defense !== undefined) warnings.push('defenseFromLevel');

  const mor = String(fields.Morale ?? '').match(/^\s*(\d+)/);
  if (mor) system.morale = Number(mor[1]);

  if (fields.Bonus) {
    const b = fields.Bonus.match(/\+?(\d+)/);
    if (b) system.bonus = Number(b[1]);
  }
  if (fields.Damage) {
    const f = findFormula(fields.Damage);
    if (f) system.damage = f;
    const type = guessDamageType(fields.Damage.replace(/^\S+\s*/, ''));
    if (type) system.damage_type = type;
  }
  if (fields.Attack) {
    const atk = parseAttack(fields.Attack, level);
    if (atk.bonus !== undefined) system.bonus = atk.bonus;
    if (atk.damage) system.damage = atk.damage;
    if (atk.damage_type) system.damage_type = atk.damage_type;
    if (atk.damage === undefined) warnings.push('damageFromLevel');
  }
  const speed = speedFromMove(fields.Move);
  if (speed !== null) system.speed = speed;

  // Special abilities → trait items (as the creature packs keep them); roll tables stay in the biography
  const items = [];
  const traitFrom = (traitName, text) => {
    const description = flow(text);
    if (!description) return;
    const system = { description: `<p>${escapeHtml(description)}</p>` };
    const triggers = triggersFromText(description);
    if (triggers.length) system.triggers = triggers;
    items.push({ name: traitName, type: 'trait', system });
  };
  const special = flow(fields.Special ?? '');
  if (special) {
    // "The Cat Lords have a few nigh-magical powers. - Feline Telepathy: … - Ventriloquism: …"
    const parts = special.split(/(?:^|\s)-\s+(?=[\p{Lu}][^:.]{1,40}:\s)/u);
    const [intro, ...named] = parts;
    if (named.length) {
      for (const part of named) {
        const m = part.match(/^([^:]{1,40}):\s*(.*)$/s);
        if (m) traitFrom(m[1].trim(), m[2]);
      }
      if (intro.trim()) fields.SpecialIntro = intro;
    } else traitFrom('Special', special);
  }
  const extra = {};
  for (const [key, value] of Object.entries(fields.extra ?? {})) {
    if (/\(roll d\d+\)|^This\b|\bas PCs?\b|\bas heroes\b/i.test(`${key} ${value}`) || /^(?:Products|Garbage|Names|Ranks)$/i.test(key)) extra[key] = value;
    else traitFrom(key, value);
  }

  const bio = [];
  if (lore) bio.push(`<p>${escapeHtml(flow(lore))}</p>`);
  if (shorthand) bio.push(`<p>${escapeHtml(shorthand)}</p>`);
  if (fields.Attack) bio.push(`<p><strong>Attack:</strong> ${escapeHtml(flow(fields.Attack))}</p>`);
  for (const key of BIO_KEYS) {
    if (key === 'Special') { if (fields.SpecialIntro) bio.push(`<p><strong>Special:</strong> ${escapeHtml(flow(fields.SpecialIntro))}</p>`); continue; }
    if (fields[key]) bio.push(`<p><strong>${key}:</strong> ${escapeHtml(flow(fields[key]))}</p>`);
  }
  for (const [key, value] of Object.entries(extra)) bio.push(`<p><strong>${escapeHtml(key)}:</strong> ${escapeHtml(flow(value))}</p>`);
  system.biography = bio.join('');

  const data = { name: name || 'Creature', type: 'npc', system };
  if (items.length) data.items = items;
  if (shorthand !== null) system.createdFromTable = 'generic-synthesized-creature';
  const summary = `L${level} · life ${system.life.max} · def ${system.defense} · +${system.bonus} · ${system.damage}${system.damage_type ? ` ${system.damage_type}` : ''} · mor ${system.morale}${items.length ? ` · ${items.map(i => i.name).join(', ')}` : ''}`;
  return { documentName: 'Actor', data, warnings, summary };
}

/** Labelled block lines → fields (continuation lines join the last key). */
function readLabelled(lines) {
  const fields = { extra: {} };
  let key = null;
  for (const line of lines) {
    // "Level: 7 / Life: 120 (+20 per level)"
    const ll = line.match(/^Level:\s*(.+?)\s*\/\s*Life:\s*(.+)$/i);
    if (ll) { fields.Level = ll[1]; fields.Life = ll[2]; key = 'Life'; continue; }
    const m = line.match(LABEL);
    if (m && (BLOCK_KEYS.includes(m[1]) || /^[A-Z]/.test(m[1]))) {
      const k = m[1].trim();
      if (BLOCK_KEYS.includes(k)) { fields[k] = m[2]; key = k; }
      else { fields.extra[k] = m[2]; key = `extra:${k}`; }
      continue;
    }
    if (!key) continue;
    if (key.startsWith('extra:')) fields.extra[key.slice(6)] += ` ${line}`;
    else fields[key] += ` ${line}`;
  }
  return fields;
}

/** Pananthropy "IN ATTRIBUTE" lines (two key/value columns per line) → fields. */
function readPananthropy(lines) {
  const fields = {};
  const keyRe = new RegExp(`(?:^|\\s{2,})(${PAN_KEYS.join('|')})\\s+(.+?)(?=\\s{2,}(?:${PAN_KEYS.join('|')})\\b|$)`, 'g');
  let lastLeft = null;
  let lastRight = null;
  for (const raw of lines) {
    if (/^IN (?:ATTRIBUTE|CHARACTER)/.test(raw.trim())) continue;
    const matches = [...raw.matchAll(keyRe)];
    if (matches.length) {
      for (const m of matches) {
        fields[m[1]] = m[2].trim();
        if (['Number', 'Aspect', 'Call', 'Desire', 'Ethic', 'Mind', 'Spoils'].includes(m[1])) lastRight = m[1];
        else lastLeft = m[1];
      }
      continue;
    }
    // continuation: left or right column by indentation
    const indent = raw.search(/\S/);
    const parts = raw.trim().split(/\s{3,}/);
    if (parts.length === 2) {
      if (lastLeft) fields[lastLeft] += ` ${parts[0]}`;
      if (lastRight) fields[lastRight] += ` ${parts[1]}`;
    } else if (indent > 30 && lastRight) fields[lastRight] += ` ${parts[0]}`;
    else if (lastLeft) fields[lastLeft] += ` ${parts[0]}`;
  }
  return fields;
}

/** Shorthand creatures in running text: "name (L2, educated, physick)". */
export function parseShorthand(text, { multiple = true } = {}) {
  const re = /(?:([\p{L}'’\-]+(?:\s+[\p{L}'’\-]+){0,2})\s*)?\(L(\d+|\d*d\d+(?:[+-]\d+)?)(?:\s*[,/]\s*([^)]*))?\)/gu;
  const results = [];
  for (const m of flow(text).matchAll(re)) {
    let name = (m[1] ?? '').trim();
    // drop leading function words and counts ("with fine white cats" → "fine white cats")
    let previous;
    do {
      previous = name;
      name = name.replace(/^(?:with|as|and|or|of|by|a|an|the|some|two|three|four|five|six|many|few|\d+d?\d*|is|are|to|in|on|at|from|for|it|its|their|his|her|this|that|point)\s+/i, '');
    } while (name !== previous);
    if (/^(?:with|as|and|or|of|by|a|an|the|some|is|are|to|in|on|at|from|for|it|its|their|his|her|this|that|point)$/i.test(name)) name = '';
    const rest = (m[3] ?? '').split(/\s*,\s*/).filter(Boolean);
    const fields = { Level: m[2] };
    const notes = [];
    for (const token of rest) {
      const life = token.match(/^(?:life\s*)?(\d+)\s*life$|^life\s*(\d+)$/i);
      if (life) { fields.Life = life[1] ?? life[2]; continue; }
      const speed = parseSpeed(token);
      if (speed !== null) { fields.Move = token; continue; }
      notes.push(token);
    }
    const label = name ? name.charAt(0).toUpperCase() + name.slice(1) : `Creature L${m[2]}`;
    const result = buildNpc(label, fields, { shorthand: notes.join(', ') });
    result.warnings = result.warnings.filter(w => w !== 'lifeFromLevel');
    result.warnings.push('fromLevelTable');
    if (!name) result.warnings.push('nameGuessed');
    results.push(result);
  }
  return multiple ? results : results.slice(0, 1);
}

/** Parse pasted creature text: stat blocks (labelled or Pananthropy), else shorthand. */
export function parseNpcs(text, { multiple = true } = {}) {
  const lines = String(text).split('\n').map(l => l.replace(/\s+$/, '')).filter(l => l.trim());
  if (lines.some(l => /^\s*IN ATTRIBUTE/.test(l)) || lines.some(l => /^\s*Level\s{2,}\d/.test(l))) {
    // Pananthropy: one category per paste (its name above, its attributes, IN CHARACTER traits)
    const start = lines.findIndex(l => /^\s*(?:IN ATTRIBUTE|Level\s{2,}\d)/.test(l));
    const name = lines.slice(0, start).map(l => l.trim()).find(l => isNameLike(l) && !/^IN /.test(l)) ?? 'Human';
    const charIdx = lines.findIndex(l => /^\s*IN CHARACTER/.test(l));
    const attr = lines.slice(start, charIdx > 0 ? charIdx : undefined);
    const fields = readPananthropy(attr);
    fields.extra = {};
    if (charIdx > 0) fields.extra['In Character'] = lines.slice(charIdx + 1).map(l => l.trim()).join(' ');
    const lore = lines.slice(lines.findIndex(l => l.trim() === name) + 1, start).map(l => l.trim()).join(' ');
    return [buildNpc(titleCaseName(name), fields, { lore })];
  }

  const trimmed = lines.map(l => l.trim());
  const anchors = [];
  trimmed.forEach((l, i) => {
    if (/^(?:Number|Level):/.test(l) && !(i > 0 && /^(?:Number):/.test(trimmed[i - 1]))) anchors.push(i);
  });
  if (!anchors.length) return parseShorthand(text, { multiple });

  const blocks = anchors.map((a, k) => {
    const prev = k ? anchors[k - 1] : -1;
    // name: the closest name-like line above, past the lore paragraph
    let nameIdx = -1;
    for (let i = a - 1; i > prev; i--) {
      if (creatureNameLike(trimmed[i]) && !LABEL.test(trimmed[i])) { nameIdx = i; break; }
    }
    return { a, nameIdx };
  });
  const results = blocks.map((b, k) => {
    const next = blocks[k + 1];
    const end = next ? (next.nameIdx > b.a ? next.nameIdx : next.a) : trimmed.length;
    const body = trimmed.slice(b.a, end);
    // the block's own labelled lines stop at a roll table ("This One is Special…", "1. …")
    const stop = body.findIndex(l => /^This\b.*(?:\.\.\.|…)/.test(l) || /^\d{1,2}\.\s/.test(l) || /\(roll d\d+\)\s*:/.test(l) && !/^Treasure/.test(l));
    const statLines = stop > 0 ? body.slice(0, stop) : body;
    const fields = readLabelled(statLines);
    if (stop > 0) fields.extra[body[stop].replace(/[:.…]+$/, '')] = body.slice(stop + 1).join(' ');
    const name = b.nameIdx >= 0 ? trimmed[b.nameIdx] : 'Creature';
    const lore = b.nameIdx >= 0 ? trimmed.slice(b.nameIdx + 1, b.a).join(' ') : '';
    return buildNpc(titleCaseName(name), fields, { lore });
  });
  return multiple ? results : results.slice(0, 1);
}

/** A creature's name line: short, capitalized, no sentence end ("Cat Lord of the Violet City (Cat)"). */
function creatureNameLike(line = '') {
  const t = String(line).trim();
  return !!t && t.length <= 60 && t.split(/\s+/).length <= 9 && /^[\p{Lu}"'(]/u.test(t) && !/[.:;!?,]$/.test(t);
}

function titleCaseName(name) {
  const s = String(name).trim();
  if (s === s.toUpperCase() && /\p{Lu}{2}/u.test(s)) return s.toLowerCase().replace(/(^|\s)(\p{Ll})/gu, (m, a, b) => a + b.toUpperCase());
  return s;
}
