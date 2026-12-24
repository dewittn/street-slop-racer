# Refactor list

Code that deserves a refactor, noticed while working on something else. Nothing here is broken. Take an item out when it's done.

| File | Problem | Why it's worth it |
|---|---|---|
| `src/render/world/surface/surface-material.ts`, `src/render/world/surface/leaf-material.ts`, `src/render/lights/city-lights.ts`, `src/render/world/water-mesh.ts`, `src/render/race/cars/car-material.ts` | They change Three.js's shader text with `replace`, which does nothing when the text isn't found. | An update of Three.js can silently drop rain, lamps or leaf light. `src/render/race/stage/sun-shadow.ts` throws an error instead. One shared helper could do that everywhere. |
| `src/render/race/picture/occlusion.ts`, `src/render/race/picture/wet-streets.ts` | Both work out `lens` and `range` from the camera with the same lines, and `wet-streets.ts` imports `VIEW_POSITION` from `occlusion.ts`, though it has nothing to do with contact shade. | A module of its own for finding positions from depth would hold the shader text and its uniforms together. A change to one can't miss the other. |
| `src/render/race/picture/picture.ts`, `src/render/race/picture/occlusion.ts`, `src/render/race/picture/wet-streets.ts`, `src/render/race/stage/sky.ts` | The same noise formula is written out four times. | One shader function, for example next to `SOUND_COLOR` in `fullscreen.ts`, gives it a name and one place to change. |
| `src/render/world/bush-maker.ts`, `src/render/world/plants-maker.ts` | They set `userData.isCutout`, which nothing reads. | It looks as if it matters. Remove it, or it will mislead whoever adds the next kind of plant. |
| `src/render/race/cars`, `src/render/race/effects`, `src/render/race/course` | Many meshes have no `name`. | City meshes have one. Without names, a list of what's drawn only says `BufferGeometry`, and up to 64 shadow draws per frame can't be told apart. |
