/**
 * Carousing rules: the exploding week's cost, the cash→debt split, the table lookup and the purse
 * used by the casino minigames. Kept separate from the app and the socket so the flow is testable.
 */
import { $l10n, safeEvaluate } from '../../helpers/globalUtils.mjs';
import { removeCashFromActor } from '../../macros/gm/giveCash.mjs';
import { CAROUSING_SETTING } from './settings.mjs';

export const BUILTIN_TABLE_ID = 'violet-city';
export const BUILTIN_TABLE_UUID = 'Compendium.sdm.rolltables.RollTable.CarousingTable01';

/** The table of the example in the rules. It lives in the RollTable compendium; the GM may remove it. */
export const DEFAULT_TABLE = Object.freeze({
  id: BUILTIN_TABLE_ID,
  uuid: BUILTIN_TABLE_UUID,
  name: 'Carousing in the Violet City',
  ability: 'cha',
  costPerDie: 100,
  debtPenalty: -2
});

const abilityIsValid = ability => ability === '' || !!CONFIG.SDM?.abilities?.[ability];

export function cleanTable(raw = {}) {
  const rawAbility = `${raw.ability ?? 'cha'}`;
  const ability = abilityIsValid(rawAbility) ? rawAbility : 'cha';
  const costPerDie = Math.max(1, Math.trunc(Number(raw.costPerDie) || 100));
  const debtPenalty = Number.isFinite(Number(raw.debtPenalty)) ? Math.trunc(Number(raw.debtPenalty)) : -2;
  return {
    id: raw.id || foundry.utils.randomID(),
    uuid: `${raw.uuid ?? ''}`.trim(),
    name: `${raw.name ?? ''}`.trim(),
    ability,
    costPerDie,
    debtPenalty
  };
}

export function carousingConfig() {
  let raw = {};
  try {
    raw = game.settings.get('sdm', CAROUSING_SETTING) ?? {};
  } catch {
    raw = {};
  }
  const seeded = !!raw.seeded;
  let tables = Array.isArray(raw.tables) ? raw.tables.map(cleanTable) : [];
  // Never saved: the built-in table is the default. Once the Referee saves, their list is the truth.
  if (!seeded && !tables.length) tables = [cleanTable(DEFAULT_TABLE)];
  const defaultId = tables.some(table => table.id === raw.defaultId) ? raw.defaultId : tables[0]?.id ?? '';
  return { seeded, tables, defaultId };
}

/** The tables the app may use (a row without a RollTable is still editable but can't be played). */
export function carousingTables() {
  return carousingConfig().tables.filter(table => !!table.uuid);
}

export async function saveCarousingConfig(tables, defaultId) {
  const cleaned = (Array.isArray(tables) ? tables : []).map(cleanTable);
  const id = cleaned.some(table => table.id === defaultId) ? defaultId : cleaned[0]?.id ?? '';
  await game.settings.set('sdm', CAROUSING_SETTING, { seeded: true, tables: cleaned, defaultId: id });
}

export function findTable(tables, id) {
  return tables.find(table => table.id === id) ?? null;
}

export function defaultTable(tables, defaultId) {
  return findTable(tables, defaultId) ?? tables[0] ?? null;
}

export async function resolveTableRow(row) {
  if (!row?.uuid) return null;
  try {
    const document = await fromUuid(row.uuid);
    return document?.documentName === 'RollTable' ? document : null;
  } catch {
    return null;
  }
}

/** 1d6* (exploding) × the table's cost per die. */
export async function rollCost(costPerDie = 100) {
  const roll = new Roll('1d6x');
  await roll.evaluate();
  if (game.dice3d) {
    try {
      await game.dice3d.showForRoll(roll);
    } catch {
      /* 3D dice are optional */
    }
  }
  const chain = roll.dice?.[0]?.results?.map(result => Number(result.result) || 0) ?? [Number(roll.total) || 0];
  const diceTotal = chain.reduce((sum, value) => sum + value, 0);
  return { diceTotal, cost: diceTotal * Math.max(1, Math.trunc(Number(costPerDie) || 100)), chain };
}

/** "6 + 4" for the card and the week panel. */
export function costChainText(chain = []) {
  return (Array.isArray(chain) ? chain : []).join(' + ');
}

/** An abstract purse for the casino: the week's money in chips, not taken from the sheet twice. */
export function carousingPurse(cost) {
  return Math.max(10, Math.round((Number(cost) || 0) / 10));
}

export function actorDebt(actor) {
  const value = safeEvaluate(`${actor?.system?.debt ?? 0}`.trim());
  return Math.trunc(Number(value) || 0);
}

/** The debt penalty only when this week cannot be covered by the character's cash. */
export function debtPenaltyFor(actor, cost, penalty) {
  const cash = Math.max(0, Math.trunc(Number(actor?.getTotalCash?.() ?? 0)));
  return cash < Math.max(0, Math.trunc(Number(cost) || 0)) ? Math.trunc(Number(penalty) || 0) : 0;
}

/**
 * Take what the cash covers and add the rest to debt. Returns what was actually paid each way.
 * The cash removal and the debt update are separate document writes, as the rest of the system's
 * money flows are.
 */
export async function payCarousingCost(actor, cost) {
  const amount = Math.max(0, Math.trunc(Number(cost) || 0));
  const available = Math.max(0, Math.trunc(Number(actor?.getTotalCash?.() ?? 0)));
  const requested = Math.min(available, amount);
  let cash = 0;
  if (requested > 0) {
    const removed = await removeCashFromActor(actor, requested);
    cash = removed === false ? 0 : Math.max(0, Math.trunc(Number(removed) || 0));
  }
  const debt = Math.max(0, amount - cash);
  if (debt > 0) {
    const current = actorDebt(actor);
    await actor.update({ 'system.debt': String(current + debt) });
  }
  return { cash, debt };
}

/** The entries of a carousing table for a total (ranges, not draws: the table is never depleted). */
export async function drawTableEntries(table, total, actor) {
  if (!table) return [];
  const { TextEditor } = foundry.applications.ux;
  const rollData = actor?.getRollData?.() ?? {};
  const results = (table.results ?? []).filter(result => {
    const [min, max] = result.range ?? [];
    return Number(total) >= Number(min) && Number(total) <= Number(max);
  });
  const entries = [];
  for (const result of results) {
    const data = result.toObject?.() ?? result;
    if (data.documentUuid) {
      let img = data.img || '';
      if (!img) {
        try {
          const document = await fromUuid(data.documentUuid);
          img = document?.img ?? '';
        } catch {
          /* the link still works without an image */
        }
      }
      const html = await TextEditor.enrichHTML(`@UUID[${data.documentUuid}]`, {
        secrets: false,
        rollData
      });
      entries.push({ name: data.name || '', html, img });
      continue;
    }
    const text = data.description || data.name || '';
    const html = await TextEditor.enrichHTML(text, { secrets: false, rollData });
    entries.push({ name: data.name || '', html, img: data.img || '' });
  }
  return entries;
}

export function tableLabel(row, table) {
  return row?.name || table?.name || $l10n('SDM.Carousing.NoTable');
}
