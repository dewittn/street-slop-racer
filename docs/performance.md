# Performance

`bun run bench` races three scenes on the saved copy of Russian Hill at 5K and prints how long each frame took. It takes about 40 seconds.
It opens its own server on a free port and its own hidden Chrome, and closes both. Set `BENCH_BROWSER` to use another Chromium.

```bash
bun run bench               # measure, and compare with the baseline
bun run bench --baseline    # measure, and make this the new baseline
```

Results go to `dev/bench/latest` and `dev/bench/baseline`, which aren't in git, because times only mean something on the computer they came
from. The scenes and the number of frames are in `config/bench.json`.

## What the numbers mean

- **Frame** is everything one frame needs: simulation, page and graphics, one after the other. A real game overlaps them a little, so it
  runs slightly faster than this.
- **Simulation** is `Race`. **Page** is the renderer's own work, the HUD and its layout. **Graphics wait** is how long the graphics chip
  still needs after that.
- **p95** is the frame that 95 out of 100 frames beat. It decides whether a game feels smooth. 60 frames a second leave 16.7 ms.
- **Same race** says whether every car ended in exactly the same place. **NO** means that the simulation has changed, so the times can't be
  compared, and replay tapes of the same run would differ too.
- **Picture changed** is the share of pixels that differ from the baseline by more than `picture.sameWithin` levels, at a quarter of the width.
  Unchanged code gives 0.00%.

Every frame is 1/60 of a second of race, whatever it took to draw, and the picture is always at full sharpness. So each run draws the same frames.

## Measuring well

- Nothing else may use the graphics chip. A game open in another window makes every number worse.
- Two runs of the same code differ by up to 4% in p95. Call a smaller gain unproven until it shows in three runs.
- Run the benchmark on its own, never next to the tests.

What it doesn't cover: loading, sound, streaming of chunks in large areas (Russian Hill is small enough to be built at once), replays and games
with other people.

## Baseline

Commit `ae4eb3d` on an Apple M4 Max, 5120x2880, 2026-12-24.

| Scene | Frame median | p95 | Graphics wait | Draw calls | Triangles | Target p95 |
|---|---|---|---|---|---|---|
| heavy-traffic | 18.3 ms | 20.3 ms | 15.5 ms | 497 | 2.89M | 14.0 ms |
| wet-night | 21.3 ms | 23.3 ms | 18.4 ms | 517 | 2.89M | 16.3 ms |
| derby-pile-up | 20.1 ms | 21.7 ms | 17.6 ms | 565 | 3.65M | 15.2 ms |

## What was tried

Newest last. Every attempt gets a row, also the ones that didn't help.

| Change | heavy-traffic p95 | wet-night p95 | derby-pile-up p95 | Picture changed | Kept |
|---|---|---|---|---|---|

## Faster, but it would look different

Ideas that change more than 1% of the picture. They need the owner's eyes, so they're only described here.
