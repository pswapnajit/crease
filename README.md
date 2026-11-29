# Crease

**A daily paper-folding puzzle for Reddit.** Every day a new sheet appears. Fold it to match the shape on the card in as few folds as you can.

- **Play:** [r/creasedaily_dev2](https://www.reddit.com/r/creasedaily_dev2/) (playtest subreddit)
- **App:** [developers.reddit.com/apps/creasedaily](https://developers.reddit.com/apps/creasedaily)

![Folding the daily sheet](media/thumb-fold.png)

![Results: stars, streak, histogram and leaderboard](media/thumb-results.png)

Demo video (39 s): [media/crease-demo.mp4](media/crease-demo.mp4)

## How to play

1. **Drag** any part of the paper. It folds along the nearest crease and flips over, so you see its cream back.
2. **Match** the shape on the card, colours included. A dashed outline on the board shows where it goes.
3. **Fewer folds, more stars.** Par is the fewest folds that can possibly make the shape. Hit par for ★★★.

It takes about a minute. Undo and Restart are free. A hint shows the next fold of a par solution: the flap lifts gently along a gold crease. Using a hint caps your result at one star.

## Why it's Reddit-y

- **One shared sheet a day.** Everyone in the subreddit folds the same puzzle. A scheduled job posts `Crease #N · Name` at 00:01 UTC every day, so the community gets a fresh thread each morning.
- **Results belong in the comments.** "Comment my result" posts a spoiler-free line as you, like `Crease #12 Wren ★★★ 4 folds (par 4) · 0:48 · clean sheet`, once per user per puzzle.
- **Streaks and leaderboards.** Each post shows a histogram of fold counts and the top folders with their snoovatars. Solving today's daily extends your streak.
- **Community puzzles.** The Studio lets anyone fold a blank sheet into any shape, name it, and post it to the subreddit as a playable puzzle. Par is either the creator's fold count or a shorter solution found by the server, whichever is fewer.
- **Inline first.** The feed card shows today's target on the cutting mat, the solve count and your streak. One tap opens the full game.

## Daily content

There are 60 hand-picked, hand-named daily sheets, from _Dog-ear_ and _Flag_ to _Paper plane_ and _Lighthouse_. That covers two months before the first repeat. Difficulty follows a weekly rhythm: quick 2-fold Mondays up to 5-fold Saturdays. Every par is **proven minimal**: `tools/verify.ts` searches every shorter fold sequence and finds none.

Community puzzles add an unlimited second stream.

## How it works

**Fold engine** (`src/shared/fold.ts`). The sheet is a list of layered polygon facets. Each facet carries its own affine transform, so creases and paper texture stay attached to the paper. Fold lines lie on four lattice families: vertical, horizontal and the two diagonals. A fold reflects every layer on one side over the line, reverses their order and flips which side faces up. Every vertex lands on the half-lattice, so the visible pattern is constant on four triangles per unit square. That gives an **exact 576-character signature** of what you see: empty, front colour or back colour per triangle. Two folding sequences match exactly when their signatures are equal, with no pixel tolerance and no rendering in the loop.

**Par.** A breadth-first search over fold states, deduplicated by hashing signatures, finds the shortest sequence for each daily. The generator (`tools/gen.ts`) produced 240 candidates. 60 were picked, named, emitted and then proven.

**Anti-cheat.** The client sends the fold sequence, not a verdict. The server replays it with the same engine and compares the signature with the target before it records a result.

**Interaction.** On pointer-down the game lists every legal fold. As you drag, it picks the line whose reflection of your grab point lands nearest your finger, with hysteresis so the choice doesn't flicker. The flap lifts in a live 3D-ish preview, scaled by cos θ across the crease, with a moving shadow. Releasing animates the fold shut. Undo plays it backwards.

**Feel.** Synthesized paper sounds (no audio files), washi-fibre textures, a cutting mat with ruler numbers, crease marks that persist like real paper, and an ink "CREASED" seal when you win. A clean-sheet badge goes to solves with no wasted creases.

## Built with Devvit Web

| Piece                                     | Where                                                             |
| ----------------------------------------- | ----------------------------------------------------------------- |
| Inline launch card                        | `public/splash.html`, `src/client/splash.ts`                      |
| Expanded game                             | `public/game.html`, `src/client/game.ts`, `render.ts`, `audio.ts` |
| Server (Node `http` + Redis + Reddit API) | `src/server/server.ts`, `router.ts`, `logic.ts`                   |
| Daily sheets                              | `src/server/puzzles.ts`                                           |
| Scheduler, menu item, install trigger     | `devvit.json`                                                     |

The server stores everything in Redis: per-puzzle stats and histograms, sorted-set leaderboards, per-user results, streaks, hint counts and community puzzles. It posts as the user only when the user asks: commenting their result or posting a Studio puzzle.

## Develop

```bash
npm install
npm run dev        # local server with in-memory Redis and fake Reddit: http://localhost:5190/game.html?user=alice
npm test           # types, lint, unit tests, build
npm run upload     # build and upload to Devvit
npx devvit playtest
```

Requires Node 24.18 or newer.

## License

BSD-3-Clause. See [LICENSE](LICENSE).
