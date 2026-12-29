# Street Slop Racer

Pick a real place. Lay a course. Race it.

![Title screen: an orange coupe on a city street at sunset, under a green road sign with the name of the game](docs/images/splash.png)

## Overview

Street Slop Racer turns a square of the real world into an arcade race track that runs in your browser. You frame an area on the map, lay a course on its streets, pick a car, and race. The landscape is the track: the streets, hills, bridges and buildings come from map and survey data. Where the data runs out, such as the height of some buildings, the game makes a guess from what stands nearby.

It is a casual arcade racer, not a driving simulator. There is drifting, boost, traffic to shove through, and hills that throw you into the air. Four games share the same streets: Race against rivals and the clock, Street Rush from one corner to the next before time runs out, Demolition Derby, and Free drive with no finish at all.

![Racing through heavy traffic on Russian Hill in San Francisco](docs/images/heavy-traffic.png)

Up to six people can drive together over a link, with one of them hosting. The whole thing runs on your own computer, in the browser, and the people who join have nothing to install.

![The same Russian Hill streets at night, the road wet with rain and lit by street lamps](docs/images/wet-night.png)

## Why I Built This

I had the idea for this game while driving home from work one day. I was passing through a large intersection and imagined racing through it like I used to do with the arcade-style racing games that I grew up with like Need for Speed and Burnout. Then I started thinking about all the map data that existed and began to wonder if you could use that data to build the 3D world for racing.

I honestly never thought anyone would build this game, but as AI models got better, the idea came back to me, and I thought I would give it a try. My first idea was to use a commercial map API. Since its terms don't allow extracting roads or collision shapes, the world is built from open data instead: OpenStreetMap for the streets, and several public surveys for buildings, trees and hills.

## Quick Start

**Prerequisites**

- [Bun](https://bun.sh) 1.5 or later
- A desktop browser

**Installation**

```bash
git clone https://github.com/dewittn/street-slop-racer.git
cd street-slop-racer
bun install
bun run dev
```

Open <http://127.0.0.1:5180> and press **Start**. The first visit to a place downloads its map, which can take a couple of minutes.

## Documentation

- [Documentation index](docs/README.md): where everything is
- [Playing](docs/playing.md): the four games, the controls, and driving with other people
- [Configuration](docs/configuration.md): the settings you can change
- [Development](docs/development.md): setup, tests, and the workflow
- [Architecture](docs/architecture.md): how the pieces fit together
- [Performance](docs/performance.md): how the game keeps its frame rate
- [Data sources](docs/data-sources.md): where the map of the world comes from

## AI Usage

This is a vibe coded game, which is where the "Slop" in the name comes from. Claude Code wrote all of the code, the tests and the documentation, including most of this README. I came up with the idea, played the builds, and reported what felt wrong.

Even though I didn't write the code, a lot of the game came out of those test drives. The steering wasn't sensitive enough, and then it wasn't sensitive enough at 250 mph. Hitting a car felt like hitting a solid object, so crashes were reworked. The car held whatever angle the stick last pointed, so it now straightens itself along the street. The boost bar only rewarded drifting, so clean driving fills it now too. The first pass parked far too many cars, so that was cut to a few. The bridges were too low, then too narrow with sharp entrances, so they were widened and their entrances rounded. At very high speed the bridges still throw you into the air, which is kind of fun, so I left it in.

The first commit was on December 22, 2026. By December 25 there were 189 commits, about 43,000 lines of TypeScript outside the tests, and over 1,300 automated tests.

## Data

None of the data needs an account or a key. Since the public map servers are meant for light, personal use, the game runs on your own computer and there is no hosted version. The places you search for are sent to those servers. Your courses and best times stay in your browser.

## License

Street Slop Racer is released under the MIT License. The map data it draws on keeps its own licenses, which are listed in [docs/data-sources.md](docs/data-sources.md).
