#!/usr/bin/env node
/**
 * Checks the generated animation pack before release (the same idea as D&D5e Animations'
 * check-autorec): labels, menus, paths, duplicates and, when a JB2A module folder is given, that
 * every animation exists in its Sequencer database.
 *
 *   node tools/check-animations.mjs
 *   JB2A_PATH=/path/to/JB2A_DnD5e node tools/check-animations.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACK = path.join(ROOT, 'module', 'integrations', 'presets', 'wtf-autorec.json');
const SOUNDS = path.join(ROOT, 'module', 'integrations', 'presets', 'wtf-sounds.json');
const MENUS = new Set(['melee', 'range', 'ontoken', 'templatefx', 'aefx', 'aura', 'preset']);

const problems = [];
const warnings = [];
const pack = JSON.parse(fs.readFileSync(PACK, 'utf8'));
if (!pack.version || typeof pack.version !== 'string') problems.push('pack.version is missing');
if (!pack.entries || typeof pack.entries !== 'object') problems.push('pack.entries is missing');

const allLabels = new Map();
let count = 0;
for (const [menu, entries] of Object.entries(pack.entries ?? {})) {
  if (!MENUS.has(menu)) problems.push(`unknown menu "${menu}"`);
  if (!Array.isArray(entries)) {
    problems.push(`menu "${menu}" is not an array`);
    continue;
  }
  const labels = new Set();
  for (const entry of entries) {
    count++;
    const where = `${menu} / ${entry.label ?? '(no label)'}`;
    if (!entry.label) problems.push(`${where}: no label`);
    if (entry.menu !== menu) problems.push(`${where}: menu field is "${entry.menu}"`);
    if (!entry.path || !entry.path.startsWith('jb2a.'))
      problems.push(`${where}: animation path "${entry.path}" is not a JB2A path`);
    if (!entry.primary?.video?.customPath) problems.push(`${where}: no primary.video.customPath`);
    if (entry.primary?.video?.customPath !== entry.path)
      problems.push(`${where}: customPath and path differ`);
    if (entry.primary?.video?.enableCustom !== true)
      problems.push(`${where}: enableCustom is not true`);
    const key = `${entry.label ?? ''}`.replace(/\s+/g, '').toLowerCase();
    if (labels.has(key)) problems.push(`${where}: duplicate label in the menu`);
    labels.add(key);
    if (allLabels.has(key) && allLabels.get(key) !== menu)
      warnings.push(`${where}: same label in ${allLabels.get(key)} and ${menu}`);
    else allLabels.set(key, menu);
  }
}

// Optional: validate every path against a local JB2A module's Sequencer database
const jb2aPath = process.env.JB2A_PATH;
let checkedPaths = 0;
if (jb2aPath) {
  const dbFile = path.join(jb2aPath, 'scripts', 'jb2a_sequencer.js');
  if (!fs.existsSync(dbFile)) {
    problems.push(`JB2A_PATH has no scripts/jb2a_sequencer.js: ${jb2aPath}`);
  } else {
    const copy = path.join(ROOT, 'tools', '.jb2a_sequencer.tmp.mjs');
    fs.writeFileSync(copy, fs.readFileSync(dbFile));
    const module = await import(`${copy}?t=${Date.now()}`);
    await module.jb2aFreeDatabase('modules');
    const db = module.freeDatabase;
    const has = key => {
      const parts = key.split('.');
      parts.shift();
      let node = db;
      for (const part of parts) {
        if (!node || typeof node !== 'object' || !(part in node)) return false;
        node = node[part];
      }
      return typeof node === 'string';
    };
    for (const entries of Object.values(pack.entries)) {
      for (const entry of entries) {
        checkedPaths++;
        if (!has(entry.path)) problems.push(`${entry.label}: missing from JB2A: ${entry.path}`);
      }
    }
    fs.rmSync(copy, { force: true });
  }
}

// Optional: validate the per-item PSFX overrides against a local PSFX module
const psfxPath = process.env.PSFX_PATH;
if (psfxPath) {
  const dbFile = path.join(psfxPath, 'scripts', 'psfx_sequencer.js');
  if (!fs.existsSync(dbFile)) {
    problems.push(`PSFX_PATH has no scripts/psfx_sequencer.js: ${psfxPath}`);
  } else {
    const copy = path.join(ROOT, 'tools', '.psfx_sequencer.tmp.mjs');
    fs.writeFileSync(copy, fs.readFileSync(dbFile));
    const module = await import(`${copy}?t=${Date.now()}`);
    await module.registerPSFXDatabase('modules/psfx');
    const db = module.psfxDatabase;
    const has = key => {
      const parts = key.split('.');
      parts.shift();
      let node = db;
      for (const part of parts) {
        if (!node || typeof node !== 'object' || !(part in node)) return false;
        node = node[part];
      }
      return Array.isArray(node);
    };
    const sounds = JSON.parse(fs.readFileSync(SOUNDS, 'utf8')).sounds ?? {};
    for (const [name, sound] of Object.entries(sounds)) {
      if (!has(sound)) problems.push(`${name}: missing PSFX sound: ${sound}`);
    }
    fs.rmSync(copy, { force: true });
    console.log(`${Object.keys(sounds).length} item sounds checked`);
  }
}

console.log(`${count} presets · ${pack.version} · ${checkedPaths} paths checked`);
for (const warning of warnings) console.warn(`WARN  ${warning}`);
for (const problem of problems) console.error(`ERROR ${problem}`);
if (problems.length) {
  console.error(
    `\nRESULT: invalid (${problems.length} problem${problems.length === 1 ? '' : 's'})`
  );
  process.exit(1);
}
console.log('RESULT: valid');
