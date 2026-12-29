# Playing

How the game works, from picking a place to the finer points of drifting. To install it, see the [README](../README.md#quick-start).

- [Your first race](#your-first-race)
- [Play with other people](#play-with-other-people)
- [Areas and courses](#areas-and-courses)
- [Street Rush](#street-rush)
- [Demolition Derby](#demolition-derby)
- [The map](#the-map)
- [Controls](#controls)
- [Racing hard](#racing-hard)

## Your first race

Press **Start** on the title screen, or the Enter key. Then work through the three tabs.

1. **Find** a place and frame the area you want, up to 10 km (6.2 miles) across, or go back to an area you've used.
2. **Build**: pick a game and where it happens. For a race you set a start, checkpoints and a finish. You can make as many courses in an
   area as you like, and switch between them. The other games only need a start. Erase streets to close them.
3. **Race**: pick a car, players, rivals, traffic and the rest, then press **Race**.

There are four games. The sign at the top of **Build** says what each one is about, and the one in **Race** shows your best result.

- **Race:** your own course, against rivals and the clock.
- **Street Rush:** reach one corner after another before time runs out.
- **Demolition Derby:** ram as many cars as you can in 90 seconds.
- **Free drive:** no finish, clock or rivals. Drive around the area for as long as you like.

Your car, speed, traffic and time of day stay the same when you switch games or courses, and they're still there next time.

**Afternoon** is clear and sunny. At **Sunset** the shadows are long and the first lights come on. At **Night** the streets are
wet, and you race by street lamps, shop windows and your own headlights. The time of day only changes how things look. Cars
grip and drive the same.

To play with other people, press **Players** under **Race** and send them a link. See [Play with other people](#play-with-other-people).

There are three course types:

- **Point to point:** everyone follows the marked route.
- **Open route:** take any streets you like. Only the finish counts, plus any checkpoints you place. A sign points the way and
  shows how far is left, a beacon marks the next target, and rivals pick their own routes.
- **Circuit:** laps around a loop.

The little car on the map shows where you start and which way it faces. Click it, or press **Turn around**, to start the other way
along the street. In a marked race the route then leaves in that direction, even if it's longer.

The other three games have their own start and closed streets. They begin where your course does, until you pick another street in **Build**. Your
course stays as it was. With no start at all, a Demolition Derby and a Free drive begin on a main street near the middle.

Miss a checkpoint or leave the route and an orange arrow points the way back. Press R to jump back on course.

The street you're on is at the top of the screen. The streets you're about to cross have their names
hanging over them, with an arrow if you can only turn one way. The faster you go, the further ahead they show. The minimap has the same names.

There are three speeds, and rivals get the same one as you. In the Comet, **Street** tops out near 125 mph (205 km/h),
**Fast** near 185 mph (295 km/h) and **Extreme** near 250 mph (400 km/h). The faster ones also accelerate and brake harder,
but you still need long, straight streets to reach those numbers.

If an open route has checkpoints, you can turn them off under **Race** and only the finish counts. They stay on the course, so
you can turn them back on for another run.

A saved course keeps separate best times for the marked route, for open races and for open races with checkpoints off, and
separately for each traffic level and speed.

Your fastest run on a saved course is recorded. Race it again with the same rules, traffic and speed, and a see-through ghost of
that run drives with you. At every checkpoint, or every few blocks in an open race without them, you see how far ahead (green) or
behind (orange) you are. The best run is kept between visits, one for each combination of rules, traffic and speed. **Ghost** under
**Race** turns it on and off, and says which run you'd be chasing or that there's none yet. The pause menu has the same switch. A best
time from before there were ghosts has none, so your next finished run becomes the ghost until you beat it.

After the finish, **Watch replay** shows the whole race again, filmed like a TV broadcast: from the roadside, low behind or ahead
of the car, from a helicopter and from beside a wheel. The marks on its timeline are crashes (orange), jumps (blue) and drifts
(green). Click the timeline to go there.

**Save** keeps the replay. The film button at the top right of the map lists the ones you saved, with the result, the car and the date.
Click one to watch it, or rename or delete it with the **⋯** button. It stays watchable after you delete its course. Saved replays are
kept in this browser and take about half a megabyte a minute, or one and a half in heavy traffic. A free drive has no replay.

**Photo** pauses the replay and gives you a free camera. Move with W, A, S and D, go down and up with Q and E, drag to look around and
use the wheel to zoom. On a gamepad, use the sticks, the triggers and the shoulder buttons. **Save picture** puts it in your downloads.

The first visit to a place downloads its map, which takes from a few seconds to a couple of minutes depending on its size
and on how busy the public OpenStreetMap servers are. After that it loads from `.cache/`, and nothing is downloaded during a race.
Streets, buildings, hills and trees are all requested the moment you pick an area, and the city is built in the background while you lay
your course, so a race starts almost at once. The game's server keeps what it downloaded, so other players get it from your computer and
not from the internet.
Courses, best times and area names are saved in your browser.

## Play with other people

One computer runs the game, and everyone else joins from their browser with a link. They don't have to install anything. Up to six people
can drive together, in any of the four games:

- **Race:** everyone drives one of the cars that computer rivals would drive. Rivals fill the rest of the grid.
- **Street Rush:** everyone gets the same corners and their own clock. The most points win.
- **Demolition Derby:** one clock for everyone, and the most cars hit wins. Taking another person down counts as a car.
- **Free drive:** drive around together. People out of range sit at the edge of the minimap, so you can find each other.

1. Pick a game in **Build** and its settings in **Race**, press **Players** and then **Create a link**.
2. Send one of the links:
   - **Same network** is for people on your Wi-Fi or cable.
   - **Tailscale** is for people on your tailnet. It shows up when Tailscale is running.
   - **Your address** is made from what you type under **Another address**. The game remembers it.
3. They open the link, type a name, pick a car and press **I'm ready**.
4. Press **Race** or **Drive**. Whoever isn't ready, or joins later, can be in the next one. You see it when someone is waiting. A free drive has
   no end, so bring them in with **Start over** in the menu (Esc).

To let in someone outside your tailnet, run `tailscale funnel 5181` in a terminal and paste the address it prints under
**Another address**. It stays open until you press Ctrl+C there.

- Everyone shares the same streets and traffic, so you can draft, shove and take each other down. Names hang over other people's cars.
- The game doesn't stop for one person. The menu and the map open while it goes on, and there's no slow motion.
- When someone leaves a race, the autopilot drives their car to the finish. In the other games their car stops. When the host ends the game,
  it ends for everyone.
- Best times, high scores, ghosts and replays are only for playing on your own.

Other computers can only reach the game while you're inviting. The link lets people join and load the area you're racing in, and nothing else.
It stops working when you press **Stop inviting** or close the game, and the next one is different. The first time, macOS may ask
whether to allow incoming connections. While you're inviting, `bun run play` waits with starting a new version.

## Areas and courses

An area is a square on the map. **Find** lists the ones you've used. Click one to go back to it, with its latest course. It's named after the place
you searched for or the part of town it's in, and you can rename it with the **⋯** button.

**Courses** in **Build** opens the list of courses in that area. Pick one to use it, or rename and delete them with the **⋯** button. **New course** starts another one.
A course is saved whenever you go from **Build** to **Race**, and again when you press **Race**. Until then it's marked **Not saved**
and stays in the list while you work on another, but closing or reloading the page drops it. Changes to a course you just made update
it. Once it has a best time, or if you picked it from the list, a changed route is saved as a course of its own.

The game you picked, your car and the settings are kept too, and so are the start and closed streets of the other three games.

Free drive used to be a course type. The ones you saved are still in the list and work as before.

If you move the square by less than a tenth of its size, the game takes you back to the area you already have there. Move it further or
change its size to get a new one.

## Street Rush

A race against the clock that needs no course. Pick **Street Rush** in **Build**.

- You get a real corner to reach, such as Hyde St and Lombard St. Its two streets are on yellow signs at the top of the screen,
  and they turn yellow over the road and on the minimap too. Take any streets you like.
- Drive through the corner from any side, at any speed. You get more time, points, and the next corner.
- The next corner is nearly always somewhere ahead of you, so you can keep your speed.
- Corners get farther apart and the time gets tighter. The run ends when the clock hits zero.
- Cross a corner flat out for 2 extra seconds and 200 points. Near misses and drifts multiply the points for the next corner, up to
  three times. A wreck loses the multiplier.
- Style chains count too. Each one you bank adds its points to your score, so corners keep you alive and stunts win the record.

**New corners** starts over somewhere else, and **Same corners again** lets you beat the run you just had. To choose where you
start, put down a start marker in **Build**. Closed streets stay closed, and there are no rivals. Each area keeps a best score for every speed and traffic level.

## Demolition Derby

Ram as many cars as you can in 90 seconds. Pick **Demolition Derby** in **Build**. It needs no course either.

- Every new car you hit counts once and fills a quarter of your boost meter. Hitting the same car again doesn't count.
- Pile-ups count for you as well: when a car you hit is thrown into another, or a driver runs into a wreck of yours, that car is one
  more. So are the cars it takes with it.
- Parked cars don't count, but a car in traffic counts when you knock a parked one into it.
- Hits build a style chain like drifts and near misses do. In a derby, a wreck banks the chain instead of losing it.
- Heavy traffic means more to hit. If you had traffic off, the derby uses heavy.
- Each area keeps the most cars you've hit for every speed and traffic level. You can watch the replay afterwards.

## The map

Lost? Press Tab, or up on the D-pad, to stop and look at a map of the whole area. It opens around your car, with north at the top, and
shows your rivals, the start, the finish and the checkpoints you still have to pass. The same button takes you back to driving. **Map** in
the pause menu opens it too.

- **Marked courses:** the yellow line is the route. If you've left it, white dashes show the way by road to the next checkpoint.
- **Open routes and Street Rush:** the yellow line is the best way by road from where you are to the next checkpoint, corner or finish, and
  the distance is at the top. In Street Rush you only see the corner you're after.
- **Free drive:** click a street to set a destination. The way there also shows on the minimap, and changes when you go another way.

The best way keeps to open streets, prefers main streets, and avoids turning around and going the wrong way. Where a detour would be long,
it can still lead you the wrong way down a one-way street.

## Controls

| | Keyboard | Gamepad |
|---|---|---|
| Steer | Left and right arrows, or A and D | Left stick |
| Gas and brake | Up and down arrows, or W and S | RT and LT |
| E-brake (drift) | Space | A or RB |
| Boost | Shift | X or B |
| Horn, or siren on and off in the police car | H | LB or left stick press |
| Camera | C | Y |
| Look around the car | Q and E | Right stick |
| Look behind | B | Right stick back, or press it |
| Back to the course, or the nearest street in a free drive | R | Back |
| Map | Tab | D-pad up |
| Pause | Esc or P | Start |
| Sound off and on | M | |

On the map:

| | Keyboard and mouse | Gamepad |
|---|---|---|
| Move | Drag, arrows, or W, A, S and D | Left stick |
| Zoom | Wheel, pinch, or + and − | RT and LT |
| Back to your car | C | Y |
| Set a destination in a free drive | Click a street | A, for the street in the middle |
| Clear the destination | Backspace or Delete | X |
| Close | Tab, Esc or P | B, D-pad up or Start |

In a replay:

| | Keyboard | Gamepad |
|---|---|---|
| Pause or play | Space or P | A or Start |
| Back or ahead 10 seconds | Left and right arrows | LB and RB |
| Slower or faster | Down and up arrows | LT and RT |
| Next camera | C | Y |
| Photo | F | X |
| Save the replay | Enter | Back |
| Leave | Esc | B |

Let go of the steering and the car straightens out along the street. Steer and it does what you tell it. It only lines up with
the street, so it keeps its place on the road, and it leaves you alone while you turn a corner, drift or drive off the road.

Car parks and driveways drive like the street. Grass, dirt and footpaths slow you down and have less grip.

To drift, turn in and pull the e-brake above about 15 mph (25 km/h). A tap loosens the tail and a hold swings it out. Then let go
of the e-brake and slide for as long as you like: stay on the gas and keep steering. Steer in further to tighten the slide, ease off to widen
it, and swing the wheel hard to the other side to take the same drift the other way. Without gas it slows down and fades. To
drive straight again, centre the wheel for a moment or steer gently the other way.

Drifts, near misses, jumps, takedowns and chains fill the boost meter. A drift pays in full for its first 6 seconds and only a little after
that, so circling on the spot doesn't beat driving.

Clean driving fills it too, so long straights pay off as well as corners. The meter rises on its own while you drive fast, and quicker the
longer you go without touching a wall or a car. After ten clean seconds it says **Clean run** and fills at full rate until your next bump.
Every checkpoint, and every corner in Street Rush, adds a little more.

Leave a marked course or miss a checkpoint, and the meter drains as fast as your clean driving was filling it, until you're back on course or
have passed the checkpoint. It says **Losing boost** while it does. In an open race any way is fine, so it only drains for a few seconds when
you reach a checkpoint before its turn. Drifts score points but add no boost until it's over. Jumps, near misses and chains still do.

Cars fly when they crest a hill faster than the road falls away, so jumps come from steep blocks that level out or drop, not
from bumps. You can steer in the air, and the longer you fly, the more boost you land with.

Hit a wall hard and fairly head-on, or land on a building, and the car is wrecked. It comes back on the course a moment later,
starting from a stop. Scrapes and glancing hits only cost speed. Rivals follow the same rules.

Wrecked cars come apart: wheels, doors, hoods and bumpers fly off, and the car is whole again when it's back on the course.
Traffic you hit loses parts too, and stays where it ends up, damage and all, for the rest of the game. When it blocks a lane,
the cars behind it back up, and the queue is longer the longer you were gone. Where there's room, drivers change lanes or squeeze past.
One who can't stop in time makes the pile-up bigger. Racers leave no wreck behind.

Hitting traffic doesn't wreck you. You plough through and lose some speed, while the other car is thrown and can take more
traffic with it. **Hit a car** in **Race** has three choices:

- **Bounce** knocks you back. It's the usual one.
- **Drive on** costs no speed at all.
- **Damage** knocks you back, and every hit adds to the damage bar above your speed. The faster the hit, the more it does. Trees
  and posts do a little, and so do walls if they can wreck you. Your windows crack, parts come off and the engine starts to smoke. When
  the bar is full, or after one really hard hit, the car rolls over and breaks down, and you're back on the course in a repaired car.
  Putting yourself back on the course doesn't repair it. Rivals don't take damage.

Rivals can always shove you or take you down.

**Hit a wall**, just below it, decides whether a hard hit wrecks your car or you bounce off. Both hold for every game until you change
them, and in a game with others the host's choice counts for everyone.

A few cars are parked along side streets and on driveways, and some more in car parks. They're in the same places every time, in light and
heavy traffic alike. With traffic set to **None** there aren't any. Hit one hard and
it flies off like any other car, and its spot stays empty for the rest of the game. Nudge one and it stays put and stops you.

The steering gets sharper as you go faster. Sound, steering sensitivity and miles or kilometers are in the pause menu, and behind the
button with the sliders at the top right of the map.

### Horns and the police car

Pick a horn under the cars: press **Car** in the Race step. The classic and musical horns make about half the drivers near you move over, and some
honk back. The train horn reaches further, and some drivers panic: they swerve, brake hard or bolt, and often hit each other.

**Patrol** is a police car. Its siren is on from the start, and nearly everyone ahead clears a way for you: they pull to both sides
of the lanes in front of you, and cross traffic waits at the corner. Each driver picks a side once and stays there, so you can weave without them cutting back
in front of you. Press the horn button to switch the siren off and on. When it comes back on, they pick again.

## Racing hard

### Takedowns

Boost into a rival, from behind or from the side, and it rolls over like the street cars do. That's a takedown, worth half a boost meter.
Time slows down for about two seconds while the camera swings around to watch, and it's looking at the road again before you're back
at full speed. A light touch does nothing, and a car that's just back on the course can't be taken down for two seconds.

Without boost you need a wall. Swerve into a rival next to one: a solid hit throws it sideways and leaves it without grip for a
moment, and while it slides, a wall, a parked car or a car in traffic wrecks it.

Rivals can take you down the same way. Most of them drive clean, but Dot and Big Lou lean on you when you're beside them. They honk
first, their name shows on the side they're coming from, and then they boost into you if they have enough boost left. Only one does it
at a time, and they leave you alone when you're slow or just back on the course. You can't wreck in the second and a half after a
takedown of your own. **Hit a wall** has no effect on takedowns, in either direction.

### Slipstream

Stay close behind another car at speed and you're pulled along, with a higher top speed. When the readout says **Pull out!**,
swerve out beside it for a slingshot. Rivals can do this too, at half the strength.

### Style chain

Drifts, near misses, jumps, slingshots and takedowns within 4 seconds of each other form a chain. Each one raises the
multiplier, and the readout beside your car shows what the chain is worth and how long is left. It pays score and some boost when
it runs out, or when you finish. A wreck loses it. The results show your takedowns, best chain and style score.
