# Notes for working on the mod

- `a11y.js`: roles, names, live regions, focus. `games.js`: the real-time minigames. `cues/`: their sounds.
  `install.ps1` bundles all three into `resources/app/a11y/a11y.js` in the game and appends a hook to `electron-preload.js`.
- Decided by the user (2026-12-27): plain web accessibility, no navigation of our own; the minigames and the whole story must be playable.

## How it works
- State comes from React props and hooks. Prop names survive minification (`card`, `onChoice`, `line`...), hook order does not
  survive a game update: `games.js` finds hooks by shape, except the spam meter (hooks 0, 3, 8, 10) and its zones, which are fixed.
- The packet router keeps its state in a closure. `THREE.Scene.prototype.add` is wrapped to catch its scene; objects are told
  apart by the width of their first box (30 player, 80 car, 200 truck, 36 rack, 1428 lane).
- Ticket replies are not buttons in the game (screen halves, label on hover). The two added buttons click the ticket on the
  matching side, so the game's own guards apply.
- **Dismissing an outcome applies its effects: click it exactly once, never retry.** A retry once applied a ticket four times.
- The game handles Enter and Space on `window`. While a control has focus those keys are kept from it.
- `settle()` is the one rule for screens whose content is replaced: focus goes to the only button, described by the new text.
- Clicks and drags use the game's own pointer handlers, so everything also shows on screen.

## Sounds
Pan = left/right, pitch = up/down on screen, repetition and gain = closeness, timbre = what it is. Rendered with
`genny-reloaded render cues/cues.json`; that file is the source of every cue.

| Cue | Means | Used in |
|---|---|---|
| goal | what you want: food, your socket | snake, cables |
| danger | coming at you | router (own lane), firewall |
| hum | something moving | router (lane ahead high, behind low), stacker |
| wall | solid, or taken right now | router, cables, snake |
| aligned | exactly in line | stacker, firewall, snake |
| step, hit, lost | moved, success, breach | all |
| keep, spam | meter on green, on red | spam filter |

## Testing
Start `ITNeverEnds.exe --remote-debugging-port=9333 --disable-backgrounding-occluded-windows --disable-renderer-backgrounding`
and drive it over CDP. The game stops drawing when its window is hidden, hence the flags.
- The developer menu (Ctrl+Shift+E: every minigame and story card) appears if
  `window.process = {env: {NEXT_PUBLIC_DEV_DEBUG_MENU: 'true'}}` exists before the page scripts run.
- `__itneA11y.log` is what went to the live regions, `__itneA11y.games.cueLog` every cue with its place.
- Output delay is measured (`lag()`, about 50 ms) and the timing cues (stacker tick, meter) are played that much early.
- A second copy with `APPDATA` and `--user-data-dir` pointing elsewhere keeps test saves apart from the player's.
- Do not reload the page while a WebGL minigame is running: the renderer deadlocks.
