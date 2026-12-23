# Architecture

Street View Racer turns a square of the real world into an arcade race track, in the browser.

## Flow

1. **Map screen** (`src/ui/map/`): pick a square, load its streets, build a course, choose traffic, rivals and car.
2. **City build** (`src/world/`): streets, buildings, landscape and elevation become one `City`.
3. **Race** (`src/sim/`): a fixed-step simulation with no DOM and no Three.js. It runs headless in tests.
4. **Drawing** (`src/render/`): reads `City` once and `RaceView` every frame. It never changes simulation state.

`src/main.ts` connects the four. Nothing is fetched while a race is running.

## Data

The Bun server (`server/`) fetches from OpenStreetMap (Overpass), AWS elevation tiles and Nominatim, and stores every
reply in `.cache/`. An area is downloaded once. Google Maps is not used for the world, because its terms forbid
extracting roads or collision shapes from its tiles.

Squares over 3 km (`area.detailedMaxM` in `config/services.json`) ask Overpass only for the streets. Their buildings, parks
and water come from OpenFreeMap vector tiles, because Overpass can't return that much detail for a whole city.

## What kind of building

Most buildings on the map are only labelled "building", so `src/world/buildings.ts` works out the rest, in this order:

1. The building's own label, such as `apartments` or `warehouse`. It always wins.
2. The zone it stands in. The smallest zone wins where they overlap. Zones come from OpenFreeMap tiles for every size of
   square, so areas saved before zones existed don't need a new download from Overpass.
3. Its neighbours within 90 m. Small, narrow buildings count as homes. In San Francisco and New York about four out of five
   buildings are outside any zone, so this step decides most of them.
4. A guess from its size and height.

The result is a `District`, and `districts` in `config/buildings.json` lists which kinds each one may use for each size.

## Trees and green ground

The map data holds parks, lawns, gardens and woods, but few single trees, and none at all in the vector tiles. So the game
plants its own:

- `src/world/land-cover.ts` decides what the ground is. Mapped parks and woods come first. The rest of each block gets lawns,
  and how much depends on what stands there: a lot around homes, little in dense or industrial blocks.
- `src/world/planting.ts` places street trees, garden trees and bushes. It works in 100 m cells and plants a cell when
  something first asks for it. A cell always grows the same trees with the same ids, whichever cell is planted first.
- `CityProps` is the way to ask for lamps, signals and trees near a point. Trees break when hit. Bushes are only drawn, and
  stay 4 m from the road.

`ground` and `blocks` in `config/scenery.json` set how green each kind of place is.

## Drawing large cities

The whole city model is built while loading, but its meshes are built in 300 m chunks around the car. `ChunkStream` opens the
nearest chunks first, spends at most `stream.budgetMs` per frame on them, and frees the ones the car has left behind. Small
squares use the same path.

- `stream.loadM` in `config/world-look.json` must be at least `haze.closedAt` in `config/race-look.json`, or buildings pop up
  in plain sight.
- To draw something new per chunk, write a `ChunkMaker` (`src/render/world/chunk-mesh.ts`). Its `primers` are tiny meshes that
  make the graphics card prepare each material before the race starts.

## Time of day and city lights

`config/race-look.json` is the afternoon. Sunset and night in `config/times-of-day.json` only name what they change, and
`moodFor` (`src/render/mood.ts`) merges the two. A misspelt setting name throws an error.

- Every race creates a new `WebGLRenderer`, so all shaders are built again. That's why haze and lights can be written into the
  shader text, and why `scenery.light()` must run before the renderer prepares the materials. The city itself is reused.
- `CityLights.illuminate(material)` adds the light of street lamps and the player's headlights to a material. In the afternoon it
  leaves the shader exactly as it was. It gives each material its own program key, because Three.js would otherwise share one
  program between materials with different shader changes.
- Street lamps aren't Three.js lights. `LampGrid` is a texture with one cell per 16 m of ground, and each cell lists the four
  nearest lamps. The grid repeats every 5 km, which is further than the city is ever drawn. If `reachM` or the lamp spacing in
  `config/scenery.json` changes so that more than four lamps reach a cell, the furthest ones are dropped and hard edges can show.
- Lamps give no shadows, and light passes through bridges and walls.
- Other cars light the road with two flat pools (`BeamPools`) that multiply what's already drawn. Only the player has real beams.
- Glows (`glow-sprite.ts`) never get smaller than a set angle, so lamps and tail lights can still be seen from far away.
  They're drawn before the street signs, or distant lamps would shine through the lettering.
- Street signs have no lighting of their own. `lights.signs` in `config/times-of-day.json` dims them at sunset and at night.
- Wet streets write how wet they are into the picture's alpha channel, as 1 plus the wetness. `WetStreets` then follows the
  mirrored view through the finished picture at half size and blurs it. Things outside the picture can't be mirrored.

## Keeping up

- A 5K screen has 11 times the pixels of a small laptop window. `src/render/race/picture/sharpness.ts` watches the time between
  frames. When too many are late, the 3D scene is drawn with fewer pixels and stretched to fit. When things have been calm for a
  while, it tries a sharper level again, and waits longer each time that turns out to be too slow.
- Text and the minimap are page elements on top of the scene, so they always stay sharp.
- `RaceRenderer` stretches the scene in the last step of `Picture`. Anything measured in screen pixels must use the size passed
  to `Picture.resize`, not the size of the canvas.
- The levels and limits are under `renderer.sharpness` in `config/race-look.json`. One `Sharpness` lives as long as the page, so
  a restart keeps the level that worked.
- Measure speed at 5K (2560x1440 at twice the pixels) with nothing else using the graphics chip. Small windows hide problems.

## Coordinates

- Metres, relative to the centre of the chosen square. `x` is east, `z` is south, `y` is up. This matches Three.js.
- The playable square spans `-city.half` to `city.half` in `x` and `z`. The terrain grid extends 300 m further.
- `heading` is in radians, clockwise from north. Forward is `(sin h, -cos h)` in `(x, z)` and right is `(cos h, sin h)`.
- A Three.js model that faces `-Z` takes `rotation.y = -heading`. `pitch` is positive nose up. `roll` is positive when
  the right side is lower.
- `city.ground.heightAt(x, z, currentY)` is the only source of ground height. Pass `Infinity` for the topmost surface.
  Bridges are separate decks above the terrain, in `city.ground.decks`.
- A bridge that crosses a street needs 5.2 m of clearance. When it's too short to climb that far, the roads leading to it
  become ramps (`RoadEdge.isRamp`, drawn and driven like a bridge). If a junction leaves no room for ramps, the bridge
  turns into a level crossing. Buildings that cut through a deck are removed, such as a bridge's own towers.
- Tunnels are left out.
- Terrain vertices under roads have `terrain.roadBed[i] > 0`. Draw those vertices lower by that amount so the road
  surface, which follows `heightAt`, covers them.

## Course types

| | `isCircuit` | `isOpen` | Gates |
|---|---|---|---|
| Point to point | false | false | Placed checkpoints, plus automatic ones that keep racers on the route |
| Circuit | true | false | The same, once per lap |
| Open | false | true | Only placed checkpoints and the finish |

An open course keeps its checkpoints when they're turned off. `rulesOf` in `src/course/race-rules.ts` calls that race `direct`,
and `racedDraft` hands the planner and the race a copy without them. Best times are stored per rule: `route`, `open` or `direct`.

On an open route, racers may take any street. `route.line` is only the shortest way: it sets the starting grid and is a
hint on the map. `route.turns` is empty, and gates count from either direction. Racers are ranked by `distanceLeft`, the
driving distance to the finish over open streets, through any checkpoints they still have to pass. The next target is
always `route.gates[racer.nextGate]`.

`RoadLocator` decides which street a car is on. It never picks a bridge overhead, and at a corner it takes whichever
street is the shorter drive. Rivals get their own routes from `planRivalRoutes`, tuned by `openRoutes` in
`config/rivals.json`. The fastest rivals take the longest routes. Where no good alternative exists, rivals share the
shortest way.

## Rules for the code

- No comments. ESLint enforces this. Name things so they aren't needed, and put quirks in `docs/`.
- Files stay under 600 lines and functions under 50.
- Tunable values live in `config/*.json`, and wording lives in `config/text/*.json`.
- Never use `innerHTML`. Build elements with `el()` from `src/ui/dom.ts`.
- Seed randomness with `createRandom` so a city looks the same every time.

## Look

- Late-afternoon sun on real materials, or a warm sunset or a city night if the player picks one. Surfaces have photographic texture and wear, colours stay close to what a camera
  would see, and light, shadow and reflections do the work. Handling and pace stay arcade.
- The interface borrows from real road signs: Overpass typeface (based on Highway Gothic), guide-sign green, lane
  yellow, and construction orange for closed streets. The signature element is the green street-name blade that shows
  the real street you are driving on.
- Colours and spacing come from the custom properties in `src/styles/base.css`.
