/**
 * Importer parser checks (plain Node, no Foundry): node tests/importer/importer.test.mjs
 * Fixtures keep the layout of text pasted from the books (flowing and layout copies), with names,
 * numbers and the rule words the parsers read; the rest of the prose is replaced by filler words.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseImport } from '../../module/importer/index.mjs';
import { parseCost, parseSize, toFormula } from '../../module/importer/tokens.mjs';
import { damageVsFromText, meleeModeFromText } from '../../module/importer/gear.mjs';
import { immunitiesFromText } from '../../module/importer/effects.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = name => readFileSync(join(here, 'fixtures', `${name}.txt`), 'utf8');
const byName = (results, name) => results.find(r => r.data.name === name)?.data;
let failures = 0;
const check = (label, fn) => {
  try { fn(); console.log(`ok   ${label}`); }
  catch (error) { failures++; console.log(`FAIL ${label}\n     ${error.message}`); }
};

check('dice: explode and multiply', () => {
  assert.equal(toFormula('1d6*'), '1d6x');
  assert.equal(toFormula('1d6 x4'), '1d6*4');
  assert.equal(toFormula('2d4*+1'), '2d4x+1');
  assert.equal(toFormula('1d20+1d6+12'), '1d20+1d6+12');
});

check('No decimals: broken numbers round up', () => {
  assert.equal(parseCost('€19.95').value, 20);
  assert.equal(parseCost('€3.5k').value, 3500);
  assert.deepEqual(parseSize('0.5 st'), { value: 1, unit: 'stones' });
  const [oil] = parseImport('Lamp Oil\nBurns long. 0.5 st, €19.95', 'gear', { multiple: false });
  assert.equal(oil.data.system.cost, 20);
  assert.deepEqual(oil.data.system.size, { value: 1, unit: 'stones' });
});

check('OGA weapons (flowing copy)', () => {
  const r = parseImport(fixture('oga-weapons'), 'weapon');
  assert.equal(r.length, 6);
  const bolter = byName(r, 'Aerolith Bolter');
  assert.equal(bolter.system.weapon.damage.base, '1d10');
  assert.equal(bolter.system.weapon.range, 'long');
  assert.equal(bolter.system.replenish.value, 10);
  assert.deepEqual(bolter.system.size, { value: 2, unit: 'stones' });
  assert.equal(bolter.system.cost, 100);
  const blaster = byName(r, 'Blue God Blaster');
  assert.equal(blaster.system.weapon.damage.type, 'necrotic');
  assert.equal(blaster.system.cost, 1000);
});

check('OGA armor and wards', () => {
  const r = parseImport(fixture('oga-armor'), 'armor');
  assert.equal(r.length, 5);
  assert.equal(byName(r, 'Blue Leather Armor').system.armor.value, 2);
  const shield = byName(r, 'Kawada Shield');
  assert.equal(shield.system.armor.value, 1);
  assert.equal(shield.system.ward.value, 1);
});

check('Armor and ward: at least 1, the type by size, a ward-only armor row', () => {
  const r = parseImport(fixture('oga-armor'), 'armor');
  assert.equal(byName(r, 'Crocodile Shoes').system.armor.value, 1);
  assert.equal(byName(r, 'Blue Leather Armor').system.armor.type, 'light');
  const shield = r.find(x => x.data.name === 'Kawada Shield');
  assert.equal(shield.data.system.armor.type, 'small');
  assert.ok(shield.data.system.features.includes('ward'));
  // no armor value and a ward bonus: a ward item, not an armor
  const godflake = r.find(x => x.data.name === 'Godflake Reliquary');
  assert.equal(godflake.data.system.type, 'ward');
  assert.equal(godflake.data.system.ward.value, 2);
  assert.equal(godflake.data.system.ward.type, 'trinket');
  assert.equal(godflake.type, 'ward');
  // medium and heavy by size, and ward types
  const [plate] = parseImport('Test Plate\nArmor +6, 3 st, €100', 'armor', { multiple: false });
  assert.equal(plate.data.system.armor.type, 'heavy');
  const [mail] = parseImport('Test Mail\nArmor +4, 2 st, €60', 'armor', { multiple: false });
  assert.equal(mail.data.system.armor.type, 'medium');
  const [mirror] = parseImport('Mirror Ward\nWard +3, 2 st, €30', 'ward', { multiple: false });
  assert.equal(mirror.data.system.ward.type, 'portable');
  const [odd] = parseImport('Odd Ward\nA ward with no bonus printed. 1 st, €5', 'ward', { multiple: false });
  assert.equal(odd.data.system.ward.value, 1);
  assert.equal(odd.data.system.ward.type, 'wearable');
});

check('Feature words the books print (ward, weapon, limited land)', () => {
  const [shield] = parseImport('Storm Shield\nA shield. Armor +2, ward, 1 st, €40', 'armor', { multiple: false });
  assert.deepEqual(shield.data.system.features, ['ward']);
  const [targe] = parseImport('Hard Targe\nArmor +3, weapon, 1 st, €90', 'armor', { multiple: false });
  assert.deepEqual(targe.data.system.features, ['weapon']);
  const [lantern] = parseImport('Jade Lantern\nWard +2, limited land, 1 sp, €20', 'ward', { multiple: false });
  assert.deepEqual(lantern.data.system.features, ['limited_land']);
});

check('A row copied mid-table keeps its stats, price and type word', () => {
  const text = '5 Clockwork Exo Configurable plantation exo-skeleton. Double skill bonus when performing\nheavy labor. Armor +4, +3 strength, heavy, powered 6, 3 st.\n2,995 albs\n(€159.95)';
  for (const multiple of [false, true]) {
    const rows = parseImport(text, 'armor', { multiple });
    assert.equal(rows.length, 1);
    const exo = rows[0].data.system;
    assert.equal(rows[0].data.name, 'Clockwork Exo');
    assert.equal(exo.armor.value, 4);
    assert.equal(exo.armor.type, 'heavy');
    assert.equal(exo.armor.powered.max_charges, 6);
    assert.deepEqual(exo.size, { value: 3, unit: 'stones' });
    assert.equal(exo.cost, 160);
    assert.ok(rows[0].warnings.includes('localCurrency'));
    assert.equal(rows[0].data.effects[0].system.changes[0].key, 'system.abilities.str.bonus');
    assert.equal(rows[0].data.effects[0].system.changes[0].value, 3);
    assert.ok(!exo.description.includes('albs'));
  }
  // the row's own type word wins over the size
  const [light] = parseImport('Test Rig\nArmor +2, light, 3 st, €9', 'armor', { multiple: false });
  assert.equal(light.data.system.armor.type, 'light');
  const [ward] = parseImport('Test Ward\nWard +2, bulky, 1 st, €9', 'ward', { multiple: false });
  assert.equal(ward.data.system.ward.type, 'bulky');
});

check('Resistances from the description', () => {
  const armor = parseImport(fixture('oga-armor'), 'armor');
  assert.deepEqual([...byName(armor, 'Cloak of Scales').system.resistances.half].sort(), ['fire', 'radiant']);
  const [helm] = parseImport('Lead Helm\nImmunity to radiation and poison. 2 st, €80', 'armor', { multiple: false });
  assert.deepEqual([...helm.data.system.resistances.immune].sort(), ['poison', 'radiant']);
  const [plate] = parseImport('Test Plate\nMinimum damage from blunt. 3 st, €90', 'armor', { multiple: false });
  assert.deepEqual(plate.data.system.resistances.minimum, ['blunt']);
  const [vest] = parseImport('Test Vest\nDouble damage from slashing. 1 st, €10', 'armor', { multiple: false });
  assert.deepEqual(vest.data.system.resistances.double, ['slashing']);
});

check('OGA stat words: ranges, areas, in-sentence damage, damage type, trigger range', () => {
  const [rod] = parseImport('Ziggurat Rod\nLong range, restricted, 3d6 damage, reload 4, 2 st, €750', 'weapon', { multiple: false });
  assert.equal(rod.data.system.weapon.range, 'long');
  assert.equal(rod.data.system.replenish.value, 4);
  assert.ok(rod.data.system.features.includes('restricted'));
  const [pistol] = parseImport('Lignum Pistol\nPistol 10 life, short range, 1d8, 1 st, €85', 'weapon', { multiple: false });
  assert.equal(pistol.data.system.weapon.range, 'short');
  const [sack] = parseImport('Spore Sack\nThrown, small area, single use, 1 st, €10', 'weapon', { multiple: false });
  assert.deepEqual(sack.data.system.area, { value: 'small' });
  assert.ok(sack.data.system.features.includes('throwing'));
  assert.ok(sack.data.system.features.includes('consumable'));
  const [grenade] = parseImport('Force Grenade\nIt explodes dealing 2d4* damage to all nearby. €60', 'weapon', { multiple: false });
  assert.equal(grenade.data.system.weapon.damage.base, '2d4x');
  assert.deepEqual(grenade.data.system.area, { value: 'small' });
  // no size printed: 1 stone
  assert.deepEqual(grenade.data.system.size, { value: 1, unit: 'stones' });
  // a blade named in the sentence is slashing; "double damage to" a creature tag
  const [fairy] = parseImport("Fairy's Death\nThis illegal glass blade deals double damage to fairies and cats. Close, 1d6, concealed, 5 sp, €350", 'weapon', { multiple: false });
  assert.equal(fairy.data.system.weapon.damage.type, 'slashing');
  assert.deepEqual([...fairy.data.system.damage_vs.tags], ['fairy', 'cat']);
  assert.equal(fairy.data.system.damage_vs.multiplier, 2);
  // "can be concealed"
  const [knife] = parseImport('Chitin Knife\nCan be concealed in a body. Close, 1d4+1, 5 sp, €20', 'weapon', { multiple: false });
  assert.ok(knife.data.system.features.includes('concealed'));
  const [circlet] = parseImport('Groom Breaker\nDeals non-lethal psychic damage to mammals. Short, 1d8, 2 sp, €250', 'weapon', { multiple: false });
  assert.equal(circlet.data.system.weapon.damage.type, 'psychic');
  const [whip] = parseImport('Cad Whip\nStuns for 1 round on 16–20. Reach, 1d6, 5 sp, €500', 'weapon', { multiple: false });
  assert.deepEqual(whip.data.system.triggers[0], {
    roll: 'attack', condition: 'naturalAtLeast', value: '16', attack: 'melee',
    text: 'Stuns for 1 round', status: 'stun', status_duration: '1', status_duration_units: 'rounds'
  });
});

check('OGA rides', () => {
  const r = parseImport(fixture('oga-rides'), 'vehicle');
  const felucca = byName(r, 'Pea Felucca');
  assert.equal(felucca.system.level, 1);
  assert.equal(felucca.system.capacity, 2);
  assert.equal(byName(r, 'Flapper Mantoid').system.cost, 3500);
});

check('OGA consumables (two-line names)', () => {
  const r = parseImport(fixture('oga-cons'), 'consumable');
  assert.ok(byName(r, 'Oldsettler Oathmeal'));
  assert.ok(byName(r, 'Scavvie Skewers').system.features.includes('consumable'));
});

check('Vastlands melee (layout copy)', () => {
  const r = parseImport(fixture('vlg-melee'), 'weapon');
  assert.equal(r.length, 8);
  const spear = byName(r, 'Spear');
  assert.equal(spear.system.weapon.damage.base, '1d6');
  assert.equal(spear.system.weapon.damage.versatile, '1d8');
  assert.ok(spear.system.features.includes('throwing'));
  // the "str or agi" column is the attack ability, not a damage bonus: the field stays empty
  assert.equal(byName(r, 'Burdenbeast Whip').system.default_ability, undefined);
  assert.equal(byName(r, 'Wrench Hammer').system.weapon.damage.type, 'blunt');
});

check('Vastlands Long Ago weapons (wrapped cells)', () => {
  const r = parseImport(fixture('vlg-longago'), 'weapon');
  assert.deepEqual(r.map(x => x.data.name), ['Access Flenser', 'Agon Whip', 'Arzax Lance', 'Black City Blade']);
  const flenser = byName(r, 'Access Flenser');
  assert.ok(['attune', 'oldtech', 'subdual', 'replenish'].every(f => flenser.system.features.includes(f)));
  assert.equal(flenser.system.default_ability, undefined);
  assert.equal(byName(r, 'Arzax Lance').system.weapon.damage.base, '1d12x');
  assert.equal(byName(r, 'Black City Blade').system.weapon.damage.ignores, 'resistances');
});

check('Vastlands armor and beasts', () => {
  const armor = parseImport(fixture('vlg-armor'), 'armor');
  assert.deepEqual(byName(armor, 'Riot Pleather Suit').system.features.sort(), ['hot', 'spiked']);
  assert.equal(byName(armor, 'Silk Vest').system.size.value, 0);
  const beasts = parseImport(fixture('vlg-beasts'), 'mount');
  assert.deepEqual(beasts.map(x => x.data.name), ['Biomech (cyberhorse)', 'Burdenbeast (megabison)', 'Wastecourser', 'Destrier (combat steed)']);
  assert.equal(byName(beasts, 'Destrier (combat steed)').system.speed, 1);
});

check('Codex powers', () => {
  const r = parseImport(fixture('codex-powers'), 'power');
  assert.deepEqual(r.map(x => x.data.name), ['Can Trip', 'Tragic Missile', 'Pyreball', 'Arbor Sanctuary', "Usha's Uplift"]);
  const pyre = byName(r, 'Pyreball').system.power;
  assert.equal(pyre.level, 6);
  assert.equal(pyre.roll_formula, '5d6');
  assert.equal(pyre.area_across, 10);
  assert.equal(byName(r, 'Arbor Sanctuary').system.power.duration, 'a night or a day');
  assert.ok(byName(r, "Usha's Uplift").system.power.is_dangerous);
});

check('Traits', () => {
  const r = parseImport(fixture('traits'), 'trait');
  assert.deepEqual(r.map(x => x.data.name), ['Escapist', 'Friends', 'Pleasant', 'Swift', 'Blessed State', 'Feline Telepathy', 'Expert System', 'Baronial']);
  // as the trait packs keep them: a bonus becomes an effect; an expert ladder makes a skill
  const escapist = r.find(x => x.data.name === 'Escapist').data;
  assert.equal(escapist.effects[0].system.changes[0].key, 'system.all_save_bonus');
  assert.equal(escapist.effects[0].system.changes[0].value, 3);
  const pleasant = r.find(x => x.data.name === 'Pleasant').data;
  assert.equal(pleasant.system.skill.rank, 1);
  assert.equal(pleasant.effects[0].system.changes[0].value, '2*@item.skill.rank');
  const swift = r.find(x => x.data.name === 'Swift');
  assert.equal(swift.data.system.counters.used.reset_each, 'turn');
  assert.ok(swift.warnings.includes('hasUse'));
});

check('Creature blocks', () => {
  const r = parseImport(fixture('autofac'), 'npc');
  const autofac = byName(r, 'Autofac');
  assert.equal(autofac.system.level, 7);
  assert.equal(autofac.system.life.max, 120);
  assert.equal(autofac.system.bonus, 4);
  assert.equal(autofac.system.damage, '2d12');
  assert.equal(autofac.system.morale, 9);
  assert.equal(byName(r, 'A God in Flesh').system.defense, 19);
  const pan = parseImport(fixture('pan'), 'npc');
  assert.equal(pan[0].data.name, 'Liches');
  assert.equal(pan[0].data.system.defense, 20);
  assert.equal(pan[0].data.system.life.max, 12);
});

check('Creature special abilities become traits', () => {
  const r = parseImport(fixture('catlord'), 'npc');
  const cat = byName(r, 'Cat Lord of the Violet City (Cat)');
  assert.deepEqual(cat.items.map(i => i.name), ['Feline Telepathy', 'Ventriloquism', 'Narcotic Bite']);
  assert.equal(cat.system.defense, 19);
  assert.equal(cat.system.speed, 1);
});

check('Weapon triggers and boosts', () => {
  const r = parseImport(fixture('vlg-longago'), 'weapon');
  const lance = byName(r, 'Arzax Lance');
  assert.equal(lance.system.triggers[0].condition, 'natural');
  assert.equal(lance.system.triggers[0].value, '13');
  assert.equal(lance.system.triggers[0].status, 'stun');
  const flenser = byName(r, 'Access Flenser');
  assert.equal(flenser.system.triggers[0].condition, 'max');
  const oga = parseImport(fixture('oga-weapons'), 'weapon');
  assert.deepEqual(byName(oga, 'B.I.L.I. Truncheon').system.boost, { enabled: true, resource: 'life', cost: '1', extra: '1d6' });
});

check('Ability modifier only when the damage adds it', () => {
  const [plain] = parseImport('Plain Club\nA club. 1d6, 1 st, €2', 'weapon', { multiple: false });
  assert.equal(plain.data.system.default_ability, undefined);
  const [maul] = parseImport('Piezo Maul\nHums when swung. 1d6 + str, 2 st, €50', 'weapon', { multiple: false });
  assert.equal(maul.data.system.weapon.damage.base, '1d6');
  assert.equal(maul.data.system.default_ability, 'str');
  const [sad] = parseImport('Sad Blade\nA blade that adds tho to damage. 1d8, 1 st, €9', 'weapon', { multiple: false });
  assert.equal(sad.data.system.default_ability, 'tho');
});

check('Consumable uses', () => {
  const [you] = parseImport('You Go\nFizzy drink that lets you ignore a burden for a day. Excessive consumption may cause petrification (easy save after 2nd can, medium after 3rd, etc.)!\n€3', 'consumable', { multiple: false });
  assert.deepEqual(you.data.system.use.overdose, { status: 'petrified', after: 1, difficulty: 'easy', escalate: true });
  assert.equal(you.data.effects[0].system.changes[0].key, 'system.burden_penalty_bonus');
  const [oil] = parseImport('Curative Snake Oil\nGeneric venom, toxin, bug, parasite, disease, rash and blister remedy.\n€10', 'consumable', { multiple: false });
  assert.deepEqual(oil.data.system.use.cures, ['poison']);
});

check('OGA weapons (one row per line, several tables, local prices)', () => {
  const r = parseImport(fixture('oga-weapons-inline'), 'weapon');
  assert.equal(r.length, 36);
  assert.ok(r.every(x => !x.warnings.includes('nameGuessed')));
  const groom = byName(r, 'Groom Breaker');
  assert.equal(groom.system.cost, 250);
  assert.equal(groom.system.replenish.value, 3);
  assert.equal(groom.system.weapon.damage.type, 'psychic');
  assert.equal(byName(r, 'Violent Cat Rifle Mk II').system.weapon.damage.base, '2d10');
  assert.equal(byName(r, 'Ziggurat Rod').system.weapon.range, 'long');
  assert.equal(byName(r, 'Aspera Ray').system.weapon.range, 'long');
  assert.equal(byName(r, 'Spore Spray').system.area.value, 'small');
  assert.equal(byName(r, 'Force Grenade').system.weapon.damage.base, '2d4x');
  assert.equal(byName(r, 'Instruction Stone').system.quantity, 12);
  assert.equal(byName(r, 'Thawnette').system.weapon.range, 'short');
  assert.equal(byName(r, 'Long Ago Howler').system.weapon.damage.type, 'sonic');
  // a ranged weapon that works as a club in melee: its melee mode
  const rld = byName(r, 'RLD Revolutionary Novel').system.weapon;
  assert.deepEqual([rld.range, rld.damage.base, rld.damage.type], ['short', '2d4+2', 'piercing']);
  assert.deepEqual(rld.melee, { enabled: true, damage: '1d8', type: 'blunt', label: 'club' });
  assert.equal(byName(r, 'Long Ago Howler').system.weapon.melee, undefined);
  const whip = byName(r, 'Cad Whip').system.triggers[0];
  assert.deepEqual([whip.condition, whip.value, whip.status], ['naturalAtLeast', '16', 'stun']);
  const spice = byName(r, 'Spicegun').system.triggers[0];
  assert.deepEqual([spice.condition, spice.status, spice.status_save, spice.status_duration_units], ['success', 'confused', true, 'rounds']);
});

check('Extra damage tags are singular', () => {
  const r = parseImport(fixture('oga-weapons-inline'), 'weapon');
  const vs = name => byName(r, name).system.damage_vs;
  assert.deepEqual([...vs("Fairy's Death").tags], ['fairy', 'cat']);
  assert.deepEqual([...vs('Rustvolver').tags], ['metal']);
  assert.deepEqual([...vs('Groom Breaker').tags], ['ape']);
  assert.equal(vs('Citizen Knife'), undefined);
  const more = damageVsFromText('triple damage against wolves, elves, glass golems and the undead');
  assert.deepEqual(more, { tags: ['wolf', 'elf', 'glass-golem', 'undead'], multiplier: 3 });
  assert.deepEqual(damageVsFromText('double damage to octopus and mice').tags, ['octopus', 'mouse']);
});

check('OGA armor (one row per line, golems, abbreviations, resistances)', () => {
  const r = parseImport(fixture('oga-armor-inline'), 'armor', { multiple: true });
  assert.equal(r.length, 36);
  const sys = name => byName(r, name).system;
  const eff = name => (byName(r, name).effects?.[0]?.system.changes ?? []).map(c => `${c.key}=${c.value}`);
  assert.ok(byName(r, 'Cloak of Scales'));
  assert.ok(byName(r, 'Spider Collar'));
  assert.deepEqual([sys('Phylake Feathers').armor.value, sys('Phylake Feathers').ward.value], [2, 4]);
  assert.deepEqual([sys('Manambulator').armor.value, sys('Manambulator').armor.type, sys('Manambulator').size.value], [4, 'golem', 7]);
  assert.equal(sys('Peacemaker Archaic Armor').armor.type, 'golem');
  assert.equal(sys('Peacemaker Archaic Armor').armor.cumbersome, true);
  assert.equal(sys('Woody Me™').armor.type, 'golem');
  assert.deepEqual(eff('Woody Me™'), ['system.abilities.str.bonus=2']);
  assert.deepEqual(eff('Corpocrat Uniform'), ['system.abilities.cha.bonus=2']);
  assert.deepEqual(eff('Soft Body'), ['system.abilities.cha.bonus=1', 'system.life.bonus=2']);
  assert.equal(sys('Cad Robes').pocket.value, 4);
  assert.deepEqual([...sys('Vulcanized Suit').resistances.immune], ['electric']);
  assert.deepEqual([...sys("Steppe 'breaker").resistances.half], ['energy']);
  assert.equal(sys('Spore Mask').use, undefined);
  assert.equal(sys('Géant Bark Skin').use, undefined);
  assert.equal(sys('Phylake Feathers').use.harm, '1d4');
  assert.ok(sys('Fairy Fur Boots').features.includes('restricted'));
  // conditions the wearer can't get
  assert.deepEqual(sys('Truebrass Ring').immunities, ['poison']);
  assert.deepEqual(sys('Spore Mask').immunities, ['poison']);
  assert.equal(sys('Moss Hat').immunities, undefined);
});

check('OGA food (tables glued on one line, local prices, penalties)', () => {
  const r = parseImport(fixture('oga-food-inline'), 'consumable', { multiple: true });
  assert.equal(r.length, 36);
  assert.equal(byName(r, 'Goldrhyme Pasta').system.cost, 15);
  assert.ok(byName(r, 'Woodoola'));
  assert.equal(byName(r, 'Warm Nutrislurry').system.cost, 0);
  assert.ok(!byName(r, 'Human Kibble').system.description.includes('mlbs'));
  const slurry = byName(r, 'Pet Slurry');
  assert.equal(slurry.system.use.life, '1d6');
  assert.deepEqual(slurry.effects[0].system.changes.map(c => `${c.key}=${c.value}`), ['system.abilities.tho.bonus=-1']);
  // doses as charges, and who it is for
  assert.deepEqual(byName(r, 'Vampire Wine').system.charges, { value: 3, max: 3 });
  assert.deepEqual(byName(r, 'Bloodwine').system.charges, { value: 3, max: 3 });
  assert.deepEqual([...byName(r, 'Leech').system.use.tags], ['vampire']);
  assert.deepEqual([...byName(r, 'Instruction').system.use.tags], ['zombie', 'post-mortal']);
  const tonic = parseImport('Not for constructs or golems. Restores 1d6 life.', 'consumable', { multiple: false })[0].data.system.use;
  assert.deepEqual([...tonic.except_tags], ['construct', 'golem']);
});

check('OGA souvenirs (a row with no number, wards among gear, rules verbs)', () => {
  const r = parseImport(fixture('oga-souvenirs-inline'), 'gear', { multiple: true });
  assert.equal(r.length, 64);
  assert.ok(byName(r, 'Humanhead Steer'));
  assert.ok(byName(r, 'Hollow Compass'));
  assert.equal(byName(r, 'Gray Sponge').system.cost, 225);
  assert.equal(byName(r, 'Aerolith Belt Buckle').system.type, 'ward');
  const skull = byName(r, 'Singing Dreamskull');
  assert.deepEqual([skull.system.type, skull.system.ward.value], ['ward', 2]);
  assert.deepEqual(byName(r, 'Voting Parasite').system.size, { value: 5, unit: 'soaps' });
  assert.ok(byName(r, 'Amusebox'));
  // restricted, area, glowing; gear that costs life to use (kept, like the Field Glove)
  for (const name of ['Undead Cheese', 'Hydrated Fleshbag', 'Precad Pamphlets', 'Shipsilk']) assert.ok(byName(r, name).system.features.includes('restricted'), name);
  assert.deepEqual(byName(r, 'Ectoplasmifactor').system.area, { value: 'small' });
  assert.ok(byName(r, 'Crystal Heart').system.features.includes('glowing'));
  assert.deepEqual(byName(r, 'Humanhead Steer').system.use, { harm: '1', keep: true, self: true, duration: { value: 1, units: 'hours' } });
  const fog = byName(r, 'Fogwhistle').system;
  assert.deepEqual([fog.area.value, fog.use.harm, fog.use.self], ['small', '1', false]);
  assert.equal(byName(r, 'Hollow Compass').system.use.harm, '1');
  // life it holds or gives is not a cost
  assert.equal(byName(r, "Miller's Mud").system.use, undefined);
  assert.equal(byName(r, 'Artificial Watertick').system.use, undefined);
  assert.equal(byName(r, 'Poncho Keychain').system.immunities, undefined);
});

check('OGA rides: mounts and vehicles in one table', () => {
  const r = parseImport(fixture('oga-rides-inline'), 'ride', { multiple: true });
  assert.equal(r.length, 24);
  const kind = name => r.find(x => x.data.name === name)?.type;
  for (const name of ['Arbreapart Spider', 'Goalsie', 'Solar Steed', 'Skitterloose', 'Automule', 'Wall Crab', 'Flapper Mantoid']) assert.equal(kind(name), 'mount', name);
  for (const name of ['Bamboo Bike', 'Corpsedrinker', 'Autorickshaw', 'Dieseler Discus', 'Envoy Pod', 'Golem Bus', 'Pea Felucca', 'Vortex Kite']) assert.equal(kind(name), 'vehicle', name);
  const discus = byName(r, 'Dieseler Discus');
  assert.deepEqual([discus.system.level, discus.system.capacity, discus.system.cost], [3, 4, 400]);
  assert.ok(discus.system.description.includes('€300'));
  assert.deepEqual([byName(r, 'Bloodweb Balloon').system.level, byName(r, 'Dust Rover').system.level], [1, 3]);
  assert.equal(byName(r, 'Golem Bus').system.cost, 1200);
  assert.equal(byName(r, 'Solar Steed').system.speed, 1);
  assert.deepEqual(byName(r, 'Flapper Mantoid').system.features, ['flying', 'sentient']);
  assert.equal(byName(r, 'Golem Bus').system.automatic, true);
  // pedalled or self-propelled carts are not pulled
  assert.ok(!byName(r, 'Autorickshaw').system.features.includes('cart'));
  assert.ok(!byName(r, 'Bone Tregger').system.features.includes('cart'));
  const pulled = parseImport('1 Hay Wagon Four wheels and a canvas top. L1, carry 6. €40\n2 Ice Sledge Bone runners for the salt flats. L1, carry 3. €25', 'ride');
  assert.deepEqual(pulled.map(x => [x.type, x.data.system.features]), [['vehicle', ['cart']], ['vehicle', ['sled']]]);
});

check('Immunities from the text', () => {
  assert.deepEqual(immunitiesFromText("You can't be stunned or knocked prone."), ['stun', 'prone']);
  assert.deepEqual(immunitiesFromText('Fearless. Nasal filters: nausea immunity.'), ['fear', 'nauseated']);
  assert.deepEqual(immunitiesFromText('Bonus vs charms and nausea.'), []);
  const hat = parseImport('Fear Hat Wearer is immune to fear. Ward +1, 1 st. €10', 'ward', { multiple: false })[0].data.system;
  assert.deepEqual(hat.immunities, ['fear']);
});

check('Melee mode phrases', () => {
  assert.deepEqual(meleeModeFromText('Can be swung as a hammer (1d6).'), { enabled: true, damage: '1d6', type: 'blunt', label: 'hammer' });
  assert.deepEqual(meleeModeFromText('Rifle with its bayonet (1d6) in melee.'), { enabled: true, damage: '1d6', type: 'piercing', label: 'bayonet' });
  assert.deepEqual(meleeModeFromText('A precise oldtech beam-spear. In melee it deals [[/r 1d8]] damage and consumes no charge.'), { enabled: true, damage: '1d8', type: '', label: '' });
  assert.equal(meleeModeFromText('Stuns on natural 20.'), null);
  // a melee weapon has no melee mode
  const knife = parseImport('Knife Works as a club (1d4) in melee. 1d6, 1 sp. €2', 'weapon', { multiple: false })[0].data.system.weapon;
  assert.equal(knife.melee, undefined);
});

check('UVG 2E tables: stats after the name', () => {
  const weapons = parseImport(fixture('uvg2-weapons'), 'weapon');
  assert.equal(weapons.length, 18);
  const w = name => byName(weapons, name).system;
  assert.deepEqual([w('Spear').weapon.damage.base, w('Spear').weapon.damage.versatile, w('Spear').weapon.range], ['1d6', '1d8', 'close']);
  assert.ok(w('Spear').features.includes('throwing'));
  assert.ok(w('Great Rod').features.includes('two_handed'));
  assert.equal(w('Ceramic Mace').weapon.damage.ignores, 'resistances');
  assert.equal(w('Sabre Tooth').weapon.damage.type, 'necrotic');
  assert.ok(byName(weapons, 'Dagger').system.description.startsWith('<p>A cult classic.'));
  assert.equal(w('Neural Whip').triggers[0].status, 'stun');

  const armor = parseImport(fixture('uvg2-armor'), 'armor');
  assert.equal(armor.length, 20);
  const a = name => byName(armor, name).system;
  assert.deepEqual([a('Shield').armor.value, a('Shield').armor.type], [2, 'light']);
  assert.deepEqual([a('Chain Mail').armor.value, a('Chain Mail').armor.type, a('Chain Mail').armor.cumbersome, a('Chain Mail').size.value], [6, 'heavy', true, 3]);
  assert.ok(a('Chain Mail').features.includes('hot'));
  assert.deepEqual(a('Spectral Combat Suit').armor.powered, { max_charges: 6, remaining_charges: 6 });
  assert.ok(a('Watersuit').armor.cumbersome);
  assert.ok(!a('Full Archaic Armor').features.includes('restricted'));

  const gear = parseImport(fixture('uvg2-gear'), 'gear');
  assert.equal(gear.length, 30);
  const g = name => byName(gear, name).system;
  assert.deepEqual(g('Chronometer').size, { value: 1, unit: 'soaps' });
  assert.equal(byName(gear, 'Multi-Auto-Tool').system.size.value, 2);
  assert.deepEqual(g('Nasal Filters').immunities, ['nauseated', 'poison']);
  assert.deepEqual(g('Oldtech Bubble Helmet').immunities, ['blind']);
  assert.deepEqual([...g('UV Lotion').resistances.half], ['radiant']);
  assert.equal(g('Water Purification Pills').quantity, 10);
  assert.ok(!g('Supplies, Premium Basic').features.includes('water'));
  // healing in a gear table: consumables
  assert.equal(gear.find(x => x.data.name === 'Healmachine').type, 'consumable');
  assert.deepEqual([...g('Healmachine').use.tags], ['machine']);

  const rides = parseImport(fixture('uvg2-rides'), 'ride');
  assert.equal(rides.length, 23);
  const r = name => rides.find(x => x.data.name === name);
  assert.deepEqual([r('Porter').type, r('Porter').data.system.level, r('Porter').data.system.capacity, r('Porter').data.system.cost_frequency], ['mount', 1, 2, 'week']);
  assert.deepEqual([r('Zombie Porter').data.system.speed, r('Zombie Porter').data.system.features], [-2, ['undead']]);
  assert.ok(r('Pony, Mule or Camel').data.system.features.includes('grazer'));
  assert.equal(r('Meat Crawler').data.system.speed, -3);
  assert.deepEqual([r('Massive Hauling Wagon').type, r('Massive Hauling Wagon').data.system.supply], ['vehicle', '4 animals']);
  assert.ok(r('Generic Vech, Porcelain or Prismatic Walker'));
  assert.ok(!r('Metal Steed').data.system.features.includes('golem'));
  assert.equal(r('Autogolem').data.system.automatic, true);
});

check('Starting kits and implants', () => {
  const kits = parseImport('1 Traveler Kit 1 sk Bedroll, cookware, rope. €75\n2 Big Kit 2 sk Everything. €150', 'kit');
  assert.deepEqual(kits.map(k => [k.data.system.starting_kit, k.data.system.packed_remaining_items, k.data.system.size.value, k.data.system.size.unit]), [[true, 10, 1, 'stones'], [true, 20, 1, 'stones']]);
  const claws = parseImport('1 Cat Claws (Gauntlet) 1d4 Close 5 sp Counts as an unarmed attack. €50', 'augment')[0];
  assert.deepEqual([claws.type, claws.data.system.type, claws.data.system.weapon.damage.base], ['augment', 'augment', '1d4']);
  assert.ok(claws.data.system.features.includes('weapon'));
});

check('UVG 2E powers', () => {
  const a = parseImport(fixture('uvg2-powers-a'), 'power');
  const b = parseImport(fixture('uvg2-powers-b'), 'power');
  assert.deepEqual([a.length, b.length], [12, 9]);
  const gem = byName(b, 'Gem Bomb').system.power;
  assert.deepEqual([gem.range, gem.target, gem.roll_formula], ['touch', 'gem', '2d6']);
});

check('Powers with the pt-BR markers', () => {
  const r = parseImport('Chicote de Espinhos\nFlagelo da Sebe\nN: 2 Alc: perto Alv: uma criatura Dur: instantâneo\nAçoita o alvo: 1d6 de dano. N: nada.\nSobrecarga: 2d6 de dano.', 'power');
  const p = byName(r, 'Chicote de Espinhos').system.power;
  assert.deepEqual([p.level, p.range, p.target, p.duration, p.roll_formula, p.overcharge_roll_formula], [2, 'perto', 'uma criatura', 'instantâneo', '1d6', '2d6']);
});

check('Portuguese tables (the system pt-BR terms)', () => {
  const w = parseImport('1 Lança de Pesca Ela flutua. Curto, 1d6+1, 1 mochila. €5\n2 Morte das Fadas Esta lâmina causa dano em dobro contra vampiros e gatos. Perto, 1d6, oculto, 5 crt. €1.350\n3 Cassetete Pacificador Gaste 1 vida para causar +1d6 de dano. Perto, 1d6, 1 mochila. €250\n4 Chicote Atordoa por 1 rodada em 16–20. Extensão, 1d6, 5 crt. €500\n5 Arpão Faiscante Dispara dano elétrico. Longo, 1d10, recarga 3, arremessável, 2 mochilas. €15', 'weapon');
  assert.deepEqual(w.map(x => x.data.name), ['Lança de Pesca', 'Morte das Fadas', 'Cassetete Pacificador', 'Chicote', 'Arpão Faiscante']);
  const sys = name => byName(w, name).system;
  assert.deepEqual([sys('Lança de Pesca').weapon.range, sys('Lança de Pesca').size.unit], ['short', 'stones']);
  assert.deepEqual([[...sys('Morte das Fadas').damage_vs.tags], sys('Morte das Fadas').cost], [['vampire', 'cat'], 1350]);
  assert.ok(sys('Morte das Fadas').description.includes('dano em dobro contra vampiros e gatos'));
  assert.equal(sys('Cassetete Pacificador').boost.extra, '1d6');
  assert.equal(sys('Chicote').triggers[0].status, 'stun');
  assert.deepEqual([sys('Arpão Faiscante').weapon.damage.type, sys('Arpão Faiscante').replenish.value, sys('Arpão Faiscante').features.includes('throwing')], ['electric', 3, true]);
  const a = parseImport('1 Capa de Escamas Metade do dano de fogo e radiação. Armadura +1, Égide +1, 1 mochila. €60\n2 Máscara de Esporos Imune a veneno e náusea. Armadura +1, 1 mochila. €40', 'armor', { multiple: true });
  assert.deepEqual([...byName(a, 'Capa de Escamas').system.resistances.half].sort(), ['fire', 'radiant']);
  assert.equal(byName(a, 'Capa de Escamas').system.description, '<p>Metade do dano de fogo e radiação.</p>');
  assert.deepEqual(byName(a, 'Máscara de Esporos').system.immunities, ['poison', 'nauseated']);
  const c = parseImport('1 Vinho de Vampiro Contém três doses. Só para vampiros. Recupera 1d6 de vida. €30', 'consumable', { multiple: true });
  assert.deepEqual([byName(c, 'Vinho de Vampiro').system.use.life, [...byName(c, 'Vinho de Vampiro').system.use.tags]], ['1d6', ['vampire']]);
  const r = parseImport('1 Mula Velha Animal teimoso de quatro pernas. N2, carga 3. €40\n2 Carroça de Feno Quatro rodas e uma lona. N1, carga 6. €40', 'ride');
  assert.deepEqual(r.map(x => [x.type, x.data.system.level, x.data.system.capacity]), [['mount', 2, 3], ['vehicle', 1, 6]]);
  const n = parseImport('Gato Guardião\nNúmero: 1\nNível: 1 / Vida: 9 (+2 por nível)\nDefesa: 19\nMovimento: Rápido.\nMoral: 5\nAtaque: Mordida. +6 de bônus, 1d3 de dano.', 'npc')[0].data.system;
  assert.deepEqual([n.level, n.life.max, n.defense, n.speed, n.morale, n.bonus, n.damage], [1, 9, 19, 1, 5, 6, '1d3']);
  const t = parseImport('1.   Escapista. Você é habilidoso em fugir. Isso é +3 de bônus em todas as salvaguardas.\n2.   Veloz. Uma vez por turno, você pode se mover de novo.', 'trait');
  assert.equal(byName(t, 'Escapista').effects[0].system.changes[0].key, 'system.all_save_bonus');
  assert.equal(byName(t, 'Veloz').system.counters.used.reset_each, 'turn');
  // English is left as it was
  assert.equal(parseImport('Long Spear\nA long spear for the brave. Close, 1d8, 1 st. €10', 'weapon', { multiple: false })[0].data.system.description, '<p>A long spear for the brave.</p>');
});

check('Creature shorthand', () => {
  const r = parseImport('violet detectives (L2, educated, physick) with fine white cats (L3, aristocratic, vicious)', 'npcShorthand');
  assert.deepEqual(r.map(x => x.data.name), ['Violet detectives', 'Fine white cats']);
  assert.equal(r[1].data.system.life.max, 16);
});

if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
console.log('\nall passed');
