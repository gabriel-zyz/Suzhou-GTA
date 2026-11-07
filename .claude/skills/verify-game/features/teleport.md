# Teleport to landmarks

T sends the player to the next stop of the landmark tour (观前街, 拙政园, 狮子林, 苏州博物馆, 平江路 …) and flashes 「传送到 …」.

## Sub-features

- `tour-next` — each T press jumps to the next landmark in order.

## How to get to it (user POV)

- In play, press T; press again for the next one.

## Driving it with drive.mjs

Preconditions:

- `QUERY=force`; on foot.

- **Next landmark:** `{"key":"KeyT"}` → `until` the player is > 50 m from the remembered spot; shot after ~2.5 s so the streamed signs come in.
- **Again:** a second T moves on > 50 m again.
- Full journey: `node .claude/skills/verify-game/drive.mjs run teleport .claude/skills/verify-game/features/journeys/teleport.json`

## Gotchas

- The tour starts at 观前街, which is also near the spawn; the first T may land close to the start, so the check is > 50 m, not a named place.
- `?spawn=<地名>` uses the same lookup but is a URL entry, not the T key; verify it separately if you changed place names.
