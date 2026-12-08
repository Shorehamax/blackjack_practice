import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RULES, advance, basicStrategy, gradeCount, hilo, insuranceChoice, legalActions,
  makeShoe, newGame, nextRound, play, resumeGame, score, shoeState, startRound,
} from '../dist/blackjack.js';
import { estimateOpeningEv, openingEvInput } from '../dist/ev.js';

function card(rank, id = 0) {
  return { id, rank, suit: '♠', value: rank === 'A' ? 11 : ['J', 'Q', 'K'].includes(rank) ? 10 : Number(rank) };
}

function prepared(ranks, options) {
  const game = newGame(options);
  game.shoe.splice(-ranks.length, ranks.length, ...ranks.map((rank, id) => card(rank, id)).reverse());
  assert.equal(startRound(game, 2500), true);
  while (game.phase === 'dealing') assert.equal(advance(game), true);
  return game;
}

function dealerFinish(game) {
  for (let i = 0; i < 20 && game.phase === 'dealer'; i++) advance(game);
  assert.equal(game.phase, 'result');
}

test('six full balanced decks, Hi-Lo values, and multiple soft aces', () => {
  const shoe = makeShoe(() => 0.41);
  assert.equal(shoe.length, 312);
  assert.equal(new Set(shoe.map(entry => entry.id)).size, 312);
  assert.equal(shoe.reduce((count, entry) => count + hilo(entry), 0), 0);
  assert.deepEqual(score(['A', 'A', '5'].map(rank => card(rank))), { total: 17, soft: true, bust: false });
  assert.deepEqual(score(['A', 'A', '5', 'Q'].map(rank => card(rank))), { total: 17, soft: false, bust: false });
});

test('hole card counts on reveal and dealer hits soft 17', () => {
  const game = prepared(['10', 'A', '9', '6', '2']);
  assert.equal(game.phase, 'insurance');
  assert.equal(game.running, -2);
  assert.equal(game.holeVisible, false);
  assert.equal(shoeState(game).remaining, 308);
  assert.ok(Math.abs(shoeState(game).trueCount - (-2 / (308 / 52))) < 1e-9);
  assert.equal(insuranceChoice(game, false), true);
  assert.equal(play(game, 'stand'), true);
  advance(game);
  assert.equal(game.running, -1);
  assert.equal(game.holeVisible, true);
  advance(game);
  assert.equal(game.running, 0);
  dealerFinish(game);
  assert.equal(game.hands[0].result, 'Push');
  assert.equal(game.bankroll, RULES.bankroll);
  assert.deepEqual(gradeCount(game, 0, 0), { count: 0, error: 0, trueCount: 0, trueError: 0 });
});

test('dealer keeps hole card hidden when player busts', () => {
  const game = prepared(['10', '6', '7', 'A', 'Q']);
  play(game, 'hit');
  dealerFinish(game);
  assert.equal(game.holeVisible, false);
  assert.equal(game.running, -1);
  assert.equal(game.hands[0].result, 'Bust');
  assert.equal(game.delta, -2500);
});

test('natural blackjack pays 3:2, and simultaneous blackjacks push', () => {
  const win = prepared(['A', '5', 'K', '9']);
  dealerFinish(win);
  assert.equal(win.hands[0].result, 'Blackjack');
  assert.equal(win.delta, 3750);
  const push = prepared(['A', 'A', 'K', 'J']);
  insuranceChoice(push, false);
  dealerFinish(push);
  assert.equal(push.hands[0].result, 'Push');
  assert.equal(push.delta, 0);
});

test('dealer peek skips player decisions and insurance pays 2:1', () => {
  const insured = prepared(['9', 'A', '9', 'J']);
  assert.equal(insuranceChoice(insured, true), true);
  assert.equal(insured.phase, 'dealer');
  dealerFinish(insured);
  assert.equal(insured.delta, 0);
  const dealerTen = prepared(['9', 'J', '9', 'A']);
  assert.equal(dealerTen.phase, 'dealer');
  assert.deepEqual(legalActions(dealerTen), []);
  dealerFinish(dealerTen);
  assert.equal(dealerTen.delta, -2500);
});

test('split aces get one card apiece and win at 1:1', () => {
  const game = prepared(['A', '6', 'A', '10', 'K', 'J', '4']);
  assert.ok(legalActions(game).includes('split'));
  play(game, 'split');
  assert.equal(game.phase, 'dealer');
  assert.deepEqual(game.hands.map(entry => entry.cards.length), [2, 2]);
  dealerFinish(game);
  assert.deepEqual(game.hands.map(entry => entry.result), ['Win', 'Win']);
  assert.equal(game.delta, 5000);
});

test('double after splitting and resolve independently', () => {
  const game = prepared(['8', '6', '8', '10', '3', 'K', '10', '2']);
  play(game, 'split');
  assert.ok(legalActions(game).includes('double'));
  play(game, 'double');
  assert.equal(game.active, 1);
  assert.equal(game.hands[0].bet, 5000);
  play(game, 'stand');
  dealerFinish(game);
  assert.deepEqual(game.hands.map(entry => entry.result), ['Win', 'Push']);
  assert.equal(game.delta, 5000);
});

test('four-hand limit and insufficient funds filter legal actions', () => {
  const game = prepared(['8', '6', '8', '10', '8', '8', '8']);
  for (let i = 0; i < 3; i++) assert.equal(play(game, 'split'), true);
  assert.equal(game.hands.length, 4);
  assert.equal(play(game, 'split'), false);
  game.bankroll = 0;
  assert.deepEqual(legalActions(game), ['hit', 'stand']);
});

test('common H17 basic-strategy spots and mandatory fallbacks', () => {
  const pick = (ranks, up, moves = ['hit', 'stand', 'double', 'split']) => basicStrategy(ranks.map(rank => card(rank)), up, moves).move;
  assert.equal(pick(['10', '6'], 10), 'hit');
  assert.equal(pick(['A', '7'], 2), 'double');
  assert.equal(pick(['A', '8'], 6), 'double');
  assert.equal(pick(['A', '7'], 9), 'hit');
  assert.equal(pick(['4', '4'], 5), 'split');
  assert.equal(pick(['A', '7'], 2, ['hit', 'stand']), 'stand');
  assert.equal(pick(['5', '6'], 11), 'double');
});

test('cut card changes shoe and resets count only between completed rounds', () => {
  const game = prepared(['10', '8', '9', '10']);
  game.shoe.splice(0, game.shoe.length - 78);
  assert.equal(shoeState(game).cutReached, true);
  assert.equal(nextRound(game), false);
  play(game, 'stand');
  dealerFinish(game);
  assert.equal(game.shoeNumber, 1);
  assert.equal(nextRound(game), true);
  assert.equal(game.shoeNumber, 2);
  assert.equal(game.running, 0);
  assert.equal(game.shoe.length, 312);
});

test('seeded shoes conserve cards and count every exposed card exactly once', () => {
  let value = 1141;
  const rng = () => ((value = (Math.imul(value, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const game = newGame();
  game.bankroll = 1_000_000;
  game.shoe = makeShoe(rng);
  const seen = new Map();
  for (let round = 0; round < 1000; round++) {
    assert.equal(startRound(game, 1000), true);
    while (game.phase !== 'result') {
      if (game.phase === 'playing') {
        const legal = legalActions(game);
        const pick = basicStrategy(game.hands[game.active].cards, game.dealer[0].value, legal);
        assert.equal(play(game, pick.move), true);
      } else if (game.phase === 'insurance') insuranceChoice(game, false);
      else assert.equal(advance(game), true);
    }
    const inPlay = game.hands.flatMap(entry => entry.cards).concat(game.dealer);
    const visible = game.hands.flatMap(entry => entry.cards).concat(game.holeVisible ? game.dealer : game.dealer.slice(0, 1));
    for (const entry of inPlay) {
      assert.equal(seen.has(entry.id), false);
      seen.set(entry.id, visible.includes(entry) ? hilo(entry) : 0);
    }
    assert.equal(seen.size + game.shoe.length, 312);
    assert.equal(game.running, [...seen.values()].reduce((a, b) => a + b, 0));
    assert.equal(game.bankroll, game.before + game.delta);
    assert.equal(nextRound(game), true);
    if (game.shuffled) {
      seen.clear();
      game.shoe = makeShoe(rng);
    }
  }
  assert.equal(game.stats.rounds.length, 1000);
  assert.ok(game.shoeNumber > 20);
});

test('NPC doubles from basic strategy and keeps a round live after the human busts', () => {
  const game = prepared(['5', '10', '6', '6', '8', '10', 'Q', 'K', '6'], { opponents: 1, bankroll: 18000 });
  assert.equal(game.phase, 'npc');
  assert.equal(game.running, 2);
  assert.equal(game.exposed[10], 1);
  assert.equal(game.bankroll, 15500);
  advance(game);
  assert.equal(game.npcs[0].lastMove, 'Double');
  assert.equal(game.npcs[0].hands[0].bet, 5000);
  assert.equal(game.phase, 'playing');
  assert.equal(game.stats.decisions, 0);
  play(game, 'hit');
  dealerFinish(game);
  assert.equal(game.holeVisible, true);
  assert.equal(game.hands[0].result, 'Bust');
  assert.equal(game.npcs[0].hands[0].result, 'Win');
  assert.equal(game.bankroll, 15500);
  assert.equal(game.running, 0);
  assert.equal(game.exposed[10], 4);
});

test('six NPC seats share the shoe and expose all player cards before insurance', () => {
  const game = prepared([
    '2', '3', '4', '5', '6', '7', '8', 'A',
    '8', '9', '10', 'J', 'Q', 'K', '8', '9',
  ], { opponents: 6, bankroll: 3700 });
  assert.equal(game.phase, 'insurance');
  assert.equal(game.npcs.length, 6);
  assert.ok(game.npcs.every(npc => npc.hands[0].cards.length === 2));
  assert.equal(game.shoe.length, 296);
  assert.equal(game.exposed.reduce((sum, seen) => sum + seen, 0), 15);
  assert.equal(insuranceChoice(game, true), false);
  assert.equal(insuranceChoice(game, false), true);
  while (game.phase === 'npc') advance(game);
  assert.equal(game.phase, 'playing');
  assert.equal(game.bankroll, 1200);
});

test('an exhausted multi-seat shoe voids the round and refunds wagers', () => {
  const game = prepared(['5', '10', '6', '6', '8', '10'], { opponents: 1 });
  game.shoe = [];
  assert.equal(advance(game), true);
  assert.equal(game.phase, 'result');
  assert.equal(game.hands[0].result, 'Void');
  assert.equal(game.bankroll, RULES.bankroll);
  assert.equal(nextRound(game), true);
  assert.equal(game.exposed.reduce((sum, seen) => sum + seen, 0), 0);
});

test('legacy saves stay playable and get observable EV after a fresh shoe', () => {
  const game = prepared(['10', '8', '9', '10']);
  game.version = 1;
  const restored = resumeGame(game);
  assert.equal(restored.opponents, 0);
  assert.equal(restored.exposed, null);
  assert.equal(openingEvInput(restored, 2500), null);
  play(restored, 'stand');
  dealerFinish(restored);
  restored.shoe.length = 78;
  assert.deepEqual(openingEvInput(restored, 2500).exposed, Array(12).fill(0));
  assert.equal(openingEvInput(restored, 2500).remaining, 312);
});

test('EV uses public composition and distinguishes ten-rich from low-rich shoes', () => {
  const game = newGame({ bankroll: 18000, opponents: 6 });
  const input = openingEvInput(game, 2500);
  assert.equal(input.bankroll, 18000);
  assert.equal(input.opponents, 6);
  assert.equal(input.remaining, 312);
  assert.equal(Object.hasOwn(input, 'shoe'), false);
  assert.equal(Object.hasOwn(input, 'dealer'), false);
  let value = 31039;
  const random = () => ((value = (Math.imul(value, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const rich = Array(12).fill(0);
  for (let i = 2; i <= 6; i++) rich[i] = 18;
  const poor = Array(12).fill(0);
  poor[10] = 72;
  poor[11] = 18;
  const options = { samples: 6000, random };
  const high = estimateOpeningEv({ ...input, exposed: rich, remaining: 222 }, options);
  const low = estimateOpeningEv({ ...input, exposed: poor, remaining: 222 }, options);
  assert.ok(high.rate > 0.04, String(high.rate));
  assert.ok(low.rate < -0.04, String(low.rate));
  assert.ok(high.margin > 0);
  assert.equal(low.samples, options.samples);
});
