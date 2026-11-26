# 地上苏E verification map

The maintained list of what a player can do, with a steps file per feature for `drive.mjs`. Read this, pick the feature your change touches, run its journey, then read its proof.

## Baseline preconditions

- `node .claude/skills/verify-game/drive.mjs doctor` is all `OK`.
- Commands run from the repo root, outside the Claude Code sandbox.
- Each run starts its own vite and Chrome; never drive the user's open dev server or browser pane with these steps.
- Default start: `QUERY=force` — straight into play on foot at the spawn on 观前街, a scooter (e-bike) parked beside the player, clear weather at 10:00, English UI.

## Driving conventions

- Act with keys (`KeyboardEvent.code`) and clicks only; read state through `g` (`window.__game`), never set it.
- Map metres: x east, y north; the scene's `position.z` is `-y`.
- Mouse look needs pointer lock, which headless Chrome lacks; turn with A/D.
- Traffic and crowds move: assert distances and states, not exact positions.

## Proof and skip reporting

- A journey passes only with `PASS` and 0 `errors` in `log.json`, and at least one PNG looked at.
- Name the run, the feature and the entry point used. A path the map lists but you did not run is reported as not verified.
- If a journey fails because the start state lacks something it needs, report the failure and put the reason in that feature's Gotchas; do not loosen the journey.

## Features

- [Walk and run](./walk.md) — WASD on foot, Shift to run.
- [Ride the spawn scooter](./ride-ebike.md) — F to get on, ride, brake, F to get off.
- [Teleport to landmarks](./teleport.md) — T cycles the landmark tour.
- [Big map and pause](./map-and-pause.md) — M opens the map, Esc/P pauses and freezes the player.
- [Title menu start](./title-start.md) — the title screen, 开始游戏, control handed to the player.
- [Fine tier](./fine-tier.md) — the nearest car and scooter drawn in detail (high tier): doors, driving, damage and fire on the fine body.
