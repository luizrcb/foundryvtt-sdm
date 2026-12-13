import { crossPlaneVisible, isNoosphereToken, isOtherPlane } from '../helpers/noosphere.mjs';
import { hidesLife } from '../helpers/lifeVisibility.mjs';
import { $l10n } from '../helpers/globalUtils.mjs';

/** The tint tokens of the other plane take (the material image keeps its own, multiplied by this). */
const PLANE_TINT = '#b7a8ff';
// Bar attributes that show the physical defense (the mind's defense replaces it in the plane)
const DEFENSE_BARS = ['defense', 'system.defense'];

/**
 * Token classes for the Noosphere (H14, helpers/noosphere.mjs): the document decides which tokens of
 * the other plane are drawn (the controlled token's senses), and the placeable draws those tokens as
 * the mind sees them (no light or walls) and leaves them to the Referee's view, ghosted.
 *
 * Registered in init: CONFIG.Token.documentClass and CONFIG.Token.objectClass are replaced with the
 * subclasses below.
 */

let SdmTokenDocument = null;
let SdmToken = null;
let SdmTokenHUD = null;

/** A level passed by id, or the Level itself. */
function levelDoc(token, level) {
  if (typeof level === 'string') return token?.parent?.levels?.get(level) ?? null;
  return level ?? null;
}

export function registerNoosphereTokenClasses() {
  const BaseDocument = CONFIG.Token.documentClass;
  SdmTokenDocument = class extends BaseDocument {
    /** @override Native same-level / visible-level rules first, then the other plane's tokens (the senses). */
    includedInLevel(level) {
      if (super.includedInLevel(level)) return true;
      return crossPlaneVisible(this, levelDoc(this, level));
    }
  };
  CONFIG.Token.documentClass = SdmTokenDocument;

  const BaseToken = CONFIG.Token.objectClass;
  SdmToken = class extends BaseToken {
    /** @override A token of the other plane is seen by the mind: no light, no walls, just the sense. */
    get isVisible() {
      this.detectionFilter = null;
      const token = this.document;
      if (!canvas?.level || !isOtherPlane(token)) return super.isVisible;
      if (this.isPreview) return true;
      if (this._preview?._previewType === 'config') return false;
      if (this.controlled) return true;
      if (this.isFilteredOut) return false;
      // The Referee sees both planes; the players, what the sense reaches
      return !(token.hidden && !game.user.isGM);
    }

    /** @override A token of the other plane is seen, not handled (no click, no drag, no target). */
    get isInteractable() {
      if (isOtherPlane(this.document) && !game.user.isGM) return false;
      return super.isInteractable;
    }

    /** @override The Referee's view: the other plane's tokens are fainter, so the plane in front is clear. */
    _getTargetAlpha() {
      const alpha = super._getTargetAlpha();
      if (this.controlled) return alpha;
      return isOtherPlane(this.document) ? Math.min(alpha, 0.6) : alpha;
    }

    /** @override A token of the other plane is dreamt, not there: ghosted and violet. */
    _refreshMesh() {
      super._refreshMesh();
      if (!isOtherPlane(this.document)) return;
      const own = this.document.texture?.tint ?? '#ffffff';
      if (this.mesh) this.mesh.tint = Color.multiply(Color.from(own), Color.from(PLANE_TINT));
    }

    /** @override The small label above the token says which plane it is in (with its elevation). */
    _getTooltipText() {
      const base = super._getTooltipText();
      if (!isOtherPlane(this.document)) return base;
      const plane = $l10n(isNoosphereToken(this.document) ? 'SDM.Noosphere.TokenHint' : 'SDM.Noosphere.HylosphereHint');
      return base ? `${base} · ${plane}` : plane;
    }
  };
  CONFIG.Token.objectClass = SdmToken;

  // The Token HUD shows the mind's defense in place of the body's while the token is in the plane
  const BaseHUD = CONFIG.Token.hudClass;
  SdmTokenHUD = class extends BaseHUD {
    /** @inheritDoc */
    async _prepareContext(options) {
      const context = await super._prepareContext(options);
      const token = this.document;
      // Foes (a shared screen): the HUD shows no life number either (the band's words take its place)
      if (hidesLife(token.actor, token)) {
        if (context.bar1Data?.attribute === 'life') context.displayBar1 = false;
        if (context.bar2Data?.attribute === 'life') context.displayBar2 = false;
      }
      if (!isNoosphereToken(token)) return context;
      const mental = Number(token.actor?.system?.mental_defense);
      if (!Number.isFinite(mental)) return context;
      for (const key of ['bar1Data', 'bar2Data']) {
        const bar = context[key];
        if (!bar || bar.type === 'none' || !DEFENSE_BARS.includes(bar.attribute)) continue;
        // Read only: the mental defense is derived (the HUD input cannot change it)
        context[key] = { ...bar, value: mental, editable: false };
      }
      return context;
    }
  };
  CONFIG.Token.hudClass = SdmTokenHUD;
}

export { SdmToken, SdmTokenDocument, SdmTokenHUD };
