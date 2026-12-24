import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseFen, applyUci, replay } from '../tools/reels/board.mjs';
import { validateSpec } from '../tools/reels/render.mjs';
import { checkApproval, fingerprint } from '../tools/reels/publish.mjs';

test('reel board: castling moves the rook too', () => {
  const p = replay(undefined, ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'e1g1']);
  assert.equal(p.squares.g1, 'wK');
  assert.equal(p.squares.f1, 'wR');
  assert.equal(p.squares.h1, undefined);
});

test('reel board: en passant removes the passed pawn', () => {
  const p = replay(undefined, ['e2e4', 'a7a6', 'e4e5', 'd7d5', 'e5d6']);
  assert.equal(p.squares.d6, 'wP');
  assert.equal(p.squares.d5, undefined);
});

test('reel board: promotion', () => {
  const r = applyUci(parseFen('8/P7/8/8/8/8/8/k6K w - - 0 1'), 'a7a8q');
  assert.equal(r.position.squares.a8, 'wQ');
});

test('reel spec: catches a move from an empty square', () => {
  const problems = validateSpec({ id: 'bad-spec', lang: 'uz', moves: ['e2e4', 'e2e4'], right: { move: 'e7e5' }, text: { hook: 'a', question: 'b', right: 'c' }, caption: 'x' });
  assert.ok(problems.some((p) => p.includes('No piece')));
});

test('reel spec: the samples are valid', () => {
  for (const name of ['sample-blunder-uz', 'sample-puzzle-ru']) {
    const spec = JSON.parse(readFileSync(new URL(`../tools/reels/specs/${name}.json`, import.meta.url), 'utf8'));
    assert.deepEqual(validateSpec(spec), []);
  }
});

test('reel approval: a changed caption blocks posting', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reel-'));
  writeFileSync(join(dir, 'reel.mp4'), 'video');
  writeFileSync(join(dir, 'caption.txt'), 'caption');
  assert.match(checkApproval(dir)[0], /not been approved/);
  writeFileSync(join(dir, 'approved.json'), JSON.stringify({ id: 'x', approvedAt: new Date().toISOString(), files: fingerprint(dir) }));
  assert.deepEqual(checkApproval(dir), []);
  writeFileSync(join(dir, 'caption.txt'), 'another caption');
  assert.deepEqual(checkApproval(dir), ['The caption changed after it was approved.']);
});

test('reel approval: expires after 7 days', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reel-'));
  writeFileSync(join(dir, 'reel.mp4'), 'video');
  writeFileSync(join(dir, 'caption.txt'), 'caption');
  writeFileSync(join(dir, 'approved.json'), JSON.stringify({ id: 'x', approvedAt: '2020-01-01T00:00:00Z', files: fingerprint(dir) }));
  assert.match(checkApproval(dir)[0], /older than 7 days/);
});

test('reel spec: the table-style samples are valid and build frames', async () => {
  const { __peek } = await import('../tools/reels/render.mjs');
  for (const name of ['table-blunder-en', 'table-puzzle-en']) {
    const spec = JSON.parse(readFileSync(new URL(`../tools/reels/specs/${name}.json`, import.meta.url), 'utf8'));
    assert.deepEqual(validateSpec(spec), []);
    const frames = __peek(spec).reduce((a, f) => a + f.n, 0);
    assert.ok(frames > 30 * 10 && frames < 30 * 60, `${name}: ${frames} frames`);
  }
});

test('reel voice: moves are read as words', async () => {
  const { speakable } = await import('../tools/reels/voice.mjs');
  assert.equal(speakable('...Nf6?? Qxf7 is mate.'), 'Knight f6? Queen takes f7 is mate.');
  assert.equal(speakable('Queen b8+!! The knight takes.'), 'Queen b8 check! The knight takes.');
  assert.equal(speakable('exd5 then O-O'), 'e takes d5 then castles');
});
