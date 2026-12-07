/**
 * Tiny synthesized table sounds (no audio assets): chips, cards, reels, the wheel, wins and busts.
 * A client setting, toggled from the carousing header, silences them.
 */

export const CAROUSING_SOUNDS_SETTING = 'carousingSounds';

export class CarousingAudio {
  static #context = null;

  static enabled() {
    try {
      return game.settings.get('sdm', CAROUSING_SOUNDS_SETTING) !== false;
    } catch {
      return true;
    }
  }

  static async toggle() {
    try {
      await game.settings.set('sdm', CAROUSING_SOUNDS_SETTING, !this.enabled());
    } catch {
      /* a client setting can fail before the world is ready */
    }
  }

  static unlock() {
    const context = this.#get();
    if (context?.state === 'suspended') context.resume().catch(() => {});
  }

  static #get() {
    if (this.#context) return this.#context;
    const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!Context) return null;
    try {
      this.#context = new Context();
      return this.#context;
    } catch {
      return null;
    }
  }

  static play(key) {
    if (!key || !this.enabled()) return;
    const context = this.#get();
    if (!context) return;
    if (context.state === 'suspended') context.resume().catch(() => {});
    const now = context.currentTime + 0.01;
    switch (key) {
      case 'click':
        this.#tone(context, 320, now, 0.035, 'square', 0.035);
        break;
      case 'chip':
        this.#tone(context, 920, now, 0.045, 'triangle', 0.05);
        this.#tone(context, 1240, now + 0.035, 0.04, 'triangle', 0.035);
        break;
      case 'card':
        this.#noise(context, now, 0.07, 0.045, 1200);
        break;
      case 'dice':
        this.#tone(context, 210, now, 0.05, 'square', 0.03);
        this.#tone(context, 160, now + 0.08, 0.05, 'square', 0.03);
        this.#tone(context, 240, now + 0.16, 0.05, 'square', 0.03);
        break;
      case 'spin':
        this.#sweep(context, 180, 760, now, 0.38, 'sawtooth', 0.03);
        break;
      case 'reel':
        this.#tone(context, 120, now, 0.07, 'sine', 0.05);
        break;
      case 'roulette':
        for (let i = 0; i < 5; i++) {
          this.#tone(context, 640 + i * 60, now + i * 0.07, 0.025, 'square', 0.025);
        }
        this.#sweep(context, 220, 520, now + 0.36, 0.32, 'triangle', 0.025);
        break;
      case 'win':
        [523, 659, 784].forEach((frequency, index) => {
          this.#tone(context, frequency, now + index * 0.075, 0.16, 'triangle', 0.055);
        });
        break;
      case 'blackjack':
        [523, 659, 784, 1046].forEach((frequency, index) => {
          this.#tone(context, frequency, now + index * 0.065, 0.18, 'triangle', 0.055);
        });
        break;
      case 'cashout':
        [784, 988, 1319].forEach((frequency, index) => {
          this.#tone(context, frequency, now + index * 0.055, 0.13, 'triangle', 0.05);
        });
        break;
      case 'lose':
        this.#tone(context, 330, now, 0.16, 'sawtooth', 0.04);
        this.#tone(context, 262, now + 0.12, 0.24, 'sawtooth', 0.04);
        break;
      case 'bust':
        this.#tone(context, 95, now, 0.32, 'sawtooth', 0.05);
        this.#noise(context, now + 0.04, 0.18, 0.035, 500);
        break;
      case 'push':
        this.#tone(context, 440, now, 0.12, 'triangle', 0.04);
        break;
      case 'safe':
        this.#tone(context, 880, now, 0.09, 'sine', 0.05);
        this.#tone(context, 1175, now + 0.06, 0.1, 'sine', 0.04);
        break;
      case 'mine':
        this.#tone(context, 70, now, 0.3, 'sawtooth', 0.055);
        this.#noise(context, now + 0.02, 0.22, 0.05, 350);
        break;
      default:
        this.#tone(context, 300, now, 0.035, 'square', 0.03);
    }
  }

  static #tone(context, frequency, start, duration, type = 'sine', volume = 0.05) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }

  static #sweep(context, from, to, start, duration, type = 'sawtooth', volume = 0.03) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, start);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, to), start + duration);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }

  static #noise(context, start, duration, volume = 0.04, cutoff = 1000) {
    const frames = Math.max(1, Math.floor(context.sampleRate * duration));
    const buffer = context.createBuffer(1, frames, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < frames; index++) {
      data[index] = (Math.random() * 2 - 1) * (1 - index / frames);
    }
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    source.buffer = buffer;
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, start);
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(context.destination);
    source.start(start);
    source.stop(start + duration + 0.02);
  }
}
