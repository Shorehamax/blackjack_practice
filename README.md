<div align="center">
  <img src="dist/assets/logo.svg" width="110" alt="Cutline card and cut-line logo">

  # Cutline

  **Six-deck blackjack simulation and Hi-Lo card-counting training**

  <img src="dist/assets/poster.png" width="850" alt="Cutline poster with ivory blackjack cards, chips, and a shoe on emerald felt">
</div>

Cutline is a virtual-chip blackjack trainer built in the visual style of Riverline. It runs in a desktop or mobile browser and remembers the active shoe, bankroll, settings, and session stats on the current browser profile. [Open Cutline on ChatGPT Sites](https://cutline-blackjack.pebblybasil.chatgpt.site/).

## Play and review

Choose a virtual buy-in and zero to six NPCs before starting a session. The table accepts $10–$500 wagers. NPCs act before you and follow six-deck basic strategy using their own hand and the dealer's upcard. They decline insurance and have enough virtual chips for all legal splits and doubles.

The same shuffled six-deck shoe feeds every seat until the cut card is reached at 75% penetration. The next shuffle follows the end of the current round. If the shoe runs out mid-round, the round is void and all wagers are refunded. Count every exposed card at the table once. A hidden dealer card reduces the number of undealt cards and enters the count only if it turns face up. When every hand busts, the dealer's hole card stays hidden.

Select **Check count** to grade your running count and, optionally, your true count. **Reveal** shows both answers for guided practice. The independent **Count drill** shows 12 cards one at a time and grades your total without affecting the live shoe. In **Stats**, review your earnings trend, expected value of the opening wager, count and basic-strategy accuracy, and recent payouts.

**Settings** contains the table rules, three deal speeds, basic-strategy feedback, and separate controls for table sounds and lounge music. The game applies your move and explains the default basic-strategy choice afterward. On a keyboard, use **H** to hit, **S** to stand, **D** to double, and **P** to split.

## Table rules

- The dealer hits soft 17 and peeks with a ten-value card or ace showing. An ace offers insurance for up to half the original wager, paying 2:1 when the dealer has blackjack. The app offers the half-wager choice.
- Natural blackjack pays 3:2. Regular wins pay 1:1, and a push returns the wager. Hands that bust lose immediately. Payouts are calculated in cents, with fractional cents rounded down.
- Double on any first two cards, including after a split. Equal-value pairs can be split into up to four hands. Split aces receive one card each, and aces cannot be resplit. A 21 after a split is a regular 21.
- This preset has no surrender or burn card. All balances are virtual.

[Example casino six-deck rules](https://clearwatercasino.com/wp-content/rules/SixDeckBlackjackRules.pdf) · [Blackjack rules and strategy](https://wizardofodds.com/games/blackjack/basics/)

## Run on the web

With Node.js 20 or newer, run the local server and open the loopback URL it prints.

```sh
npm run dev
```

The deployable site lives in `dist/` and needs no build step, external dependencies, or separate application server. The browser runs the rules and saves progress locally. The fonts are Instrument Serif and Instrument Sans, with their licenses in `dist/assets/fonts/`. The poster, [square logo](dist/assets/logo.svg), and [wide wordmark](dist/assets/wordmark.svg) are original to Cutline.

## How the training works

Hi-Lo assigns +1 to 2–6, 0 to 7–9, and −1 to tens, face cards, and aces. The running count sums those tags on every visible card since the shuffle. The reference true count divides the running count by the exact number of decks remaining. The table shows a rounded deck estimate so you can practice the conversion yourself.

The playing coach uses multi-deck basic strategy for the posted rules and the actions you can legally afford. Count checkpoints grade your count separately from the basic-strategy review. [Hi-Lo method and true-count conversion](https://wizardofodds.com/games/blackjack/card-counting/high-low/) · [Multi-deck strategy reference](https://wizardofodds.com/games/blackjack/strategy/calculator/)

### Earnings and expected value

The earnings chart starts at zero and shows net profit or loss after each settled round, relative to your buy-in. Opening-wager EV shows an expected dollar change and a percentage of the initial bet, including the possible cost and returns of later doubles and splits. The estimate assumes you and the NPCs follow basic strategy and decline insurance. During a round it uses the observations available when you placed that bet.

A browser worker samples up to 400,000 rounds without replacement from the ranks that remain unobserved. It uses the current number of NPCs, remaining shoe length, wager, and bankroll. The worker never receives the actual shoe order, dealer hole card, or unrevealed discards. The 95% sampling margin measures simulation noise. Existing sessions carry over and can calculate EV once Cutline has tracked every exposed card since a shuffle.

## Tests

```sh
npm test
```

The tests cover soft aces, dealer peeks, insurance, natural and split-hand payouts, dealer soft 17, permitted player actions, count visibility, multi-seat play, reshuffling, saved-session migration, and EV. Seeded simulation checks card conservation and the exposed-card count throughout repeated play.
