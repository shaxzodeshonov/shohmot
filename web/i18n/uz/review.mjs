// Uzbek: the game review (with the move explanations),
// the game picker, the analysis board and the position editor.

// Move labels, as nouns ("a blunder") and as the word after "is".
const LABEL = {
  brilliant: 'ajoyib', great: 'zo‘r', best: 'eng yaxshi', excellent: 'a’lo', good: 'yaxshi', book: 'nazariy',
  forced: 'majburiy', inaccuracy: 'noaniqlik', mistake: 'xato', miss: 'boy berilgan imkoniyat', blunder: 'qo‘pol xato',
};
const LOSS = { 'the queen': 'farzinni', 'a rook': 'ruhni', 'a piece': 'donani', 'two pawns': 'ikki piyodani', 'a pawn': 'piyodani' };
const LEAVE = { 'the queen': 'farzin', 'a rook': 'ruh', 'a piece': 'dona', 'two pawns': 'ikki piyoda', 'a pawn': 'piyoda' };

// Why a move went wrong (label.mjs), alone or with "Your opponent had just slipped."
const WHY = {
  'It allows mate in %n.': '%n yurishda matga yo‘l qo‘yadi.',
  'There was mate in %n.': '%n yurishda mat bor edi.',
  'Your opponent had just slipped, and this lets them off the hook.': 'Raqib hozirgina xato qilgandi, bu yurish esa uni qutqarib yubordi.',
  'The position gets a lot harder to hold.': 'Pozitsiyani ushlab turish ancha qiyinlashadi.',
};
for (const [en, uz] of Object.entries(LOSS)) {
  WHY[`It loses ${en}.`] = `${cap(uz)} yo‘qotadi.`;
  WHY[`It leaves ${en} to be taken.`] = `${cap(LEAVE[en])} olinadigan holda qoladi.`;
}
function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
const SLIP = ['Your opponent had just slipped.', 'Raqib hozirgina xato qilgandi.'];

const generated = {};
for (const [en, uz] of Object.entries(WHY)) {
  generated[en] = uz;
  generated[`${en} ${SLIP[0]}`] = `${uz} ${SLIP[1]}`;
}
// "Nxe5 is a blunder", "Nxe5 is brilliant!" (the move's heading in the review)
const IS = {
  brilliant: 'brilliant!', great: 'great!', excellent: 'excellent', good: 'good', inaccuracy: 'an inaccuracy',
  mistake: 'a mistake', miss: 'a miss', blunder: 'a blunder',
};
for (const [l, en] of Object.entries(IS)) {
  generated[`%s is ${en}`] = `%s — ${LABEL[l]}${en.endsWith('!') ? '!' : ''}`;
}
// The list of moments: "12. Nxb5: Great"
for (const [l, uz] of Object.entries(LABEL)) {
  const en = l === 'inaccuracy' ? 'inaccuracy' : l;
  const stop = l === 'brilliant' ? '!' : '.';
  for (const [no, noUz] of [['%n.', '%n.'], ['%n…', '%n…']]) {
    generated[`${no} %s: ${cap(l === 'miss' ? 'miss' : l)}`] = `${noUz} %s: ${cap(uz)}`;
  }
}
// Engine progress and the line under the accuracy.
for (const name of ['Stockfish %n', 'Stockfish %n lite']) {
  generated[`${name} has looked at %n of %n positions…`] = `${name}: %n / %n pozitsiya ko‘rildi…`;
  generated[`${name} has looked at %n of %n positions (%n from the Lichess cloud)…`] = `${name}: %n / %n pozitsiya ko‘rildi (%n tasi Lichess bulutidan)…`;
  generated[`${name}, depth %n`] = `${name}, chuqurlik %n`;
  generated[`${name}, depth %n · %n position from the Lichess cloud`] = `${name}, chuqurlik %n · %n ta pozitsiya Lichess bulutidan`;
  generated[`${name}, depth %n · %n positions from the Lichess cloud`] = `${name}, chuqurlik %n · %n ta pozitsiya Lichess bulutidan`;
  generated[`${name} · %n position from the Lichess cloud`] = `${name} · %n ta pozitsiya Lichess bulutidan`;
  generated[`${name} · %n positions from the Lichess cloud`] = `${name} · %n ta pozitsiya Lichess bulutidan`;
}
// Why a bad move was bad, on the board (why.mjs). Each sentence comes in two
// forms: your move (your piece, your opponent) and theirs (their piece, you).
const PIECE = { pawn: 'piyoda', knight: 'ot', bishop: 'fil', rook: 'ruh', queen: 'farzin', king: 'shoh' };
const vowel = (w) => /[aeiou‘’]$/.test(w);
const yours = (w) => (vowel(w) ? `${w}ngiz` : `${w}ingiz`);        // farziningiz, piyodangiz
const theirs = (w) => `raqibning ${vowel(w) ? `${w}si` : `${w}i`}`; // raqibning farzini
const DOWN = { 'the queen': 'farzin', 'a rook': 'ruh', 'a piece': 'bitta dona', 'two pawns': 'ikki piyoda', 'a pawn': 'bitta piyoda' };
const SIDES = [
  { mine: true, Your: 'Your', your: 'your', they: 'your opponent', They: 'Your opponent', has: 'has', takes: 'takes', answers: 'answers', lose: 'you lose', are: 'you are', you: 'you', Had: 'You',
    own: yours, They_: 'Raqibingiz', they_: 'raqibingiz', lose_: (x) => `siz ${x} yo‘qotasiz`, down_: (x) => `siz ${x} kam qolasiz`, had_: 'Siz %n yurishda mat qila olardingiz' },
  { mine: false, Your: 'Their', your: 'their', they: 'you', They: 'You', has: 'have', takes: 'take', answers: 'answer', lose: 'they lose', are: 'they are', you: 'them', Had: 'They',
    own: theirs, They_: 'Siz', they_: 'siz', lose_: (x) => `raqib ${x} yo‘qotadi`, down_: (x) => `raqib ${x} kam qoladi`, had_: 'Raqib %n yurishda mat qila olardi' },
];
for (const S of SIDES) {
  const verb = (mine, you, they) => (mine ? they : you); // the opponent's verb: "raqibingiz oladi" / "siz olasiz"
  const takes = verb(S.mine, 'olasiz', 'oladi');
  generated[`After %s, ${S.they} ${S.has} %s: checkmate.`] = `%s dan keyin ${S.they_} %s bilan mat ${verb(S.mine, 'qilasiz', 'qiladi')}.`;
  generated[`After %s, ${S.they} ${S.has} mate in %n, starting with %s.`] = `%s dan keyin ${S.they_} %n yurishda mat ${verb(S.mine, 'qilasiz', 'qiladi')}, %s dan boshlab.`;
  generated[`${S.Had} had mate in %n: %s, checkmate.`] = `${S.had_}: %s, mat.`;
  generated[`${S.Had} had mate in %n: %s and the checks keep coming.`] = `${S.had_}: %s, keyin shohlar ketma-ket keladi.`;
  for (const [en, uz] of Object.entries(PIECE)) {
    generated[`${S.Your} ${en} on %s has no protection there. ${S.They} just ${S.takes} it with %s.`] = `%s dagi ${S.own(uz)} u yerda himoyasiz. ${S.They_} uni %s bilan shunchaki ${takes}.`;
    generated[`%s leaves ${S.your} ${en} on %s unprotected. ${S.They} ${S.takes} it with %s.`] = `%s dan keyin %s dagi ${S.own(uz)} himoyasiz qoladi. ${S.They_} uni %s bilan ${takes}.`;
    generated[`${S.Had} could have taken the ${en} on %s with %s.`] = `${S.mine ? 'Siz' : 'Raqib'} %s dagi ${uz}ni %s bilan ${S.mine ? 'ola olardingiz' : 'ola olardi'}.`;
    for (const [lossEn, lossUz] of Object.entries(LOSS)) {
      generated[`%s goes after ${S.your} ${en} on %s, and there's no good way to keep everything: ${S.lose} ${lossEn}.`] = `%s %s dagi ${S.own(uz)}ga hujum qiladi va hammasini saqlab bo‘lmaydi: ${S.lose_(lossUz)}.`;
      for (const [en2, uz2] of Object.entries(PIECE)) {
        if (en2 === en) continue;
        generated[`%s attacks ${S.your} ${en} and ${en2} at once. A fork: only one of them can be saved, and ${S.lose} ${lossEn}.`] = `%s bir yo‘la ${S.own(uz)} va ${S.mine ? yours(uz2) : `${vowel(uz2) ? `${uz2}si` : `${uz2}i`}`}ga hujum qiladi. Vilka: faqat bittasini qutqarish mumkin, ${S.lose_(lossUz)}.`;
      }
    }
  }
  for (const [lossEn, down] of Object.entries(DOWN)) {
    generated[`%s starts a trade on %s that leaves ${S.you} ${lossEn} down.`] = `%s %s da almashinuvni boshlaydi, oxirida ${S.down_(down)}.`;
    // "Your opponent answers with Nf3, and after Nf6 Bg5 you are a piece down."
    for (const tail of ['%s', '%s %s', '%s %s %s', 'that']) {
      generated[`${S.They} ${S.answers} with %s, and after ${tail} ${S.are} ${lossEn} down.`] = `${S.They_} %s bilan javob ${verb(S.mine, 'berasiz', 'beradi')}, ${tail === 'that' ? 'shundan' : tail} keyin ${S.down_(down)}.`;
    }
  }
  // "Your opponent’s best answer is g6 (Qh4 e5), and your position gets a lot harder to hold. exf5 kept it together."
  const best = S.mine ? ['Your opponent’s best answer is', 'Raqibingizning eng yaxshi javobi'] : ['Your best answer is', 'Sizning eng yaxshi javobingiz'];
  const pos = S.mine ? ['your', 'pozitsiyangizni'] : ['their', 'raqibning pozitsiyasini'];
  for (const next of ['', ' (%s)', ' (%s %s)']) {
    const en = `${best[0]} %s${next}, and ${pos[0]} position gets a lot harder to hold.`;
    const uz = `${best[1]}: %s${next}, shundan keyin ${pos[1]} ushlab turish ancha qiyinlashadi.`;
    generated[en] = uz;
    generated[`${en} %s kept it together.`] = `${uz} %s pozitsiyani saqlab qolardi.`;
  }
}
generated['Your opponent had just slipped. %s was the move that punishes it.'] = 'Raqib hozirgina xato qilgandi. Uni %s bilan jazolash kerak edi.';
generated['%s was the move that punishes it.'] = 'Uni %s bilan jazolash kerak edi.';
generated['You had just slipped. %s was the move that punished it.'] = 'Siz hozirgina xato qilgandingiz. Raqib uni %s bilan jazolashi kerak edi.';
generated['%s was the move that punished it.'] = 'Raqib uni %s bilan jazolashi kerak edi.';
// The line for each move as "Show me why" plays it (why.mjs narrate()), and the quiz.
for (const [en, uz] of Object.entries(PIECE)) {
  generated[`They take your ${en}.`] = `Raqib ${yours(uz)}ni oladi.`;
  generated[`They take your ${en}. Check.`] = `Raqib ${yours(uz)}ni oladi. Shoh.`;
  generated[`You take their ${en}.`] = `Siz ${theirs(uz)}ni olasiz.`;
  generated[`You take their ${en}. Check.`] = `Siz ${theirs(uz)}ni olasiz. Shoh.`;
  generated[`%s wins the ${en}.`] = `%s ${uz}ni yutadi.`;
}
for (const [en, uz] of Object.entries(DOWN)) generated[`That’s ${en} gone.`] = `${uz.charAt(0).toUpperCase() + uz.slice(1)} qo‘ldan ketdi.`;
Object.assign(generated, {
  '%s. Checkmate.': '%s. Mat.',
  '%s, check.': '%s, shoh.',
  '%s, a trade.': '%s, almashinuv.',
  '%s. Two pieces are attacked now.': '%s. Endi ikki donaga hujum bor.',
  '%s. Look at what it attacks.': '%s. Nimaga hujum qilayotganiga qarang.',
  'You take back on %s.': 'Siz %s da qaytarib olasiz.',
  'They take back on %s.': 'Raqib %s da qaytarib oladi.',
  '%s is the best you can do.': '%s — qila oladigan eng yaxshi yurishingiz.',
  '%s is the best they can do.': '%s — raqib qila oladigan eng yaxshi yurish.',
  '%s. This is the move.': '%s. Mana shu yurish.',
  '%s, the best defence.': '%s — eng yaxshi himoya.',
  'That’s what you missed.': 'Mana siz o‘tkazib yuborgan narsa.',
  'That’s what they missed.': 'Mana raqib o‘tkazib yuborgan narsa.',
  'And the position only gets worse.': 'Pozitsiya esa faqat yomonlashadi.',
  'Your turn. Find a better move than %s.': 'Navbat sizda. %s dan yaxshiroq yurish toping.',
  'Yes! %s.': 'Ha! %s.',
  'Here’s the move.': 'Mana to‘g‘ri yurish.',
  'That’s the move you played. Look again.': 'Bu siz o‘ynagan yurish. Yana qarang.',
  'Not that one. Try again.': 'Bu emas. Yana urinib ko‘ring.',
  'Find the better move': 'Yaxshiroq yurishni toping',
  'Yes! %s. Accuracy with your retries: %n.': 'Ha! %s. Qayta urinishlar bilan aniqlik: %n.',
  'That’s all of them. With your retries, %n accuracy instead of %n.': 'Hammasi shu. Qayta urinishlar bilan aniqlik %1 (%2 o‘rniga).',
  'That’s all of them.': 'Hammasi shu.',
  'With retries {0}': 'Qayta urinishlar bilan {0}',
  'Retry my mistakes {0}': 'Xatolarimni qayta urinish {0}',
  'Counting the moves you found when you retried your mistakes': 'Xatolarni qayta urinishda topgan yurishlaringiz hisobga olingan',
  'Give up': 'Javobni ko‘rsat',
});
generated['Show me why'] = 'Nega ekanini ko‘rsat';
generated['Show the better line'] = 'Yaxshiroq variantni ko‘rsat';
generated['Stop'] = 'To‘xtat';
generated['Weighing your best moves against the next best, %n of %n…'] = 'Eng yaxshi yurishlaringiz keyingi eng yaxshisi bilan solishtirilmoqda, %n / %n…';

// The line under the starting position: "Accuracy 87.4. 3 mistakes to look at."
const TODO = {
  'No mistakes.': 'Xato yo‘q.',
  '%n mistake to look at.': 'Ko‘rib chiqish uchun %n ta xato bor.',
  '%n mistakes to look at.': 'Ko‘rib chiqish uchun %n ta xato bor.',
};
for (const [en, uz] of Object.entries(TODO)) {
  generated[en] = uz;
  generated[`Accuracy %n. ${en}`] = `Aniqlik %n. ${uz}`;
}

export default {
  ...generated,

  // ---------- review page ----------
  'Review a chess game free · Shohmot': 'Shaxmat o‘yinini bepul tahlil qilish · Shohmot',
  'Free chess game review · Shohmot': 'Bepul shaxmat o‘yini tahlili · Shohmot',
  'Back to games': 'O‘yinlarga qaytish',
  'Home': 'Bosh sahifa',
  'Review another game': 'Boshqa o‘yinni tahlil qilish',
  'Account settings': 'Hisob sozlamalari',
  'Move sounds': 'Yurish ovozlari',
  'Sound style': 'Ovoz uslubi',
  'Open this position on the analysis board': 'Bu pozitsiyani tahlil taxtasida ochish',
  'Focus time today': 'Bugungi diqqat vaqti',
  'Share image': 'Rasmni ulashish',
  'Copy link': 'Havolani nusxalash',
  'Evaluation over the game': 'O‘yin davomidagi baho',
  'View': 'Ko‘rinish',
  'Engine lines': 'Dvigatel variantlari',
  'Moves': 'Yurishlar',
  'Previous move': 'Oldingi yurish',
  'Next move': 'Keyingi yurish',
  'Show or hide the engine\'s arrow and lines': 'Dvigatel strelkasi va variantlarini ko‘rsatish yoki yashirish',
  'Play the best move here': 'Eng yaxshi yurishni shu yerda o‘ynash',
  'Your accuracy and moves, in the report': 'Aniqligingiz va yurishlaringiz, hisobotda',
  'First move': 'Birinchi yurish',
  'First move (Home)': 'Birinchi yurish (Home)',
  'Previous move (←)': 'Oldingi yurish (←)',
  'Next move (→)': 'Keyingi yurish (→)',
  'Last move': 'Oxirgi yurish',
  'Last move (End)': 'Oxirgi yurish (End)',
  'Your next inaccuracy, mistake, miss or blunder (N)': 'Keyingi noaniqlik, xato, boy berilgan imkoniyat yoki qo‘pol xato (N)',
  'Flip the board': 'Taxtani aylantirish',
  'Flip the board (F)': 'Taxtani aylantirish (F)',
  'Game Review': 'O‘yin tahlili',
  'Lite (faster)': 'Lite (tezroq)',
  'Full (most accurate)': 'To‘liq (eng aniq)',
  'Full (more accurate, %n MB once)': 'To‘liq (aniqroq, bir marta %n MB)',
  'Quick · %n': 'Tez · %n',
  'Standard · %n': 'Oddiy · %n',
  'Strong · %n': 'Kuchli · %n',
  'Deep · %n': 'Chuqur · %n',
  'Depth': 'Chuqurlik',
  'depth %n': 'chuqurlik %n',
  'Engine': 'Dvigatel',
  'Engine{0}': 'Dvigatel{0}',
  'Speed': 'Tezlik',
  'Strength': 'Kuch',
  'Open on site': 'Saytda ochish',
  'Open on Lichess': 'Lichess’da ochish',
  'Open on Chess.com': 'Chess.com’da ochish',
  'Training session': 'Mashq seansi',
  'Skip this game': 'Bu o‘yinni o‘tkazib yuborish',
  'Free, in your browser, no account needed.': 'Bepul, brauzeringizda, hisob shart emas.',
  'Lichess link or PGN': 'Lichess havolasi yoki PGN',
  'Link or PGN': 'Havola yoki PGN',
  'PGN file': 'PGN fayl',
  'I played': 'Men o‘ynadim',
  'Work it out': 'Aniqlab olish',
  'Review this game': 'Bu o‘yinni tahlil qilish',
  'On Chess.com: open the game, press Share, choose PGN and copy it.': 'Chess.com’da: o‘yinni oching, “Share”ni bosing, PGN’ni tanlab nusxalang.',
  'On Chess.com: open the game, press Share, choose PGN and copy it. {0}': 'Chess.com’da: o‘yinni oching, “Share”ni bosing, PGN’ni tanlab nusxalang. {0}',
  'With a free account, every game you play is checked for mistakes on its own.': 'Bepul hisob bilan har bir o‘yiningiz xatolar uchun o‘zi tekshiriladi.',
  'Find it by your username': 'Nomingiz bo‘yicha toping',
  'find it by your username': 'nomingiz bo‘yicha toping',
  'Open a PGN file': 'PGN faylni ochish',
  'Share': 'Ulashish',
  'Starting Stockfish…': 'Stockfish ishga tushmoqda…',
  'Report': 'Hisobot',
  'Step through the key moments': 'Asosiy lahzalarni ko‘rib chiqish',
  'Ask': 'So‘rash',
  'By phase': 'Bosqichlar bo‘yicha',
  'Your key moments': 'Asosiy lahzalaringiz',
  'Best': 'Eng yaxshi',
  'Next mistake': 'Keyingi xato',
  'Looking for deep evaluations in the Lichess cloud…': 'Lichess bulutidan chuqur baholar qidirilmoqda…',
  'Downloading Stockfish %n\'s network, %n of %n MB (only the first time; Lite starts at once)…': 'Stockfish %n tarmog‘i yuklanmoqda: %n / %n MB (faqat birinchi marta; Lite darhol ishga tushadi)…',
  'Stockfish could not start in this browser ({0}).': 'Stockfish bu brauzerda ishga tushmadi ({0}).',
  'Putting the review together…': 'Tahlil yig‘ilmoqda…',
  'Starting position': 'Boshlang‘ich pozitsiya',
  'Position after %n. %s': '%n. %s dan keyingi pozitsiya',
  'Position after %n… %s': '%n… %s dan keyingi pozitsiya',
  'The report appears when Stockfish is done.': 'Hisobot Stockfish tugatgach chiqadi.',
  'Game rating': 'O‘yin reytingi',
  'Game rating {0}': 'O‘yin reytingi {0}',
  'The accuracy Chess.com gave this game in its own review': 'Chess.com bu o‘yinga o‘z tahlilida bergan aniqlik',
  'The accuracy Lichess gave this game in its own review': 'Lichess bu o‘yinga o‘z tahlilida bergan aniqlik',
  'No big moments: no mistakes, misses or blunders. Nice.': 'Katta lahzalar yo‘q: xato, boy berilgan imkoniyat yoki qo‘pol xato yo‘q. Zo‘r.',
  'Your line': 'Sizning variantingiz',
  'Remove this line': 'Bu variantni o‘chirish',
  'Back to the game': 'O‘yinga qaytish',
  'Give me a minute. I’m going through every move.': 'Bir daqiqa bering. Har bir yurishni ko‘rib chiqyapman.',
  'Your opponent': 'Raqibingiz',
  'your opponent': 'raqibingiz',
  'Opponent': 'Raqib',
  '%s is a book move': '%s — nazariy yurish',
  '%s was the only legal move': '%s yagona mumkin bo‘lgan yurish edi',
  '%s is the best move': '%s — eng yaxshi yurish',
  'You gave up material and the position holds up.': 'Siz material berdingiz va pozitsiya bardosh beradi.',
  'They gave up material and the position holds up.': 'Raqib material berdi va pozitsiya bardosh beradi.',
  'It was the only move that kept the position together.': 'Bu pozitsiyani saqlab qolgan yagona yurish edi.',
  'You had just slipped, and this lets them off the hook.': 'Siz hozirgina xato qilgandingiz, bu yurish esa sizni qutqarib yubordi.',
  'Best was': 'Eng yaxshisi',
  'Best was {0}': 'Eng yaxshisi {0}',
  'Best was {0} {1}': 'Eng yaxshisi {0} {1}',
  'Waiting for Stockfish…': 'Stockfish kutilmoqda…',
  'Evaluation %n.': 'Baho %n.',
  'Evaluation +%n.': 'Baho +%n.',
  'Evaluation -%n.': 'Baho -%n.',
  'a draw': 'durang',
  'a line you are trying': 'siz sinayotgan variant',
  'the starting position': 'boshlang‘ich pozitsiya',
  'Checkmate': 'Mat',
  'Stalemate': 'Pat',
  'Engine lines are off.': 'Dvigatel variantlari o‘chiq.',
  'Live lines start when the review is done.': 'Jonli variantlar tahlil tugagach boshlanadi.',
  'Thinking…': 'O‘ylamoqda…',
  'Start': 'Boshlash',
  'Sound off (M)': 'Ovozni o‘chirish (M)',
  'Sound on (M)': 'Ovozni yoqish (M)',
  'You beat {0}': 'Siz {0}ni yutdingiz',
  'You lost to {0}': 'Siz {0}ga yutqazdingiz',
  'You drew with {0}': '{0} bilan durang',
  'You vs {0}': 'Siz vs {0}',
  'You beat {o}': 'Siz {o}ni yutdingiz',
  'You lost to {o}': 'Siz {o}ga yutqazdingiz',
  'You drew with {o}': '{o} bilan durang',
  'You vs {o}': 'Siz vs {o}',
  'You lost to': 'Siz yutqazdingiz:',
  '%n min': '%n daq',
  '%n sec': '%n soniya',
  'Loading the game…': 'O‘yin yuklanmoqda…',
  'Could not load this game': 'Bu o‘yinni yuklab bo‘lmadi',
  'Could not read this game': 'Bu o‘yinni o‘qib bo‘lmadi',
  'Only standard chess games can be reviewed.': 'Faqat standart shaxmat o‘yinlarini tahlil qilish mumkin.',
  'Nothing to review': 'Tahlil qiladigan narsa yo‘q',
  'This game has no moves.': 'Bu o‘yinda yurishlar yo‘q.',
  'Link copied': 'Havola nusxalandi',
  'Copy this link:': 'Bu havolani nusxalang:',
  'Final position': 'Yakuniy pozitsiya',
  'My game review on Shohmot': 'Shohmot’dagi o‘yin tahlilim',
  'Paste a Lichess link or a PGN first.': 'Avval Lichess havolasi yoki PGN joylang.',
  'Chess.com links can’t be opened directly. Find the game by your Chess.com username, or open it on Chess.com, press Share, choose PGN and paste that here.': 'Chess.com havolalarini to‘g‘ridan-to‘g‘ri ochib bo‘lmaydi. O‘yinni Chess.com nomingiz bo‘yicha toping yoki uni Chess.com’da ochib, “Share”ni bosing, PGN’ni tanlang va shu yerga joylang.',
  'That isn’t a game Shohmot can read. Paste a Lichess link, or a PGN of a standard chess game.': 'Bu Shohmot o‘qiy oladigan o‘yin emas. Lichess havolasi yoki standart shaxmat o‘yini PGN’ini joylang.',
  'Classic (recorded)': 'Klassik (yozib olingan)',
  'Thock (deep wood)': 'Tak (chuqur yog‘och)',
  'Tock (crisp wood)': 'Tuk (jarangdor yog‘och)',
  'Click (light plastic)': 'Chiq (yengil plastik)',
  'Soft (felt)': 'Yumshoq (kigiz)',
  'Marble (bright)': 'Marmar (yorqin)',
  'Stockfish failed to load.': 'Stockfish yuklanmadi.',
  'Stopped': 'To‘xtatildi',
  'Game review': 'O‘yin tahlili',
  'This move': 'Bu yurish',

  // move labels
  'Brilliant': 'Ajoyib',
  'Great': 'Zo‘r',
  'Excellent': 'A’lo',
  'Good': 'Yaxshi',
  'Book': 'Nazariy',
  'Forced': 'Majburiy',
  'Inaccuracy': 'Noaniqlik',
  'Mistake': 'Xato',
  'Miss': 'Boy berilgan imkoniyat',
  'Blunder': 'Qo‘pol xato',
  'Allowed a mate': 'Matga yo‘l qo‘ydi',
  'Missed a mate': 'Matni ko‘rmadi',
  'Left a piece hanging': 'Donani himoyasiz qoldirdi',
  'Lost material': 'Material yo‘qotdi',
  'Missed a chance': 'Imkoniyatni boy berdi',
  'Let the position slip': 'Pozitsiyani qo‘ldan chiqardi',
  'the queen': 'farzin',
  'a rook': 'ruh',
  'a piece': 'dona',
  'a pawn': 'piyoda',


  // ---------- the game picker ----------
  'How to find the game': 'O‘yinni qanday topish',
  'Your username': 'Foydalanuvchi nomingiz',
  'Your recent games': 'So‘nggi o‘yinlaringiz',
  'Free, with Stockfish %n in your browser. No account needed.': 'Bepul, brauzeringizdagi Stockfish %n bilan. Hisob shart emas.',
  'Find my games': 'O‘yinlarimni topish',
  'Show older games': 'Eskiroq o‘yinlarni ko‘rsatish',
  'On Chess.com, open the game, press Share, choose PGN and copy it. Or {0}.': 'Chess.com’da o‘yinni oching, “Share”ni bosing, PGN’ni tanlab nusxalang. Yoki {0}.',
  'Choose a .pgn file': '.pgn faylni tanlang',
  'or drop it here': 'yoki shu yerga tashlang',
  '{0} {1} {2}': '{0} {1} {2}',
  'The file stays on your device. If it holds several games, the first one is reviewed.': 'Fayl qurilmangizda qoladi. Unda bir nechta o‘yin bo‘lsa, birinchisi tahlil qilinadi.',
  'Looking further back…': 'Uzoqroqqa qaralmoqda…',
  'No games found.': 'O‘yin topilmadi.',
  'No games in the last {days} days on {user}.': '{user}da so‘nggi {days} kunda o‘yin yo‘q.',
  'Your 50 latest games on {user}. Pick one to review.': '{user}dagi so‘nggi 50 ta o‘yiningiz. Tahlil uchun birini tanlang.',
  '{n} game on {user}. Pick one to review.': '{user}da {n} ta o‘yin. Tahlil uchun birini tanlang.',
  '{n} games on {user}. Pick one to review.': '{user}da {n} ta o‘yin. Tahlil uchun birini tanlang.',
  'That file is too big for one game. Pick a .pgn file under 5 MB.': 'Bitta o‘yin uchun fayl juda katta. 5 MB dan kichik .pgn fayl tanlang.',
  'That doesn’t look like a PGN file. It should have moves like “1. e4 e5”.': 'Bu PGN faylga o‘xshamaydi. Unda “1. e4 e5” kabi yurishlar bo‘lishi kerak.',

  // ---------- analysis board ----------
  'Analysis board · Shohmot': 'Tahlil taxtasi · Shohmot',
  'Paste a PGN or FEN…': 'PGN yoki FEN joylang…',
  'PGN or FEN': 'PGN yoki FEN',
  'Close simulation': 'Simulyatsiyani yopish',
  'Back to analysis': 'Tahlilga qaytish',
  'Who plays White': 'Oqlarda kim o‘ynaydi',
  'Who plays Black': 'Qoralarda kim o‘ynaydi',
  'Take back your last move and Stockfish\'s reply': 'Oxirgi yurishingiz va Stockfish javobini qaytarish',
  'Start again with a new board': 'Yangi taxta bilan qaytadan boshlash',
  'Put pieces anywhere, starting from this position': 'Shu pozitsiyadan boshlab donalarni istalgan joyga qo‘ying',
  'Play Stockfish from here, or watch it play itself': 'Shu yerdan Stockfish bilan o‘ynang yoki uning o‘zi bilan o‘ynashini tomosha qiling',
  'Load': 'Yuklash',
  'Set Up Position': 'Pozitsiya tuzish',
  'Put pieces anywhere and see the best move': 'Donalarni istalgan joyga qo‘ying va eng yaxshi yurishni ko‘ring',
  'New Analysis': 'Yangi tahlil',
  'Start with a new board': 'Yangi taxta bilan boshlash',
  'Play Stockfish': 'Stockfish bilan o‘ynash',
  'Play against Stockfish, or watch it play itself': 'Stockfish’ga qarshi o‘ynang yoki uning o‘zi bilan o‘ynashini tomosha qiling',
  'Paste a game for a full Stockfish review': 'To‘liq Stockfish tahlili uchun o‘yinni joylang',
  'Who moves': 'Kim yuradi',
  'White to move': 'Oqlar yuradi',
  'Black to move': 'Qoralar yuradi',
  'Castling {0}': 'Rokirovka {0}',
  'Castling': 'Rokirovka',
  'Clear board': 'Taxtani tozalash',
  'Flip board': 'Taxtani aylantirish',
  'Pick a piece above or below the board, then click squares to put it there. Drag pieces to move them, or off the board to remove them. Right-click empties a square.': 'Taxtaning tepasi yoki pastidan donani tanlang, so‘ng uni qo‘yish uchun kataklarni bosing. Donalarni siljitish uchun sudrang, olib tashlash uchun taxtadan tashqariga suring. O‘ng tugma katakni bo‘shatadi.',
  'Analyze': 'Tahlil qilish',
  'Simulate a game': 'O‘yinni simulyatsiya qilish',
  'Stockfish': 'Stockfish',
  'Beginner': 'Boshlovchi',
  'Casual': 'Havaskor',
  'Intermediate': 'O‘rta',
  'Advanced': 'Ilg‘or',
  'Expert': 'Ekspert',
  'Maximum': 'Maksimal',
  'Slow': 'Sekin',
  'Normal': 'Oddiy',
  'Take back': 'Qaytarish',
  'New': 'Yangi',
  '{0} New': '{0} Yangi',
  'Set Up': 'Tuzish',
  '{0} Set Up': '{0} Tuzish',
  'Play': 'O‘ynash',
  '{0} Play': '{0} O‘ynash',
  'Make main line': 'Asosiy variant qilish',
  'Delete from here': 'Shu yerdan o‘chirish',
  'Load PGN / FEN': 'PGN / FEN yuklash',
  'Copy PGN': 'PGN nusxalash',
  'Copy FEN': 'FEN nusxalash',
  'Load a position or game': 'Pozitsiya yoki o‘yin yuklash',
  'Paste a PGN (variations are kept) or a FEN.': 'PGN (variantlar saqlanadi) yoki FEN joylang.',
  'Checkmate. White wins': 'Mat. Oqlar yutdi',
  'Checkmate. Black wins': 'Mat. Qoralar yutdi',
  'Draw: not enough material': 'Durang: material yetarli emas',
  'Draw by repetition': 'Takrorlanish bilan durang',
  'Custom position': 'Maxsus pozitsiya',
  'Move a piece to start. Every move you try is kept: going back and playing something else adds a variation.': 'Boshlash uchun donani suring. Sinagan har bir yurishingiz saqlanadi: orqaga qaytib boshqa yurish qilsangiz, variant qo‘shiladi.',
  'Resume': 'Davom ettirish',
  'Pause': 'To‘xtatish',
  'Stockfish could not start in this browser.': 'Stockfish bu brauzerda ishga tushmadi.',
  'Go back a move or two to play it differently.': 'Boshqacha o‘ynash uchun bir-ikki yurish orqaga qayting.',
  'Pick Stockfish for at least one side.': 'Kamida bitta tomonga Stockfish’ni tanlang.',
  'Your move': 'Sizning yurishingiz',
  'Your move as White.': 'Sizning yurishingiz, oqlar bilan.',
  'Your move as Black.': 'Sizning yurishingiz, qoralar bilan.',
  'Paused. Resume carries on from the position on the board.': 'To‘xtatildi. “Davom ettirish” taxtadagi pozitsiyadan davom etadi.',
  'Play Stockfish from the position on the board. White to move.': 'Taxtadagi pozitsiyadan Stockfish bilan o‘ynang. Oqlar yuradi.',
  'Play Stockfish from the position on the board. Black to move.': 'Taxtadagi pozitsiyadan Stockfish bilan o‘ynang. Qoralar yuradi.',
  'Stockfish plays both sides from the position on the board. White to move.': 'Stockfish taxtadagi pozitsiyadan ikkala tomon uchun o‘ynaydi. Oqlar yuradi.',
  'Stockfish plays both sides from the position on the board. Black to move.': 'Stockfish taxtadagi pozitsiyadan ikkala tomon uchun o‘ynaydi. Qoralar yuradi.',
  'PGN copied': 'PGN nusxalandi',
  'FEN copied': 'FEN nusxalandi',
  'Paste a PGN or a FEN first.': 'Avval PGN yoki FEN joylang.',
  'That FEN is not a legal position.': 'Bu FEN qonuniy pozitsiya emas.',
  'Clear this analysis and start again from the starting position?': 'Bu tahlil tozalanib, boshlang‘ich pozitsiyadan qayta boshlansinmi?',
  'White needs a king.': 'Oqlarga shoh kerak.',
  'Black needs a king.': 'Qoralarga shoh kerak.',
  'White can only have one king.': 'Oqlarda faqat bitta shoh bo‘lishi mumkin.',
  'Black can only have one king.': 'Qoralarda faqat bitta shoh bo‘lishi mumkin.',
  'Pawns can\'t stand on the first or last rank.': 'Piyodalar birinchi yoki oxirgi qatorda turolmaydi.',
  'This position is not legal.': 'Bu pozitsiya qonuniy emas.',
  'White\'s king is in check, so it has to be White to move.': 'Oqlar shohiga shoh berilgan, shuning uchun navbat oqlarda bo‘lishi kerak.',
  'Black\'s king is in check, so it has to be Black to move.': 'Qoralar shohiga shoh berilgan, shuning uchun navbat qoralarda bo‘lishi kerak.',
  'Board editor': 'Taxta muharriri',
  'That FEN isn\'t complete yet.': 'Bu FEN hali to‘liq emas.',
  'The FEN in this PGN is not a legal position.': 'Bu PGN’dagi FEN qonuniy pozitsiya emas.',
  'A variation starts before any move.': 'Variant hech qanday yurishdan oldin boshlanyapti.',
  'A variation closes that never opened.': 'Ochilmagan variant yopilyapti.',
  '"%s" is not a legal move there.': '“%s” u yerda qonuniy yurish emas.',
  'No moves found.': 'Yurishlar topilmadi.',
  'Stockfish %n': 'Stockfish %n',
  'Stockfish %n lite': 'Stockfish %n lite',

  // Move statistics on the boards.
  'Statistics': 'Statistika',
  'Move statistics': 'Yurishlar statistikasi',
  'Whose games': 'Kimning o‘yinlari',
  'Players': 'O‘yinchilar',
  'Masters': 'Ustalar',
  'All ratings': 'Barcha reytinglar',
  'Under %n': '%n dan past',
  'Over %n': '%n dan yuqori',
  '{n} games': '{n} o‘yin',
  'White wins %n%, draws %n%, Black wins %n%': 'Oqlar yutadi %n%, durang %n%, qoralar yutadi %n%',
  'The game is over.': 'O‘yin tugagan.',
  'No games in the database reached this position.': 'Bazada bu pozitsiyaga yetgan o‘yin yo‘q.',
  'The statistics could not be loaded.': 'Statistikani yuklab bo‘lmadi.',
  'Live from Lichess: blitz, rapid and classical': 'Lichess’dan jonli: blits, rapid va klassik',
  'Live from Lichess’s masters database': 'Lichess ustalar bazasidan jonli',
  'Sampled from Lichess: blitz, rapid and classical': 'Lichess o‘yinlaridan namuna: blits, rapid va klassik',
  'Players rated %n+, from Lichess broadcasts': 'Reytingi %n+ o‘yinchilar, Lichess translatsiyalaridan',
};
