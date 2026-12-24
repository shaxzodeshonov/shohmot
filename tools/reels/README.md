# Instagram reels

Turns a chess position into a 1080x1920 reel for Instagram, then posts it with
Meta's official Content Publishing API, **only after you approve that exact
video and caption**.

```bash
node tools/reels/render.mjs tools/reels/specs/sample-blunder-uz.json   # -> tools/reels/out/sample-blunder-uz/
node tools/reels/publish.mjs approve tools/reels/out/sample-blunder-uz  # you watch it, then type its id
node tools/reels/publish.mjs post tools/reels/out/sample-blunder-uz --video-url https://.../reel.mp4
```

Rendering needs only Node and ffmpeg (with librsvg, which most builds have).
It uses the app's own piece set and colours, and loads nothing from npm.

- **Captions:** word-by-word boxes, a few words at a time, the current word in colour
  (yellow, red for the blunder, green for the answer).
- **Synthesized sound:** with `"sounds": "shohmot"`, every move lands with the app's own synthesized "Thock" sound
  (`web/scripts/review/sound.mjs`), with captures, castling and promotion sounding
  different, and a chime on the closing card. The recordings in `public/sounds` are
  not used. Add `--music <file>` (or `"music"` in the spec, relative to the spec file)
  to mix in a quiet background track you have the rights to.
- **Move sounds from Lichess:** by default the reels use Lichess's "SFX" set by
  Enigmahack (AGPLv3+, in `sounds/lichess-sfx`), and the caption gets a credit line.
  Lichess's standard sounds aren't free to reuse, so they aren't included.
  `"sounds": "shohmot"` switches to the app's synthesized sounds.
- **Voiceover** (table style): `--voice` speaks each caption with ElevenLabs and lights
  each word as it's said. Moves are read as words ("Queen takes f7"). Set
  `ELEVENLABS_API_KEY`; `REEL_VOICE_ID` picks the voice (default Brian). Lines are cached
  in `cache/`, so re-rendering costs nothing. `--voice flite` is a free offline robot
  voice for checking timing. To render with your key without installing anything, add
  `ELEVENLABS_API_KEY` as a repository secret and run **Actions > Render reels**.
- **Pieces with eyes:** `"eyes": "kings"` (default), `"all"` or `"none"`.

## The reel formats

| Format | Spec | How it plays |
| --- | --- | --- |
| Blunder of the day | has `wrong` | hook, the last moves, "what would you play?" with a 3-2-1 countdown, the blunder and what it cost, the right move with an arrow, then shohmot.app |
| Find the move | no `wrong` | the same, without the blunder step |

Each reel is 13 to 20 seconds, which keeps it in the Reels tab (5 to 90 s).
Captions and on-screen text come from the spec, so the same game can go out in
Uzbek and Russian as two specs.

## Two looks

- `"style": "flat"` (default): a flat board in the app's colours. Fast, clean, good for puzzles.
- `"style": "table"`: the board in 3D perspective on a teahouse table, with a blue tile
  band on the wall, a teapot and a steaming cup. The camera settles in, leans toward each
  move, pushes in for the question and pulls back at the end. Pieces bob and blink, watch
  the move being played, hop when they move, get knocked off the board on a capture, and
  react: smug after a blunder, shocked when mated, happy after the right move. A blunder
  shakes the camera and flashes red; the answer rewinds with a white flash, grows an arrow,
  and lands with a ring and sparkles. Takes about 90 seconds to render a 19-second reel.

## Writing a spec

Moves are UCI (`e2e4`, `e1g1` for castling, `a7a8q` for promotion).

| Field | Meaning |
| --- | --- |
| `id` | lowercase, digits and dashes; also the folder name. A changed reel needs a new id. |
| `lang` | `uz`, `ru` or `en` (default label and closing card) |
| `style` | `flat` (default) or `table` |
| `fen` | start position; leave out for the normal start |
| `moves` | moves up to the key position; `replayLast` (default 6) of them are animated |
| `flip` | `true` to show the board from Black's side |
| `wrong` | `{ move, line, eval }`: what was played, the punishment, a short line under the board |
| `right` | `{ move, line, eval }`: the best move and what follows |
| `text` | `hook`, `question`, `wrong`, `right`, and optional `label`, `cta`, `ctaSub` |
| `players` | a small line under the board |
| `caption` | the Instagram caption, hashtags included (at most 2,200 characters) |

Only use a player's game with their OK, and keep real players' names out of
reels unless they agreed. Famous historical games are fine.

## Posting: what you set up once

1. Make the Shohmot Instagram account a **Business** account (Settings, Account type).
2. On developers.facebook.com, create a Meta app and add the Instagram product with
   **API setup with Instagram login**. This path needs no Facebook Page.
3. Add the Instagram account to the app, and generate a token with
   `instagram_business_basic` and `instagram_business_content_publish`.
   Check in the app dashboard whether your own account needs App Review; apps used
   only by people with a role on the app usually don't.
4. Set `IG_USER_ID` and `IG_ACCESS_TOKEN` (keep them out of git). Long-lived tokens
   last about 60 days, so refresh them.
5. With Instagram Login, Instagram downloads the video from a public https address.
   Put the approved `reel.mp4` anywhere public (for example a GitHub release asset in
   this repo) and pass it as `--video-url`. `post` downloads it first and refuses if it
   isn't byte-for-byte the approved file.

With Facebook Login instead (needs a Facebook Page linked to the account), set
`IG_GRAPH_HOST=graph.facebook.com` and use `--upload local` to send the file directly.

## Safety rails in the code

- `post` refuses a reel with no `approved.json`, one whose video, caption or cover
  changed after approval, an approval older than 7 days, or one already published.
- `approve` shows the caption and asks you to type the reel's id. `--confirm <id>`
  exists so an agent can record **your** yes for that one reel; it must never be used
  without it.
- `--dry-run` shows what would be sent without calling Instagram.
- Instagram allows 100 API posts per account per 24 hours; `publish.mjs limit` shows usage.

## Limits

- The API can't add Instagram's licensed or trending music; reels carry the move
  sounds and any music you mix in yourself.
- Videos must be H.264, 9:16, 23 to 60 fps, under 100 MB; the renderer's output fits.
