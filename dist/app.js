import {
  RULES, advance, gradeCount, hilo, insuranceChoice, legalActions, makeShoe,
  newGame, nextRound, play, resumeGame, score, shoeState, startRound,
} from './blackjack.js';
import { effect, music } from './audio.js?v=1.1.2';
import { openingEvInput } from './ev.js';

const get = id => document.getElementById(id);
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const money = cents => dollars.format(cents / 100);
const change = cents => (cents > 0 ? '+' : cents < 0 ? '−' : '') + money(Math.abs(cents));
const sign = value => value > 0 ? '+' + value : String(value).replace('-', '−');
const cap = word => word[0].toUpperCase() + word.slice(1);
const two = n => String(n).padStart(2, '0');
const saved = key => {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
};
const write = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Keep the table playable in private storage contexts. */ }
};

const savedGame = resumeGame(saved('cutline-table-v1'));
let needsSetup = !savedGame;
let game = savedGame ?? newGame();
const preferences = { sound: true, music: false, coaching: true, speed: 235, ...saved('cutline-settings-v1') };
let wager = Math.max(RULES.min, Math.min(RULES.max, game.bankroll, 2500));
let countVisible = false, countFeedback = '', timer, audioReady = false, drill = null;
let lastPhase = '', controlsKey = '';
let evWorker, evKey, evEstimate;
const cardIds = new WeakMap();

function sound(name) {
  if (audioReady && preferences.sound) effect(name);
}

function showShuffle() {
  sound('shuffle');
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) get('shoe-shuffle').hidden = false;
}

function armAudio() {
  if (audioReady) return;
  audioReady = true;
  music(preferences.music);
}

function save() {
  write('cutline-table-v1', game);
}

function makeElement(tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

function addCard(container, card, concealed) {
  const node = makeElement('span', 'card');
  cardIds.set(node, card.id);
  node.setAttribute('role', 'img');
  container.append(node);
  if (concealed) {
    node.setAttribute('aria-label', 'Face-down card');
    node.append(makeElement('span', 'card-back'));
  } else showFace(node, card);
  return node;
}

function showFace(node, card) {
  if (node.querySelector('.card-face')) return;
  node.setAttribute('aria-label', card.rank + ' ' + card.suit);
  const red = ['♥', '♦'].includes(card.suit);
  const face = makeElement('span', red ? 'card-face red' : 'card-face');
  const index = makeElement('span', 'card-index', card.rank);
  index.append(makeElement('small', '', card.suit));
  face.append(index, makeElement('span', 'suit-mark', card.suit));
  if (node.firstChild) node.classList.add('turning');
  node.append(face);
}

function syncCards(container, cards, holeVisible = true) {
  container.classList.toggle('dense', cards.length >= 4);
  if (!cards.length) {
    if (!container.querySelector('.placeholder')) {
      container.replaceChildren(makeElement('span', 'placeholder'), makeElement('span', 'placeholder'));
    }
    return;
  }
  const current = new Map([...container.children].map(node => [cardIds.get(node), node]));
  for (const node of [...container.children]) {
    if (!cards.some(card => card.id === cardIds.get(node))) node.remove();
  }
  cards.forEach((card, index) => {
    const concealed = !holeVisible && index === 1;
    const node = current.get(card.id);
    if (!node) addCard(container, card, concealed);
    else if (!concealed) showFace(node, card);
  });
}

function renderTotal(element, cards) {
  const { total, soft, bust } = score(cards);
  element.hidden = !cards.length;
  element.textContent = total + (soft ? ' soft' : '');
  element.classList.toggle('bust', bust);
}

function renderHands() {
  const holder = get('player');
  const hands = game.hands.length ? game.hands : [{ cards: [] }];
  holder.classList.toggle('multi', hands.length > 1);
  while (holder.children.length > hands.length) holder.lastChild.remove();
  hands.forEach((entry, index) => {
    let seat = holder.children[index];
    if (!seat) {
      seat = makeElement('div', 'hand');
      const label = makeElement('div', 'seat-label');
      label.append(makeElement('span', 'hand-name'), makeElement('span', 'total'));
      seat.append(label, makeElement('div', 'cards'), makeElement('span', 'result-tag'));
      holder.append(seat);
    }
    const active = game.phase === 'playing' && game.active === index;
    const result = entry.result;
    const status = result ? entry.net > 0 ? 'win' : entry.net < 0 ? 'loss' : '' : '';
    seat.className = ['hand', active && 'active', status].filter(Boolean).join(' ');
    renderTotal(seat.querySelector('.total'), entry.cards);
    seat.querySelector('.hand-name').textContent = hands.length > 1 ? 'Hand ' + (index + 1) : 'You';
    const tag = seat.querySelector('.result-tag');
    tag.className = 'result-tag ' + status;
    tag.hidden = !result;
    tag.textContent = result ? result + (entry.net ? ' · ' + change(entry.net) : '') : '';
    syncCards(seat.querySelector('.cards'), entry.cards);
  });
}

function renderNpcs() {
  const holder = get('npc-seats');
  holder.hidden = !game.opponents;
  get('table').classList.toggle('with-npcs', Boolean(game.opponents));
  if (!game.opponents) return;
  holder.style.setProperty('--npc-columns', game.opponents);
  holder.style.setProperty('--npc-mobile-columns', Math.min(3, game.opponents));
  while (holder.children.length > game.opponents) holder.lastChild.remove();
  for (let index = 0; index < game.opponents; index++) {
    const npc = game.npcs[index];
    let seat = holder.children[index];
    if (!seat) {
      seat = makeElement('div', 'npc-seat');
      seat.append(makeElement('div', 'seat-label', 'NPC ' + (index + 1)),
        makeElement('div', 'npc-hands'), makeElement('div', 'npc-move'));
      holder.append(seat);
    }
    seat.classList.toggle('active', game.phase === 'npc' && game.npcTurn === index);
    const handList = seat.querySelector('.npc-hands');
    const hands = npc?.hands ?? [{ cards: [] }];
    while (handList.children.length > hands.length) handList.lastChild.remove();
    hands.forEach((entry, handIndex) => {
      let hand = handList.children[handIndex];
      if (!hand) {
        hand = makeElement('div', 'npc-hand');
        hand.append(makeElement('div', 'cards'), makeElement('span', 'total'));
        handList.append(hand);
      }
      syncCards(hand.firstChild, entry.cards);
      renderTotal(hand.lastChild, entry.cards);
    });
    const reports = hands.map(entry => entry.result).filter(Boolean);
    seat.querySelector('.npc-move').textContent = reports.length ? reports.join(' · ') : npc?.lastMove ?? '';
  }
}

function messages() {
  switch (game.phase) {
    case 'betting': return [game.shuffled ? 'New shoe' : 'Place your wager', game.shuffled ? 'Running count reset' : 'Dealer hits soft 17', 'Choose your bet'];
    case 'dealing': return ['Dealing', 'Watch the cards', 'Cards in motion'];
    case 'insurance': return ['Insurance?', 'Dealer shows an ace', 'Pays 2:1'];
    case 'npc': return ['NPC ' + (game.npcTurn + 1) + ' to act', 'Count the exposed cards', 'Other players’ turn'];
    case 'playing': return ['Your move', game.hands.length > 1 ? 'Hand ' + (game.active + 1) + ' of ' + game.hands.length : 'Dealer hits soft 17', 'Choose an action'];
    case 'dealer': return ['Dealer’s turn', 'Dealer hits soft 17', 'Resolving round'];
    case 'result': {
      const label = game.hands.length === 1 ? game.hands[0].result : game.delta > 0 ? 'Round won' : game.delta < 0 ? 'Round lost' : 'Even round';
      return [label, game.delta ? change(game.delta) : 'No change to bankroll', game.bankroll < RULES.min ? 'Below table minimum' : 'Round complete'];
    }
  }
}

function render() {
  const { remaining, decks, cutReached, progress, trueCount } = shoeState(game);
  const displayRound = game.phase === 'betting' ? game.round + 1 : game.round;
  get('round-label').textContent = 'SHOE ' + two(game.shoeNumber) + ' · ROUND ' + two(displayRound);
  get('shoe-status').textContent = cutReached ? 'Cut card reached' : 'Six decks · Shoe ' + two(game.shoeNumber);
  get('shoe-progress').value = progress;
  get('remaining').textContent = '≈ ' + Number(decks.toFixed(1)) + ' decks left';
  get('remaining').title = remaining + ' undealt cards';
  get('running').textContent = countVisible ? sign(game.running) : '••';
  get('true-count').textContent = countVisible ? sign(Number(trueCount.toFixed(2))) : '••';
  get('toggle-count').textContent = countVisible ? 'Hide count' : 'Reveal';
  get('toggle-count').setAttribute('aria-pressed', String(countVisible));
  get('quiz-button').disabled = ['dealing', 'npc', 'dealer'].includes(game.phase) || remaining === RULES.decks * 52;
  get('count-feedback').hidden = !countFeedback;
  get('count-feedback').textContent = countFeedback;
  get('bankroll').textContent = money(game.bankroll);
  const last = game.stats.rounds.at(-1);
  get('last-round').textContent = last ? change(last.delta) : '—';
  get('last-round').className = last?.delta > 0 ? 'win' : last?.delta < 0 ? 'loss' : '';
  syncCards(get('dealer-cards'), game.dealer, game.holeVisible);
  renderTotal(get('dealer-total'), game.holeVisible ? game.dealer : game.dealer.slice(0, 1));
  renderHands();
  renderNpcs();
  const [title, note, status] = messages();
  if (get('table-message').textContent !== title) get('table-message').textContent = title;
  get('table-note').textContent = note;
  get('action-status').textContent = status;
  get('table').dataset.result = game.phase === 'result' ? get('last-round').className : '';
  const activeWagers = game.hands.reduce((sum, entry) => sum + entry.bet, game.insurance);
  get('wager').hidden = !activeWagers || game.phase === 'result';
  get('wager-value').textContent = money(activeWagers);
  get('wager').classList.toggle('arrive', game.phase === 'dealing');
  get('coach').hidden = !preferences.coaching || !game.coach;
  if (game.coach) get('coach').textContent = (game.coach.correct ? 'Basic strategy agrees. ' : 'Basic strategy review. ') + game.coach.reason;
  renderControls();
  if (lastPhase !== 'result' && game.phase === 'result' && game.delta) sound(game.delta > 0 ? 'win' : 'loss');
  lastPhase = game.phase;
  schedule();
}

function button(label, action, primary = false, disabled = false) {
  const node = makeElement('button', primary ? 'primary' : 'quiet', label);
  node.type = 'button';
  node.dataset.action = action;
  node.disabled = disabled;
  return node;
}

function renderControls() {
  const active = legalActions(game);
  const key = [game.phase, game.round, game.active, ...active].join(':');
  if (controlsKey === key) return;
  controlsKey = key;
  const controls = get('controls');
  const previous = document.activeElement?.dataset.action;
  controls.replaceChildren();

  if (game.phase === 'betting') {
    const presets = makeElement('div', 'bet-options');
    [1000, 2500, 5000, 10000].forEach(amount => {
      const node = button(money(amount), 'bet-' + amount, false, amount > game.bankroll);
      node.setAttribute('aria-pressed', String(amount === wager));
      presets.append(node);
    });
    const input = makeElement('input');
    input.id = 'bet-input';
    input.type = 'number';
    input.min = RULES.min / 100;
    input.max = Math.min(RULES.max, game.bankroll) / 100;
    input.step = '.01';
    input.inputMode = 'decimal';
    input.value = wager / 100;
    input.setAttribute('aria-label', 'Custom wager in dollars');
    controls.append(presets, input, button('Deal ' + money(wager), 'deal', true));
  } else if (game.phase === 'playing') {
    for (const move of ['hit', 'stand', 'double', 'split']) {
      controls.append(button(cap(move), move, move === 'stand', !active.includes(move)));
    }
  } else if (game.phase === 'insurance') {
    const cost = Math.floor(game.bet / 2);
    controls.append(button('Take insurance · ' + money(cost), 'insurance', false, game.bankroll < cost),
      button('Decline', 'decline', true));
  } else if (game.phase === 'result') {
    const broke = game.bankroll < RULES.min;
    const node = button(broke ? 'Start a new session' : shoeState(game).cutReached ? 'Shuffle shoe' : 'Next round',
      broke ? 'new' : 'next', true);
    node.classList.add('wide');
    controls.append(node);
  }
  if (previous) [...controls.querySelectorAll('button')].find(node => node.dataset.action === previous)?.focus({ preventScroll: true });
}

function schedule() {
  window.clearTimeout(timer);
  if (!['dealing', 'npc', 'dealer'].includes(game.phase) || document.querySelector('dialog[open]')) return;
  timer = window.setTimeout(() => {
    advance(game);
    countFeedback = '';
    if (game.phase !== 'result') sound('card');
    save();
    render();
  }, preferences.speed);
}

function updateBet(value, preset = false) {
  const input = get('bet-input');
  if (preset) input.value = value / 100;
  const valid = input.value !== '' && input.validity.valid && Number.isSafeInteger(value) &&
    value >= RULES.min && value <= Math.min(RULES.max, game.bankroll);
  wager = valid ? value : NaN;
  const deal = get('controls').querySelector('[data-action="deal"]');
  deal.disabled = !valid;
  deal.textContent = valid ? 'Deal ' + money(value) : 'Deal';
  for (const node of get('controls').querySelectorAll('.bet-options button')) {
    node.setAttribute('aria-pressed', String(node.dataset.action === 'bet-' + value));
  }
}

function handleAction(action) {
  if (action.startsWith('bet-')) {
    updateBet(Number(action.slice(4)), true);
    return;
  }
  if (action === 'new') {
    showDialog('restart');
    return;
  }
  if (action === 'deal') {
    const estimateInput = openingEvInput(game, wager);
    if (!startRound(game, wager)) return;
    get('shoe-shuffle').hidden = true;
    game.evAtDeal = estimateInput;
    countFeedback = '';
    sound('chip');
  } else if (action === 'next') {
    if (!nextRound(game)) return;
    wager = Math.max(RULES.min, Math.min(wager, game.bankroll, RULES.max));
    countFeedback = '';
    if (game.shuffled) showShuffle();
  } else if (action === 'insurance' || action === 'decline') {
    if (!insuranceChoice(game, action === 'insurance')) return;
    if (action === 'insurance') sound('chip');
  } else {
    if (!play(game, action)) return;
    countFeedback = '';
    if (['double', 'split'].includes(action)) sound('chip');
    if (action === 'hit') sound('card');
  }
  save();
  render();
}

function renderStats() {
  const stats = game.stats;
  const pct = (top, base) => base ? Math.round(top / base * 100) + '%' : '—';
  const content = get('stats-content');
  const grid = makeElement('div', 'stats-grid');
  const done = stats.rounds.at(-1);
  const net = (done?.balance ?? game.startingBankroll) - game.startingBankroll;
  const pairs = [
    ['Rounds complete', stats.rounds.length], ['Net on settled rounds', change(net)],
    ['Basic-strategy accuracy', pct(stats.correct, stats.decisions)], ['Decisions matching basic strategy', stats.correct + ' / ' + stats.decisions],
    ['Exact running-count checks', stats.exact + ' / ' + stats.quizzes], ['Average running-count error', stats.quizzes ? (stats.error / stats.quizzes).toFixed(2) : '—'],
  ];
  for (const [name, value] of pairs) {
    const cell = makeElement('div', '', name);
    cell.append(makeElement('b', '', value));
    grid.append(cell);
  }
  content.replaceChildren(earningsChart(stats.rounds, net), openingEvCard(), grid);
  if (stats.rounds.length) {
    const rows = makeElement('ul', 'rounds');
    for (const round of stats.rounds.slice(-12).reverse()) {
      const item = makeElement('li');
      item.append(makeElement('span', '', 'Round ' + round.round), makeElement('span', '', round.results.join(' · ')), makeElement('strong', '', change(round.delta)));
      rows.append(item);
    }
    content.append(makeElement('h3', '', 'Recent rounds'), rows);
  }
}

function earningsChart(rounds, net) {
  const card = makeElement('section', 'stats-feature');
  card.append(makeElement('h3', '', 'Earnings trend'), makeElement('strong', 'ev-value', change(net)));
  if (!rounds.length) {
    card.append(makeElement('p', '', 'The chart starts after the first settled round.'));
    return card;
  }
  const earnings = [0, ...rounds.map(round => round.balance - game.startingBankroll)];
  let low = 0, high = 0;
  for (const amount of earnings) {
    low = Math.min(low, amount);
    high = Math.max(high, amount);
  }
  const span = high - low;
  const y = amount => span ? 104 - 96 * (amount - low) / span : 56;
  const svg = (tag, attrs) => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
    return element;
  };
  const chart = svg('svg', {
    viewBox: '0 0 420 112', class: 'earnings-chart', role: 'img',
    'aria-label': 'Net earnings by round. Low ' + change(low) + ', high ' + change(high) + ', latest ' + change(net),
  });
  const baseline = y(0);
  chart.append(svg('line', { x1: 4, x2: 416, y1: baseline, y2: baseline, stroke: '#72644b', 'stroke-dasharray': '5 4' }));
  const points = earnings.map((amount, index) => (4 + 412 * index / rounds.length).toFixed(2) + ',' + y(amount).toFixed(2)).join(' ');
  chart.append(svg('polyline', { points, fill: 'none', stroke: net < 0 ? '#e9a49d' : '#deb782',
    'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke' }));
  const scale = makeElement('div', 'earnings-scale');
  scale.append(makeElement('span', '', 'Start · ' + money(game.startingBankroll)),
    makeElement('span', '', 'Round ' + rounds.at(-1).round + ' · ' + money(rounds.at(-1).balance)));
  card.append(chart, scale);
  return card;
}

function openingEvCard() {
  const card = makeElement('section', 'stats-feature');
  card.append(makeElement('h3', '', 'Current EV · opening wager'));
  const input = openingEvInput(game, wager);
  if (!input) {
    card.append(makeElement('p', '', game.exposed === null
      ? 'EV will be available after the next shuffle. This saved shoe began before exposed ranks were tracked.'
      : 'Choose a valid wager at the table to estimate its EV.'));
    return card;
  }
  const value = makeElement('strong', 'ev-value', 'Estimating…');
  value.id = 'opening-ev-value';
  const detail = makeElement('p', '', '');
  detail.id = 'opening-ev-detail';
  const timing = ['betting', 'result'].includes(game.phase) ? 'next' : 'opening';
  card.append(value, detail, makeElement('p', '', 'For your ' + money(input.bet) + ' ' + timing +
    ' wager. Assumes basic strategy, no insurance, and uses only exposed ranks before the deal.'));
  const key = JSON.stringify(input);
  if (key !== evKey) {
    evKey = key;
    evEstimate = null;
    evWorker?.terminate();
    try {
      evWorker = new Worker(new URL('./ev-worker.js?v=1.1.0', import.meta.url), { type: 'module' });
      evWorker.onmessage = ({ data }) => {
        if (evKey !== key) return;
        evEstimate = data;
        updateEv(input, get('opening-ev-value'), get('opening-ev-detail'));
        if (data.complete || data.error) evWorker.terminate();
      };
      evWorker.onerror = () => {
        evEstimate = { error: true };
        updateEv(input, get('opening-ev-value'), get('opening-ev-detail'));
      };
      evWorker.postMessage(input);
    } catch {
      evEstimate = { error: true };
    }
  }
  updateEv(input, value, detail);
  return card;
}

function updateEv(input, value, detail) {
  if (!value || !detail || !evEstimate) return;
  if (evEstimate.error) {
    value.textContent = 'Unavailable';
    detail.textContent = 'The simulation could not run in this browser.';
    return;
  }
  const { rate, margin, samples, complete } = evEstimate;
  value.textContent = change(Math.round(input.bet * rate)) + ' · ' + sign(Number((rate * 100).toFixed(2))) + '%';
  detail.textContent = samples.toLocaleString() + ' simulated rounds · ±' + (margin * 100).toFixed(2) +
    ' percentage points (95% sampling margin)' + (complete ? '' : ' · Refining…');
}

function showDialog(which) {
  const dialog = get(which + '-dialog');
  if (!dialog || dialog.open || document.querySelector('dialog[open]')) return;
  if (which === 'stats') renderStats();
  if (which === 'restart') {
    get('setup-close').hidden = needsSetup;
    get('setup-cancel').hidden = needsSetup;
    get('setup-note').textContent = 'NPCs play basic strategy without card counting.' +
      (needsSetup ? '' : ' Starting a new session replaces your current table and stats.');
    get('buy-in').value = game.startingBankroll / 100;
    get('opponents').value = needsSetup ? '2' : String(game.opponents);
  }
  if (which === 'quiz') {
    get('quiz-form').reset();
    countVisible = false;
    render();
  }
  if (which === 'drill') {
    drill = null;
    renderDrill();
  }
  dialog.showModal();
  schedule();
}

function renderDrill() {
  const next = get('drill-next');
  const card = drill?.cards[drill.index];
  const container = makeElement('div', 'cards');
  if (card) syncCards(container, [card]);
  else syncCards(container, []);
  get('drill-card').replaceChildren(container);
  get('drill-form').hidden = !drill || drill.index < drill.cards.length || drill.done;
  next.hidden = Boolean(drill && drill.index >= drill.cards.length && !drill.done);
  next.textContent = !drill ? 'Start drill' : drill.done ? 'New drill' :
    drill.index + 1 === drill.cards.length ? 'Enter count' : 'Next card';
  get('drill-status').textContent = !drill ? 'Start from zero.' : drill.done ? drill.feedback :
    card ? 'Card ' + (drill.index + 1) + ' of ' + drill.cards.length : 'What is your running count?';
}

document.addEventListener('click', event => {
  const node = event.target.closest('button');
  if (!node || node.disabled) return;
  armAudio();
  sound('tap');
  if (node.dataset.dialog) showDialog(node.dataset.dialog);
  if ('close' in node.dataset) node.closest('dialog').close();
  if (node.dataset.action) handleAction(node.dataset.action);
});
document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('close', schedule));
get('shoe-shuffle').addEventListener('animationend', event => {
  if (event.target === event.currentTarget) event.currentTarget.hidden = true;
});
get('controls').addEventListener('input', event => {
  if (event.target.id === 'bet-input') updateBet(Math.round(event.target.valueAsNumber * 100));
});
get('controls').addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.target.id === 'bet-input') get('controls').querySelector('[data-action="deal"]').click();
});
document.addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat || document.querySelector('dialog[open]') ||
      event.target.closest?.('input, select, textarea, [contenteditable]')) return;
  const action = { h: 'hit', s: 'stand', d: 'double', p: 'split' }[event.key.toLowerCase()];
  if (action && legalActions(game).includes(action)) {
    event.preventDefault();
    armAudio();
    handleAction(action);
  }
});

get('toggle-count').addEventListener('click', () => {
  countVisible = !countVisible;
  render();
});
get('quiz-form').addEventListener('submit', event => {
  event.preventDefault();
  const result = gradeCount(game, get('guess').valueAsNumber, get('true-guess').value ? get('true-guess').valueAsNumber : null);
  const running = result.error ? 'Off by ' + result.error + '. Running ' : 'Exact. Running ';
  countFeedback = running + sign(result.count) + ' · True ' + sign(Number(result.trueCount.toFixed(2))) +
    (result.trueError === null ? '' : ' · True-count error ' + result.trueError.toFixed(2));
  save();
  get('quiz-dialog').close();
  render();
});
get('drill-next').addEventListener('click', () => {
  if (!drill || drill.done) {
    drill = { cards: makeShoe().slice(0, 12), index: 0, done: false };
    get('drill-form').reset();
  } else drill.index++;
  if (drill.index < 12) sound('card');
  renderDrill();
  if (drill.index === 12) get('drill-guess').focus();
});
get('drill-form').addEventListener('submit', event => {
  event.preventDefault();
  const actual = drill.cards.reduce((total, card) => total + hilo(card), 0);
  const error = Math.abs(actual - get('drill-guess').valueAsNumber);
  drill.done = true;
  drill.feedback = error ? 'Off by ' + error + '. Correct count ' + sign(actual) + '.' : 'Exact. Running count ' + sign(actual) + '.';
  renderDrill();
});
get('restart-dialog').addEventListener('cancel', event => {
  if (needsSetup) event.preventDefault();
});
get('session-form').addEventListener('submit', event => {
  event.preventDefault();
  const bankroll = Math.round(get('buy-in').valueAsNumber * 100);
  const opponents = Number(get('opponents').value);
  game = newGame({ bankroll, opponents });
  needsSetup = false;
  wager = Math.min(bankroll, 2500);
  countVisible = false;
  countFeedback = '';
  controlsKey = '';
  evWorker?.terminate();
  evKey = null;
  evEstimate = null;
  get('restart-dialog').close();
  showShuffle();
  save();
  render();
});

for (const name of ['sound', 'music', 'coaching', 'speed']) {
  const field = get(name);
  if (field.type === 'checkbox') field.checked = preferences[name];
  else field.value = preferences[name];
  field.addEventListener('change', () => {
    armAudio();
    preferences[name] = field.type === 'checkbox' ? field.checked : Number(field.value);
    write('cutline-settings-v1', preferences);
    if (name === 'music') music(preferences.music);
    render();
  });
}
render();
if (needsSetup) showDialog('restart');
