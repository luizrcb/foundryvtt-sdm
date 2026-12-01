import { $fmt, $l10n } from '../../helpers/globalUtils.mjs';

/**
 * Delete every region of the viewed scene that is on the viewed level (core's includedInLevel: one
 * listed on it, or on every level), after the Referee confirms. Aura regions are left: the auras would
 * draw them again at once. Lingering areas take their lights and effects with them (helpers/areas.mjs).
 */
export async function clearRegions() {
  if (!game.user.isGM) return;
  const scene = canvas?.scene;
  if (!scene) return ui.notifications.warn($l10n('SDM.ClearRegionsNoScene'));
  const level = canvas.level ?? null;
  const regions = scene.regions.filter(
    region => !region.getFlag('sdm', 'auraRegion') && (!level || region.includedInLevel(level))
  );
  if (!regions.length) return ui.notifications.info($l10n('SDM.ClearRegionsNone'));
  const where = level?.name ? `${scene.name} · ${level.name}` : scene.name;
  const confirmed = await foundry.applications.api.DialogV2.confirm({
    window: { title: $l10n('SDM.ClearRegionsTitle'), icon: 'fa-solid fa-eraser' },
    content: `<p>${foundry.utils.escapeHTML($fmt('SDM.ClearRegionsConfirm', { count: regions.length, where }))}</p>`,
    rejectClose: false
  });
  if (!confirmed) return;
  await scene.deleteEmbeddedDocuments('Region', regions.map(region => region.id));
  ui.notifications.info($fmt('SDM.ClearRegionsDone', { count: regions.length, where }));
}
