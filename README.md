# Street View Racer

Pick a square of the real world, draw a course on its streets, and race it. An arcade racer in the browser, with
drifting, boost, hill jumps and traffic.

## Play

```bash
bun install
bun run dev
```

Open <http://127.0.0.1:5180>.

To play while the code is being changed, use `bun run play` instead. It runs the last commit, never reloads the page by
itself, and tells you in the terminal when a new commit is ready. Refresh the page to get it.

To try another branch, stop it with Ctrl+C and name the branch, for example `bun run play time-of-day`. Your saved courses and
best times are there too.

1. **Find** a place and frame the area you want, up to 10 km (6.2 miles) across.
2. **Build** a course: set a start, checkpoints and a finish. Erase streets to close them.
3. **Race**: choose traffic, rivals, a car and a speed.

There are three course types:

- **Point to point:** everyone follows the marked route.
- **Open:** take any streets you like. Only the finish counts, plus any checkpoints you place. A sign points the way and
  shows how far is left, a beacon marks the next target, and rivals pick their own routes.
- **Circuit:** laps around a loop.

Miss a checkpoint or leave the route and an orange arrow points the way back. Press R to jump back on course.

The street you're on is at the top of the screen. Signs over the road name the streets you're about to cross, with an arrow if
you can only turn one way. The faster you go, the further ahead they show. The minimap has the same names.

There are three speeds, and rivals get the same one as you. In the Comet, **Street** tops out near 125 mph (205 km/h),
**Fast** near 185 mph (295 km/h) and **Extreme** near 250 mph (400 km/h). The faster ones also accelerate and brake harder,
but you still need long, straight streets to reach those numbers.

If an open course has checkpoints, you can turn them off under **Race** and only the finish counts. They stay on the course, so
you can turn them back on for another run.

A saved course keeps separate best times for the marked route, for open races and for open races with checkpoints off, and
separately for each traffic level and speed.

Your fastest run on a saved course is recorded. Race it again with the same rules, traffic and speed, and a see-through ghost of
that run drives with you. At every checkpoint, or every few blocks in an open race without them, you see how far ahead (green) or
behind (orange) you are. You can hide the ghost under **Settings**. A best time from before there were ghosts has none, so your next
finished run becomes the ghost until you beat it.

After the finish, **Watch replay** shows the whole race again, filmed like a TV broadcast: from the roadside, low behind or ahead
of the car, from a helicopter and from beside a wheel. The marks on its timeline are crashes (orange), jumps (blue) and drifts
(green). Click the timeline to go there.

**Photo** pauses the replay and gives you a free camera. Move with W, A, S and D, go down and up with Q and E, drag to look around and
use the wheel to zoom. On a gamepad, use the sticks, the triggers and the shoulder buttons. **Save picture** puts it in your downloads.

The first visit to a place downloads its map, which takes from a few seconds to a couple of minutes depending on its size
and on how busy the public OpenStreetMap servers are. After that it loads from `.cache/`, and nothing is downloaded during a race.
Courses and best times are saved in your browser.

## Controls

| | Keyboard | Gamepad |
|---|---|---|
| Steer | Left and right arrows, or A and D | Left stick |
| Gas and brake | Up and down arrows, or W and S | RT and LT |
| E-brake (drift) | Space | A or RB |
| Boost | Shift | X or B |
| Camera | C | Y |
| Back to the course | R | Back |
| Pause | Esc or P | Start |
| Mute | M | |

In a replay:

| | Keyboard | Gamepad |
|---|---|---|
| Pause or play | Space or P | A or Start |
| Back or ahead 10 seconds | Left and right arrows | LB and RB |
| Slower or faster | Down and up arrows | LT and RT |
| Next camera | C | Y |
| Photo | F | X |
| Leave | Esc | B |

To drift, turn in and pull the e-brake above about 15 mph (25 km/h). A tap loosens the tail and a hold swings it out. Steer
the other way to catch it. Drifts, near misses and jumps fill the boost meter.

Cars fly when they crest a hill faster than the road falls away, so jumps come from steep blocks that level out or drop, not
from bumps. You can steer in the air, and the longer you fly, the more boost you land with.

Hit a wall hard and fairly head-on, or land on a building, and the car is wrecked. It comes back on the course a moment later,
starting from a stop. Scrapes and glancing hits only cost speed. Rivals follow the same rules.

Wrecked cars come apart: wheels, doors, hoods and bumpers fly off, and the car is whole again when it's back on the course.
Traffic you hit loses parts too, and stays damaged.

Hitting other cars doesn't wreck you. You plough through and lose some speed, while the other car is thrown and can take more
traffic with it. Ram a rival and it loses its grip for a moment, which is a good time to do it next to a wall.

The steering gets sharper as you go faster. Steering sensitivity, miles or kilometers, whether walls wreck cars and whether the ghost shows are under **Settings**, in the pause menu and in the
Race step.

## Change things

| File | What it controls |
|---|---|
| `config/cars.json` | Cars, rivals and their stats |
| `config/physics.json` | Gravity, grip, drifting, boost, jumps and wrecks |
| `config/race.json` | Speeds, traffic levels, laps and rivals |
| `config/rivals.json` | How rivals drive, and how far their routes spread out in open races |
| `config/traffic.json` | How other drivers behave, and how struck cars tumble |
| `config/roads.json`, `config/buildings.json`, `config/scenery.json` | How map data becomes a city |
| `config/replay.json` | Replay speeds, which moments count as highlights, how long shots last and where the cameras stand |
| `config/ghost.json` | How the ghost looks, how long runs may be and how often the gap shows |
| `config/minimap.json` | Size and reach of the minimap, and its street signs |
| `config/street-signs.json` | Size, reach and look of the street signs over the road |
| `config/street-names.json` | How street names are shortened on the maps and signs |
| `config/controls.json` | Key and gamepad bindings, and how steering responds |
| `config/text/` | Wording |

## Develop

```bash
bun run check
```

This runs the type checker, ESLint and the tests. The tests race whole courses through a saved copy of Russian Hill in San
Francisco, so they need no network. See [docs/architecture.md](docs/architecture.md) for how it fits together.

Open <http://127.0.0.1:5180/?demo> to let the autopilot drive your car, which is handy for checking graphics and courses.

## Data and privacy

Streets, buildings and place search come from OpenStreetMap (© OpenStreetMap contributors, ODbL), elevation from Mapzen
terrain tiles on AWS, and the map picture from OpenFreeMap. The photos of walls, streets, leaves and sky are CC0 and listed
in [assets/README.md](assets/README.md). The places you search for and the squares you choose are sent
to those services. The public servers are meant for light, personal use, so a public release would need its own copy of the
data.
