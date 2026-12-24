// The server's Lichess client (src/lichess.js): one request at a time, a
// minute's pause after a 429, and the site's token when there is one.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { lichessFetch, resetLichess } = require('../src/lichess');

const realFetch = global.fetch;
let calls, running, most;
function fakeFetch(statusFor = () => 200) {
  global.fetch = async (url, opts) => {
    calls.push({ url, headers: opts.headers });
    running++; most = Math.max(most, running);
    await new Promise((r) => setTimeout(r, 15));
    running--;
    const status = statusFor(url);
    return { ok: status < 300, status, text: async () => '{"ok":true}', body: { cancel: async () => {} } };
  };
}
beforeEach(() => { resetLichess(); calls = []; running = 0; most = 0; delete process.env.LICHESS_TOKEN; });
test.after(() => { global.fetch = realFetch; });

test('requests to Lichess go one at a time', async () => {
  fakeFetch();
  const out = await Promise.all([1, 2, 3, 4].map((n) => lichessFetch(`https://lichess.org/api/user/u${n}`).then((r) => r.json())));
  assert.equal(most, 1);
  assert.equal(calls.length, 4);
  assert.deepEqual(out[0], { ok: true });
});

test('after a 429, nothing more is sent for a minute', async () => {
  fakeFetch((url) => (url.endsWith('/first') ? 429 : 200));
  await assert.rejects(lichessFetch('https://lichess.org/first'), { status: 429 });
  await assert.rejects(lichessFetch('https://lichess.org/second'), { status: 429 });
  assert.equal(calls.length, 1, 'the second request never reached Lichess');
});

test('a failed request does not stop the ones after it', async () => {
  fakeFetch((url) => (url.endsWith('/missing') ? 404 : 200));
  const [a, b] = await Promise.allSettled([lichessFetch('https://lichess.org/missing'), lichessFetch('https://lichess.org/fine')]);
  assert.equal(a.status, 'rejected');
  assert.equal(a.reason.status, 404);
  assert.equal(b.status, 'fulfilled');
});

test('the site token goes with every request when it is set', async () => {
  fakeFetch();
  await lichessFetch('https://lichess.org/api/user/x');
  assert.equal(calls[0].headers.Authorization, undefined);
  process.env.LICHESS_TOKEN = 'lip_test';
  await lichessFetch('https://lichess.org/api/user/x');
  assert.equal(calls[1].headers.Authorization, 'Bearer lip_test');
  assert.match(calls[1].headers['User-Agent'], /Shohmot/);
});
