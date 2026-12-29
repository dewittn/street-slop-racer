# Data and privacy

Where the world comes from, what leaves your computer, and the licenses that apply.

## Sources

The world comes from open data, and none of it needs an account or a key:

- **Streets, buildings and place search:** [OpenStreetMap](https://www.openstreetmap.org/copyright) (© OpenStreetMap contributors, ODbL). The map picture and the zones come from [OpenFreeMap](https://openfreemap.org).
- **Building heights and kinds:** [Overture Maps](https://docs.overturemaps.org/attribution/) (© OpenStreetMap contributors, Overture Maps Foundation, ODbL), with heights measured by USGS among others. Its places, partly from Foursquare, Meta and Microsoft, say where shops, offices, churches and schools are.
- **What buildings in the US are used for:** [USA Structures](https://gis-fema.hub.arcgis.com/pages/usa-structures) by FEMA and Oak Ridge National Laboratory.
- **Trees:** the [canopy height map](https://registry.opendata.aws/dataforgood-fb-forests/) by Meta and the World Resources Institute (CC BY 4.0).
- **What is green:** aerial photos by the [USGS](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer) in the US, and contains modified [Copernicus Sentinel data](https://registry.opendata.aws/sentinel-2-l2a-cogs/) elsewhere.
- **Elevation:** [Mapterhorn](https://mapterhorn.com), which joins the [open height surveys of many countries](https://mapterhorn.com/attribution), and Mapzen terrain tiles on AWS where it knows nothing finer.

The photos of walls, streets, leaves and sky are CC0 and listed in [assets/README.md](../assets/README.md).

The saved copy of Russian Hill in `fixtures/` is an extract of this data, used by the tests. It keeps the licenses of its sources, not
the MIT license of the code.

## What leaves your computer

- The places you search for and the squares you choose are sent to the services above.
- Courses, best times, ghosts and replays stay in your browser.
- Downloaded map data stays in `.cache/` on the computer that runs the game.
- While you invite players, people with the link can load the area you're racing in. See
  [Play with other people](playing.md#play-with-other-people).

## Fair use of public servers

The public map servers are meant for light, personal use. That suits a game on your own computer. A hosted version would need its own
copy of the data.
