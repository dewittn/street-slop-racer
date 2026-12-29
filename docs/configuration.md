# Configuration

Everything you can tune is in JSON files under `config/`. Change a value, then reload the page. Changes to `config/services.json` need a
restart of the server.

## Game settings

| File | What it controls |
|---|---|
| `config/cars.json` | Cars, rivals, their stats and which rivals are pushy |
| `config/physics.json` | Gravity, grip, how the car straightens out, drifting, boost, jumps and wrecks |
| `config/race.json` | Speeds, laps and rivals |
| `config/areas.json` | When two squares are the same area, and how areas get their names |
| `config/rush.json` | Street Rush: how far apart corners are, the clock, points and bonuses |
| `config/derby.json` | Demolition Derby: the clock, boost per car and the traffic it uses when there is none |
| `config/times-of-day.json` | Sun, sky, haze and strength of the lights at sunset and at night |
| `config/city-lights.json` | Lamp colours, how many windows are lit in each kind of building, headlights and wet streets |
| `config/rivals.json` | How rivals drive and find gaps in traffic, and how far their routes spread out in open races |
| `config/duels.json` | Takedowns, the slipstream, and how pushy rivals lean on you |
| `config/scoring.json` | Points and boost for drifts, near misses, jumps and chains, and boost for clean runs and checkpoints |
| `config/traffic.json` | How many cars each size of road holds in light and heavy traffic, how other drivers behave, how struck cars tumble, and how many wrecks stay on the road |
| `config/damage.json` | How hard a hit has to be to damage or break your car, and what trees and posts do |
| `config/parking.json` | Where cars park, how full kerbs, car parks and driveways are, and how much room they keep |
| `config/horns.json` | How far each horn and the siren reach, how many drivers move over, and what panicking drivers do |
| `config/bridges.json` | Room under bridges, how steep and how wide they get, how their rails open at the ends, and highway barriers |
| `config/roads.json`, `config/buildings.json`, `config/scenery.json` | How map data becomes a city |
| `config/replay.json` | Replay speeds, which moments count as highlights, how long shots last, where the cameras stand and how finely saved replays are stored |
| `config/ghost.json` | How the ghost looks, how long runs may be and how often the gap shows |
| `config/minimap.json` | Size and reach of the minimap, and its street signs |
| `config/big-map.json` | The large map: how far it zooms, which names show when, its marks, and how the best way is chosen |
| `config/street-signs.json` | Size, reach and look of the street signs over the road |
| `config/street-names.json` | How street names are shortened on the maps and signs |
| `config/online.json` | Playing with other people: the port for guests, how many can join, how often the server sends news and how corrections are smoothed |
| `config/bench.json` | The benchmark: its browser, picture size, number of frames and scenes |
| `config/controls.json` | Key and gamepad bindings, and how steering responds |
| `config/text/` | Wording |

## Services and server

| File | What it controls |
|---|---|
| `config/services.json` | The port, the map and elevation services, their time limits, and the smallest and largest area |

| Environment variable | What it does |
|---|---|
| `PORT` | Runs the game on another port than 5180 |
| `BENCH_BROWSER` | The Chromium that `bun run bench` uses |

The game sends the name in `userAgent` to the public map servers. If you run your own version, put your own name there.
