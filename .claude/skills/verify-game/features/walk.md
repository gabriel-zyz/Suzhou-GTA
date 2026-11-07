# Walk and run

On foot the player walks with W A S D and runs while Shift is held (double-tap Shift sprints, which tires). The camera follows behind.

## Sub-features

- `walk` — W moves the player forward.
- `run` — W + Shift covers several times the walking distance in the same time.

## How to get to it (user POV)

- Start the game (title → 开始游戏, or `?force` / `?play`), then hold W; hold Shift too to run.

## Driving it with drive.mjs

Preconditions:

- `QUERY=force` (default); player on foot at the spawn.

- **Walk:** `{"key":"KeyW","hold":2500}` → distance from the remembered start > 2 m (about 3.5 m from standstill).
- **Run:** `{"keys":["KeyW","ShiftLeft"],"hold":2500}` → > 2 m (about 17 m).
- Full journey: `node .claude/skills/verify-game/drive.mjs run walk .claude/skills/verify-game/features/journeys/walk.json`

## Gotchas

- Walking starts from rest with inertia, so short holds move little; keep holds ≥ 2 s.
- People and posts on 观前街 can block the path; if distance is short, look at `after-walk.png` before calling it a regression.
