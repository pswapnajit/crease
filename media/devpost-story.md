## Inspiration

A sheet of paper and a fold is about the most tactile puzzle there is. You fold a corner over, the colour flips, and suddenly the square is a house, or a fox, or a paper plane. I wanted one of those every morning, shared by the whole subreddit, short enough to finish with your coffee, and hard enough on Saturday to argue about in the comments.

## What it does

**Crease** posts a new sheet every day. You drag the paper and it folds along the nearest crease, flipping over to show its cream back. Match the shape on the card, colours included, in as few folds as you can.

- **Par is proven.** Each daily has a par: the fewest folds that can possibly make the shape. Hit it for ★★★. Every par was checked by an exhaustive search for anything shorter.
- **Made for the thread.** "Comment my result" posts a spoiler-free line like `Crease #12 Wren ★★★ 4 folds (par 4) · 0:48 · clean sheet`. Every post shows a histogram of fold counts and the top folders with their snoovatars. Solving the daily extends your streak.
- **Community puzzles.** The Studio lets anyone fold a blank sheet into anything, name it and post it to the subreddit as a playable puzzle.
- **Fair and forgiving.** Undo and Restart are free. A hint makes the next correct flap gently lift along a gold crease, and using one caps you at one star.
- **Inline first.** The feed card shows today's target on a cutting mat, how many people have folded it and your streak. One tap opens the game.

There are 60 hand-picked, hand-named daily sheets: Dog-ear, Flag, Envelope, Fox, Paper plane, Lighthouse and more. Difficulty follows a weekly rhythm, from quick 2-fold Mondays to 5-fold Saturdays.

## How I built it

Crease is a Devvit Web app: TypeScript on a canvas client, a Node server with Redis, and the Reddit API.

**The fold engine** is the heart of it. The sheet is a list of layered polygon facets, and each carries its own affine transform, so creases and paper texture stay attached to the paper as it moves. Fold lines lie on four lattice families (vertical, horizontal and both diagonals). A fold reflects every layer on one side of the line, reverses their order and flips which face is up.

Because every vertex lands on the half-lattice, what you see is constant on four triangles per unit square. That gives an **exact 576-character signature** of the visible pattern. Two fold sequences match exactly when their signatures are equal, with no pixel tolerance and nothing rendered.

That signature powers everything else:

- **Par**: a breadth-first search over fold states, deduplicated by hashed signatures, proves the minimum for each daily.
- **Puzzle generation**: a generator produced 240 candidates. I picked and named 60 and proved each one's par.
- **Anti-cheat**: the client sends the folds it made, not a "solved" flag. The server replays them with the same engine and checks the signature before recording a result.
- **Hints**: the server walks the official solution by signature to find the next useful fold from wherever you are.

**The feel** took the most iterations. The game picks the fold whose reflection of your grab point lands nearest your finger, with hysteresis so it doesn't flicker. The flap lifts in a live preview with a moving shadow, and releasing snaps it shut. Paper sounds are synthesized (no audio files), the sheets have washi-fibre texture, crease marks stay on the paper like real ones, and winning stamps an ink "CREASED" seal on the corner.

## Challenges

- **Proving par without melting a laptop.** My first search ran out of memory. Hashing states, not storing the last search level and giving the search a budget made it fit in seconds on an 8 GB machine.
- **Making a drag feel like a fold.** With dozens of legal folds under your finger at any moment, picking the "intended" one was the hardest UX problem. Reflection distance plus hysteresis was what finally felt right.
- **Small screens.** The game fits a phone viewport with no scrolling, and the feed card works at every inline size.

## What I learned

Exact geometry beats approximate checks. Once the signature existed, par, hints, generation and anti-cheat all became small, testable functions, not separate systems.

## What's next

Weekly themed community collections, mod-curated featured folds, and user flair for streak milestones.
