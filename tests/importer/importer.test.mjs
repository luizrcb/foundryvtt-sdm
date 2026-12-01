/**
 * Importer parser checks (plain Node, no Foundry): node tests/importer/importer.test.mjs
 * Fixtures are short excerpts pasted from the books, in both copy shapes (flowing and layout).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseImport } from '../../module/importer/index.mjs';
import { toFormula } from '../../module/importer/tokens.mjs';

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
  assert.equal(byName(r, 'Burdenbeast Whip').system.default_ability, 'str');
  assert.equal(byName(r, 'Wrench Hammer').system.weapon.damage.type, 'blunt');
});

check('Vastlands Long Ago weapons (wrapped cells)', () => {
  const r = parseImport(fixture('vlg-longago'), 'weapon');
  assert.deepEqual(r.map(x => x.data.name), ['Access Flenser', 'Agon Whip', 'Arzax Lance', 'Black City Blade']);
  const flenser = byName(r, 'Access Flenser');
  assert.ok(['attune', 'oldtech', 'subdual', 'replenish'].every(f => flenser.system.features.includes(f)));
  assert.equal(flenser.system.default_ability, 'tho');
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
  assert.equal(byName(r, 'Escapist').system.skill.rank, 1);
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

check('Creature shorthand', () => {
  const r = parseImport('violet detectives (L2, educated, physick) with fine white cats (L3, aristocratic, vicious)', 'npcShorthand');
  assert.deepEqual(r.map(x => x.data.name), ['Violet detectives', 'Fine white cats']);
  assert.equal(r[1].data.system.life.max, 16);
});

if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
console.log('\nall passed');
