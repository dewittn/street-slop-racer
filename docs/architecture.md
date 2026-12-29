# Architecture

Street Slop Racer turns a square of the real world into an arcade race track, in the browser.

## Flow

1. **Map screen** (`src/ui/map/`): pick an area, load its streets once, choose a game and where it happens, then a car and traffic.
2. **City build** (`src/world/`): streets, buildings, landscape and elevation become one `City`.
3. **Race** (`src/sim/`): a fixed-step simulation with no DOM and no Three.js. It runs headless in tests.
4. **Drawing** (`src/render/`): reads `City` once and `RaceView` every frame. It never changes simulation state.

`src/game.ts` connects the four. Nothing is fetched while a race is running.

`src/main.ts` only shows the title screen (`SplashScreen`). It loads the game behind it, and makes it when the player presses **Start**, so the
picture is there before the map and no map server is asked before then. The picture is `src/splash.svg`. It's in `index.html` itself, so it
shows before any script has run.

`ShowRunner` in `src/app/` takes any run from the loading screen to the first frame and back. `Cockpit` is everything around a driver that
doesn't depend on who runs the race: picture, HUD, sound, controls, menu and map. `RaceSession` and `OnlineSession` both sit in one.

## The map screen

Three tabs, and each one owns one kind of thing. Before adding a control, ask which tab's question it answers.

| Tab | Class | Owns | Its one yellow button |
|---|---|---|---|
| Find | `FindStep` | The place: search, size and the areas used before | Use this area |
| Build | `BuildStep` | What you drive and where: game, course type, markers and closed streets | Use this course, or this start |
| Race | `RaceTab` with `SetupStep` | The conditions: car, players, rivals, laps, speed, traffic, time of day | Race |

- Nothing starts a run except the button in Race.
- Long lists don't go in a tab. A `PickRow` shows what's picked and opens a page (`CoursesPage`, `CarPage`) in the same panel. Esc or
  **Done** goes back, and the focus returns to the row.
- The green sign belongs to whatever is open. In Build it's the course, or the game and what it's about. In Race it
  says what you're about to start, with the best result (`bestLine`).
- A `CourseSession` has two editors. `editor` holds the race course. `runEditor` holds the start and closed streets of the other games. It copies the
  course until you change it, and nothing done in it touches the course. `RaceTab.editorOf` picks the one the current game uses.
- Settings that hold for every run, such as units and steering, are in a `MapDialog` on the map and not in a tab. So are the saved replays.
- What hitting cars and walls does is on the Race tab for every game, but it's stored in `SettingsStore` (`crashRules`) and not in the
  `RaceSetup`: best times and ghosts don't depend on it. A run takes the rules when it starts, so the pause menu doesn't offer them.
- `RaceChoices` keeps the game in `streetview-racer.last-game`, and the car and settings in `streetview-racer.last-setup`. They belong
  to the player and not to the course, so switching courses doesn't change them. Saved courses still store the setup they were saved
  with, and the latest one is the first choice in a browser that has no `last-setup` yet.

### Adding a game

`GAMES` in `src/ui/map/games.ts` has one entry per game: its name, pitch and button, where it starts (`startsOn`), and which dials it
shows. Both tabs, their signs and the map follow from that. A new game also needs an icon in `game-signs.ts`, a line in `bestLine` and
a way to start it under `runs` in `src/game.ts`.

- Something that only one game needs is a dial. Something with a list behind it, such as the players in a multiplayer game, is
  another `PickRow` with its own page.
- The strip of signs has room for four. With a fifth game, replace it with a `PickRow` that opens a page of games, like the cars.

## Data

The Bun server (`server/`) fetches from OpenStreetMap (Overpass), elevation tiles (Mapterhorn and AWS) and Nominatim, and stores every
reply in `.cache/`. An area is downloaded once. Google Maps is not used for the world, because its terms forbid
extracting roads or collision shapes from its tiles.

`WorldApi.preload` asks for everything about an area as soon as it's picked, since the public street servers are the slowest part and
the rest can arrive while they work. The server packs each reply once (`server/parcels.ts`) and sends the same compressed parcel to every
browser. A reply that misses a survey isn't kept, so the next request can still get the whole of it.

Squares over 3 km (`area.detailedMaxM` in `config/services.json`) ask Overpass only for the streets. Their buildings, parks
and water come from OpenFreeMap vector tiles, because Overpass can't return that much detail for a whole city.

## The survey

OpenStreetMap knows where buildings are, but often not how high they are, what they're used for, or where trees stand. `server/survey/` asks
other open sources and `Surveyor` puts the answers together. None of them needs a key.

| What | Source | Where | Code |
|---|---|---|---|
| Heights, floors, kinds, roof shapes, unmapped buildings | Overture Maps | worldwide, best in the US | `building-tiles.ts`, `survey-buildings.ts` |
| What a building is used for | USA Structures (FEMA) | US | `building-uses.ts` |
| Shops, offices, churches and schools in a building | Overture Maps places | worldwide, squares up to 3 km | `places.ts`, `place-facts.ts` |
| Every tree with its height and crown | canopy height map by Meta and WRI | worldwide | `canopy.ts`, `tree-finder.ts` |
| The shape of the ground | Mapterhorn: laser surveys and other national height data | 0.5 to 10 m detail in the US, much of Europe, Japan and more | `server/terrain.ts`, `height-tiles.ts` |
| How green the ground is | aerial photos with infrared (USGS), else Sentinel-2 | US squares up to 3 km, else worldwide | `greenness.ts` |

- **The map's own tags win.** `mergeBuildings` only fills in what OpenStreetMap leaves out, and adds a building only where nothing stands yet.
  Overture's facts become ordinary OpenStreetMap tags, so the rest of the game doesn't know about it. Uses become the tag `survey:use`.
  A building that the survey draws in parts takes their shapes and sizes, and everything else from the map.
- **Places** turn into a use where no better one is known, by the rules in `config/places.json`. They also decide the tag `survey:shops`: a
  building with a shop in it gets shop fronts, and one without gets none. Where fewer than `leastPlaces` are known, shops are guessed.
- **Buildings come with `/api/scenery`.** Trees and greenness have their own addresses and reach `buildCity` as `survey`.
- **It reaches past the edge.** The ground goes on for `terrain.marginM` beyond the square, and so do surveyed buildings and trees. Only without
  a survey does `BackdropMaker` fill that ring with made-up blocks (`hasSurroundings`).
- **Everything is optional.** When a source fails, or takes longer than `survey.patienceMs`, the game guesses that part as it did before the
  survey existed. A slow download goes on in the background and is there for the next visit.
- **The ground** is worked out on the server and sent finished. `TerrainClient` takes the survey's heights as they are where they're finer
  than about 10 m. Elsewhere it takes the AWS tiles and blurs them (`terrain` in `config/services.json`). It then digs the sea bed inside the
  sea's outline from the map tiles, because surveys draw a harbour as flat land. `packHeights` rounds to 1/32 m and sends each height as its
  difference from what its neighbours suggest, which makes the parcel about a sixth of plain numbers. The server rounds before it builds its
  own city, so both sides have exactly the same ground.
- **Streets on surveyed ground** take their level from `Terrain.roadLevelAt`, an average of the land around them that leaves out walls and
  drops. The land beside them keeps every bump. Without the average, small steps in the survey become bumps in the street.
- **Greenness** has one byte per point of the terrain grid: 0 is unknown, and 128 is halfway between bare and green.
  `greenness.aerial.patienceMs` is how long a player waits for the photos before satellite images stand in. The photos keep loading for next time.
- **Server and browser must agree on anything solid.** Both build the city in an online game. So trees and buildings never depend on greenness,
  which only the browser loads. And a city remembers which sources it was made from (`City.surveyed`). The order for an online race and every
  saved replay name them, and the browser then asks for exactly those (`&surveys=`). There a missing source is an error, not a guess.
  Replays from before the survey name none, so they play in the guessed city they were driven in. The ground is one of these
  sources (`ground`), so older replays also keep the coarser ground they were driven on.

## What kind of building

Most buildings on the map are only labelled "building", so `src/world/buildings.ts` works out the rest, in this order:

1. The building's own label, such as `apartments` or `warehouse`. It always wins.
2. Its use from the survey. `uses` in `config/buildings.json` says which label each use stands for. A home that touches no other
   building is a detached house (`attachment.ts`).
3. The zone it stands in. The smallest zone wins where they overlap. Zones come from OpenFreeMap tiles for every size of
   square, so areas saved before zones existed don't need a new download from Overpass.
4. Its neighbours within 90 m. Small, narrow buildings count as homes. In San Francisco and New York about four out of five
   buildings are outside any zone, so this step decides most of them.
5. A guess from its size and height.

The result is a `District`, and `districts` in `config/buildings.json` lists which kinds each one may use for each size.

A building without a height gets the middle height of its neighbours of the same size within 130 m (`known-heights.ts`), or a guess when
too few are known.

## What a place looks like

`regions` in `config/world-look.json` says how each part of the world builds. The first region whose `bounds` hold the middle of the square
wins, and `elsewhere` is a plain plastered look for the rest of the world. A region chooses:

- the front for each kind of building (`facades`), and what the ground floor of a home has (`groundFloor`: garages, porches or plain)
- its pitched roofs: photo, colours, steepness, how many are hipped, whether rows have them too, and the `share` of houses with one
- a mansard, for the kinds and heights in `mansard`
- which trees grow there

`roof-parts.ts` cuts a house into rectangles, so an L-shaped house gets two ridges. A house it can't cut well gets a flat roof.

To add a region, add it to `regions` and a place to `config/views.json`, then compare it with photos of the real place:

```bash
bun run views newton paris --to after
```

This photographs the places in `config/views.json` from fixed spots into `dev/views/after`, with its own server and hidden Chrome.

## Trees and green ground

Trees come from the survey, at their real place and size. They move up to a few metres when they'd stand on a road or in a wall. Without a
survey the game plants its own. The ground is as green as the survey's photos show. `GreenMap` learns from each place what a street and a
park look like there, because photos differ in light and season. Ground under trees can't be seen, so it follows its block.

- `src/world/land-cover.ts` decides what the ground is. Mapped parks and woods come first. The rest of each block gets lawns,
  and how much depends on what stands there: a lot around homes, little in dense or industrial blocks.
- `src/world/planting.ts` places street trees, garden trees and bushes. It works in 100 m cells and plants a cell when
  something first asks for it. A cell always grows the same trees with the same ids, whichever cell is planted first.
- `CityProps` is the way to ask for lamps, signals and trees near a point. Trees break when hit. Bushes are only drawn, and
  stay 4 m from the road.

`ground` and `blocks` in `config/scenery.json` set how green each kind of place is.

## Paths and car parks

Footpaths, driveways and parking lanes are on the map with the streets, but no traffic uses them. `src/world/paths.ts` reads them, and
`PathMesher` lays them on the ground that is really drawn (`DrawnLand`), in the same mesh as the streets, so they cost no extra draw call.
A parking lane gets marked bays on both sides, except where the photos show green. Pavements and crossings are left out, because the street
already draws its own. `paths` in `config/scenery.json` holds their widths and surfaces.

`City.drives` (`src/world/drives.ts`) is the paved ground for cars: parking lanes with their bays, and driveways. `RoadFeel` counts it as
road, so a car keeps its grip and top speed there. A car park that the map only knows as an outline, without lanes, isn't in it.

### Parked cars

`City.parked` (`src/world/parked-cars.ts`) places cars at kerbs (`kerbs.ts`), in car parks (`stalls.ts`, which `PathMesher` also uses for
the painted bays) and on driveways. A row of cars, one per street or path, is worked out the first time something looks near it.

- **Every computer must get the same cars.** The seed and the ids depend only on the street or path, never on the order rows are opened. A car
  park that meets another first fills the one with the lower index, so the same car always gives way. Never use `cover.isSeenGreen` here:
  only the browser has the photos.
- They aren't in `Traffic` until something hits them hard (`parkedHoldsBelow` in `config/physics.json`). Then `Contacts` puts the id in
  `brokenProps`, tells an `unpark` event, and `Traffic.knockLoose` makes a wreck with an ordinary traffic id. Films and online races
  follow the event.
- Only the street kinds in `kerb.streets` have cars at the kerb. How many there are doesn't depend on the traffic, except that `cityFor` takes
  them all out for a game without traffic. `ShowRunner` and the server's `Room` both call it, so a new way to start a game has to as well.
- `clearHalfWidth` is the part of a street that parked cars leave free. Rivals and traffic that moves aside keep to it.
- A saved replay names cars by id, and the ids follow from `config/parking.json`. Raise `version` there with any change that moves cars.
  Replays from another version, or from before parked cars, are shown without them.
- `ParkedRow` picks the ones to draw, and `CarFleet` draws them like traffic. The limits are under `cars.parked` in `config/race-look.json`.

## Drawing large cities

The city is built ahead of time, while the player is still on the map or in the lobby:

- `CityLoader.prepare` opens a `BuildingSite` for the area and works on it in `SpareTime`, a few milliseconds at a time, so the map stays
  smooth. Then it does the meshes around the planned start and the car models. `CityLoader.load` finishes whatever is left when a race starts.
- Long work is written as `Steps` (`src/steps.ts`): a generator that yields wherever it can stop. `citySteps` is `buildCity` in steps. Put a
  `yield` after anything new there that takes more than a few milliseconds in a large area.
- There's one site at a time. Picking another area drops the last one, and a race in the same area uses it again.
- The server builds its own city for online races the same way, as soon as the host picks an area (`WorldSource.prepare`).
- Finished meshes aren't sent from the server. Around one start they are 90 to 450 MB, against 1 to 12 MB for the packed data they're made
  from, and a browser builds them faster than a network brings them.
- `showroom.ts` keeps finished car models. Every race gets a twin that shares the numbers but has its own per-car values.

The meshes are built in 300 m chunks around the car. `ChunkStream` opens the
nearest chunks first, spends at most `stream.budgetMs` per frame on them, and frees the ones the car has left behind. Small
squares use the same path.

- `stream.loadM` in `config/world-look.json` must be at least `haze.closedAt` in `config/race-look.json`, or buildings pop up
  in plain sight.
- To draw something new per chunk, write a `ChunkMaker` (`src/render/world/chunk-mesh.ts`). Its `primers` are tiny meshes that
  make the graphics card prepare each material before the race starts.
- Set `isSolid` on a mesh that hides what's behind it. It gets a twin (`src/render/depth-twin.ts`) that draws only its depth, before
  everything else, so the surfaces behind it are never shaded. Twins lie just behind the real surface and are on a camera layer of their
  own, which reflections and shadows don't see. Leave it off for anything see-through or cut out.

## Street signs over the road

`crossStreetsAhead` lists the streets ahead and where each side of them begins. `StreetSigns` hangs every name over its own street,
on the outside of the kerb, so the road ahead stays clear. Streets that cross take turns on the left and right.

- `layOutSigns` (`src/render/race/course/sign-layout.ts`) places them from near to far. Signs never get smaller than `leastShare` of the
  picture. A sign that would cover a nearer one stays hidden until there's room.
- They're drawn close to the camera, so buildings can't cut into them. Their place on screen is that of the real street.

## Order of drawing

`src/render/draw-order.ts` says what is drawn before what. Never write a number into `renderOrder` anywhere else.

- Three.js draws everything solid first and everything see-through after that, so the two lists don't affect each other. A mesh
  belongs to `SEE_THROUGH_ORDER` when its material is `transparent`. Anything without a place in the lists has 0.
- For solid things the order is about speed: what usually hides other things goes first, so what it hides is never shaded.
- For see-through things the order is part of the look. With the same number, Three.js draws the furthest one first.
- Everything drawn has a `name`, so a list of what's drawn can be read. `tests/render/race-scene.test.ts` checks that for a race.
- What's drawn many times a frame (cars, their shadows, glows, flames) is an `InstanceBatch` (`src/render/race/instance-batch.ts`): empty it
  with `begin`, add the copies, send them off with `commit`. Copies that don't fit are left out.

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
- Every change to Three.js's shader text goes through `src/render/shader-text.ts`. If an update of Three.js drops the text we look for,
  it throws an error that names it, so rain or lamps can't go missing unnoticed. `tests/render/material-shaders.test.ts` compiles
  the materials against the installed Three.js, so `bun test` finds that before a race does. Numbers go into shader text with `float`.
- Shader functions that several unrelated parts need (`screenNoise`, `isSound`) are in `src/render/shader-functions.ts`.
- Signs, name tags, number plates and patterns are painted with `paintedTexture` (`src/render/painted-texture.ts`). It throws when the
  browser gives no canvas. `onceFontLoads` paints lettering again when its font is there, and reports a font that doesn't load.
- The sun's shadow lookup in the materials is our own (`src/render/race/stage/sun-shadow.ts`). It replaces part of Three.js's shader text and
  gives the same picture, but finds the place in the shadow map per corner of a triangle instead of per pixel. When an
  update of Three.js breaks it, compare the new text with ours before changing the pattern.
- Other cars light the road with two flat pools (`BeamPools`) that multiply what's already drawn. Only the player has real beams.
- Glows (`glow-sprite.ts`) never get smaller than a set angle, so lamps and tail lights can still be seen from far away.
  They're drawn before the street signs, or distant lamps would shine through the lettering.
- Street signs have no lighting of their own. `lights.signs` in `config/times-of-day.json` dims them at sunset and at night.
- Contact shade and wet streets both need to know where in the world a pixel is. `DepthView` (`src/render/race/picture/depth-view.ts`) has
  the shader text and the numbers for that. `Picture` aims it at the camera once per frame.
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
- Commands to the graphics chip are sent on with `flush()` after the shadow map (`early-start.ts`), after the city and at the end of the frame.
  Otherwise the chip waits until the HUD is done. Never flush in the middle of a render pass: the chip then has to store and reload it.
- Measure speed at 5K (2560x1440 at twice the pixels) with nothing else using the graphics chip. Small windows hide problems.
  `bun run bench` does that. See [performance.md](performance.md).

## Traffic

`Traffic` (`src/sim/traffic.ts`) moves up to 900 cars around the player. The other files split the work:

- `TrafficFlow` turns the traffic level into numbers: cars per kilometre of lane for each class of road, how fast a lane moves,
  and how many cars wait at a light. `levels` in `config/traffic.json` sets them.
- `LaneMap` turns streets into `Lane`s, and a way across a junction into a `Leg`. Every car knows its next few legs.
- `LaneQueues` keeps the cars of each lane in order, front first. A car follows the one ahead in its lane, or the last car of
  the lane it's heading for. It never searches through all the cars.
- `JunctionControl` decides who may cross. A car must have room on the far side, and claims every short link on the way at once.
  That's what keeps junctions from locking up. A car that has waited `runRedAfterSeconds` goes anyway.
- `TrafficSupply` fills roads as they come within reach, queues at red lights included, and feeds cars in at the edge. It never
  adds a car in plain sight. Cars that wait too long are removed once the player looks away, unless a wreck
  is what holds them up (`isHeldUp`). It doesn't count wrecks and held-up cars as traffic, so other streets don't run empty.
- `LaneChanges` moves cars to a faster lane, or around a wreck.
- `Wreckage` keeps wrecks for the whole race. See below.

A wreck that has come to rest becomes a `Roadblock` on each lane it lies in, and is noted on each `Leg` it lies across. It's worked out
again only when the wreck is moved. A roadblock lists the `ways` past it that keep a car inside its lane or a little outside
(`swerveM`). `Lane.jam` is the first one with no way past: cars stop behind it, none turn into a street that's jammed near its start,
and `TrafficSupply` lines up a queue behind it, as long as the time since the crash allows. Drivers don't see a wreck until it's in
front of them, so one who is too close runs into it (`overrunning`), and `Contacts` treats that as a crash.

Wrecks out of reach are put aside once they've stopped sliding, and come back with the same id when the player does. `CarFleet` keeps
the dented model of each for that long. Above `wreckage.most`, the oldest ones out of sight go first.

Two lanes next to each other keep a little apart (`lean`), so a car fits between them. It's the same two lanes all the way along a
street, and always the two inner ones on a jammed highway. Where a one-way road is too narrow for its lanes, traffic leaves the inner
lane empty. `findGap` looks for these gaps, for rivals and the demo driver. Highway barriers leave no other way past, so measure how
often there's a gap after changing any of this.

`TrafficManners` (`src/sim/traffic-manners.ts`) lets drivers react to the player's horn or siren. `Race` turns the horn input into a
`Call`, and each driver who hears it decides once per blast whether to move over, honk back or panic. The `Reaction` on the car
then changes the orders it would have had: another place in its lane, a wait at the stop line, or a swerve. A car never moves closer
to its neighbour than `besideM`. Panicking cars are the only ones checked for hitting other traffic. The horn is part of the
recorded input and the chosen horn part of `RaceSetup`, so replays hear the same calls.

Drivers making way for a siren leave a gap that's chosen once per street, from where the player is at that moment. It's chosen again
only on a new blast, on another street or when the player turns round. Each car also remembers its own side (`aside`) until its
reaction ends. Without both, traffic follows the police car from side to side.

- To ask which cars are near a point, use `traffic.near` or `forEachNear`. Looping over `traffic.cars` for each racer is slow.
- Cars far from the player think half as often. Everything still depends only on the seed and the steps, or replays break.
- `CarFleet` draws cars within `upCloseWithinM` in full, and others with `buildFarCar`, which has a tenth of the triangles. Cars
  outside the picture aren't drawn. The nearest cars are drawn first, and before the street, so little is painted twice. The limits
  are under `cars.traffic` in `config/race-look.json`.
- The film of a replay stores all traffic at a quarter of the frame rate, and the cars near the player at the full rate.

## Sound

- The page has one `SoundCard` (`src/audio/sound-card.ts`), started by the first click or key press. Every race plugs its own `SoundDesk`
  into it. Browsers may refuse a new `AudioContext` that isn't made during a click or key press, and a gamepad button doesn't count, so
  never make one per race.
- `hornVoice` plays the player's horn or siren for as long as `vehicle.isSounding` is set. Sounds are described in `config/audio.json`.
- Whether there's sound is `sound` in `SettingsStore`, which M switches too. `MuteBadge` stays on screen while it's off, because a mute that
  outlives the visit looks like a bug.
- While a race runs, `keepAlive` asks again when the browser has stopped the sound, and replaces a card that stands still.

## Coordinates

- Metres, relative to the centre of the chosen square. `x` is east, `z` is south, `y` is up. This matches Three.js.
- The playable square spans `-city.half` to `city.half` in `x` and `z`. The terrain grid extends 300 m further.
- `heading` is in radians, clockwise from north. Forward is `(sin h, -cos h)` in `(x, z)` and right is `(cos h, sin h)`.
- A Three.js model that faces `-Z` takes `rotation.y = -heading`. `pitch` is positive nose up. `roll` is positive when
  the right side is lower.
- `city.ground.heightAt(x, z, currentY)` is the only source of ground height. Pass `Infinity` for the topmost surface.
  Bridges are separate decks above the terrain, in `city.ground.decks`.
- `buildDecks` works out all deck heights together, because decks cross, stack and share junctions. A deck leaves 7.5 m above
  whatever passes below. The roads leading to a bridge become ramps (`RoadEdge.isRamp`, drawn and driven like a bridge) and
  grow long enough for a gentle slope and a rounded crest. The limits are in `config/bridges.json`.
- Every highway is a deck too, also on the ground (`hasDeck`). The terrain grid is too coarse for one at speed: its bumps threw
  cars into the air. `RoadGrades` gives highways a smooth profile and takes out the humps that a bridge leaves in the height map.
  `Abutments` raises a street that dips where its bridge starts on the slope of a trench. Tuned in `config/road-grades.json`.
- Where junctions leave a bridge no room to climb, the highway below goes down instead (`cutting` in `config/bridges.json`), but
  never below the sea. If the lower road isn't a plain highway, the crossing becomes level.
- Terrain that would poke through a deck is cut away, but a street beside it keeps its ground. The 5 m grid can't follow a road
  edge, so `RoadSlopes` adds finer cuts beside decks (`terrain.cuts`, 8 × 8 pieces per cell) that slope the land down to the road.
  Tuned in `slopes` in `config/road-grades.json`. `terrain.at` includes them, `terrain.heights` doesn't.
- `LandCuts` draws those cells and opens the land along the road's edge. Where a street leaves no room for a slope, land still
  stands above the road there, and `LandCuts` closes that step with a wall as high as the land. So a wall never stands alone.
  Barriers only make it solid (`Post.bank`), and `heightAt` keeps a car that is down there on the road.
- A car leaves the ground when the slope it feels falls away faster than it can follow. `Vehicle` limits how sharp a bend it feels
  (`sharpestBend` in `config/physics.json`), so a kerb or a joint is no jump and a crest still is.
- Buildings that cut through a bridge are removed, such as its own towers.
- Tunnels are left out.
- Terrain vertices under roads have `terrain.roadBed[i] > 0`. Draw those vertices lower by that amount so the road
  surface, which follows `heightAt`, covers them.

## Steering

`Vehicle` only knows its own heading. Every six steps `RoadHold` (`src/sim/road-hold.ts`) gives the player's car the direction of the
street under it, a little ahead at speed, as `Footing.roadHeading`. While the stick is near the middle, `Vehicle` adds a weak turn
towards that direction. The numbers are under `straighten` in `config/physics.json`.

- It fades out as you steer (`steerFade`) and as the car points further from the street (`mostAngle`), so it never fights a turn. It
  never uses more than `gripShare` of the grip, and does nothing in a drift, in the air, in reverse or off the road.
- It lines the car up with the street but doesn't move it to a lane. Rivals steer themselves and don't use it.

### Drifts

Only the e-brake starts a drift, and `Vehicle` then keeps it going without it. The numbers are under `drift` in `config/physics.json`.

- It ends when the car has driven straight for `exitSeconds`: the wheel isn't turned into the slide by more than `minSteer`, and the
  slide angle is under `exitAngle`. So any steering into the slide holds it, and centring the wheel ends it in about 0.6 to 0.7 seconds, most
  of which is the tail coming back in line. It also ends below `minSpeed`, in a wreck and in a hard crash.
- Steering the other way by more than `swingSteer` moves the slide to that side as part of the same drift. Less than that only catches
  the tail. With the e-brake pulled, `minSteer` is enough. The keyboard reaches 0.8 at normal steering sensitivity, but only 0.4 at
  the lowest, so there it takes the e-brake to change sides.
- `longDrift` in `config/scoring.json` cuts points and boost after `fullPaySeconds`. Without it, a fast circle fills the meter more than
  twice as fast as clean driving. The clock starts again with every new drift.
- The autopilot never pulls the e-brake, so rivals don't drift.

## Highways and barriers

- `RoadEdge.isHighway` marks motorways, their ramps, and trunk roads that run a long way without crossings or traffic
  lights. Van Ness Avenue is a trunk road too, but it has crossings, so it stays a street.
- `planBarriers` makes one plan, `city.barriers`, from the outline of all highway and bridge surfaces at the same level.
  Collision walls and the drawing both read it, so they can't drift apart. It opens only where roads really join or cross,
  at tunnel mouths, and next to the edge of the map.
- A road's `halfWidth` is for its lanes and is the same all along. `reachAt(edge, s, side)` is how far its surface really goes on that side at
  that place. Anything that asks whether a point is on the road, or where its edge is, must use `reachAt`.
- `widenBridges` gives street bridges and their ramps room for three cars (`widths` in `config/bridges.json`), but never into a building or onto
  a street beside them. Where two pieces of different width meet, the narrower one eases out to the wider one. The map cuts a bridge
  with several ways on into many short pieces, and without this its rails pinch in at every joint. Highways keep their width.
- Where a bridge splits, each branch eases out only on its outer side. If both did it on the inner side too, each would count as an opening
  in the other's rail and leave a hole over the road below.
- `roundMouths` bends a rail away from the road where it begins, if there is land to bend over. So a car that comes in wide slides along the rail
  and doesn't meet its end.
- Ramps are open at the street end. `RampWalls` lets the barrier start halfway and build up to full height near the highway, tuned by
  `ramps` in `config/bridges.json`. Where a ramp is off the ground it keeps a rail, which starts low and grows with the ramp. A ramp
  between two highways stays closed all the way.
- Highway carriageways that overlap in the map data are drawn narrower, with a median between them.
- A car in the air stays below any bridge over its road. `stayUnderDecks` bends its climb before it gets there, unless it's
  high enough to clear the whole bridge. The chase camera sinks below the deck in the same way (`highestEye`).

## Course types

| | `isCircuit` | `isOpen` | Gates |
|---|---|---|---|
| Point to point | false | false | Placed checkpoints, plus automatic ones that keep racers on the route |
| Circuit | true | false | The same, once per lap |
| Open route | false | true | Only placed checkpoints and the finish |
| Free drive (a game, not a type you can pick) | false | true, and `isFree` | Only the start |

An open route keeps its checkpoints when they're turned off. `rulesOf` in `src/course/race-rules.ts` calls that race `direct`,
and `racedDraft` hands the planner and the race a copy without them. Best times are stored per rule: `route`, `open` or `direct`.

On an open route, racers may take any street. `route.line` is only the shortest way: it sets the starting grid and is a
hint on the map. `route.turns` is empty, and gates count from either direction. Racers are ranked by `distanceLeft`, the
driving distance to the finish over open streets, through any checkpoints they still have to pass. The next target is
always `route.gates[racer.nextGate]`.

`RoadLocator` decides which street a car is on. It never picks a bridge overhead, and at a corner it takes whichever
street is the shorter drive. Rivals get their own routes from `planRivalRoutes`, tuned by `openRoutes` in
`config/rivals.json`. The fastest rivals take the longest routes. Where no good alternative exists, rivals share the
shortest way.

`draft.startHeading` is the way the car leaves the start: 1 or -1 along the street, or nothing for the planner's own choice. The planner
passes it to `findPath` as `mustLeave`, which rules the other way out, for the first leg only. `startPoseOf` in
`src/course/start-pose.ts` works out the place and heading the map shows, from the planned route. Courses save it as `startFacing`,
a compass heading, because the direction of a street in the map data can change.

### Free drive

`planFreeDrive` in `src/course/free-drive.ts` makes a route with `isFree` set. Its line is just the street the car starts on, so
everything that needs a route still has one. Without a start marker it takes the biggest named street near the middle that leads
to at least half of the area (`freeDrive` in `config/race.json`).

- With several people, `startStreet` adds the street behind the start until there's room for a grid (`gridM`), or moves the front row on
  where the street has no other end. For one person the route stays a single piece of street.
- `Race` skips the countdown and the rivals, and never finishes. `Roaming` is the player's `CourseProgress`: it has no gates, and
  puts the car back on the nearest open street, facing the way it last drove steadily or away from a dead end.
- `CourseFurniture` only makes the street signs, and the HUD leaves out the clock, position and pointer.
- Nothing is recorded. The tape has a limit of 0 seconds and there's no ghost recorder, so an hour of driving takes no more memory
  than a minute.
- `requestFreeDrive` makes the request from the area and the start, and playing it adds no course to the list. Until Free drive became a game it was a
  course type, and those courses still open and play. They're saved as open courses without a finish, which no other type can be. Copies of the game from before free drives can read
  that, and if one of them saves the list again and drops `isFree`, `CourseStore` still knows what it was.

## The large map

`BigMap` in `src/ui/big-map/` pauses the race and shows the whole square. `RaceSession` opens it from driving or from the pause menu, and
closing goes back to whichever it was. It's drawn on a canvas, not with MapLibre: it shows exactly the streets, closures and water of
the race, needs no tiles, and doesn't add a second WebGL context to the race's own.

- Nothing exists until it's opened. The first opening prepares the streets, ground and names (about 70 ms for all of San Francisco, about
  3 ms after that). Closing removes the element and frees the canvas. While it's open it only draws when something changed.
- `StreetSheet` keeps the streets as `Path2D` tiles per class, so zooming and dragging only draw what's in view.
- The sea is mostly missing from the map data as a shape, so on squares with a coastline `MapGround`
  colours all terrain below sea level, fading in over the first `shoreM`.
- `joinNamedStreets` turns the pieces of a street into long lines, and `layOutNames` puts names along them, biggest streets first.
  `FreeSpace` keeps names, marks and panels off each other: whatever claims a place first keeps it.
- `collectMarks` decides what the player may see. In Street Rush that's only the current corner.
- Sticks, triggers and keys still held from driving do nothing until they're let go.
- Tab also moves the focus in menus. An action listener that returns `true` has used the key, and only then does `Controls` stop the browser
  from handling it.

`src/navigation/` finds the best way, and stays out of `src/sim` because replays must not depend on it.

- `WayFinder` runs `findPath` from the car's street and heading, with costs for turns, side streets and driving up a highway the wrong way
  (`way` in `config/big-map.json`). `isAimed` makes the search head for its target, which finds an equally short way several times faster.
  Courses are planned without these options, so they stay as they were.
- A click means the nearest open street that the car can get to, so there's nearly always a way.
- `Trip` holds the destination of a free drive and the way to it. The minimap draws it. `follow` looks for a new way when the car has left
  the old one or turned back, at most every `retrySeconds`, and ends the trip on arrival. In a race the way is only worked out when the map
  opens.
- On a marked course there's only a way when the car has left the course. `isOnCourse` wants the line within `strayM`, and then the course
  itself within `besideCourseM` by road from the street the car is on. So a bridge over the course or a street right beside it counts as
  off, while the other side of the same street doesn't.

## Areas

An area is a square that holds any number of courses. `AreaBook` in `src/course/area-book.ts` groups the saved courses by square
every time it's asked, so courses are stored exactly as before and nothing had to be converted.

- Two squares are the same area if they have the same size and their centres are closer than `sameAreaShare` of it (`isSameArea`, also
  used for Street Rush scores). Going back to an area uses its first square, so new courses there share the same streets.
- A course keeps the square it was made in, even if that's a little off from its area's. Its markers and ghost are in metres from the
  centre of that square, so moving it would break them. Opening such a course loads its own square.
- `streetview-racer.areas` holds the squares that were used and their names. If it's missing or damaged, the courses are still listed
  and grouped. A damaged list is never overwritten.
- `AreaNamer` picks the default name: the place that was searched for if it's inside the square, then the name from `/api/area-name`,
  then the two main streets. That route reads the place labels in the map tiles that the scenery uses anyway. Small squares are called
  after the part of town nearest the middle, large ones after the city.
- `CourseDesk` in `src/ui/map/course-desk.ts` holds the course being worked on and every other one with unsaved changes. All
  switching goes through it, so work is never dropped without a trace. It lasts as long as the page.
- `MapScreen.#keepWork` saves everything that has to survive a reload. It runs on every way into the Race tab and when a run starts, and
  leaves out a course without a route. An unchanged course is saved again too, because the one saved last is the one a reload opens.
- `CourseSession.save` updates the course that session made, so saving often doesn't fill the list. It makes a new course if that one has
  a best time (its times belong to the old route), or if it was renamed or opened from the list since (`keepApart`).
- `RunPlaces` in `src/course/run-places.ts` keeps the start and closed streets of the games without a course, one per square, as the
  layout of a free drive. The first session in a square takes them and later ones follow their own course, as they did before the reload.

## Street Rush

A rush is an open course that nobody drew. `planRush` in `src/course/rush-chain.ts` picks 45 corners from a seed before the run
starts and turns them into the checkpoints of a route with `isRush` set, so the compass, beacon, minimap, respawn and autopilot
work as they do in open races. The same seed always gives the same corners.

- `findCorners` lists the junctions where two differently named streets meet. Junctions of the same two streets within 60 m are one
  corner, so a divided street counts once.
- Every next corner should lie ahead, or a run turns into a string of U-turns. `rush-flow.ts` scores that: how far the corner is off the
  way the car is going, whether anything lies beyond it, whether the street goes on past it, and how far the car can go straight before
  the first turn. The weights are under `flow` in `config/rush.json`. In small squares some sharp turns are left, because the map ends.
- A corner counts anywhere inside a circle around the junction (`corner.reachM`), from any side.
- `RushRun` in `src/sim/rush-run.ts` is the clock and the score. It reads the race's events, turns `gate` into `corner`, and ends the
  run with `time-up`. The race itself knows nothing about the clock.
- The time for a leg is a predicted driving time multiplied by a slack that shrinks from 1.8 to 0.45 over the first nine corners. The
  prediction counts turns as well as distance, because turns cost more time than anything else.
- Corners give time, and a banked style chain adds its points to the score. A chain still running when time is up is lost.
- Scores are in `streetview-racer.rush`, apart from the saved courses.

After changing `clock` in `config/rush.json`, let the autopilot play several seeds at each speed. With the current values it lasts 4 to
7.5 minutes, and people last less. `clock.trafficShare` stretches every allowance in heavy traffic, so runs last about as long as in light
traffic.

## Demolition Derby

A derby is a free drive with `isDerby` set, plus a countdown and a clock. `requestDerby` in `src/course/derby.ts` builds on
`requestFreeDrive`.

- `Race` counts the cars itself, because each hit gives boost, and boost changes the race. It sends a `ram` event for every car that's
  hit for the first time. `DerbyRun` only keeps the clock and the score, so replays see the same hits.
- `wreckedBy` on a wreck is the last racer who hit it. A car that's wrecked by a wreck gets the same `wreckedBy` and a `ram` event
  with `isPileUp`, so a chain of any length counts for whoever started it. A driver who panics at a horn makes a wreck that's nobody's.
- `RunClock`, `ClockPanel`, `runResults` and `AreaScores` are shared with Street Rush.
- With several people, a takedown counts as a car. `DerbyRun` adds it, because it changes the score and not the race.
- A derby is recorded, unlike a free drive. It has no ghost.
- In a derby a wreck banks the style chain, and so does the end of the run.

## Several drivers

A `Race` can hold more than one person. `RaceOptions.guests` adds them, and they take the first ids, in order.

- `Seat` holds what belongs to one person: style points, clean run, horn and near misses. `Race.style` and `Race.cleanRun` are the first
  seat's, so single player doesn't have to know about seats.
- `Race.step(inputs)` moves everything one step. `inputs[id]` belongs to racer `id`, and `undefined` lets the autopilot drive that
  car. `Race.update(dt, input)` is the single-player way in.
- `News` keeps the events of a step. `readFor(id)` tells them from that person's side, so `isPlayer` and `isByPlayer` are true only for
  them, and leaves out what only concerns someone else.
- `StartingGrid` lines the cars up and `Contacts` settles every collision.
- The race is finished when everyone in a seat is. Rivals set their pace by the nearest person. `stopPlayer(id)` ends it for one person.
- `Racer.score` is the cars hit or the points. In a derby or a rush it decides the places, and the same score shares a place. The race
  doesn't know the rules of those games, so whoever runs the clock sets it.
- `CourseProgress.roadDirection` is the direction of the road under a car, for deciding who rammed whom. People without a course are
  rarely on the start street, so `Roaming` looks at the street they're on.

## Playing over the network

The server runs the one real game, whichever of the four it is. Each browser sends its controls, draws the race itself, and is corrected
by the server.

```
host's browser ──── main server, 127.0.0.1:5180 ─── RoomKeeper ─── Room ─── RaceHost ─── Race
guests' browsers ── guest server, 0.0.0.0:5181 ────────┘
```

- **Room** (`server/online/`): `RoomKeeper` opens the guest server when the host creates a link and closes it when the host leaves. The guest server
  has only the join page, the map data of the race's area and `/api/room`. `Room` knows who's there and who's ready. `RaceHost` keeps
  a race in real time, and stands on the starting line until everyone has loaded or `loadSeconds` have passed.
- **Messages** (`src/online/protocol.ts`): JSON over one WebSocket. `readToServer` checks everything a browser sends. A browser only ever says
  what it's pressing, never where its car is.
- **The game** goes to the server as a `GameCall`: the host's saved course for a race, or the area, start, closed streets and a seed for the
  others. `requestFor` in `server/online/game-request.ts` plans it with the same functions as single player, and `Room` sends every browser the
  same `RaceOrder`.
- **Clock and score:** `RaceHost` keeps one `TimedRun` per seat (`src/sim/timed-run.ts`), feeds it that person's news and stops their car when
  it's over. A derby's clocks all run on race time, so they end together. In a rush each clock is its own. `OwnNews.run` is what one
  person's HUD shows, and the score of everybody is in their `Row`.
- **Without a driver** a car follows the course on autopilot. In a derby, a rush or a free drive there's nothing useful for it to do, so it
  stands still while someone loads and stops for good when they leave.
- **Your own car** (`OwnCar`) runs the same `Vehicle` ahead of the server and keeps its latest controls. When news arrives it goes back to the
  server's version and drives those controls again. `Slack` hides what's left of the difference by easing it away.
- **Ahead of the server:** `RaceClock` keeps a browser just far enough ahead that its controls arrive before the step they're for. The server
  reports how much time was to spare, and the clock runs a little faster or slower to match.
- **Everyone else** (`OtherCar`) is carried on from the last news to the same moment as your own car, so what looks like contact is contact.
- **News** goes out 30 times a second. Every racer is in each message. Traffic near you is too, and traffic further away takes turns.
  Events wait for the next message if a connection is clogged, so nobody misses a wreck.
- `RemoteRace` puts all of it together as a `RaceView`, so the renderer, HUD and sound don't know the race is somewhere else.
- `isLive` marks a race that can't be paused: no slow motion, no restart, and the menu and map stay out of its way.

`tests/online/two-computers.ts` runs a server and a browser against each other with a delay between them, and compares what the browser
showed with what really happened at that step. Use it when you change how cars drive: anything `Vehicle` remembers between steps has to
be in `VehicleMemory`, or the browser's car drifts away from the server's.

## Duels and style

The rules live in `src/sim/`, tuned by `config/duels.json` and `chain` in `config/scoring.json`:

- `firstRams` in `collision.ts` decides which of two cars did the hitting. It compares how fast each one moves towards the other,
  measured against the direction of the road, so pulling ahead while you swerve still counts as your hit.
- A car that boosts into another takes it down at once (`canTakeDown`, tuned by `takedown.boosted`). This works the same for the
  player and for rivals. The victim rolls over with the same `Tumble` as wrecked traffic, and `isTumbling` tells the renderer and
  the film. Wall wrecks don't use it.
- `SlowMotion` stretches a takedown, and `TakedownShot` turns the chase camera towards the rival while it lasts. The camera runs on race
  time, so its timing is worked out from `takedownSlowMotion` in `config/race.json`: change the one and the other follows. The engine
  and the wind go quiet with it (`followPace`). With reduced motion the camera stays where it is.
- `takedowns.ts` remembers who touched whom. Only contact with the player counts. A solid hit without boost marks a rival as knocked,
  and `Race` then uses the easier limits in `takedown.knockedWall`. The player's own limits never change.
- A knocked rival loses its helm as well as its grip (`takedown.daze`). Without that, its autopilot steers it back within a
  metre or two and it never reaches the wall.
- `slipstream.ts` fills `VehicleState.slipstream`: up to 1 while drafting, above 1 during a slingshot.
- `lean-watch.ts` decides which pushy rival leans on the player, and `Autopilot` does the driving. It boosts for the last bit
  (`lean.ram`). The `horn` event starts both warnings: the honk, and the rival's name in `src/ui/hud/lean-cue.ts`.
- `style-chain.ts` only listens to the race's own events. To let something new count towards a chain, emit an event for it and
  add it to `moveFrom`.

Small moves appear only in the chain readout beside the car. The banner in the middle is for the start, laps, checkpoints,
warnings and wrecks. Your own takedowns appear on the left, because the street signs over the road can reach almost up to the
street name at the top. A callout with `holdSeconds` stays that long. Smaller ones wait for it, and the slipstream readout
stays hidden.
- Boost comes from style, from clean driving and from checkpoints. `CleanRun` counts the seconds since the player last touched something
  and pays more the longer that is. While the player has a `courseAlert`, the same rate is taken away instead and the clean run stands still,
  so the penalty lasts exactly as long as the warning. Drifts pay no boost during it, because they'd fill the meter faster than it drains. The player's `gate` event pays `checkpointBoost`. A derby has neither, because there you're meant to hit
  things. Rivals get a flat `rivalBoostPerSecond`.

## Ghosts

`src/ghost/` records the player ten times a second while racing and packs it to about 95 characters a second, so a three-minute run
takes 17,000. `GhostStore` keeps them under `streetview-racer.ghosts`, at most 1.5 million characters together, which leaves over
half of the browser's storage free. One ghost is kept for each course, rule, traffic level and speed. The **Ghost** dial under **Race**
and the switch in the pause menu both change `ghost` in `SettingsStore`. The map's settings dialog leaves it out.

- When the ghosts outgrow their share, or the browser is full, the oldest go first. `CourseStore` asks for that room before it
  reports that a course or time couldn't be saved.
- The ghost is the fastest *recorded* run. If the best time has no recording, the ghost can be slower than the best time.
- The gap compares times at the same checkpoint. Open races without checkpoints compare times at the same distance left, because
  the two runs may be on different streets.

## Replays

The race runs in fixed steps from seeded randomness, so the same inputs give exactly the same race. `RaceTape` therefore only
records each frame's inputs, step count, crash settings and jumps back to the course: about 21 bytes a frame, with no other work
during the race. `tests/replay/race-tape.test.ts` proves that a re-run matches to the last digit.

1. **Watch replay** makes a second `Race` and runs the tape through it, at over 100 times normal speed, in slices that leave the
   page responsive. `FilmMaker` stores where every car was, 60 times a second, in a `Film`.
2. `FilmView` is a `RaceView` at any moment of the film. The renderer and the audio can't tell it from a live race, so smoke, sparks,
   damage and sounds come for free, and playback can jump anywhere.
3. `findHighlights` lists crashes, takedowns, jumps and drifts. Of a long drift it takes only the last `mostSeconds`, so one
   camera doesn't have to film all of it. `Director` splits the film into shots around them. For each it tries several
   cameras, and `ShotJudge` marks them down when a building, tree, hill, bridge deck or other car hides the player's car.
4. `poseFor` turns a shot and a time into a camera, with no memory of earlier frames.

- Anything in `src/sim` that isn't seeded, or that depends on the clock or on how often the screen refreshes, breaks replays. The
  tape test fails when that happens.
- Damage that lasts (`VehicleState.damage`, only for people) is worked out in `Contacts.#hurt` when `takesDamage` is on. Each hit tells a
  `damage` event with the new total, and `CarFleet` draws from the events alone, so films and online races need nothing else. A wreck or
  takedown fills it, and the way back to the course repairs a full one. `Film.damageAt` finds what a car had been through when playback jumps.
- The replay uses the race's own renderer and canvas, so leaving it and restarting cost no more than before. Effects that build up
  over time have a `clear()`. After a jump, the last few seconds are run through them unseen, so skid marks, smoke and damage are
  there.
- Aids for the driver (road arrows, beacon, street signs over the road, speed lines, ghost) are hidden in replays and photo mode.
  `CourseFurniture.showHints` switches the first three, so add new ones there.
- The film exists only while the replay is open, unless it's saved.
- A saved replay keeps the film, not the tape. The tape needs the exact physics it was recorded with, so every change to `src/sim`
  would break it.
- `film-file.ts` rounds each value to `savedFilm` in `config/replay.json` (parts per unit, so 64 means 1/64 m), stores the numbers column
  by column with their bytes sorted by position, and gzips that. That takes about a third of what gzip needs for the unrounded film. Columns are saved with
  their names, so a film stays readable when columns are added or removed. A new column needs its rounding in `savedFilm`.
- `ReplayStore` keeps summaries and films in separate IndexedDB stores, so the list opens without loading any film. The summary holds the
  route and the closed streets too, because the course can change or be deleted.
- `Screening` plays a film. `Replay` films the tape first and plays it on the race's renderer. `Cinema` plays a saved film from the map
  and brings its own renderer and sound.
- Photo mode draws the paused moment from `FreeCamera`, which stays above ground, out of buildings and within 80 m of the car. Saved
  pictures carry the map credit.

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
