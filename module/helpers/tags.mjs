/**
 * Creature tags (SDM.creatureTags): what an actor is — machine, animal, vampire… — written on it,
 * granted by its traits or by the form it is in. A consumable's Use may be limited to the targets with
 * one of its tags.
 */
import { $l10n } from './globalUtils.mjs';

/** Every known tag, by slug: its label in the current language and its axis. */
function tagIndex() {
  const index = new Map();
  for (const [axis, tags] of Object.entries(CONFIG.SDM.creatureTags ?? {})) {
    for (const [slug, key] of Object.entries(tags)) index.set(slug, { slug, axis, label: $l10n(key) });
  }
  return index;
}

/** The known tags, by axis, for the input's list: `[{ key, label, tags: [{ slug, label }] }]`, each
 * axis' tags in the language's alphabetical order. */
export function tagAxes() {
  return Object.entries(CONFIG.SDM.creatureTags ?? {}).map(([axis, tags]) => ({
    key: axis,
    label: $l10n(`SDM.TagAxis.${axis}`),
    tags: Object.entries(tags)
      .map(([slug, key]) => ({ slug, label: $l10n(key) }))
      .sort((a, b) => a.label.localeCompare(b.label, game.i18n.lang))
  }));
}

/** A tag's name in the current language (one that is not known is shown as it was written). */
export function tagLabel(slug) {
  return tagIndex().get(slug)?.label ?? slug;
}

/**
 * What was typed, as a tag: a known slug or its name in the current language become the slug; any
 * other text is kept as a slug of its own (lower case, spaces to dashes).
 */
export function normalizeTag(text) {
  const raw = `${text ?? ''}`.trim();
  if (!raw) return '';
  const typed = raw.toLowerCase();
  for (const [slug, entry] of tagIndex()) {
    if (slug === typed || entry.label.toLowerCase() === typed) return slug;
  }
  return typed.replace(/\s+/g, '-');
}

/** What the actor is: its own tags, those of its traits (burdens and the rest give none) and the form's. */
export function tagsOf(actor) {
  const tags = new Set(actor?.system?.tags ?? []);
  // The form it is in (helpers/forms.mjs), while it lasts
  for (const tag of actor?.flags?.sdm?.form?.tags ?? []) tags.add(tag);
  for (const item of actor?.items ?? []) {
    if (item.type !== 'trait') continue;
    for (const tag of item.system?.tags ?? []) tags.add(tag);
  }
  return tags;
}

/** The actor's tags as chips: `{ slug, label, own }` (`own`: written on it, so the player can remove it). */
export function actorTagChips(actor) {
  const own = new Set(actor?.system?.tags ?? []);
  return [...tagsOf(actor)].map(slug => ({ slug, label: tagLabel(slug), own: own.has(slug) }));
}

/** Any set of tags as chips: `[{ slug, label, own: true }]`. */
export function tagChips(tags) {
  return [...(tags ?? [])].map(slug => ({ slug, label: tagLabel(slug), own: true }));
}

/** True when the actor has one of the tags (no tags: anyone). */
export function hasAnyTag(actor, tags = []) {
  const wanted = [...tags];
  if (!wanted.length) return true;
  const own = tagsOf(actor);
  return wanted.some(tag => own.has(tag));
}

/** The paths a sheet may write tags to: the actor's or trait's own, a consumable's targets, an item's
 * damage-against and a trigger's targets (inside the triggers list). */
const TAG_PATHS = [
  'system.tags',
  'system.use.tags',
  'system.use.except_tags',
  'system.damage_vs.tags',
  'system.area.tags',
  'system.power.area_tags',
  'system.form.tags'
];
const isTagPath = path =>
  TAG_PATHS.includes(path) || /^system\.triggers\.\d+\.target_tags$/.test(path) || /^system\.powers\.\d+\.area_tags$/.test(path);

/** Adds (or removes) a tag on a document's list. */
export async function setTag(doc, path, tag, remove = false) {
  if (!doc || !isTagPath(path) || !tag) return;
  const tags = new Set(foundry.utils.getProperty(doc, path) ?? []);
  if (remove) tags.delete(tag);
  else tags.add(tag);
  // Inside a list (a trigger's, an album power's): the whole list is saved, since an update that
  // names one index replaces the list with that one entry
  const inList = path.match(/^(system\.(?:triggers|powers))\.(\d+)\.(\w+)$/);
  if (inList) {
    const [, listPath, index, key] = inList;
    const list = foundry.utils.deepClone(foundry.utils.getProperty(doc._source, listPath) ?? []);
    if (!list[Number(index)]) return;
    list[Number(index)][key] = [...tags];
    await doc.update({ [listPath]: list });
    return;
  }
  await doc.update({ [path]: [...tags] });
}

/** Lowercase without accents: what was typed matches a tag's name in any case ("cabo" → "cabeca"). */
function plainText(value) {
  return `${value ?? ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * The tag inputs of a rendered sheet: Enter (or a comma) adds what was typed, and the known tags that
 * match it are offered in a short list (the whole vocabulary is too long for a native list).
 */
export function bindTagInputs(root, doc) {
  for (const box of root.querySelectorAll('.sdm-tags[data-path]')) {
    const input = box.querySelector('input.sdm-tag-input');
    if (!input || input.dataset.tagBound) continue;
    input.dataset.tagBound = '1';
    const path = box.dataset.path;
    // What the document already has (an actor's: its own and those of its traits)
    const current = () =>
      new Set(path === 'system.tags' && doc?.documentName === 'Actor' ? tagsOf(doc) : foundry.utils.getProperty(doc, path) ?? []);

    let list = null;
    const close = () => {
      list?.remove();
      list = null;
    };
    const add = async tag => {
      input.value = '';
      close();
      if (tag) await setTag(doc, path, tag);
      input.focus();
    };
    // The whole vocabulary (in the language's order, the ones it already has left out), narrowed down
    // to what matches what is being typed
    const suggest = () => {
      close();
      const typed = plainText(input.value);
      const own = current();
      const matches = tagAxes()
        .flatMap(axis => axis.tags)
        .filter(
          tag =>
            !own.has(tag.slug) &&
            (!typed || plainText(tag.label).includes(typed) || plainText(tag.slug).includes(typed))
        )
        .sort((a, b) => a.label.localeCompare(b.label, game.i18n.lang));
      if (!matches.length) return;
      list = document.createElement('ul');
      list.className = 'sdm-tag-suggestions';
      for (const tag of matches) {
        const item = document.createElement('li');
        item.textContent = tag.label;
        // Before the input loses focus (a click on it would close the list first)
        item.addEventListener('mousedown', event => {
          event.preventDefault();
          add(tag.slug);
        });
        list.append(item);
      }
      box.append(list);
    };

    // The list opens on the field (the whole vocabulary) and follows what is typed
    input.addEventListener('focus', suggest);
    input.addEventListener('input', suggest);
    input.addEventListener('blur', () => setTimeout(close, 120));
    input.addEventListener('keydown', async event => {
      if (event.key === 'Escape') {
        close();
        return;
      }
      if (event.key !== 'Enter' && event.key !== ',') return;
      event.preventDefault();
      await add(normalizeTag(input.value));
    });
  }
}
