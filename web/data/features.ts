// What each feature page and landing-page section says. The pages in
// web/pages/features/ are generated from this list, in this order.
export interface Feature {
  slug: 'counter' | 'training' | 'brilliants' | 'double' | 'review' | 'coach' | 'analysis' | 'play';
  name: string;
  /**
   * The page's <title> when it should say what people search for rather than
   * the feature's name (the default is "<name> · Shohmot").
   */
  seoTitle?: string;
  eyebrow: string;
  /** The page heading; the part in *stars* is drawn in sage. */
  title: string;
  lead: string;
  short: string;
  ticks: string[];
  points: [string, string][];
  steps: [string, string][];
  /**
   * Whether it needs a free account (it works on your own games over time).
   * Without one, the button opens it straight away; with one, signed-out
   * visitors are sent to sign up first and come back to it.
   */
  account: boolean;
  /** The button that opens it: [label, link]. A link to /review.html opens the review pop-up. */
  open: [string, string];
}

export const FEATURES: Feature[] = [
  {
    slug: 'counter',
    name: 'Game counter',
    eyebrow: 'Live game counter',
    title: 'Every game you played today, *counted.*',
    lead: 'Shohmot follows up to four Chess.com and Lichess accounts and shows, for each one, how many bullet, blitz, rapid and daily games you played today and how many you lost. It refreshes on its own every minute.',
    short: 'How many games you played today, and how many you lost, for every type on every account. Live, every minute.',
    ticks: ['Played and lost for each game type, on each account', 'Syncs every minute, and tells you when new games land', 'Any day in the last 26 weeks, from a calendar'],
    points: [
      ['Per type, per account', 'Played in big numbers, losses in coral, a win/draw/loss bar and your rating change for each type of game.'],
      ['Syncs every minute', 'New games show up on their own, with a note when they land. Hit Sync now when you can’t wait.'],
      ['Any day, 26 weeks back', 'Step back a day at a time with the arrows (or ← →), or click any day in the calendar.'],
      ['Up to four accounts', 'Mix Chess.com and Lichess. Usernames are checked against the site as you type.'],
      ['Rated or everything', 'Casual games count too, unless you tick “Rated games only”. Aborted Lichess games are left out.'],
      ['Follows you around', 'Your chess accounts are saved to your Shohmot account, so they’re there on any device you sign in on.'],
    ],
    steps: [['Create an account', 'Your name, email and a password. That’s all.'], ['Add your usernames', 'Chess.com, Lichess or both, up to four.'], ['Go play', 'Shohmot counts as you go, every minute.']],
    // The live demo counts famous players' games, or yours: it has "Try your username".
    account: false,
    open: ['Try the live demo', '/demo.html'],
  },
  {
    slug: 'training',
    name: 'Mistake training',
    eyebrow: 'Learn from every loss',
    title: 'Lost a game? Train the moves that *lost it.*',
    lead: 'Every game you play is checked by Stockfish as soon as it ends. Shohmot tells you what went wrong, and turns each mistake into a position you train until you find the right move every time.',
    short: 'After every game, Shohmot shows what went wrong and turns your mistakes into positions you train on, spaced out so they stick.',
    ticks: ['A “what to work on” card after every game', 'Your own mistakes, as positions to solve', 'Spaced repetition, so the lesson sticks'],
    points: [
      ['Checked as you play', 'Each new game gets a quick Stockfish check right in your browser, losses first. It takes a few seconds.'],
      ['Told straight', '“3… Nf6?? allows mate in 1. Better was Qe7.” Your worst moves, what went wrong and the better move.'],
      ['Train your own mistakes', 'Each mistake becomes a position: find the better move. Two tries, a hint if you need it, then the answer and the engine’s line.'],
      ['Spaced repetition', 'Solve it and it comes back after 1, 3, 7 and 21 days. Miss it and it’s back in 10 minutes.'],
      ['What to work on', 'Hanging pieces, missed mates, lost material: see which kind of mistake you make most, and in which phase.'],
      ['Older losses too', 'Go back through the losses you played before, and turn them into training as well.'],
    ],
    steps: [['Play a game', 'Keep Shohmot open while you play.'], ['Read the card', 'What went wrong, and the better move.'], ['Train it', 'Solve the position until it sticks.']],
    account: true,
    open: ['Open Training', '/train.html'],
  },
  {
    slug: 'brilliants',
    name: 'Brilliant moves',
    seoTitle: 'Brilliant Move Counter for Chess.com and Lichess · Shohmot',
    eyebrow: 'Brilliant move counter',
    title: 'How many brilliant moves have you *played?*',
    lead: 'Shohmot counts the brilliant moves in every game on your Chess.com and Lichess accounts: real piece sacrifices that were also the best move. You get your brilliant move count, week by week, and every one of them to replay. It runs in your browser and never checks a game twice.',
    short: 'Your brilliant move count across every game on Chess.com and Lichess: piece sacrifices that were also the best move, found by Stockfish in your browser.',
    ticks: ['Your brilliant move count, week by week', 'Real sacrifices, checked by Stockfish', '“!!” on your game list the moment you play one'],
    points: [
      ['Every game', 'Up to 26 weeks of games on each Chess.com and Lichess account.'],
      ['Real sacrifices', 'Counts a piece left hanging even when taking it loses: the classic brilliant move.'],
      ['Fast', 'Chess rules find the sacrifices first, so Stockfish only looks at a handful of positions a game.'],
      ['Fair at every level', 'Like Chess.com, it’s more generous at lower ratings.'],
      ['Right on the counter', 'Play a brilliant move and the counter marks the game with “!!”.'],
      ['Straight to the review', 'Every brilliant move opens in the full review at that move.'],
    ],
    steps: [['Add your accounts', 'Chess.com, Lichess or both.'], ['Open Brilliants', 'The scan starts on its own.'], ['Share them', 'Every one opens in the review.']],
    account: true,
    open: ['Find your brilliant moves', '/brilliants.html'],
  },
  {
    slug: 'double',
    name: 'Play yourself',
    eyebrow: 'Your chess double',
    title: 'Can you beat *yourself?*',
    lead: 'Put in your Lichess or Chess.com username. Shohmot learns your openings and your style from your games and builds a double of you: it plays the moves you play, at your level, with the kind of mistakes you make.',
    short: 'A chess double of you, built from your own games: your openings, your style, your level. Play it, then send it to a friend.',
    ticks: ['Your openings, move for move', 'Your rating and your style', 'No account needed: just a username'],
    points: [
      ['Your openings', 'In every position from your games, it plays what you played there, as often as you played it.'],
      ['Your level', 'Past your openings, it chooses among Stockfish’s top moves the way a player of your rating would.'],
      ['Your style', 'Attacking players’ doubles go for captures and checks; positional players’ doubles build up.'],
      ['Your mistakes', 'It slips now and then, as often as players at your level do.'],
      ['Your profile', 'See your style in numbers: openings, castling, captures, checks and queen trades.'],
      ['Challenge friends', 'Send a link: they play your double, and you play theirs.'],
    ],
    steps: [['Put in your username', 'Lichess or Chess.com.'], ['Meet your double', 'Your style and openings, from your games.'], ['Play it', 'Then review the game or share the challenge.']],
    account: false,
    open: ['Build your double', '/play-yourself.html'],
  },
  {
    slug: 'review',
    name: 'Free game review',
    seoTitle: 'Free Chess Game Review for Chess.com and Lichess · Shohmot',
    eyebrow: 'Free chess game review',
    title: 'Free chess game review, for any *game.*',
    lead: 'Review any Chess.com or Lichess game free, with no account: find your games by username, paste a Lichess link, or paste any PGN. Stockfish 19 analyses it in your browser and labels every move, Brilliant to Blunder, with accuracy on the scale of the site you played on.',
    short: 'A free chess game review for Chess.com and Lichess games: Stockfish 19 in your browser, accuracy, a label on every move, and the better move with the reason.',
    ticks: ['Accuracy on the scale of the site you played on', 'Every move labelled, Brilliant to Blunder', 'The better move as an arrow, and why yours wasn’t'],
    points: [
      ['Accuracy you can trust', 'Lichess games use Lichess’s published formula. Other games use the same formula, tuned against real reviewed games.'],
      ['Every move labelled', 'Brilliant, Great, Best, Excellent, Good, Book, Inaccuracy, Mistake, Miss and Blunder, judged by how much each move changes your winning chances.'],
      ['The better move, and why', 'A best-move arrow, the engine’s line, and a short reason, like “It loses a knight” or “It allows mate in 2”.'],
      ['A coach at your side', 'Fischer, Shohmot’s coach, talks you through every move: what happened, the better move, and the lesson in it. Turn its voice on to hear it read aloud.'],
      ['Deep evaluations first', 'Positions Lichess has already searched 40–60 moves deep come from its cloud, then Stockfish 19 with the full network.'],
      ['Runs on your machine', 'The server does no engine work. Results are kept, so a game opens instantly the second time.'],
    ],
    steps: [['Pick a game', 'Paste a link or PGN, or press Review in your list.'], ['Let it run', 'Quick to Deep, Strong by default.'], ['Share it', 'Press N for your next mistake, or share the review as an image.']],
    account: false,
    open: ['Review a game', '/review.html'],
  },
  {
    slug: 'coach',
    name: 'Chess coach',
    seoTitle: 'Free Chess Coach for Every Game You Play · Shohmot',
    eyebrow: 'Free chess coach',
    title: 'A chess coach for every game you *play.*',
    lead: 'Fischer, Shohmot’s chess coach, goes through your games with you: what happened on each move, the better move, and the lesson in it. Read it or hear it aloud. And if you coach players yourself, invite your students and see every one’s week on one page.',
    short: 'Fischer, your free chess coach, talks you through every move of your games. Chess coaches get a dashboard with every student’s games, losses and rating.',
    ticks: ['Every move explained, out loud if you like', 'Your mistakes turned into training', 'For chess coaches: every student’s week on one page'],
    points: [
      ['Every move explained', 'What happened, the better move and the lesson in it, move by move, in plain words.'],
      ['Hear it aloud', 'Turn on Fischer’s voice and listen while you watch the board.'],
      ['Then train it', 'With a free account, your mistakes become positions you solve until you find the right move every time.'],
      ['For chess coaches', 'Send your students one invite link. They join with a free account and their Chess.com and Lichess usernames.'],
      ['Every student’s week', 'Games today and this week, how many they lost, and their rating change, with whoever played last on top.'],
      ['Ready for the lesson', 'Open a student’s last games and review any of them with Stockfish before you meet.'],
    ],
    steps: [['Pick a game', 'Find your games by username, or paste a Lichess link or PGN.'], ['Listen to Fischer', 'Step through the moves and hear what each one did.'], ['Coaching players?', 'Settings → Coach gives you an invite link for your students.']],
    account: false,
    open: ['Get a game coached', '/review.html'],
  },
  {
    slug: 'analysis',
    name: 'Analysis board',
    eyebrow: 'Analysis board',
    title: 'Try every idea. Keep every *line.*',
    lead: 'A free board for playing out any position, with a live Stockfish that follows every move and shows you its top three lines.',
    short: 'Play out any idea with a live Stockfish at your side: top three lines, the best move as an arrow, and variations as deep as you like.',
    ticks: ['Live Stockfish: top 3 lines and a best-move arrow', 'Move statistics as you play: what people chose and who won', 'Variations nested as deep as you like', 'Load and copy PGN or FEN'],
    points: [
      ['Variations, nested', 'Go back and play something else: it becomes a variation under the move it replaces. Promote or delete lines with a right-click.'],
      ['Live engine', 'Top three lines, the best move as a blue arrow and the eval bar. Click a move in a line to play up to it.'],
      ['Live move statistics', 'For every opening position: which moves players and masters chose, how often, and how those games ended.'],
      ['PGN and FEN', 'Load a PGN with variations, comments and annotations, or a FEN. Copy either back out.'],
      ['Opening names', 'From Lichess’s openings list, plus a red glow on a king in check and the result when the game ends.'],
      ['Straight from a review', 'Open any reviewed game on the board at the move you’re looking at.'],
      ['Picks up where you left off', 'Your analysis is kept in the browser, so it’s still there after a reload.'],
    ],
    steps: [['Open the board', 'Paste a PGN or FEN, or just start moving.'], ['Explore', 'Every side line is kept in the move tree.'], ['Check with Stockfish', 'Its lines update as you move.']],
    account: false,
    open: ['Open the board', '/analysis.html'],
  },
  {
    slug: 'play',
    name: 'Set up & play',
    eyebrow: 'Set up & play Stockfish',
    title: 'Build any position. Then play it *out.*',
    lead: 'Put pieces wherever you like and Shohmot checks the position is legal. Then play it against Stockfish at one of six strengths, or let it play itself.',
    short: 'Build any position, check it’s legal, then play it out against Stockfish at six strengths, or watch it play itself.',
    ticks: ['Click, drag or paint pieces onto the board', 'Tells you what makes a position illegal', 'Six Stockfish strengths, Beginner to Maximum'],
    points: [
      ['Click, drag, paint', 'Pick a piece and click or drag across squares to place it. Right-click empties a square; drag a piece off to remove it.'],
      ['Legal, or why not', 'It says what’s wrong: a missing king, pawns on the back rank, the side not to move in check.'],
      ['Side to move and castling', 'Choose who’s to move, and only the castling rights the king and rook allow.'],
      ['Six strengths', 'Beginner, Casual, Intermediate, Advanced, Expert and Maximum.'],
      ['Watch or play', 'Stockfish against itself (slow, normal or fast), or against you, with its lines hidden and a Take back button.'],
      ['Into the move tree', 'Every move goes into the tree like any other, so you can analyse the game afterwards.'],
    ],
    steps: [['Set it up', 'Place pieces, pick who moves.'], ['Analyze or play', 'Analyze shows Stockfish’s best move; Play starts a game.'], ['Review', 'Step back through the moves and try others.']],
    account: false,
    open: ['Set up a position', '/analysis.html#setup'],
  },
];

/** "Try every *line.*" -> plain text, for titles and section headings. */
export const plain = (title: string) => title.replace(/\*/g, '').replace(/\.$/, '');
