import { crossPlaneVisible, isOtherPlane } from '../helpers/noosphere.mjs';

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
      if (this.controlled || !game.user.isGM) return alpha;
      return isOtherPlane(this.document) ? Math.min(alpha, 0.55) : alpha;
    }
  };
  CONFIG.Token.objectClass = SdmToken;
}

export { SdmToken, SdmTokenDocument };
