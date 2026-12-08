import { RULES, advance, basicStrategy, insuranceChoice, legalActions, newGame, play, shoeState, startRound } from './blackjack.js';

export function openingEvInput(game, wager) {
  if (!['betting', 'result'].includes(game.phase)) return game.evAtDeal;
  if (game.bankroll < RULES.min) return null;
  const bet = Math.min(wager, game.bankroll, RULES.max);
  if (!Number.isSafeInteger(bet) || bet < RULES.min) return null;
  const shuffleNext = game.phase === 'result' && shoeState(game).cutReached;
  const exposed = shuffleNext ? Array(12).fill(0) : game.exposed;
  if (!exposed) return null;
  const remaining = shuffleNext ? RULES.decks * 52 : game.shoe.length;
  return { exposed: [...exposed], remaining, bankroll: game.bankroll, opponents: game.opponents, bet };
}

function unseenPool(exposed) {
  const pool = [];
  for (let value = 2; value <= 11; value++) {
    const size = RULES.decks * (value === 10 ? 16 : 4) - exposed[value];
    for (let index = 0; index < size; index++) pool.push({ value });
  }
  return pool;
}

export function estimateOpeningEv(input, { samples = 400_000, random = Math.random, onProgress } = {}) {
  const { bankroll, opponents, bet, exposed, remaining } = input;
  // Unknown discards and the unseen shoe are exchangeable given exposed ranks.
  const pool = unseenPool(exposed);
  const table = newGame({ opponents });
  table.exposed = null;
  let sum = 0, squares = 0;
  for (let trial = 1; trial <= samples; trial++) {
    const available = pool.slice();
    let drawsLeft = remaining;
    table.phase = 'betting';
    table.bankroll = bankroll;
    table.running = 0;
    table.shoe = {
      pop() {
        if (!available.length || drawsLeft-- <= 0) return undefined;
        const index = Math.floor(random() * available.length);
        const picked = available[index];
        const last = available.pop();
        if (index < available.length) available[index] = last;
        return picked;
      },
    };
    table.stats.rounds.length = 0;
    if (!startRound(table, bet)) throw new RangeError('Opening wager is unavailable.');
    while (table.phase !== 'result') {
      if (table.phase === 'insurance') insuranceChoice(table, false);
      else if (table.phase === 'playing') {
        const actions = legalActions(table);
        play(table, basicStrategy(table.hands[table.active].cards, table.dealer[0].value, actions).move);
      } else advance(table);
    }

    const units = table.delta / bet;
    sum += units;
    squares += units * units;
    if (trial === samples || trial % 20_000 === 0) {
      const rate = sum / trial;
      const variance = Math.max(0, squares / trial - rate * rate);
      const estimate = { rate, margin: 1.96 * Math.sqrt(variance / trial), samples: trial, complete: trial === samples };
      if (trial === samples) return estimate;
      onProgress?.(estimate);
    }
  }
}
