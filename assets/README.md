# Assets

Every photo here is CC0 1.0 (public domain). The files were downloaded once, changed as described below and stored here. The game never fetches anything from the source sites.

- Poly Haven: https://polyhaven.com/license
- ambientCG: https://docs.ambientcg.com/license/

## surfaces/

Each file is 512 x 2560 pixels: five square planes stacked from top to bottom. They hold colour, normal x, normal y, roughness and ambient occlusion. Colours are balanced so that every photo has the same average (`photoMean` in `config/world-look.json`), so the tints in the config decide how a surface looks.

| File | Source | Licence |
|---|---|---|
| `asphalt.webp` | https://polyhaven.com/a/asphalt_04 | CC0 |
| `asphalt-cracked.webp` | https://polyhaven.com/a/asphalt_02 | CC0 |
| `bark.webp` | https://ambientcg.com/a/Bark014 | CC0 |
| `bark-smooth.webp` | https://polyhaven.com/a/bark_platanus | CC0 |
| `brick-dark.webp` | https://polyhaven.com/a/brick_wall_001 | CC0 |
| `brick-old.webp` | https://polyhaven.com/a/red_bricks_04 | CC0 |
| `brick-pale.webp` | https://polyhaven.com/a/whitewashed_brick | CC0 |
| `brick-red.webp` | https://polyhaven.com/a/red_brick | CC0 |
| `clay-tile.webp` | https://polyhaven.com/a/roof_09 | CC0 |
| `concrete.webp` | https://polyhaven.com/a/concrete_wall_008 | CC0 |
| `grass.webp` | https://ambientcg.com/a/Grass004 | CC0 |
| `gravel-roof.webp` | https://polyhaven.com/a/tarred_gravel | CC0 |
| `pavement.webp` | https://polyhaven.com/a/white_plaster_02 | CC0 |
| `paving-brick.webp` | https://polyhaven.com/a/pavement_03 | CC0 |
| `shingle.webp` | https://ambientcg.com/a/RoofingTiles003 | CC0 |
| `siding.webp` | https://ambientcg.com/a/WoodSiding009 | CC0 |
| `soil.webp` | https://polyhaven.com/a/grass_path_2 | CC0 |
| `stone.webp` | https://polyhaven.com/a/white_sandstone_blocks_02 | CC0 |
| `stucco.webp` | https://polyhaven.com/a/plastered_wall | CC0 |

## foliage/

`leaves.webp` holds colour and transparency, `leaves-relief.webp` holds the normals. Both are grids of four by two twigs, numbered from the top left. The twigs were rendered from the leaf photos below.

| Twigs | Source | Licence |
|---|---|---|
| 0, 1 | https://ambientcg.com/a/LeafSet024 | CC0 |
| 2, 3 | https://ambientcg.com/a/LeafSet014 | CC0 |
| 4, 5 | https://ambientcg.com/a/LeafSet019 | CC0 |
| 6, 7 | https://ambientcg.com/a/LeafSet003 | CC0 |

## sky/

`kloofendal-48d-partly-cloudy.webp` is 6144 x 1536 pixels: the upper half of a panorama, from the horizon up to straight overhead. It draws the sky and, baked down, lights the whole scene. Brightness is stored on a log2 scale, so that 0 to 255 means 0.05 to 6 in linear light (`sky.photo` in `config/race-look.json`). The sun itself is brighter than that and is added in the shader. If you replace the photo, update `sunAt` and the sun's elevation and colour in the same config.

| File | Source | Licence |
|---|---|---|
| `kloofendal-48d-partly-cloudy.webp` | https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky (8K HDR, by Greg Zaal and Jarod Guest) | CC0 |
