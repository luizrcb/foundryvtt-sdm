/** A plain 52-card deck. Cards are serializable, so the host can keep the deck in the shared state. */

const SUITS = [
  { key: 'spades', symbol: '♠', color: 'black' },
  { key: 'hearts', symbol: '♥', color: 'red' },
  { key: 'diamonds', symbol: '♦', color: 'red' },
  { key: 'clubs', symbol: '♣', color: 'black' }
];

const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

let sequence = 0;

export function rankValue(rank) {
  if (rank === 'A') return 11;
  if (rank === 'J' || rank === 'Q' || rank === 'K') return 10;
  return Number(rank);
}

export function rankOrder(rank) {
  if (rank === 'A') return 1;
  if (rank === 'J') return 11;
  if (rank === 'Q') return 12;
  if (rank === 'K') return 13;
  return Number(rank);
}

export function pokerRank(rank) {
  if (rank === 'A') return 14;
  if (rank === 'K') return 13;
  if (rank === 'Q') return 12;
  if (rank === 'J') return 11;
  return Number(rank);
}

export function createDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({
        id: `${rank}${suit.key}${sequence++}`,
        rank,
        suit: suit.key,
        symbol: suit.symbol,
        color: suit.color,
        value: rankValue(rank),
        order: rankOrder(rank)
      });
    }
  }
  return shuffle(deck);
}

export function shuffle(deck) {
  for (let index = deck.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [deck[index], deck[other]] = [deck[other], deck[index]];
  }
  return deck;
}

export function draw(deck) {
  return Array.isArray(deck) && deck.length ? deck.pop() : null;
}

export function cardView(card) {
  if (!card) return { rank: '—', symbol: '', color: 'black', label: '—' };
  return { ...card, label: `${card.rank}${card.symbol}` };
}

/** Blackjack value: aces are 11 until the hand would bust, then 1. */
export function handValue(cards = []) {
  let total = 0;
  let aces = 0;
  for (const card of cards) {
    if (card.rank === 'A') {
      aces += 1;
      total += 11;
    } else {
      total += rankValue(card.rank);
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return { total, soft: aces > 0 };
}

export function isBlackjack(cards = []) {
  return cards.length === 2 && handValue(cards).total === 21;
}
