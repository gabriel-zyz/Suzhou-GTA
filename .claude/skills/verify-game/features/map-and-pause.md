# Big map and pause

M opens the full-screen map (click to set a destination); M or Esc closes it. Esc or P opens the pause menu, which freezes the game; Esc again resumes.

## Sub-features

- `bigmap-open-close` — M toggles `g.bigMap.isOpen`.
- `pause-open-close` — Esc toggles `g.pause.isOpen` and the `#pause` element.
- `pause-freezes` — keys held while paused do not move the player.

## How to get to it (user POV)

- In play press M for the map, Esc or P for pause.

## Driving it with drive.mjs

Preconditions:

- `QUERY=force`; nothing open.

- **Map:** `{"key":"KeyM"}` → `until` `g.bigMap.isOpen`; shot; M again → closed.
- **Pause:** `{"key":"Escape"}` → `until` `g.pause.isOpen && !document.getElementById('pause').hidden`.
- **Frozen:** hold W 1.5 s while paused → `player.position.x` unchanged.
- **Resume:** Esc → `until` `!g.pause.isOpen`.
- Full journey: `node .claude/skills/verify-game/drive.mjs run map-and-pause .claude/skills/verify-game/features/journeys/map-and-pause.json`

## Gotchas

- Esc while the big map is open closes the map, not opens pause; close the map first.
- Clicking on the map to set a destination needs canvas coordinates; not yet in the map.
