// Narration for reels. Each caption line is spoken, and the caption's words
// light up in time with the voice.
//
// Providers:
//   elevenlabs  the real voice. Needs ELEVENLABS_API_KEY. REEL_VOICE_ID picks the
//               voice (default Brian, one of ElevenLabs' own voices; don't point it
//               at a cloned voice you don't have the rights to). Uzbek uses eleven_v3,
//               other languages REEL_VOICE_MODEL or eleven_multilingual_v2.
//               Lines are cached in tools/reels/cache/, so a re-render costs nothing.
//   flite       an offline robot voice built into ffmpeg, English only, for checking
//               timing before spending credits.
//
// Your own voice beats both: record each line on your phone and list the files in
// the spec as "voice": { "files": { "hook": "rec/hook.m4a", ... } } (paths relative
// to the spec). Recorded lines are used as they are, and no provider is called.
//
// ElevenLabs tuning: REEL_VOICE_MODEL=eleven_v3 is the most expressive and reads
// audio tags written into a spoken line, like "[gasps] Queen takes f7." Lower
// REEL_VOICE_STABILITY (default 0.35) gives a livelier, less even read;
// REEL_VOICE_STYLE (default 0.3) adds expression.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const CACHE = join(HERE, 'cache');
const SR = 48000;

// "...Nf6??" is unreadable aloud, so moves are spoken as words.
const PIECE = { en: { K: 'King', Q: 'Queen', R: 'Rook', B: 'Bishop', N: 'Knight' } };
export function speakable(text, lang = 'en') {
  if (lang !== 'en') return text.replace(/[!?]{2,}/g, '').replace(/\.\.\./g, '');
  return text
    .replace(/(^|\s)\.{3}/g, '$1')
    .replace(/\bO-O-O\b/g, 'castles long').replace(/\bO-O\b/g, 'castles')
    .replace(/\b([KQRBN])?([a-h])?x?([a-h][1-8])(=?[QRBN])?\+?#?(?=[\s!?.,]|$)/g, (m, p, from, to, promo) => {
      if (!/[a-h][1-8]/.test(to)) return m;
      const words = [];
      if (p) words.push(PIECE.en[p]); else if (m.includes('x') && from) words.push(from);
      if (m.includes('x')) words.push('takes');
      words.push(to);
      if (promo) words.push('promotes to', PIECE.en[promo.replace('=', '')].toLowerCase());
      if (m.includes('#')) words.push('mate'); else if (m.includes('+')) words.push('check');
      return words.join(' ');
    })
    .replace(/([!?])[!?]+/g, '$1')
    .replace(/\s+/g, ' ').trim();
}

function run(cmd, args, input) {
  const res = spawnSync(cmd, args, { input, maxBuffer: 1 << 28 });
  if (res.status !== 0) throw new Error(`${cmd} failed: ${String(res.stderr).slice(-800)}`);
  return res.stdout;
}

// Any audio file -> mono 48 kHz Float32Array.
function decode(path) {
  const raw = run('ffmpeg', ['-v', 'error', '-i', path, '-f', 'f32le', '-ac', '1', '-ar', String(SR), '-']);
  return new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4).slice();
}

// Word start times for the caption. With the provider's character timings and
// the same text, use them; otherwise spread the words over the line by length.
function wordTimes(caption, spoken, duration, alignment) {
  const words = caption.split(/\s+/).filter(Boolean);
  if (alignment && spoken === caption) {
    const times = []; let inWord = false;
    alignment.characters.forEach((ch, i) => {
      const space = /\s/.test(ch);
      if (!space && !inWord) times.push(alignment.character_start_times_seconds[i]);
      inWord = !space;
    });
    if (times.length === words.length) return times;
  }
  const total = words.reduce((a, w) => a + w.length + 1, 0);
  let acc = 0;
  return words.map((w) => { const t = (acc / total) * duration * 0.92; acc += w.length + 1; return t; });
}

async function elevenlabs(spoken, lang) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error('Set ELEVENLABS_API_KEY to use the ElevenLabs voice, or use --voice flite for an offline preview.');
  const voice = process.env.REEL_VOICE_ID || 'nPczCjzI2devNBz1zQrb';
  const model = lang === 'uz' ? 'eleven_v3' : process.env.REEL_VOICE_MODEL || 'eleven_multilingual_v2';
  const id = createHash('sha256').update(JSON.stringify([voice, model, spoken])).digest('hex').slice(0, 24);
  mkdirSync(CACHE, { recursive: true });
  const meta = join(CACHE, `${id}.json`); const mp3 = join(CACHE, `${id}.mp3`);
  if (!existsSync(meta)) {
    const api = (process.env.ELEVENLABS_API_URL || 'https://api.elevenlabs.io').replace(/\/+$/, '');
    const res = await fetch(`${api}/v1/text-to-speech/${voice}/with-timestamps?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify({
        text: spoken,
        model_id: model,
        voice_settings: { stability: Number(process.env.REEL_VOICE_STABILITY || 0.35), similarity_boost: 0.8, style: Number(process.env.REEL_VOICE_STYLE || 0.3), use_speaker_boost: true },
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.audio_base64) throw new Error(`ElevenLabs: ${json.detail?.message || json.detail || res.status}`);
    writeFileSync(mp3, Buffer.from(json.audio_base64, 'base64'));
    writeFileSync(meta, JSON.stringify({ alignment: json.alignment || null }));
  }
  return { file: mp3, alignment: JSON.parse(readFileSync(meta, 'utf8')).alignment };
}

function flite(spoken) {
  mkdirSync(CACHE, { recursive: true });
  const id = createHash('sha256').update('flite:' + spoken).digest('hex').slice(0, 24);
  const wav = join(CACHE, `${id}.wav`);
  const txt = join(CACHE, `${id}.txt`);
  if (!existsSync(wav)) {
    writeFileSync(txt, spoken);
    run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `flite=textfile=${txt}:voice=slt`, '-af', 'atempo=1.08', '-ar', String(SR), wav]);
  }
  return { file: wav, alignment: null };
}

// lines: [{ text (the caption), spoken? }] -> Map(caption text -> { samples, duration, times })
export async function narrate(lines, { lang, provider }) {
  const out = new Map();
  for (const line of lines) {
    if (!line?.text || out.has(line.text)) continue;
    const spoken = line.spoken || speakable(line.text, lang);
    const { file, alignment } = line.file ? { file: line.file, alignment: null } : provider === 'flite' ? flite(spoken) : await elevenlabs(spoken, lang);
    const samples = decode(file);
    const duration = samples.length / SR;
    out.set(line.text, { samples, duration, times: wordTimes(line.text, spoken, duration, alignment) });
  }
  return out;
}
