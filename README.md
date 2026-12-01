# mazes

Square mazes, generated from a short seed. Plain HTML + CSS + JS with no build
step. Solo play works on any static server; two-player races use a small Node
HTTP/WebSocket server.

## Run it

For solo play and racing (Node 20+):

```sh
npm install
npm start
# http://localhost:8931
```

Set `PORT` and/or `HOST` to change the listener (defaults: `8931`, `0.0.0.0`).
Both players open the same server address. On a LAN, your friend uses your
computer's LAN IP; over the internet, deploy the server at a reachable address.
A reverse proxy must forward WebSocket upgrades for `/race` and preserve the Host
header; use HTTPS/WSS for public deployments. No accounts or server-side storage.
Rooms expire after two hours and disappear on server restart.

Solo-only alternative: `python3 -m http.server 8931`. ES modules need `http(s)`,
so serve the folder rather than opening the file directly.

## Docker deployment

```sh
docker build -t mazes:local .
docker run --rm -p 8931:8931 mazes:local
# http://localhost:8931
```

In CI, run `npm ci && npm test` before building. Tag the image with the commit
SHA, push it to your registry, and deploy that tag. The image runs as a non-root
user and checks HTTP readiness on `PORT` (default `8931`). On Cloud Run, the
server uses the `PORT` value supplied by the platform.

Run one replica: race rooms live in that process and are lost on container
replacement. If deploying behind an HTTPS reverse proxy, preserve the original
Host header and forward WebSocket upgrades on `/race`.

## Using it

The maze takes up the main playing area. Controls sit to its left on desktop
and below it on phones. Race setup and History open from the top bar.

- **mode** — `square`, or `faultless` (no wall hits, no backtracking: one slip
  sends you back to the start)
- **size** — `tiny` 6, `mini` 10, `small` 14, `medium` 20, `large` 28, `huge` 40,
  `giant` 56, `mega` 80
- **run** — arrow keys or WASD to move, plus on-screen arrows

URLs are `#/<mode>/<size>/<seed>`. Add `/daily` as the seed to seed from today's
date. Drag to pan, scroll to zoom, `fit` to re-centre.

## Racing

1. Host chooses rules under **Race a friend**, then clicks **Create room**.
2. Share the six-character **join code**, not a game link. Your friend opens the
   same site, enters the code, and clicks **join**.
3. The host can change settings using **Race rules** in the lobby. Once both players have joined, the
   host clicks **Start race** or presses **Space**. Rules are locked for the race.
4. Both get a three-second hidden-maze countdown, then an optional preview with
   its own countdown. Movement unlocks when racing starts on the same maze.
   Orange is you; blue is your friend.
   First to the green exit wins.
5. After the race, both players click **Ready for rematch** or press **Space**. The next countdown
   starts automatically with a fresh maze and the same rules, in the same room.
   You can cancel while waiting for your friend. Click **Leave room** to return to solo.

Host rules: maze size, square/faultless mode, **preview seconds** (0 disables it,
maximum 60), and **time limit seconds** (0 means unlimited, maximum 3600).
Faultless resets your position on wall hits or backtracking, but never resets the
shared race clock. A time-limit expiry ends the race without a winner.

The server generates the maze, validates movement, locks movement during preview,
and decides the result; it does not trust client-reported positions or finishes.
Leaving/disconnecting cancels an active race. If the guest leaves, the host can
invite someone with the same code; if the host leaves, the room closes.
There is no reconnect/resume or matchmaking. Solo restart/new shortcuts are disabled
inside a room. This is a minimal in-memory server, not a production anti-cheat or
large-scale matchmaking service.

## History and personal bests

Open **History** in the top bar to chart effective moves per second, solve time,
moves, or route efficiency. The default chart is **effective moves per second**:
moves per second × route efficiency (as a fraction from 0 to 1). This equals
shortest-route moves per second, so extra steps never increase the score.
Existing timed solves are included. History opens to your current size and mode, and includes
all seeds in that category. Use the filters to see other categories or an overall
view. The chart shows the latest 100 matching solves, and older runs remain in the
list. Each solve also
records wall hits and faultless resets. Route efficiency is shortest-route moves
divided by actual moves. For solo solves, time starts with the first movement
input and both time and moves keep accumulating through faultless resets.

Personal bests compare completed solo solves of the same size and mode, across all
seeds. The first solve in each category sets a baseline. Higher effective moves
per second, lower solve time, and fewer moves are separate personal bests.
Existing runs count toward these
records automatically. Race wins, losses, and timeouts appear separately; canceled
races and unfinished solo runs aren't recorded.

History is saved locally in the current browser for this site address. It doesn't
sync across devices or accounts, and clearing site data removes it.

## Generation

`js/maze.js` runs an iterative randomized depth-first search: start from a random
cell, walk to a random unvisited neighbour, knock down the wall, backtrack when
stuck. That gives a perfect maze — every cell reachable, exactly one path between
any two, no loops.

The start cell is random (only the tree root — you still enter at the top-left), which
matters more than it sounds: rooting at the corner makes the corner region look
systematically simpler.

`js/rng.js` turns the seed string into a number (FNV-1a) and feeds it to a mulberry32
PRNG, so the same seed always builds the same maze.

## Rendering

`js/render.js` draws the walls once into an offscreen layer sized to the maze, then
blits that layer under the pan/zoom transform, then draws the trail and player on
top. Everything drawn for the maze lives inside its own box, so nothing can spill
onto the canvas edge, and dense mazes stay cheap to redraw.

## Layout

```text
index.html        shell: sidebar + canvas
css/style.css     plain styling, full-height grid
js/rng.js         seeded PRNG
js/maze.js        maze generator
js/render.js      canvas renderer
js/game.js        solo router, game loop, sidebar, input
js/race-client.js race lobby, connection, countdown, live state
js/race-rules.js  shared rule validation + authoritative race logic
js/history.js     local run storage, metrics, and personal bests
js/history-view.js history filters, chart, and results list
server.mjs        static HTTP + WebSocket rooms (two players)
tests/*.test.mjs  maze, race rules, and real-socket integration checks
```

## Tests

```sh
npm test
```
