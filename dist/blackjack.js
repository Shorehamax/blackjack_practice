export const RULES = Object.freeze({
  decks: 6, penetration: 0.75, min: 1000, max: 50000, bankroll: 100000,
});
export const SUITS = ['♠', '♥', '♣', '♦'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

export function makeShoe(random = Math.random) {
  const cards = Array.from({ length: RULES.decks }, (_, deck) =>
    SUITS.flatMap((suit, s) => RANKS.map((rank, r) => ({
      id: (deck * 4 + s) * 13 + r, rank, suit, value: r === 0 ? 11 : Math.min(10, r + 1),
    })))).flat();
  for (let index = cards.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [cards[index], cards[other]] = [cards[other], cards[index]];
  }
  return cards;
}

export function hilo(card) {
  if (card.value <= 6) return 1;
  return card.value >= 10 ? -1 : 0;
}

export function score(cards) {
  let total = 0, aces = 0;
  for (const card of cards) {
    total += card.value;
    if (card.value === 11) aces++;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0, bust: total > 21 };
}

function natural(hand) {
  return !hand.split && hand.cards.length === 2 && score(hand.cards).total === 21;
}

function hand(bet, cards = [], split = false, splitAces = false) {
  return { bet, cards, split, splitAces, status: 'open', result: null, net: 0 };
}

export function newGame() {
  return {
    version: 1, phase: 'betting', bankroll: RULES.bankroll, shoe: makeShoe(), shoeNumber: 1,
    running: 0, round: 0, bet: 0, hands: [], dealer: [], holeVisible: false,
    step: 0, active: 0, insurance: 0, insured: false, before: RULES.bankroll,
    stats: { rounds: [], decisions: 0, correct: 0, quizzes: 0, exact: 0, error: 0 },
    coach: null, delta: 0, shuffled: false,
  };
}

export function shoeState(game) {
  const size = RULES.decks * 52;
  const cut = Math.floor(size * (1 - RULES.penetration));
  const remaining = game.shoe.length;
  const decks = remaining / 52;
  return { remaining, decks, cutReached: remaining <= cut, progress: Math.min(1, (size - remaining) / (size - cut)), trueCount: decks > 0 ? game.running / decks : 0 };
}

function draw(game, visible = true) {
  const card = game.shoe.pop();
  if (!card) throw new Error('The shoe is empty.');
  if (visible) game.running += hilo(card);
  return card;
}

export function startRound(game, bet) {
  if (game.phase !== 'betting' || !Number.isSafeInteger(bet) ||
      bet < RULES.min || bet > Math.min(RULES.max, game.bankroll)) return false;
  game.before = game.bankroll;
  game.bet = bet;
  game.bankroll -= bet;
  game.round++;
  game.hands = [hand(bet)];
  game.dealer = [];
  game.holeVisible = false;
  game.step = 0;
  game.active = 0;
  game.insurance = 0;
  game.insured = false;
  game.coach = null;
  game.delta = 0;
  game.shuffled = false;
  game.phase = 'dealing';
  return true;
}

function revealHole(game) {
  if (game.holeVisible) return;
  game.holeVisible = true;
  game.running += hilo(game.dealer[1]);
}

function settle(game) {
  const dealer = score(game.dealer);
  const dealerNatural = game.dealer.length === 2 && dealer.total === 21;
  for (const entry of game.hands) {
    const player = score(entry.cards);
    let returned = 0;
    if (player.bust) entry.result = 'Bust';
    else if (dealerNatural) {
      entry.result = natural(entry) ? 'Push' : 'Dealer blackjack';
      if (natural(entry)) returned = entry.bet;
    } else if (natural(entry)) {
      entry.result = 'Blackjack';
      returned = entry.bet * 2 + Math.floor(entry.bet / 2);
    } else if (dealer.bust || player.total > dealer.total) {
      entry.result = 'Win';
      returned = entry.bet * 2;
    } else if (player.total === dealer.total) {
      entry.result = 'Push';
      returned = entry.bet;
    } else entry.result = 'Loss';
    game.bankroll += returned;
    entry.net = returned - entry.bet;
  }
  if (dealerNatural && game.insured) game.bankroll += game.insurance * 3;
  game.delta = game.bankroll - game.before;
  game.phase = 'result';
  game.stats.rounds.push({
    round: game.round, shoe: game.shoeNumber, delta: game.delta, balance: game.bankroll,
    running: game.running, results: game.hands.map(entry => entry.result),
  });
}

function afterPeek(game) {
  const dealerNatural = score(game.dealer).total === 21;
  if (dealerNatural || natural(game.hands[0])) game.phase = 'dealer';
  else game.phase = 'playing';
}

export function advance(game) {
  if (game.phase === 'dealing') {
    if (game.step % 2 === 0) game.hands[0].cards.push(draw(game));
    else game.dealer.push(draw(game, game.step === 1));
    game.step++;
    if (game.step === 4) {
      if (game.dealer[0].value === 11) game.phase = 'insurance';
      else afterPeek(game);
    }
    return true;
  }
  if (game.phase === 'dealer') {
    if (game.hands.every(entry => score(entry.cards).bust)) {
      settle(game);
      return true;
    }
    if (!game.holeVisible) {
      revealHole(game);
      return true;
    }
    const value = score(game.dealer);
    if (natural(game.hands[0]) || (game.dealer.length === 2 && value.total === 21) ||
        value.total >= 18 || (value.total === 17 && !value.soft)) settle(game);
    else game.dealer.push(draw(game));
    return true;
  }
  return false;
}

export function insuranceChoice(game, take) {
  if (game.phase !== 'insurance') return false;
  const bet = Math.floor(game.bet / 2);
  if (take && game.bankroll < bet) return false;
  if (take) {
    game.insured = true;
    game.insurance = bet;
    game.bankroll -= bet;
  }
  afterPeek(game);
  return true;
}

function finishHand(game, entry) {
  entry.status = 'done';
  if (game.active + 1 < game.hands.length) {
    game.active++;
    const next = game.hands[game.active];
    if (next.cards.length === 1) next.cards.push(draw(game));
    if (next.splitAces || score(next.cards).total === 21) finishHand(game, next);
  } else game.phase = 'dealer';
}

export function legalActions(game) {
  if (game.phase !== 'playing') return [];
  const entry = game.hands[game.active];
  const actions = ['hit', 'stand'];
  if (entry.cards.length === 2 && game.bankroll >= entry.bet) {
    actions.push('double');
    if (entry.cards[0].value === entry.cards[1].value && game.hands.length < 4) actions.push('split');
  }
  return actions;
}

export function basicStrategy(cards, dealerValue, actions) {
  const { total, soft } = score(cards);
  const up = dealerValue;
  if (cards.length === 2 && cards[0].value === cards[1].value && actions.includes('split')) {
    const value = cards[0].value;
    if ([11, 8].includes(value) || ((value === 2 || value === 3 || value === 7) && up <= 7) ||
        (value === 4 && (up === 5 || up === 6)) || (value === 6 && up <= 6) ||
        (value === 9 && up <= 9 && up !== 7)) {
      return { move: 'split', reason: 'Splitting this pair is the basic-strategy play against this upcard.' };
    }
  }
  let stand = false, double = false;
  if (soft) {
    stand = total >= 18 && (total >= 19 || up <= 8);
    double = (total === 19 && up === 6) || (total === 18 && up <= 6) ||
      (total === 17 && up >= 3 && up <= 6) ||
      ((total === 15 || total === 16) && up >= 4 && up <= 6) ||
      ((total === 13 || total === 14) && up >= 5 && up <= 6);
  } else {
    stand = total >= 17 || (total >= 13 && up <= 6) || (total === 12 && up >= 4 && up <= 6);
    double = total === 11 || (total === 10 && up <= 9) || (total === 9 && up >= 3 && up <= 6);
  }
  const move = double && actions.includes('double') ? 'double' : stand ? 'stand' : 'hit';
  const player = `${soft ? 'Soft' : 'Hard'} ${total}`;
  const dealer = up === 11 ? 'ace' : up;
  return { move, reason: `${player} against dealer ${dealer} calls for ${move === 'double' ? 'doubling' : move === 'stand' ? 'standing' : 'hitting'} with the actions available.` };
}

export function play(game, move) {
  const actions = legalActions(game);
  if (!actions.includes(move)) return false;
  const entry = game.hands[game.active];
  const recommended = basicStrategy(entry.cards, game.dealer[0].value, actions);
  game.coach = { ...recommended, chosen: move, correct: move === recommended.move };
  game.stats.decisions++;
  if (game.coach.correct) game.stats.correct++;

  if (move === 'split') {
    const moved = entry.cards.pop();
    const aces = moved.value === 11;
    entry.split = true;
    entry.splitAces = aces;
    game.bankroll -= entry.bet;
    game.hands.splice(game.active + 1, 0, hand(entry.bet, [moved], true, aces));
    entry.cards.push(draw(game));
    if (aces || score(entry.cards).total === 21) finishHand(game, entry);
    return true;
  }
  if (move === 'double') {
    game.bankroll -= entry.bet;
    entry.bet *= 2;
  }
  if (move === 'hit' || move === 'double') entry.cards.push(draw(game));
  if (move !== 'hit' || score(entry.cards).total >= 21) finishHand(game, entry);
  return true;
}

export function nextRound(game) {
  if (game.phase !== 'result' || game.bankroll < RULES.min) return false;
  game.phase = 'betting';
  game.dealer = [];
  game.hands = [];
  game.coach = null;
  game.bet = 0;
  if (shoeState(game).cutReached) {
    game.shoe = makeShoe();
    game.running = 0;
    game.shoeNumber++;
    game.shuffled = true;
  }
  return true;
}

export function gradeCount(game, running, trueGuess = null) {
  const actual = shoeState(game).trueCount;
  const error = Math.abs(running - game.running);
  game.stats.quizzes++;
  game.stats.error += error;
  if (!error) game.stats.exact++;
  return {
    count: game.running, error, trueCount: actual,
    trueError: trueGuess === null ? null : Math.abs(trueGuess - actual),
  };
}
