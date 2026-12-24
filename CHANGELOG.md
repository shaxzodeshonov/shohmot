# Changelog

## December 2026: the coach is gone, and a cleaner phone app

### The coach is gone

- Removed: Fischer and the chat and voice in the game review, the coach's card on Training, the Coach page, the join page and the coach section of Settings, with their code, pictures, sounds and tests, and the Anthropic SDK.
- Kept, as plain text: the reason a move was bad, **Show me why** and **Find the better move**. The session on Training stays too, without a face.
- No saved account data is deleted. Anyone still on the old Coach plan has Pro. Old links between accounts stay stored but do nothing; deleting an account removes its email from the other one's.
- `ANTHROPIC_API_KEY` and the ElevenLabs and coach voice settings are no longer read. `STRIPE_PRICE_COACH` is only for someone still paying for that plan.

### Phones

- The bar has the page's name, once. The page no longer repeats it, and the theme button and Accounts moved to where they're used.
- One kind of surface: flat, no borders, one corner size. Lists are rows with a hairline between them instead of a card each.
- The accent colour is only for the one thing to do on a screen. Switches and other buttons are neutral.
- The counter shows only the types of game played that day, one line each. A game is its opponent, the account under it and Review on the right.
- Game review: the note, the players with their accuracy, the board, the moves and the buttons, on one screen.
- The New Year lights and snow stay off the app's own screens on a phone; the colours stay.

## December 2026: faster reviews, a coach that shows its work, Chess.com-style scoring

Everything here is on `main`. 136 tests pass.

### 1. Faster, more accurate analysis

- Stockfish searches each position for its best line only. The second line, which is twice the cost, is looked up only where it can change a label: where the move played was the engine's own choice (Great and Brilliant compare it with the next best).
- Positions with one legal move aren't searched; their score comes from the position after them.
- Lichess cloud evaluations are fetched at the same time as Stockfish works, instead of before it.
- Lite Stockfish can use up to 6 engines on machines with the cores.
- A move the engine scores within 1% of its choice now counts as Best, whichever line it came from.

Measured on 6 games (550 positions) against a depth-22 search of every position:

| | Time | Bad moves wrongly flagged + missed |
|---|---|---|
| Strong 18, before | 272–282 s | 30–33 |
| Strong 18, now | 232 s | 26 |
| Standard 16, now | 92 s (3× faster than the old default) | 32–35 |
| Quick check, before / now | 17–22 s / 12 s | about the same |

Details: [docs/DETAILS.md](docs/DETAILS.md#game-review), `web/scripts/review/passes.mjs`.

### 2. A coach that shows and tells

- **On the board:** a bad move gets a red arrow for the opponent's reply that punishes it, and a pulsing red ring on what it hits (the piece, or the king).
- **In words:** a specific reason: "Your queen on g6 has no protection there. Your opponent just takes it with hxg6." It covers walking into mate, a piece left hanging, a fork, a losing trade, a threat that can't be met, and a mate or capture that was missed (`web/scripts/review/why.mjs`).
- **Show me why:** Fischer gives the reason, then the line plays on the board with a line from him for each move ("They take your queen." → "Nc3 is the best you can do." → "That's the queen gone."), paced to his voice.
- **Find the better move:** on your own mistakes, the board goes back to before the move and you try. Two tries, or Give up; then the better line plays with his commentary. Nothing on screen gives the answer away while you look.
- The AI coach is given the same reason and line, and all of it is in Uzbek.

### 3. Scoring moves the way Chess.com describes it

Built from Chess.com's public description of Game Review (its formulas are private), checked against real games.

- **Expected points depend on rating.** Chess.com scores a move by the expected points it gives up, "based on [the player's] rating and the engine evaluation". Shohmot's curve is fitted to 843,000 positions from Lichess's open database: on rapid games, three pawns up scores 61% under 1000 and 74% at 2200–2400. The top band's fit (k = 0.00352 ± 0.00024) matches the 0.00368 Lichess published from its own 2300+ games. Each move is judged on the mover's rating, so hanging a bishop is a Blunder at 2200 and a Mistake at 800. Rerun the fit with `scripts/fit-expected-points.py`.
- **Retry my mistakes**, in the report, takes you through each of your mistakes, misses and blunders. Each one you find counts as perfect in a "With retries" accuracy next to your real one (43.5 → 74.0 in testing).
- **Great is easier at lower ratings**, as Chess.com says its is.
- Estimates, not measurements, and easy to tune in `web/scripts/review/analysis.mjs`: the Chess.com-to-Lichess rating conversion (`TO_LICHESS`) and the Great thresholds by rating (`GREAT`).

### 4. Review page

- While Stockfish works, the board replays the game being reviewed instead of shuffling pieces to random squares.
- On desktop, the right panel takes the width the board leaves: 544 px instead of 380 px on a 1408×862 screen, with the board the same size. Small windows are unchanged.
- The review's note no longer picks up the pop-up message's flex layout, which squeezed longer notes into columns.

### 5. Phones: an app, not a small website

- The sections are tabs along the bottom of the screen on every signed-in page, Analysis and Play yourself included. One slim bar stays at the top in place of three rows of links and buttons.
- Boards run edge to edge. On its side, a phone shows the analysis board beside its panel.
- The counter gives each account a card with its game types side by side, and lists the ten newest games with "Show all".
- Openings start with the list; the board comes with the line you pick. Settings are grouped in cards, and pop-ups come up from the bottom edge.
- Buttons are easier to hit, fields no longer make an iPhone zoom in, and the bars keep clear of the notch and the home bar.
- Fixed: on the analysis board the players' names were hidden behind the board.

### 6. Merged branches

- **Uzbek:** a Language setting and the whole site translated (`madvillian/uzbek-language-implementation-6a4b5e`).
- **Phone review fits one screen** (`ccr-2bdba2f2-jl9hjy`). Its conflicts with `main` were resolved by keeping both sides; the phone coach card scrolls rather than clips, so a long explanation keeps its button.
