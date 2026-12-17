---
name: verify-game
description: Drive 地上苏E (the Suzhou open-world browser game in this repo) the way a player does — keys, clicks, title menu — in its own headless Chrome, and keep screenshots plus a step log as proof. Use after changing gameplay, controls, vehicles, UI (title, pause, big map, HUD) or anything a player would notice, to prove it works in the real game rather than only in `npm run check`.
---

# Verify 地上苏E by playing it

The game is a three.js page served by vite. `drive.mjs` (next to this file) starts **its own** vite (port 5195 or the next free one) and **its own** headless Chrome (temp profile `$TMPDIR/suzhou-verify-*`, real GPU on the Mac via `scripts/lib/chrome.mjs`), so it never touches the user's dev server or browser pane. Runs queue on the machine-wide Chrome lock (one headless Chrome at a time, T71). It sends real keyboard and mouse events over CDP, reads state from `window.__game`, and saves proof to `data/cache/verify/<run>/` (git-ignored).

**Every command here runs outside the Claude Code sandbox** (Bash with `dangerouslyDisableSandbox: true`): inside it Chrome cannot open its debugging port and you get 「Chrome 没有打开调试端口」 (ISSUES T12).

## Doctor (run first, and whenever anything looks off)

```bash
node .claude/skills/verify-game/drive.mjs doctor
```

Read-only. Checks Node 22/24, Chrome present, vite installed, `public/data/*.json` built, git revision (with `+dirty`), and no leftover verify Chrome profiles. Every line must say `OK`. Missing data → `node scripts/build-world.mjs && node scripts/build-mini.mjs`; leftovers → Cleanup.

## Launch + drive

```bash
node .claude/skills/verify-game/drive.mjs run <run-name> <steps.json>
```

One command launches, drives and tears down. Ready means usable: the town is built and `window.__game.traffic` exists (about 20 s; fails after 120 s). Then the steps run in order; the first failing step stops the run, saves `failure.png`, exit code 1.

Env:
- `QUERY` — URL parameters, default `force` (skips the title, straight into play at the spawn on 观前街). `title` shows the title menu. Add `lang=zh` for Chinese UI — headless Chrome otherwise gets **English**. Others from `src/main.ts`: `spawn=<地名>`, `time=22:00`, `night=1`, `weather=rain`, `cam=near`, `debug`.
- `SIZE` — window, default `1280x800`.
- `URL` — drive an already-served build (e.g. `vite preview`) instead of starting vite.

Steps file — a JSON array; in every expression `g` is `window.__game`:

| step | does |
| --- | --- |
| `{"key":"KeyW","hold":1500}` | hold a key by `KeyboardEvent.code` (tap if no `hold`) |
| `{"keys":["KeyW","ShiftLeft"],"hold":2000}` | hold several together |
| `{"click":"#title-menu button"}` | real mouse click at an element's centre |
| `{"wait":1000}` | let the game run |
| `{"until":"expr","timeout":8000}` | wait for a truthy value, else fail |
| `{"read":"expr"}` / `{"expect":"expr"}` | record a value / record and fail if falsy |
| `{"shot":"name"}` | screenshot `NN-name.png` |

Any step can carry `"label"`, printed and logged. Keys the game takes are listed in `src/controls.ts` (W A S D, Shift, Space, F, G, M, T, V, C, H, Esc/P …). Mouse look needs pointer lock, which headless does not grant; steer with A/D.

Useful handles on `window.__game` (exposed at the end of `src/main.ts`): `player.position` (scene coords: map x = `x`, map y = `-z`), `controlMode()` → `foot|swim|drive|cycle|ride|boat`, `driver` (non-null while driving/riding; `driver.vehicle.x/.y` map metres), `boarding`, `bigMap.isOpen`, `pause.isOpen`, `clock`, `weather`, `teleportTo(name)`. Prefer driving with keys and only *reading* through `g`; calling `g.teleportTo` or setters skips the player's path and is not proof of that path.

## Feature map

[`features/README.md`](features/README.md) lists the user-facing features, each with a ready steps file in `features/journeys/`. Run the matching journey for what you changed; extend it (or add a feature file) when your change adds a path the map lacks.

## Evidence

`data/cache/verify/<run>/`: `log.json` (URL, git revision, load time, each step with its value and ok/error, page console errors/warnings, uncaught exceptions, final `PASS`/`FAIL`) and the numbered PNGs. Proof standards:
- Drive the real player path (keys, clicks), not internal setters.
- Capture the action and the resulting state: a `read`/`expect` before and after, plus a shot of each.
- Check side effects as numbers (distance moved, mode changed, menu open), not only the picture; look at at least one PNG yourself.
- `log.json` must show 0 `errors`; console warnings are listed for you to judge.
- Report the run name and the evidence path.

## Cleanup

`run` always kills its own Chrome and vite and deletes its temp profile, also on failure. If a run was interrupted (Ctrl-C, timeout):

```bash
node .claude/skills/verify-game/drive.mjs cleanup
```

It kills only Chrome processes whose profile is a `suzhou-verify-*` dir and removes those dirs (each ~170 MB; piling up stops Chrome starting, ISSUES T16). A normal run doesn't need it: `drive.mjs` starts Chrome with `launchChrome` from `scripts/lib/chrome.mjs`, which removes the profile on exit, ^C or kill. Any ad-hoc headless script you write should do the same, never a bare `mkdtempSync` + `spawn`. It never touches `data/cache/verify/`, which keeps the evidence until you delete it.
