/**
 * Pasted text in Portuguese (pt-BR): the words and phrases the parsers read ("Armadura +2, 2 mochilas",
 * "dano em dobro contra mortos-vivos", "imune a medo", "N: 1 Alc: toque") are read as the English the
 * parsers know, and the Portuguese comes back in the names and descriptions afterwards. Stat words use
 * the system's own pt-BR terms (lang/pt-BR.json); feature names are in pt-features.mjs.
 *
 * Only text that reads as Portuguese is touched, so English pastes are parsed as before. Each change is
 * remembered (English → what was written), and fromEnglish() puts the written words back in the text
 * fields of the results (names, descriptions, power fields, effect names, trigger texts).
 */

import { PT_TAGS } from './pt-tags.mjs';

const L = '\\p{L}';
const B = `(?<![${L}\\d])`;
const E = `(?![${L}])`;
const rx = (source, flags = 'giu') => new RegExp(source, flags);

const NUMBER = { um: '1', uma: '1', dois: '2', duas: '2', três: '3', quatro: '4', cinco: '5', seis: '6', vários: 'several', várias: 'several' };
const ABILITY_FULL = { força: 'strength', resistência: 'endurance', rapidez: 'agility', carisma: 'charisma', aura: 'aura', inteligência: 'thought' };
const ABILITY_ABBR = { for: 'str', res: 'end', rap: 'agi', car: 'cha', aur: 'aur', int: 'tho' };
const ABILITY_WORDS = Object.keys(ABILITY_FULL).join('|');
const ABILITY_ABBRS = Object.keys(ABILITY_ABBR).join('|');
const ability = word => ABILITY_FULL[word.toLowerCase()] ?? ABILITY_ABBR[word.toLowerCase()] ?? word;
const RANGE = { perto: 'close', adjacente: 'adjacent', curto: 'short', médio: 'medium', longo: 'long', distante: 'distant' };
const UNITS = { mochila: 'st', mochilas: 'st', mo: 'st', carteira: 'sp', carteiras: 'sp', crt: 'sp', saca: 'sk', sacas: 'sk', sc: 'sk' };
const TIME = { rodada: 'round', rodadas: 'rounds', minuto: 'minute', minutos: 'minutes', hora: 'hour', horas: 'hours', dia: 'day', dias: 'days', semana: 'week', semanas: 'weeks' };
const DIFFICULTY = { 'muito fácil': 'very easy', fácil: 'easy', difícil: 'hard', 'muito difícil': 'very hard' };
const DAMAGE_TYPES = {
  ácido: 'acid', ácida: 'acid', contundente: 'blunt', frio: 'cold', elétrico: 'electric', elétrica: 'electric',
  eletricidade: 'electricity', fogo: 'fire', chamas: 'flame', necrótico: 'necrotic', necrótica: 'necrotic',
  perfurante: 'piercing', veneno: 'poison', toxinas: 'toxins', toxina: 'toxin', psíquico: 'psychic', psíquica: 'psychic',
  radiante: 'radiant', radiação: 'radiation', cortante: 'slashing', sônico: 'sonic', sônica: 'sonic', som: 'sound',
  forçafixa: 'stuckforce', gelo: 'ice', energia: 'energy', físico: 'physical', laser: 'laser', lasers: 'lasers'
};
const DAMAGE_WORDS = Object.keys(DAMAGE_TYPES).sort((a, b) => b.length - a.length).join('|');
// Conditions as the parsers read them (status words): adjectives and verbs
const CONDITIONS = [
  ['atordoad[oa]s?', 'stunned'], ['atordoa(?:m)?', 'stuns'], ['paralisad[oa]s?', 'paralyzed'], ['paralisa(?:m)?', 'paralyzes'],
  ['petrificad[oa]s?', 'petrified'], ['petrifica(?:m)?', 'petrifies'], ['dormindo|adormecid[oa]s?', 'asleep'],
  ['inconscientes?', 'unconscious'], ['ceg[oa]s?', 'blinded'], ['surd[oa]s?', 'deafened'], ['nausead[oa]s?', 'nauseated'],
  ['náusea', 'nausea'], ['confus[oa]s?', 'confused'], ['louc[oa]s?', 'mad'], ['loucura', 'madness'],
  ['amedrontad[oa]s?|assustad[oa]s?', 'frightened'], ['medo', 'fear'], ['envenenad[oa]s?', 'poisoned'],
  ['envenena(?:m)?', 'poisons'], ['sangrando|sangramento', 'bleeding'], ['sangra(?:m)?', 'bleeds'], ['em chamas', 'burning'],
  ['corroíd[oa]s?', 'corroded'], ['corrosão', 'corrosion'], ['caíd[oa]s?', 'prone'], ['derruba(?:m)?', 'knocks down'],
  ['enfraquecid[oa]s?', 'weakened'], ['agarrad[oa]s?', 'grabbed'], ['agarra(?:m)?', 'grabs'], ['fica(?:m)? lent[oa]s?', 'is slowed']
];
// Rides: what tells a mount from a vehicle
const RIDE_WORDS = {
  animal: 'animal', animais: 'animals', besta: 'beast', bestas: 'beasts', criatura: 'creature', criaturas: 'creatures',
  montaria: 'mount', montarias: 'mounts', cavalo: 'horse', cavalos: 'horses', mula: 'mule', mulas: 'mules', camelo: 'camel',
  inseto: 'insect', insetos: 'insects', aranha: 'spider', aranhas: 'spiders', caranguejo: 'crab', ave: 'bird', aves: 'birds',
  pássaro: 'bird', lagarto: 'lizard', pernas: 'legs', asas: 'wings', sela: 'saddle', carne: 'flesh',
  carro: 'car', carros: 'cars', carroça: 'wagon', carroças: 'wagons', carrinho: 'cart', barco: 'boat', barcos: 'boats',
  navio: 'ship', balsa: 'raft', balão: 'balloon', trem: 'train', rodas: 'wheels', motor: 'engine', motores: 'engines',
  velas: 'sails', trenó: 'sled', bicicleta: 'bicycle', veículo: 'vehicle', veículos: 'vehicles'
};
// Creature block labels (at a line's start or after two spaces)
const BLOCK_LABELS = {
  Nível: 'Level', Vida: 'Life', Moral: 'Morale', Defesa: 'Defense', Bônus: 'Bonus', Dano: 'Damage', Especial: 'Special',
  Número: 'Number', Aspecto: 'Aspect', Chamado: 'Call', Desejo: 'Desire', Ética: 'Ethic', Mente: 'Mind', Espólios: 'Spoils',
  Aparência: 'Appearance', Voz: 'Voice', Deseja: 'Wants', Desejos: 'Wants', Éticas: 'Ethics', Inteligência: 'Intelligence',
  Movimento: 'Move', Ataque: 'Attack', Tesouro: 'Treasure'
};
const keysOf = map => Object.keys(map).sort((a, b) => b.length - a.length).join('|');
const lower = map => word => map[word.toLowerCase()] ?? map[word] ?? word;

/** A list after a phrase ("contra fadas e gatos"): "e" / "ou" read as "and" / "or". */
const andOr = list => list.replace(rx(`${B}e${E}`), 'and').replace(rx(`${B}ou${E}`), 'or');

// [pattern, replacement]: in this order (longer phrases first). Replacements are strings or functions
// of the match groups; the whole match is what was written.
const RULES = [
  // Money: "€1.500" (pt thousands) and "€19,95" (pt decimals)
  [rx('€\\s?(\\d{1,3}(?:\\.\\d{3})+)(?![\\d,])'), (m, n) => `€${n.replace(/\./g, '')}`],
  [rx('€\\s?(\\d+),(\\d+)'), (m, a, b) => `€${a}.${b}`],
  [rx('(\\d+),(\\d+)\\s*€'), (m, a, b) => `${a}.${b}€`],
  // Sizes: "2 mochilas", "5 crt", "1 saca", "0,5 mo"
  [rx(`(\\d+(?:,\\d+)?)\\s*(${keysOf(UNITS)})${E}`), (m, n, u) => `${n.replace(',', '.')} ${UNITS[u.toLowerCase()]}`],
  // Stats in a row
  [rx(`${B}Armadura\\s*([+-]\\s*\\d+)`), (m, n) => `Armor ${n.replace(/\s+/g, '')}`],
  [rx(`${B}Égide\\s*([+-]\\s*\\d+)`), (m, n) => `Ward ${n.replace(/\s+/g, '')}`],
  [rx(`${B}(?:recarga|rec\\.?)\\s+(\\d+)`), (m, n) => `re ${n}`],
  [rx(`${B}energizad[oa]\\s+(\\d+)`), (m, n) => `powered ${n}`],
  [rx(`${B}bolso\\s+(\\d+)`), (m, n) => `pocket ${n}`],
  [rx(`${B}carga\\s+(\\d+)`), (m, n) => `carry ${n}`],
  [rx(`${B}N(\\d+)${E}`, 'gu'), (m, n) => `L${n}`],
  [rx(`${B}uso único${E}`), 'single use'],
  [rx(`${B}duas mãos${E}`), 'two-handed'],
  [rx(`${B}arremess(?:ável|ado|o)${E}`), 'thrown'],
  [rx(`${B}área (pequena|média|grande)${E}`), (m, s) => `${{ pequena: 'small', média: 'medium', grande: 'large' }[s.toLowerCase()]} area`],
  [rx(`${B}(?:por|\\/)\\s*(semana|dia|dose)${E}`), (m, w) => `/${{ semana: 'week', dia: 'day', dose: 'dose' }[w.toLowerCase()]}`],
  [rx(`${B}grátis${E}`), 'free'],
  [rx(`${B}alcance\\s+(${keysOf(RANGE)})${E}`), (m, r) => `${RANGE[r.toLowerCase()]} range`],
  [rx(`${B}(${keysOf(RANGE)})\\s+alcance${E}`), (m, r) => `${RANGE[r.toLowerCase()]} range`],
  [rx(`${B}muito curto${E}`), 'v. short'],
  [rx(`${B}(${keysOf(RANGE)})${E}`), (m, r) => RANGE[r.toLowerCase()]],
  // Resistances: half / minimum / double damage from, immune to, resists
  [rx(`${B}(?:metade\\s+(?:do|de)\\s+dano|meio dano)\\s+(?:de|contra)\\s+([^.;!?]+)`), (m, l) => `half damage from ${andOr(l)}`],
  [rx(`${B}dano\\s+mínimo\\s+(?:de|contra)\\s+([^.;!?]+)`), (m, l) => `minimum damage from ${andOr(l)}`],
  [rx(`${B}(?:o\\s+)?dobro\\s+de\\s+dano\\s+de\\s+([^.;!?]+)`), (m, l) => `double damage from ${andOr(l)}`],
  // Damage against creature tags: "causa dano em dobro contra fadas e gatos"
  [rx(`${B}(?:causa\\s+|faz\\s+)?(?:o\\s+)?(dobro|triplo)\\s+de\\s+dano\\s+(?:a|à|às|aos|ao|contra|em|n[oa]s?)\\s+([^.;!?]+)`), (m, k, l) => `${k.toLowerCase() === 'dobro' ? 'double' : 'triple'} damage to ${andOr(l)}`],
  [rx(`${B}(?:causa\\s+|faz\\s+)?dano\\s+(?:em\\s+)?(dobro|triplo)\\s+(?:a|à|às|aos|ao|contra|em|n[oa]s?)\\s+([^.;!?]+)`), (m, k, l) => `${k.toLowerCase() === 'dobro' ? 'double' : 'triple'} damage to ${andOr(l)}`],
  [rx(`${B}imun[ea]s?\\s+(?:a|à|às|ao|aos|contra)\\s+([^.;!?]+)`), (m, l) => `immune to ${andOr(l)}`],
  [rx(`${B}imunidade\\s+(?:a|à|às|ao|aos|contra)\\s+([^.;!?]+)`), (m, l) => `immunity to ${andOr(l)}`],
  [rx(`${B}resiste(?:m)?\\s+(?:a|à|às|ao|aos)\\s+([^.;!?]+)`), (m, l) => `resists ${andOr(l)}`],
  [rx(`${B}resistência\\s+(?:a|à|às|ao|aos|contra)\\s+([^.;!?]+)`), (m, l) => `resistance to ${andOr(l)}`],
  [rx(`${B}não pode(?:m)? ser${E}`), "can't be"],
  [rx(`${B}protege(?:m)?\\s+contra${E}`), 'protects against'],
  [rx(`${B}impede(?:m)?${E}`), 'prevents'],
  // Triggers: "em 16–20", "num 20 natural", "gaste 1 vida para causar +1d6 de dano", "salvaguarda ou"
  [rx(`${B}(?:em|num|com)\\s+(?:um\\s+)?(\\d{1,2})\\s+natural(\\s+ou mais)?`), (m, n, more) => `on a natural ${n}${more ? ' or higher' : ''}`],
  [rx(`${B}(?:em|com)\\s+(\\d{1,2})\\s*([–—-])\\s*(\\d{1,2})`), (m, a, d, b) => `on ${a}${d}${b}`],
  [rx(`${B}gast(?:e|a|ar)\\s+(\\d*d\\d+|\\d+|um|uma)\\s+(?:de\\s+|ponto de\\s+)?(vida|dado heroico|${ABILITY_WORDS})\\s+para(?:\\s+causar)?`), (m, n, what, ...rest) => {
    const amount = NUMBER[n.toLowerCase()] ?? n;
    const thing = what.toLowerCase() === 'vida' ? 'life' : what.toLowerCase() === 'dado heroico' ? 'hero die' : ability(what);
    return `spend ${amount} ${thing} to${/causar/i.test(m) ? ' deal' : ''}`;
  }],
  [rx(`${B}dano\\s+máximo\\s*:`), 'max damage:'],
  [rx(`${B}(?:faça|faz|fazer)?\\s*salvaguarda\\s+ou${E}`), 'save or'],
  [rx(`\\(\\s*salvaguarda\\s+(muito fácil|fácil|difícil|muito difícil)\\s*\\)`), (m, d) => `(${DIFFICULTY[d.toLowerCase()]} save)`],
  [rx(`${B}salvaguarda\\s+(muito fácil|fácil|difícil|muito difícil)${E}`), (m, d) => `${DIFFICULTY[d.toLowerCase()]} save`],
  [rx(`\\(\\s*salvaguarda\\s*\\)`), '(save)'],
  [rx(`${B}salvaguarda\\s+para\\s+metade${E}`), 'save for half'],
  // Durations: "por 1 rodada", "durante uma hora", "por 1d6 rodadas"
  [rx(`${B}(?:por|durante)\\s+(\\d*d\\d+|\\d+|um|uma|dois|duas|três|vários|várias)\\s+(${keysOf(TIME)})${E}`), (m, n, t) => `for ${NUMBER[n.toLowerCase()] ?? n} ${TIME[t.toLowerCase()]}`],
  // Consumables: healing, doses, who it is for
  [rx(`${B}(?:restaura|recupera|cura)\\s+(\\d*d\\d+\\*?(?:\\s*[+-]\\s*\\d+)?|\\d+)\\s+(?:de\\s+|pontos de\\s+)?vida`), (m, n) => `restores ${n} life`],
  [rx(`${B}(?:contém|tem)\\s+(\\d+|duas|dois|três|quatro|cinco|seis)\\s+doses${E}`), (m, n) => `contains ${NUMBER[n.toLowerCase()] ?? n} doses`],
  [rx(`${B}não\\s+(?:é\\s+)?(?:para|serve para)\\s+([^.;!?]+)`), (m, l) => `not for ${andOr(l)}`],
  [rx(`${B}(?:só|apenas|somente|feito)\\s+para\\s+([^.;!?]+)`), (m, l) => `only for ${andOr(l)}`],
  [rx(`${B}alimenta\\s+([^.;!?]+)`), (m, l) => `feeds ${andOr(l)}`],
  // Bonuses: "+3 em todas as salvaguardas", "ganha +1 de armadura", "+1 de força", "for +2", "aumenta sua força em 1"
  [rx(`\\+(\\d+)\\s+(?:de\\s+bônus\\s+)?(?:em|nas|nos|para|a)\\s+(?:todas\\s+as\\s+)?salvaguardas${E}`), (m, n) => `+${n} to all saves`],
  [rx(`\\+(\\d+)\\s+(?:de\\s+bônus\\s+)?(?:em|nas|nos|para)\\s+(?:testes\\s+de\\s+|rolagens\\s+de\\s+)?reaç(?:ão|ões)${E}`), (m, n) => `+${n} to reaction rolls`],
  [rx(`\\+(\\d+)\\s+(?:de\\s+bônus\\s+)?(?:em|na|no|para|à|a)\\s+(defesa|ataques?|dano)${E}`), (m, n, t) => `+${n} to ${{ defesa: 'defense', ataque: 'attack', ataques: 'attacks', dano: 'damage' }[t.toLowerCase()]}`],
  [rx(`${B}(?:ganha|ganhe|concede|dá)\\s+(?:um\\s+)?\\+(\\d+)\\s+(?:de\\s+)?(armadura|égide|defesa|ataque|dano)${E}`), (m, n, t) => `gains +${n} ${{ armadura: 'armor', égide: 'ward', defesa: 'defense', ataque: 'attack', dano: 'damage' }[t.toLowerCase()]}`],
  [rx(`${B}(?:ganha|ganhe)\\s+(\\d+)\\s+(?:de\\s+)?vida\\s+(?:extra\\s+)?por\\s+nível${E}`), (m, n) => `gain ${n} life per level`],
  [rx(`${B}(?:aumenta|aumente)\\s+(?:sua\\s+|seu\\s+|a\\s+)?(${ABILITY_WORDS})\\s+em\\s+(\\d+)`), (m, a, n) => `increase your ${ability(a)} by ${n}`],
  [rx(`${B}(?:reduz|diminui)\\s+(?:sua\\s+|seu\\s+|a\\s+|o\\s+)?(${ABILITY_WORDS})\\s+em\\s+(\\d+)`), (m, a, n) => `reduces ${ability(a)} by ${n}`],
  [rx(`([+-]\\d+)\\s+(?:de\\s+)?(${ABILITY_WORDS})${E}`), (m, n, a) => `${n} ${ability(a)}`],
  [rx(`([+-]\\d+)\\s+(${ABILITY_ABBRS})${E}`), (m, n, a) => `${n} ${ability(a)}`],
  [rx(`${B}(${ABILITY_ABBRS})\\s*([+-]\\d+)`), (m, a, n) => `${ability(a)} ${n}`],
  [rx(`\\+(\\d+)\\s+(?:de\\s+)?vida${E}`), (m, n) => `+${n} life`],
  [rx(`${B}por\\s+nível${E}`), 'per level'],
  [rx(`${B}desvantagem${E}`), 'disadvantage'],
  [rx(`${B}vantagem${E}`), 'advantage'],
  // Speeds, skills, once per…, bonus words
  [rx(`${B}muito\\s+lent[oa]${E}`), 'very slow'],
  [rx(`${B}muito\\s+rápid[oa]${E}`), 'very fast'],
  [rx(`${B}rápid[oa]${E}`), 'fast'],
  [rx(`${B}fica(?:m)?\\s+lent[oa]s?${E}`), 'is slowed'],
  [rx(`${B}lent[oa]${E}`), 'slow'],
  [rx(`${B}uma\\s+vez\\s+por\\s+(rodada|turno|cena|sessão|dia|semana)${E}`), (m, w) => `once per ${{ rodada: 'round', turno: 'turn', cena: 'scene', sessão: 'session', dia: 'day', semana: 'week' }[w.toLowerCase()]}`],
  [rx(`${B}especialista\\s*:`), 'Expert:'],
  [rx(`${B}mestre\\s*:`), 'master:'],
  [rx(`${B}(?:é|és|são|ser)\\s+habilidos[oa]s?\\s+(?:em|com)${E}`), 'are skilled at'],
  [rx(`\\+(\\d+)\\s+de\\s+bônus${E}`), (m, n) => `+${n} bonus`],
  // Damage: "1d6 de dano", "dano de fogo", "dano"
  [rx(`(\\d*d\\d+\\*?(?:\\s*[+-]\\s*\\d+)?)\\s+de\\s+dano(?:\\s+(?:de\\s+)?(${DAMAGE_WORDS}))?${E}`), (m, d, t) => `${d}${t ? ` ${DAMAGE_TYPES[t.toLowerCase()]}` : ''} damage`],
  [rx(`${B}dano\\s+(?:de\\s+)?(${DAMAGE_WORDS})${E}`), (m, t) => `${DAMAGE_TYPES[t.toLowerCase()]} damage`],
  [rx(`${B}dano${E}`), 'damage'],
  [rx(`${B}(${DAMAGE_WORDS})${E}`), (m, t) => DAMAGE_TYPES[t.toLowerCase()]],
  // Conditions and saves
  ...CONDITIONS.map(([pt, en]) => [rx(`${B}(?:${pt})${E}`), en]),
  [rx(`${B}salvaguardas${E}`), 'saves'],
  [rx(`${B}salvaguarda${E}`), 'save'],
  // Rides
  [rx(`${B}(${keysOf(RIDE_WORDS)})${E}`), (m, w) => lower(RIDE_WORDS)(w)],
  // Creature blocks: "Nível: 7 / Vida: 120", "Nível 3 (1d4)  Vida 12"
  [rx(`(^|\\s{2,}|\\/\\s*)(${keysOf(BLOCK_LABELS)})(?=\\s|:)`, 'gmu'), (m, pre, w) => `${pre}${BLOCK_LABELS[w]}`]
];

/** Does the text read as Portuguese (more pt function words and accents than English ones)? */
export function looksPortuguese(text = '') {
  const s = ` ${String(text).toLowerCase()} `;
  const count = re => (s.match(re) ?? []).length;
  const pt = count(/\s(?:de|do|da|dos|das|e|com|para|uma|um|não|seu|sua|ou|em)\s/g) + count(/[ãõçáéíóúâêô]/g);
  const en = count(/\s(?:the|of|and|with|for|to|a|an|your|or|in|it)\s/g);
  return pt > en;
}

/**
 * Portuguese → the English the parsers read. Returns the new text and the changes made (English →
 * what was written), for fromEnglish(). Text that doesn't read as Portuguese comes back as it was.
 */
export function toEnglish(text = '') {
  const pairs = [];
  if (!looksPortuguese(text)) return { text, pairs };
  let out = String(text);
  for (const [re, to] of RULES) {
    out = out.replace(re, (...args) => {
      const match = args[0];
      const groups = args.slice(1, -2).filter(g => typeof g !== 'object');
      let en = typeof to === 'function' ? to(match, ...groups) : to;
      // "Curto" → "Short": a capital stays (names and stat cells are read by their capitals)
      if (/^\p{Lu}/u.test(match.trimStart()) && /^\p{Ll}/u.test(en)) en = en[0].toUpperCase() + en.slice(1);
      if (en !== match) pairs.push([en, match]);
      return en;
    });
  }
  return { text: out, pairs };
}

// The text fields of a result that hold written words (others are keys: types, features, ranges…)
const TEXT_KEYS = new Set(['name', 'description', 'text', 'overcharge', 'label', 'supply', 'target', 'duration', 'note']);

/** Undo change `i` in a text, except inside the English of an earlier, longer change still there. */
function undo(text, pairs, i) {
  const [en, pt] = pairs[i];
  if (!en || !text.includes(en)) return text;
  const guarded = [];
  for (let j = 0; j < i; j++) {
    const earlier = pairs[j][0];
    if (earlier.length <= en.length || !earlier.includes(en)) continue;
    for (let at = text.indexOf(earlier); at >= 0; at = text.indexOf(earlier, at + 1)) guarded.push([at, at + earlier.length]);
  }
  if (!guarded.length) return text.split(en).join(pt);
  let out = '';
  let from = 0;
  for (let at = text.indexOf(en); at >= 0; at = text.indexOf(en, at + en.length)) {
    if (guarded.some(([a, b]) => at >= a && at + en.length <= b)) continue;
    out += text.slice(from, at) + pt;
    from = at + en.length;
  }
  return out + text.slice(from);
}

/** Put back what was written (Portuguese) in the text fields of a result, deep. */
function restore(value, pairs, key = '', parent = '') {
  if (typeof value === 'string') {
    const isText = TEXT_KEYS.has(key) || (key === 'range' && parent === 'power');
    if (!isText) return value;
    let out = value;
    // last change first: a phrase changed again later ("metade do dano de fogo" → "half damage from
    // fogo" → "… from fire") comes back step by step. A word is not put back inside an earlier
    // phrase that is already whole again ("save" inside "save for half")
    for (let i = pairs.length - 1; i >= 0; i--) out = undo(out, pairs, i);
    return out;
  }
  if (Array.isArray(value)) return value.map(v => restore(v, pairs, key, parent));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = restore(v, pairs, k, key);
    return out;
  }
  return value;
}

/**
 * A tag read from Portuguese ("vampiro", "mortos-vivos") → the system's tag (vampire, undead), by its
 * pt-BR name; one that is not known stays as it was.
 */
function tagFromPortuguese(tag) {
  const spaced = String(tag).replace(/-/g, ' ');
  const singular = spaced.split(' ').map(w => w.replace(/(?:es|s)$/, '')).join(' ');
  return PT_TAGS[spaced] ?? PT_TAGS[singular] ?? PT_TAGS[`${singular}o`] ?? tag;
}

/** The tag lists of an item or actor: their Portuguese tags as the system's. */
function systemTags(data) {
  const system = data?.system;
  if (!system) return data;
  const map = list => (Array.isArray(list) ? [...new Set(list.map(tagFromPortuguese))] : list);
  if (system.damage_vs?.tags) system.damage_vs.tags = map(system.damage_vs.tags);
  if (system.use?.tags) system.use.tags = map(system.use.tags);
  if (system.use?.except_tags) system.use.except_tags = map(system.use.except_tags);
  if (system.tags) system.tags = map(system.tags);
  for (const item of data.items ?? []) systemTags(item);
  return data;
}

/** The parsed results with the written Portuguese back in their names and descriptions. */
export function fromEnglish(results, pairs) {
  if (!pairs?.length) return results;
  return results.map(result => ({ ...result, data: systemTags(restore(result.data, pairs)) }));
}
