// Uzbek: the game review (with Fischer's lines and the move explanations),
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
// The coach's list of moments: "12. Nxb5, your great." / "1 of 5: 9… b5, your opponent’s mistake."
for (const [l, uz] of Object.entries(LABEL)) {
  const en = l === 'inaccuracy' ? 'inaccuracy' : l;
  const stop = l === 'brilliant' ? '!' : '.';
  for (const [no, noUz] of [['%n.', '%n.'], ['%n…', '%n…']]) {
    generated[`${no} %s, your ${en}${stop}`] = `${noUz} %s — sizning yurishingiz: ${uz}${stop}`;
    generated[`${no} %s, your opponent’s ${en}${stop}`] = `${noUz} %s — raqib yurishi: ${uz}${stop}`;
    generated[`%n of %n: ${no} %s, your ${en}${stop}`] = `%1/%2: ${noUz.replace('%n', '%3')} %s — sizning yurishingiz: ${uz}${stop}`;
    generated[`%n of %n: ${no} %s, your opponent’s ${en}${stop}`] = `%1/%2: ${noUz.replace('%n', '%3')} %s — raqib yurishi: ${uz}${stop}`;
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
// Fischer's line for each move as "Show me why" plays it (why.mjs narrate()), and the quiz.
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

// Fischer's one-line verdict: "87.4 accuracy. One bad move. We fix it."
const TODO = {
  'Clean game. That’s chess.': 'Toza o‘yin. Shaxmat shu.',
  'One bad move. We fix it.': 'Bitta yomon yurish. Tuzatamiz.',
  '%n bad moves. We fix them.': '%n ta yomon yurish. Tuzatamiz.',
};
for (const [en, uz] of Object.entries(TODO)) {
  generated[en] = uz;
  generated[`%n accuracy. ${en}`] = `Aniqlik %n. ${uz}`;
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
  'Read aloud (V)': 'Ovoz bilan o‘qish (V)',
  'Evaluation over the game': 'O‘yin davomidagi baho',
  'View': 'Ko‘rinish',
  'Ask Fischer about this game': 'Fischer’dan bu o‘yin haqida so‘rang',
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
  'Fischer': 'Fischer',
  'your coach': 'murabbiyingiz',
  '{0} your coach': '{0} murabbiyingiz',
  'Read the coach aloud': 'Murabbiyni ovoz bilan o‘qish',
  'Share': 'Ulashish',
  'Starting Stockfish…': 'Stockfish ishga tushmoqda…',
  'Report': 'Hisobot',
  'Coach me through it': 'Menga tushuntirib ber',
  'Step through the key moments': 'Asosiy lahzalarni ko‘rib chiqish',
  'Fischer’s coaching is written by Claude, an AI from Anthropic. When you start, this game’s moves and Stockfish’s notes on them are sent to answer you; nothing is kept. AI can make mistakes: Stockfish’s numbers are the ones to trust.': 'Fischer maslahatlarini Anthropic’ning sun’iy intellekti Claude yozadi. Boshlaganingizda javob berish uchun shu o‘yin yurishlari va ularga Stockfish izohlari yuboriladi; hech narsa saqlanmaydi. Sun’iy intellekt xato qilishi mumkin: Stockfish raqamlariga ishoning.',
  'Ask': 'So‘rash',
  'By phase': 'Bosqichlar bo‘yicha',
  'Your key moments': 'Asosiy lahzalaringiz',
  'Best': 'Eng yaxshi',
  'Skills': 'Ko‘nikmalar',
  'Next mistake': 'Keyingi xato',
  'Fischer, your coach{0}': 'Murabbiyingiz Fischer{0}',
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
  'Fischer’s voice (V)': 'Fischer ovozi (V)',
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

  // ---------- Fischer ----------
  'Go on': 'Davom et',
  'Go on.': 'Davom et.',
  'Why was this move bad?': 'Bu yurish nega yomon?',
  'Explain this position': 'Bu pozitsiyani tushuntir',
  'What should I work on?': 'Nima ustida ishlashim kerak?',
  'Fischer. Give me a minute. I’m going through every move. Then I show you where you won it and where you threw it away.': 'Fischer. Bir daqiqa bering. Har bir yurishni ko‘rib chiqyapman. Keyin qayerda yutganingizni va qayerda boy berganingizni ko‘rsataman.',
  'Done. Verdict’s up top. Now we go through it.': 'Tayyor. Hukm tepada. Endi ko‘rib chiqamiz.',
  'Done. Verdict’s up top. Want to see where this game was decided?': 'Tayyor. Hukm tepada. O‘yin qayerda hal bo‘lganini ko‘rmoqchimisiz?',
  'Fischer couldn’t answer just now. Try again in a moment.': 'Fischer hozir javob bera olmadi. Birozdan keyin qayta urining.',
  'Nothing to go through. Every move held. That’s chess.': 'Ko‘rib chiqadigan narsa yo‘q. Har bir yurish o‘zini oqladi. Shaxmat shu.',
  'One moment decided this game. Here’s the first.': 'Bu o‘yinni bitta lahza hal qildi. Mana u.',
  '%n moments decided this game. Here’s the first.': 'Bu o‘yinni %n ta lahza hal qildi. Mana birinchisi.',
  'Next moment': 'Keyingi lahza',
  'That’s all: start again': 'Hammasi shu: qaytadan boshlash',
  'Ask Fischer (AI)': 'Fischer’dan so‘rang (AI)',
  'You walked into mate. Look at every check he has. Every one.': 'Matga o‘zingiz kirib bordingiz. Uning har bir shoh berishiga qarang. Har biriga.',
  'No air for your king and you play a quiet move. Coffeehouse chess. Give the king a square first.': 'Shohingizga havo yo‘q, siz esa jimgina yurish qilasiz. Choyxona shaxmati. Avval shohga katak bering.',
  'He was dead and you let him walk. Checks first. Always.': 'U tamom edi, siz esa uni qo‘yib yubordingiz. Avval shoh berishlar. Har doim.',
  'Mate was right there. You didn’t look. Checks, captures, threats. In that order.': 'Mat shundoqqina turgandi. Qaramadingiz. Shoh berish, olish, tahdid. Aynan shu tartibda.',
  'You gave a piece away. For nothing. Before you let go, look at what’s hanging.': 'Donani tekinga berdingiz. Qo‘yib yuborishdan oldin nima himoyasiz turganiga qarang.',
  'A free piece. Even a patzer takes that. Don’t hand them out.': 'Tekin dona. Uni hatto patzer ham oladi. Ularni tarqatmang.',
  'That drops material. Count attackers and defenders. Count. Don’t hope.': 'Bu material yo‘qotadi. Hujumchilar va himoyachilarni sanang. Sanang. Umid qilmang.',
  'You stopped guarding something, and now it’s gone. Look at what every move leaves behind.': 'Nimanidir himoya qilmay qo‘ydingiz, endi u yo‘q. Har bir yurish ortda nima qoldirishiga qarang.',
  'He blundered and you let him off. When he slips, you punish him. Every time.': 'U qo‘pol xato qildi, siz esa kechirdingiz. U toyilganda jazolang. Har safar.',
  'He handed you the game and you handed it back. I’d have seen that in two seconds.': 'U o‘yinni sizga berdi, siz esa qaytarib berdingiz. Men buni ikki soniyada ko‘rardim.',
  'Nothing’s lost yet. But now you’re the one squirming. Find his best reply, not the one you want.': 'Hali hech narsa yo‘qotilmagan. Lekin endi siz to‘lg‘onyapsiz. U xohlagan javobni emas, uning eng yaxshi javobini toping.',
  'This is where it starts to slide. Forcing moves first. Then commit.': 'Hammasi shu yerdan sirpana boshlaydi. Avval majburlovchi yurishlar. Keyin qaror qiling.',
  'You stopped calculating one move too soon. What’s his best answer? Find it.': 'Hisoblashni bir yurish erta to‘xtatdingiz. Uning eng yaxshi javobi qaysi? Toping.',
  'Looks fine. It isn’t. The trouble is one move deeper.': 'Yaxshi ko‘rinadi. Unday emas. Muammo bir yurish chuqurroqda.',
  'Loose. Every move should do two jobs.': 'Bo‘sh. Har bir yurish ikki ishni bajarishi kerak.',
  'Not a disaster. Not the best move either. I don’t play second-best moves.': 'Falokat emas. Lekin eng yaxshi yurish ham emas. Men ikkinchi darajali yurish qilmayman.',
  'He left his king open. One of your checks mates. Find it.': 'U shohini ochiq qoldirdi. Shoh berishlaringizdan biri mat qiladi. Toping.',
  'He had mate and missed it. You got lucky. Don’t count on it twice.': 'Unda mat bor edi va u ko‘rmadi. Omadingiz keldi. Ikkinchi marta bunga umid qilmang.',
  'He left something hanging. Take it. Free material wins games.': 'U nimanidir himoyasiz qoldirdi. Oling. Tekin material o‘yinni yutadi.',
  'He just dropped material. See what his move stopped guarding, and take it.': 'U hozirgina material tashladi. Uning yurishi nimani himoya qilmay qo‘yganini ko‘ring va oling.',
  'He missed his chance. Don’t give him another one.': 'U imkoniyatini boy berdi. Unga yana imkon bermang.',
  'He’s drifting. Squeeze him. Don’t let him breathe.': 'U yo‘ldan adashyapti. Siqing. Nafas olishiga qo‘ymang.',
  'Small slip by him. Small edges add up. Keep squeezing.': 'Undan kichik xato. Kichik ustunliklar yig‘iladi. Siqishda davom eting.',
  'You gave up material and it holds. Now he’s squirming.': 'Material berdingiz va u o‘zini oqlaydi. Endi u to‘lg‘onyapti.',
  'A real sacrifice, and it’s sound. That’s chess.': 'Haqiqiy qurbonlik, va u asosli. Shaxmat shu.',
  'The only move, and you found it. Good.': 'Yagona yurish, va siz uni topdingiz. Yaxshi.',
  'Only move. Now you’re playing chess.': 'Yagona yurish. Mana endi shaxmat o‘ynayapsiz.',
  'Good.': 'Yaxshi.',
  'That’s the move.': 'Ana yurish.',
  'Correct.': 'To‘g‘ri.',
  'Strong. Almost the best.': 'Kuchli. Deyarli eng yaxshisi.',
  'Good move.': 'Yaxshi yurish.',
  'Fine. There was better.': 'Mayli. Yaxshirog‘i bor edi.',
  'It does the job. Not the best.': 'Ishini qiladi. Eng yaxshisi emas.',
  'Book. Know your openings cold.': 'Nazariya. Debyutlaringizni yoddan biling.',
  'Only legal move. Nothing to think about.': 'Yagona mumkin bo‘lgan yurish. O‘ylashga hojat yo‘q.',
  'He found a real sacrifice. Study it. Then never allow it again.': 'U haqiqiy qurbonlik topdi. O‘rganing. Keyin bunga boshqa yo‘l qo‘ymang.',
  'He found the only move. Respect it. Then beat him.': 'U yagona yurishni topdi. Hurmat qiling. Keyin uni yenging.',
  '%n.e%n. Best by test.': '%n.e%n. Sinovdan o‘tgan eng yaxshisi.',
  'You won. That’s the point.': 'Siz yutdingiz. Gap shunda.',
  'You lost. Now we find out why.': 'Siz yutqazdingiz. Endi sababini topamiz.',
  'A draw. I don’t play for draws.': 'Durang. Men durang uchun o‘ynamayman.',
  'Fischer needs a breather: that’s a lot of questions for one hour. Try again a little later.': 'Fischer’ga nafas rostlash kerak: bir soat uchun savollar juda ko‘p. Birozdan keyin qayta urining.',
  'Fischer has coached so many games today that it’s resting until tomorrow. The move-by-move notes still work.': 'Fischer bugun shuncha ko‘p o‘yinni tahlil qildiki, ertagacha dam oladi. Yurishma-yurish izohlar ishlayveradi.',
  'Fischer can’t help with that one. Ask about the game instead.': 'Fischer bunga yordam bera olmaydi. Yaxshisi o‘yin haqida so‘rang.',
  'Fischer’s AI coaching isn’t switched on for this site.': 'Bu saytda Fischer’ning AI maslahatlari yoqilmagan.',
  'Say something to Fischer first.': 'Avval Fischer’ga biror narsa yozing.',
  'Fischer is busy right now. Try again in a minute.': 'Fischer hozir band. Bir daqiqadan keyin qayta urining.',
  'Fischer isn’t set up correctly on this site.': 'Bu saytda Fischer to‘g‘ri sozlanmagan.',
  'Fischer couldn’t follow that conversation. Start a new one.': 'Fischer bu suhbatni tushuna olmadi. Yangisini boshlang.',
  'That conversation is too long. Start a new one.': 'Suhbat juda uzun. Yangisini boshlang.',
  'That conversation isn’t one Fischer can read.': 'Fischer bu suhbatni o‘qiy olmaydi.',
  'Fischer has talked so much today that the voice is resting until tomorrow.': 'Fischer bugun shuncha ko‘p gapirdiki, ovozi ertagacha dam oladi.',
  'Fischer’s voice has used up this month’s words. The browser’s voice fills in until the plan renews.': 'Fischer ovozi bu oyning so‘z limitini tugatdi. Tarif yangilanguncha brauzer ovozi o‘qiydi.',
  'The coach’s voice isn’t set up correctly on this site.': 'Bu saytda murabbiy ovozi to‘g‘ri sozlanmagan.',
  'The coach’s voice is busy. Try again in a moment.': 'Murabbiy ovozi band. Birozdan keyin qayta urining.',
  'The coach’s voice couldn’t be reached just now.': 'Hozir murabbiy ovoziga ulanib bo‘lmadi.',
  'The coach’s voice isn’t switched on for this site.': 'Bu saytda murabbiy ovozi yoqilmagan.',
  'The coach’s voice isn’t switched on for this account.': 'Bu hisobda murabbiy ovozi yoqilmagan.',
  'That’s a lot of talking for one hour. The voice is back a little later.': 'Bir soat uchun gap juda ko‘p. Ovoz birozdan keyin qaytadi.',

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
