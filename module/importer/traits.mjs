/**
 * Traits (and burdens) → Item data. Book shapes:
 *  - numbered lists: "3. Exuberant. Each of your life points…" (the number may be on its own line);
 *  - unnumbered paragraphs: "Blessed State. When you spend a hero die…" (Pananthropy IN CHARACTER);
 *  - labelled lines: "Feline Telepathy: Cats can…", "» Bonuses: Always start with 9 Life.";
 *  - Our Golden Age status traits: "2 Baronial. Crafted to embody order…".
 */
import { escapeHtml, flow } from './normalize.mjs';

const SUB_LABELS = /^(?:Expert|Master|Overcharge|Benefit|Betterbuild|Note|Example|Burn|Also|Success|Failure|Limit)$/i;
const START = /^(?:\d{1,2}[.)]?\s+)?(?:-\s+)?(?<name>[\p{Lu}"'(][\p{L}\p{N}'’"() &\-]{0,44}?)(?<sep>[.:])\s+(?<rest>\S.*)$/u;
const NUMBER_ONLY = /^\d{1,2}[.)]?$/;

/** Does this line start a new trait? */
function traitStart(line) {
  const m = line.match(START);
  if (!m) return null;
  const name = m.groups.name.trim();
  if (SUB_LABELS.test(name) && !/^\d/.test(line)) return null;
  if (name.split(/\s+/).length > 6) return null;
  // a sentence that merely starts with a capital ("You call yourself…" has no early period)
  if (/^(?:You|Your|The|A|An|It|If|When|This|They|Each|Every|Once|Spend|Gain|Add)$/i.test(name.split(/\s+/)[0]) && m.groups.sep === '.') {
    if (name.split(/\s+/).length > 2) return null;
  }
  return { name, rest: m.groups.rest };
}

function buildTrait({ name, lines }, kind) {
  const text = flow(lines);
  const warnings = [];
  const system = { description: `<p>${escapeHtml(text)}</p>` };
  const data = kind === 'burden'
    ? { name, type: 'burden', system: { ...system, type: 'affliction' } }
    : { name, type: 'trait', system };
  const bits = [];
  if (kind !== 'burden') {
    const bonus = text.match(/That's\s+(?:a\s+)?\+(\d+)\s+(?:bonus\s+)?(?:to\s+)?([^.]+)\./i);
    if (/\b(?:you are|you're|are)\s+skilled\b/i.test(text) || (bonus && Number(bonus[1]) === 3)) {
      data.system.type = 'skill';
      data.system.skill = { rank: 1 };
      bits.push('skill +3');
    }
    if (bonus && !/skill/.test(bits.join())) bits.push(`+${bonus[1]} ${bonus[2]}`);
    if (bonus) warnings.push('bonusNeedsEffect');
    if (/\bExpert:\s*[+x]?\d+/i.test(text)) bits.push('expert / master');
    if (/\b(?:spend|sacrifice|pay)\s+(?:\d+|one|a|an)\s+(?:life|hero di(?:e|ce)|ability|charisma|aura|thought|strength|agility|endurance)/i.test(text)) {
      warnings.push('hasUse');
      bits.push('use');
    }
    if (/\bonce per (?:turn|round|day|session|week)\b|\bRecharge\b[^.]*hero die/i.test(text)) bits.push('limited');
    if (/\bfor free, ignoring inventory\b/i.test(text)) bits.push('extra slots');
  }
  return { documentName: 'Item', data, warnings, summary: bits.join(' · ') };
}

/** Parse pasted trait text: one trait (single) or a list (multiple). kind: trait | burden. */
export function parseTraits(text, kind = 'trait', { multiple = true } = {}) {
  const lines = String(text).split('\n').map(l => l.trim()).filter(l => l && !NUMBER_ONLY.test(l) && !/^→/.test(l));
  if (!lines.length) return [];
  if (!multiple) {
    const first = traitStart(lines[0]);
    const name = first ? first.name : lines[0].replace(/^\d{1,2}[.)]?\s+/, '');
    const body = first ? [first.rest, ...lines.slice(1)] : lines.slice(1);
    return [buildTrait({ name, lines: body }, kind)];
  }
  const traits = [];
  let current = null;
  for (const line of lines) {
    const start = traitStart(line);
    // a new entry starts when the previous one ended a sentence (or there is none yet)
    const ended = !current || /[.!?)"]$/.test(current.lines.at(-1) ?? '.');
    if (start && ended) {
      current = { name: start.name.replace(/^-\s+/, ''), lines: [start.rest] };
      traits.push(current);
    } else if (current) current.lines.push(line);
  }
  return traits.map(t => buildTrait(t, kind));
}
