/** The shared table's state. One session at a time; the active Referee's client is the authority. */

const defaultState = () => ({
  open: false,
  hostId: '',
  activeActorUuid: '',
  activeUserId: '',
  participants: [],
  game: 'high-low',
  gameState: null,
  phase: 'idle',
  tableId: '',
  cost: 0,
  costChain: [],
  costDiceTotal: 0,
  costPerDie: 100,
  purse: 0,
  checkTotal: null,
  checkPenalty: 0,
  checkAbility: 'cha',
  checkSource: '',
  heroUsed: false,
  result: null,
  lastGame: null,
  plays: 0,
  maxPlays: 3,
  sound: { id: 0, key: '' }
});

const clone = value => (value == null ? value : foundry.utils.deepClone(value));

export class CarousingState {
  static #instance = null;

  static getInstance() {
    if (!this.#instance) this.#instance = new CarousingState();
    return this.#instance;
  }

  constructor() {
    this.data = defaultState();
    this._listeners = [];
  }

  onChange(callback) {
    this._listeners.push(callback);
  }

  offChange(callback) {
    const index = this._listeners.indexOf(callback);
    if (index !== -1) this._listeners.splice(index, 1);
  }

  emit() {
    for (const callback of [...this._listeners]) callback();
  }

  update(patch = {}) {
    this.data = { ...this.data, ...patch };
    this.emit();
  }

  replaceState(raw = {}) {
    const base = defaultState();
    this.data = {
      ...base,
      ...raw,
      participants: Array.isArray(raw.participants) ? raw.participants.map(participant => ({ ...participant })) : [],
      costChain: Array.isArray(raw.costChain) ? [...raw.costChain] : [],
      gameState: clone(raw.gameState),
      result: clone(raw.result),
      lastGame: clone(raw.lastGame),
      sound: raw.sound ? { ...raw.sound } : { id: 0, key: '' }
    };
    this.emit();
  }

  reset() {
    this.data = defaultState();
    this.emit();
  }
}
