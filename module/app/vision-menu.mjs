/**
 * The Vision menu (an experiment): the Token HUD's eye opens the looks this token can switch to — the
 * vision modes its effects and its form give it, plus its own sight — and the choice is a token flag
 * (helpers/vision.mjs), so the Referee's sync applies it. It changes only the look: the senses, the
 * range and the mechanics keep working as the effects ask.
 */
import { $l10n } from '../helpers/globalUtils.mjs';
import { templatePath } from '../helpers/templates.mjs';
import { lookOfToken, lookOptions, setTokenLook } from '../helpers/vision.mjs';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class VisionMenu extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'sdm-vision-menu',
    classes: ['sdm', 'sdm-vision-menu'],
    window: { title: 'SDM.Vision.MenuTitle', resizable: false },
    position: { width: 280, height: 'auto' },
    actions: {
      pick: VisionMenu.#onPick
    }
  };

  static PARTS = {
    menu: { template: templatePath('app/vision/menu') }
  };

  /** One window at a time, for the token it was opened for. */
  static #open = null;

  static open(token) {
    this.#open?.close();
    this.#open = new VisionMenu({ token });
    this.#open.render(true);
    return this.#open;
  }

  constructor(options = {}) {
    super(options);
    this.token = options.token ?? null;
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const active = lookOfToken(this.token);
    context.mine = { active: !active };
    context.looks = lookOptions(this.token).map(look => ({ ...look, active: look.mode === active }));
    return context;
  }

  /** @this {VisionMenu} */
  static async #onPick(event, target) {
    const token = this.token;
    if (!token || (!token.isOwner && !game.user.isGM)) return;
    const mode = target.dataset.mode === 'own' ? '' : target.dataset.mode;
    await setTokenLook(token, mode);
    this.close();
  }
}

/** The Token HUD's eye: open the menu for this token (only when it has a look to switch). */
function onRenderTokenHUD(hud, html) {
  const token = hud?.document ?? hud?.object?.document;
  if (!token || (!token.isOwner && !game.user.isGM)) return;
  if (!lookOptions(token).length) return;
  const root = html?.querySelectorAll ? html : html?.[0];
  if (!root || root.querySelector('.sdm-vision-hud')) return;
  const label = $l10n('SDM.Vision.HudMenu');
  const button = document.createElement('button');
  button.type = 'button';
  button.classList.add('control-icon', 'sdm-vision-hud');
  if (lookOfToken(token)) button.classList.add('active');
  button.dataset.tooltip = label;
  button.setAttribute('aria-label', label);
  button.innerHTML = '<i class="fa-solid fa-eye" inert></i>';
  button.addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    hud.close?.();
    VisionMenu.open(token);
  });
  (root.querySelector('.col.left') ?? root).append(button);
}

export function setupVisionMenu() {
  Hooks.on('renderTokenHUD', onRenderTokenHUD);
}
