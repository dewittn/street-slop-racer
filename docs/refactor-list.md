# Refactor list

Code that deserves a refactor, noticed while working on something else. Nothing here is broken.

## This round

Written down on 2026-12-24 after reading all of `src/render`, most valuable first. The list is frozen: anything found later goes under "Later".
An item is **open**, **done** with its commit, or ~~struck out~~ with the reason.

| # | Files | Problem | What gets easier | State |
|---|---|---|---|---|
| 1 | `world/surface/surface-material.ts`, `world/surface/leaf-material.ts`, `world/water-mesh.ts`, `lights/city-lights.ts`, `race/cars/car-material.ts`, `race/stage/sun-shadow.ts` | They change Three.js's shader text with `replace`, which does nothing when the text isn't found. Only `sun-shadow.ts` throws an error. Five files also have their own helper for writing a number into a shader. | An update of Three.js can't silently drop rain, lamps or leaf light: one shared helper names the text that's missing. | done, `a37ea36` |
| 2 | 21 files that set `renderOrder`, among them `depth-twin.ts`, `world/terrain-mesh.ts`, `world/street-maker.ts`, `world/props-maker.ts`, `race/cars/*`, `race/course/*`, `race/effects/*` | What is drawn before what is one decision, but it's spread over 21 files as bare numbers. | One file lists the whole order by name. Something new gets its place without a search for all the other numbers. | done, `74c09ea` |
| 3 | `race/race-renderer.ts` | The parts of a race are listed three times: added to the scene, hidden from reflections, and thrown away at the end. The ghost and the name tags get extra lines each time. | A new part is added in one place. Forgetting one of the lists no longer leaks memory or puts the part in every reflection. | done, `9de910a` |
| 4 | `race/picture/occlusion.ts`, `race/picture/wet-streets.ts` | Both work out `lens`, `range` and `texel` from the camera with the same lines, and `wet-streets.ts` imports `VIEW_POSITION` from `occlusion.ts`, though it has nothing to do with contact shade. | One module holds the shader text for finding positions from depth together with its uniforms. A change to one can't miss the other. | done, `bc580bf` |
| 5 | `race/car-shape/surfaces.ts`, `race/cars/car-lights.ts`, `race/cars/car-shaders.ts`, `race/cars/damage-shaders.ts` | The numbers for a car's surface patterns (lamp, plate, glass and so on) are written down in all four, as bare numbers in the shaders. | A new pattern gets its number in one place, and the shaders say `GLASS` instead of `5.0`. | done, `bb137b9` |
| 6 | `race/cars/car-batch.ts`, `race/cars/beam-pools.ts`, `race/cars/contact-shadows.ts`, `race/cars/car-lights.ts`, `race/effects/boost-flames.ts`, `race/cars/upload.ts` | Five classes fill a batch of copies every frame, each with its own lines for the same buffers, count, upload and disposal. They already differ: only one checks for a full batch, and one uploads its whole buffers. | One class knows how a batch works. Each of the five only says what a copy looks like. | done, `4126fcc` |
| 7 | `race/cars/car-fleet.ts` | It decides how much detail each car gets, but also works out where the shadow under a car lies, on its wheels, its side or its roof. | The shadow's shape sits with the shadows and can be tested without a fleet. The fleet gets shorter. | done, `f8e5aaf` |
| 8 | `race/cars/car-rig.ts`, `race/cars/car-damage.ts`, `race/cars/car-fleet.ts`, `race/cars/ghost-car.ts` | Which wheel number is front, rear, left or right is worked out in three places, and the number of wheels in three. The same empty `CarSample` is written out twice. | The numbering has one home, so a wheel can't be torn off on one side and vanish on the other. | done, `e4a64a1` |
| 9 | `race/cars/plate-glyphs.ts`, `race/course/sign-textures.ts`, `race/course/sign-plate.ts`, `race/course/street-signs.ts`, `race/cars/name-tags.ts`, `world/closures.ts`, `world/boundary.ts` | Each makes its own canvas, and they fail differently: plates stay blank without a word, a sign font that doesn't load is swallowed, others throw or report. Name tags import their canvas from the course's signs. | One helper makes the canvas or says what's wrong, and signs and name tags both use it. | done, `9d6cf2a` |
| 10 | `race/picture/picture.ts`, `race/picture/occlusion.ts`, `race/picture/wet-streets.ts`, `race/stage/sky.ts`, `race/cars/car-shaders.ts` | The same noise formula is written out four times, and the car shaders import `SOUND_COLOR` from the fullscreen passes. | The formula gets a name and one place to change, in a file of shader functions that belongs to no part in particular. | done, `73cee86` |
| 11 | `race/cars`, `race/effects`, `race/course`, `race/stage` | Many meshes have no `name`. | City meshes have one. With names, a list of what's drawn tells up to 64 shadow draws per frame apart instead of calling them all `BufferGeometry`. | done, `ff49e43` |
| 12 | `world/bush-maker.ts`, `world/plants-maker.ts`, `race/cars/car-lights.ts` | Two set `userData.isCutout`, which nothing reads. `car-lights.ts` calls `setGlow` with the values the material was just made with. | Nobody has to find out whether they matter. | done, `7137cec` |

All paths start at `src/render/`.

## Later

Not built in this round.

| Files | Problem | Why it's worth it |
|---|---|---|
| `src/render/world/surface/window-lights.ts` | It writes the name `shop-${i}` itself, though `shopDesign` in `ground-floor-tiles.ts` makes that name. | Renaming the designs would only fail when the city loads. |
| `src/render/world/plants-maker.ts`, `src/render/world/props-maker.ts` | Both plant a prop that isn't there so that its shaders are ready in time, with nearly the same lines. | The next maker with instanced props would copy them a third time. |
| `src/render/race/cars/contact-shadows.ts`, `src/render/race/effects/skid-marks.ts`, `src/render/race/course/gate-arches.ts` | They fade with distance by Three.js's plain fog formula, while everything else uses `hazeAmount()` from `stage/haze.ts`. | In thick haze they can fade differently from the street under them. Changing it changes the picture, so it needs the owner's eyes. |
| `src/render/race/cars/name-tags.ts` | Name tags have no place in `src/render/draw-order.ts`, so they're drawn before all other see-through things. | Glows, smoke and flames behind a tag are drawn over its lettering. Giving tags a place changes the picture, so it needs the owner's eyes. |
| `src/bench/main.ts`, `src/render/race/stage/sky-photo.ts` | The benchmark's first scene starts before the sky photo has loaded, so `heavy-traffic` is drawn with a plain gray sky, in the baseline too. In about 1 of 20 runs the photo is there in time, and then nearly 90% of the picture counts as changed. | Waiting for the photo would make the picture check reliable, but it needs a new baseline. |
