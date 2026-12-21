# Fits the expected-points curve by rating (EP_CURVE in
# web/scripts/review/analysis.mjs) from Lichess's open game database.
#
#   pip install zstandard numpy
#   curl -s -r 0-1500000000 https://database.lichess.org/standard/lichess_db_standard_rated_2026-11.pgn.zst \
#     | python3 scripts/fit-expected-points.py
#
# The first 1.5 GB of a month is plenty. It keeps games with engine evals
# (the ones someone had analysed), between players within 100 points of each
# other, that ended normally or on time; samples every 4th position from move
# 5 on; and fits score = 1 / (1 + e^(-(k·cp + b))) per 200-point band of the
# players' average rating, cp from White's side clamped to ±1000 as Lichess
# does (b is White's edge). Prints k per band for each time control.
import sys, re, io, math
import numpy as np
import zstandard

EVAL = re.compile(r'\[%eval (#?-?[\d.]+)\]')
BANDS = [(0, 1000), (1000, 1200), (1200, 1400), (1400, 1600), (1600, 1800), (1800, 2000), (2000, 2200), (2200, 2400), (2400, 3500)]

def positions(stream):
    reader = io.TextIOWrapper(zstandard.ZstdDecompressor().stream_reader(stream), encoding='utf-8', errors='replace')
    h = {}
    for line in reader:
        if line.startswith('['):
            k, _, v = line[1:].partition(' ')
            h[k] = v.strip().rstrip(']').strip('"')
            continue
        if not line.startswith('1.'):
            continue
        game, h = h, {}
        try:
            we, be = int(game.get('WhiteElo', '0')), int(game.get('BlackElo', '0'))
        except ValueError:
            continue
        res = {'1-0': 1.0, '0-1': 0.0, '1/2-1/2': 0.5}.get(game.get('Result'))
        tc = game.get('TimeControl', '-')
        ev = EVAL.findall(line)
        if res is None or not ev or abs(we - be) > 100 or tc == '-' or game.get('Termination') not in ('Normal', 'Time forfeit'):
            continue
        base, _, inc = tc.partition('+')
        est = int(base) + 40 * int(inc or 0)
        speed = 'bullet' if est < 180 else 'blitz' if est < 480 else 'rapid' if est < 1500 else 'classical'
        for i in range(8, min(len(ev), 100), 4):
            if not ev[i].startswith('#'):
                yield (we + be) // 2, speed, max(-1000, min(1000, round(float(ev[i]) * 100))), res

def fit(cp, y):
    k, b = 0.003, 0.0
    for _ in range(50):  # Newton on cross-entropy, results as soft targets
        p = 1 / (1 + np.exp(-(k * cp + b)))
        w = p * (1 - p)
        g = np.array([np.sum((p - y) * cp), np.sum(p - y)])
        H = np.array([[np.sum(w * cp * cp), np.sum(w * cp)], [np.sum(w * cp), np.sum(w)]])
        step = np.linalg.solve(H, g)
        k, b = k - step[0], b - step[1]
        if abs(step[0]) < 1e-9:
            break
    return k, 1.96 * math.sqrt(np.linalg.inv(H)[0, 0])

rows = {}
for elo, speed, cp, res in positions(sys.stdin.buffer):
    rows.setdefault(speed, []).append((elo, cp, res))
for speed in ('rapid', 'blitz', 'bullet'):
    data = np.array(rows.get(speed, []), dtype=float)
    print(f'== {speed}: {len(data)} positions')
    for lo, hi in BANDS:
        sel = data[(data[:, 0] >= lo) & (data[:, 0] < hi)] if len(data) else data
        if len(sel) < 2000:
            continue
        k, ci = fit(sel[:, 1], sel[:, 2])
        print(f'  {lo:>4}-{hi:<4} {len(sel):>7}  k = {k:.5f} ± {ci:.5f}   +3 pawns scores {100 / (1 + math.exp(-300 * k)):.0f}%')
