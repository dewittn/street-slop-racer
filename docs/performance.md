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
- The graphics chip slows its own clock when it rests between frames. One frozen frame of heavy-traffic takes 13.9 ms when frames follow each
  other directly, and up to 17 ms when the chip rests 1 ms or more in between. So a saving can look smaller than it is, and a shorter rest
  can look like a big saving. Compare old and new code in turns, not one after the other.

What it doesn't cover: loading, sound, streaming of chunks in large areas (Russian Hill is small enough to be built at once), replays and games
with other people.

## Baseline

Commit `ae4eb3d` on an Apple M4 Max, 5120x2880, 2026-12-24.

| Scene | Frame median | p95 | Graphics wait | Draw calls | Triangles | Target p95 |
|---|---|---|---|---|---|---|
| heavy-traffic | 18.3 ms | 20.3 ms | 15.5 ms | 497 | 2.89M | 14.0 ms |
| wet-night | 21.3 ms | 23.3 ms | 18.4 ms | 517 | 2.89M | 16.3 ms |
| derby-pile-up | 20.1 ms | 21.7 ms | 17.6 ms | 565 | 3.65M | 15.2 ms |

## Where the time goes

Measured on the baseline by freezing one frame of each scene and leaving out one thing at a time.

| Part | heavy-traffic | wet-night | derby-pile-up |
|---|---|---|---|
| Whole picture | 16.7 ms | 21.1 ms | 19.0 ms |
| Shading surfaces that end up hidden behind others | 2.1 ms | 2.9 ms | 2.8 ms |
| Contact shade (`Occlusion`), nearly all of it the 14 depth samples | 1.7 ms | 2.3 ms | 2.2 ms |
| Sun shadow samples in the materials | 2.3 ms | 2.7 ms | 1.5 ms |
| Street lamps and headlights in the materials | 0 ms | 2.8 ms | 0.6 ms |
| Clearing, storing and resolving four samples per pixel | 2.9 ms | 2.9 ms | 2.9 ms |
| Shadow map and reflections, with the page's share | 1.2 ms | 1.2 ms | 1.3 ms |
| Bloom | 0.4 ms | 0.1 ms | 0.1 ms |

The parts overlap, so they don't add up to the whole.

## What was tried

Newest last. Every attempt gets a row, also the ones that didn't help.

Times are p95, with the change since the row before that was kept.

| Change | heavy-traffic p95 | wet-night p95 | derby-pile-up p95 | Picture changed | Kept |
|---|---|---|---|---|---|
| Draw the depth of buildings, land and streets first, so hidden surfaces are never shaded | 19.3 ms (-5%) | 19.6 ms (-16%) | 18.9 ms (-13%) | 0.00% | Yes |
| Hand over only the city and the finished picture early, not the shadow map | -1.6% | -1.5% | -2.5% | 0.00% | No, the shadow map made the difference |
| Hand over the shadow map, the city and the finished picture to the graphics chip as soon as each is ready | 16.3 ms (-14%) | 19.8 ms (-3%) | 18.4 ms (-4%) | 0.00% | Yes |
| Contact shade reads its 14 samples from a half-size map of distances instead of the full depth | 14.5 ms (-10%) | 18.5 ms (-6%) | 16.7 ms (-8%) | 0.00% | Yes |
| Work out the place in the sun's shadow map per corner instead of per pixel, and turn a fixed disk of samples once per pixel | 11.3 ms (-22%) | 13.8 ms (-25%) | 13.1 ms (-22%) | 0.00% | Yes |

These were tried on one frozen frame, by swapping shader text or draw order in the running game. The times are the change in that frame's
median, and 0.3 ms either way is noise. None was worth building, so there's no p95 and no picture comparison.

| Change | heavy-traffic | wet-night | derby-pile-up | Kept |
|---|---|---|---|---|
| Fixed list of samples for contact shade, still read from the full depth | 0 ms | 0 ms | 0 ms | No, but the half-size version uses the list |
| Sun shadow with three samples, and two more only at the edge of a shadow | -0.4 ms | -0.7 ms | -0.5 ms | No, the smaller shader saves far more |
| No shadow lookup or sunlight on surfaces that face away from the sun | +0.5 ms | +0.7 ms | +0.6 ms | No |
| Let the chip work out how blurred each photo should be (`texture` instead of `textureGrad`) | -0.5 ms | -0.2 ms | -0.4 ms | No, under 4% and risky where a wall meets a window |
| Skip the cracked asphalt photo where no cracks show | 0 ms | 0 ms | 0 ms | No |
| Cheaper direction for the haze | 0 ms | 0 ms | 0 ms | No |
| Share variables between haze and light, so fewer go from corner to pixel | -0.1 ms | 0 ms | -0.1 ms | No |
| Half precision in the materials | 0 ms | 0 ms | 0 ms | No |
| Read all four street lamps before using them | -0.1 ms | -0.1 ms | +0.5 ms | No |
| Work out all four street lamps without skipping any | 0 ms | -0.2 ms | +0.9 ms | No |
| Skip the headlights when they're off | 0 ms | 0 ms | -0.1 ms | No |
| Follow reflections on wet streets through the half-size distances | 0 ms | -0.4 ms | 0 ms | No, under 4% and it can move a reflection |
| Draw the depth of tree trunks, lamps and signals first too | +0.1 ms | 0 ms | -0.1 ms | No |
| Draw the depth of leaves first too | +0.2 ms | +0.1 ms | +0.2 ms | No |
| Draw leaves before or after everything else | 0 ms | 0 ms | 0 ms | No |
| Sort chunks nearest first, without drawing depth first | 0 ms | 0 ms | 0 ms | No |
| Tell the chip to forget the samples after use (`invalidateFramebuffer`) | +0.2 to +1.4 ms | +0.2 to +1.4 ms | +0.2 to +1.4 ms | No |
| Resolve colour and depth apart, or clear the target first | 0 ms | 0 ms | 0 ms | No |
| Don't update the positions of things that never move | -0.1 ms | +0.1 ms | +0.2 ms | No |

What's left: resolving four samples per pixel takes 1.8 ms in every scene, and WebGL has no cheaper way to do it. Leaving out the sun shadow
in the old shader saved only 1.8 ms, but rewriting it saved 3 to 5 ms. Probably the long shader kept the chip from working on as many
pixels at once. So try making a shader smaller before making it do less.

## Faster, but it would look different

Ideas that change more than 1% of the picture. They need the owner's eyes, so they're only described here.

None of these was built, so how much of the picture changes is a guess. The savings were measured on a frozen frame, before the sun shadow
was rewritten, unless it says otherwise.

- **One shadow sample instead of five:** saves 0.6 to 1.0 ms. Shadow edges get hard and jagged.
- **No relief on walls and streets:** saves up to 0.7 ms. Brick, asphalt and pavement look flat in low sun.
- **No large stains on walls and streets:** saves 0.4 to 0.6 ms. The photos visibly repeat.
- **Half the bytes per pixel for the unfinished picture (`R11F_G11F_B10F`):** not measured. It should shorten the 1.8 ms for resolving. Skies can
  show bands, and the contact shade and wet streets need a new place, because this format has no alpha channel.
- **Refresh the far shadows or the reflections less often:** not worth it. Each costs only 0.2 to 0.4 ms, and moving shadows would stutter.
