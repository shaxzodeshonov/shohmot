#!/usr/bin/env node
// Approve, then post, a rendered reel to Instagram with Meta's official
// Content Publishing API. A reel posts only if it was approved first, and only
// if the video and caption are byte-for-byte what was approved.
//
//   node tools/reels/publish.mjs approve tools/reels/out/<id>
//   node tools/reels/publish.mjs post tools/reels/out/<id> --video-url https://... [--dry-run]
//   node tools/reels/publish.mjs post tools/reels/out/<id> --upload local       (Facebook Login only)
//   node tools/reels/publish.mjs limit
//
// Settings (environment):
//   IG_USER_ID       the Instagram professional account's id
//   IG_ACCESS_TOKEN  a token with instagram_business_content_publish (Instagram Login)
//                    or instagram_content_publish (Facebook Login)
//   IG_GRAPH_HOST    graph.instagram.com (Instagram Login, default) or graph.facebook.com
//   IG_API_VERSION   default v23.0; use the version your Meta app is on

import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';

const APPROVAL_DAYS = 7;

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

export function fingerprint(dir) {
  const files = { video: 'reel.mp4', caption: 'caption.txt', cover: 'cover.jpg' };
  const out = {};
  for (const [key, name] of Object.entries(files)) {
    const path = join(dir, name);
    if (!existsSync(path)) { if (key === 'cover') continue; throw new Error(`Missing ${name} in ${dir}`); }
    out[key] = sha256(readFileSync(path));
  }
  return out;
}

// Returns a list of reasons the reel can't post; empty means it may.
export function checkApproval(dir, now = new Date()) {
  const path = join(dir, 'approved.json');
  if (!existsSync(path)) return ['This reel has not been approved. Run: publish.mjs approve ' + dir];
  const approval = JSON.parse(readFileSync(path, 'utf8'));
  const current = fingerprint(dir);
  const problems = [];
  for (const key of ['video', 'caption', 'cover']) {
    if ((approval.files?.[key] || null) !== (current[key] || null)) problems.push(`The ${key} changed after it was approved.`);
  }
  const age = (now - new Date(approval.approvedAt)) / 86400000;
  if (!(age >= 0 && age <= APPROVAL_DAYS)) problems.push(`The approval is older than ${APPROVAL_DAYS} days. Approve it again.`);
  if (existsSync(join(dir, 'published.json'))) problems.push('This reel is already published.');
  return problems;
}

async function approve(dir, confirmId) {
  const spec = JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8'));
  const caption = readFileSync(join(dir, 'caption.txt'), 'utf8');
  const files = fingerprint(dir);
  const mb = (statSync(join(dir, 'reel.mp4')).size / 1e6).toFixed(1);
  console.log(`Reel: ${spec.id} (${spec.lang}), ${mb} MB\nVideo: ${join(dir, 'reel.mp4')}\n\nCaption:\n${caption}`);
  let typed = confirmId;
  if (!typed) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    typed = (await rl.question(`Watch the video first. To approve posting it publicly, type the reel id (${spec.id}): `)).trim();
    rl.close();
  }
  if (typed !== spec.id) { console.log('Not approved.'); process.exitCode = 1; return; }
  const approval = { id: spec.id, approvedAt: new Date().toISOString(), files };
  writeFileSync(join(dir, 'approved.json'), JSON.stringify(approval, null, 2) + '\n');
  console.log(`Approved ${spec.id}. The approval covers this exact video and caption for ${APPROVAL_DAYS} days.`);
}

function settings() {
  const s = {
    user: process.env.IG_USER_ID, token: process.env.IG_ACCESS_TOKEN,
    host: process.env.IG_GRAPH_HOST || 'graph.instagram.com', version: process.env.IG_API_VERSION || 'v23.0',
  };
  if (!s.user || !s.token) throw new Error('Set IG_USER_ID and IG_ACCESS_TOKEN first (see tools/reels/README.md).');
  if (!['graph.instagram.com', 'graph.facebook.com'].includes(s.host)) throw new Error('IG_GRAPH_HOST must be graph.instagram.com or graph.facebook.com.');
  return s;
}

async function graph(s, method, path, params = {}) {
  const url = new URL(`https://${s.host}/${s.version}/${path}`);
  const body = new URLSearchParams({ ...params, access_token: s.token });
  const res = method === 'GET'
    ? await fetch(`${url}?${body}`)
    : await fetch(url, { method, body });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) throw new Error(`Instagram API ${method} ${path}: ${json.error?.message || res.status}`);
  return json;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function post(dir, { videoUrl, coverUrl, upload, dryRun }) {
  const problems = checkApproval(dir);
  if (problems.length) throw new Error(`Not posting:\n- ${problems.join('\n- ')}`);
  const caption = readFileSync(join(dir, 'caption.txt'), 'utf8').trim();
  const video = readFileSync(join(dir, 'reel.mp4'));
  const approved = JSON.parse(readFileSync(join(dir, 'approved.json'), 'utf8'));

  if (upload !== 'local') {
    if (!videoUrl || !/^https:\/\//.test(videoUrl)) throw new Error('Give --video-url with the public https address of this reel.mp4, or --upload local.');
    // The hosted file must be the approved file, not just something at that address.
    const res = await fetch(videoUrl);
    if (!res.ok) throw new Error(`Couldn't download ${videoUrl} (${res.status}).`);
    const hosted = sha256(Buffer.from(await res.arrayBuffer()));
    if (hosted !== approved.files.video) throw new Error('The file at --video-url is not the approved reel.mp4.');
  }

  const params = { media_type: 'REELS', caption, share_to_feed: 'true' };
  if (coverUrl) params.cover_url = coverUrl;
  if (upload === 'local') params.upload_type = 'resumable'; else params.video_url = videoUrl;

  if (dryRun) {
    console.log('Dry run. Would create a REELS container with:', { ...params, caption: `${caption.slice(0, 60)}...` });
    return;
  }
  const s = settings();
  if (upload === 'local' && s.host !== 'graph.facebook.com') throw new Error('--upload local works only with Facebook Login (IG_GRAPH_HOST=graph.facebook.com). Use --video-url otherwise.');

  const container = await graph(s, 'POST', `${s.user}/media`, params);
  console.log(`Container ${container.id} created.`);
  if (upload === 'local') {
    const res = await fetch(`https://rupload.facebook.com/ig-api-upload/${s.version}/${container.id}`, {
      method: 'POST',
      headers: { Authorization: `OAuth ${s.token}`, offset: '0', file_size: String(video.length) },
      body: video,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) throw new Error(`Upload failed: ${json.debug_info?.message || json.message || res.status}`);
  }
  let status = 'IN_PROGRESS';
  for (let i = 0; i < 20 && status === 'IN_PROGRESS'; i++) {
    await sleep(30000);
    status = (await graph(s, 'GET', container.id, { fields: 'status_code' })).status_code;
    console.log(`Processing: ${status}`);
  }
  if (status !== 'FINISHED') throw new Error(`Instagram didn't finish processing the video (status ${status}). Nothing was published.`);
  const published = await graph(s, 'POST', `${s.user}/media_publish`, { creation_id: container.id });
  writeFileSync(join(dir, 'published.json'), JSON.stringify({ mediaId: published.id, containerId: container.id, publishedAt: new Date().toISOString() }, null, 2) + '\n');
  console.log(`Published ${basename(dir)} as media ${published.id}.`);
}

async function main(argv) {
  const [cmd, dirArg, ...rest] = argv;
  const flag = (name) => { const i = rest.indexOf(name); return i >= 0 ? (rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[i + 1] : true) : undefined; };
  if (cmd === 'approve' && dirArg) return approve(resolve(dirArg), flag('--confirm'));
  if (cmd === 'post' && dirArg) return post(resolve(dirArg), { videoUrl: flag('--video-url'), coverUrl: flag('--cover-url'), upload: flag('--upload'), dryRun: !!flag('--dry-run') });
  if (cmd === 'limit') { const s = settings(); console.log(await graph(s, 'GET', `${s.user}/content_publishing_limit`, { fields: 'config,quota_usage' })); return; }
  console.error('Usage:\n  publish.mjs approve <out-dir>\n  publish.mjs post <out-dir> --video-url <https url> [--cover-url <url>] [--dry-run]\n  publish.mjs post <out-dir> --upload local\n  publish.mjs limit');
  process.exitCode = 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((err) => { console.error(err.message); process.exitCode = 1; });
}
