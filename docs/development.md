# Development

## Set up

You need [Bun](https://bun.sh) 1.5 or later.

```bash
bun install
bun run dev
```

Open <http://127.0.0.1:5180>. The page reloads when you save a file.

## Commands

| Command | What it does |
|---|---|
| `bun run dev` | Runs the game and reloads it as you edit |
| `bun run play` | Runs the last commit, for playing while the code is being changed |
| `bun run start` | Runs the working copy without development tools |
| `bun run check` | Type checker, ESLint and all tests |
| `bun run bench` | Measures how fast the game draws. See [performance.md](performance.md) |
| `bun run views` | Photographs real places from fixed spots, to compare how they look before and after a change |

### Playing while the code changes

`bun run play` never reloads the page by itself. It tells you in the terminal when there's a new commit, and you get it when you refresh.
To try another branch, stop it with Ctrl+C and name the branch, for example `bun run play time-of-day`. Your saved courses and best times
are there too.

## Tests

The tests race whole courses through a saved copy of Russian Hill in San Francisco, so they need no network. Race code runs without a
screen, which is why most of the game can be tested this way.

Open <http://127.0.0.1:5180/?demo> and start a race to let the autopilot drive your car. It's handy for checking graphics and courses.

## House rules

- No comments. ESLint enforces this. Name things so they aren't needed, and put quirks in `docs/`.
- Files stay under 600 lines and functions under 50.
- Values you can tune live in `config/*.json`, and wording lives in `config/text/*.json`.

See [architecture.md](architecture.md) before a larger change.

## Troubleshooting

| Problem | What to do |
|---|---|
| The first visit to a place is slow | The public OpenStreetMap servers are busy. It can take a couple of minutes, and after that the area loads from `.cache/` |
| Port 5180 is taken | Set another one: `PORT=5190 bun run dev` |
| Friends can't open the link | Allow incoming connections when macOS asks, and try another browser |

## Names in storage

The game was called Street View Racer until December 2026. Its keys in the browser's storage still start with `streetview-racer.`, because
renaming them would lose everyone's saved courses and best times.
