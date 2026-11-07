# Ride the spawn scooter

A scooter (e-bike) is parked beside the player at the start. F gets on it with an animated mount, W throttles, S brakes, F gets off (pressed while moving it is a bail-out).

## Sub-features

- `mount` — F beside the scooter seats the player; mode becomes `cycle`.
- `ride` — W moves the scooter; the HUD shows km/h.
- `dismount` — S to stop, F to get off; mode back to `foot`.

## How to get to it (user POV)

- Start the game, press F next to the scooter at the spawn; any parked bike or scooter in town works the same way.

## Driving it with drive.mjs

Preconditions:

- `QUERY=force`; nothing else moved first (the scooter must still be within reach).

- **Mount:** `{"key":"KeyF"}` → `until` `!!g.driver && !g.boarding`; `g.controlMode()` is `"cycle"`.
- **Ride:** `{"key":"KeyW","hold":3000}` → `g.driver.vehicle` moved > 3 m (about 18 m).
- **Dismount:** `{"key":"KeyS","hold":2500}` then `{"key":"KeyF"}` → `until` `!g.driver && !g.boarding && g.controlMode()==='foot'`.
- Full journey: `node .claude/skills/verify-game/drive.mjs run ride-ebike .claude/skills/verify-game/features/journeys/ride-ebike.json`

## Gotchas

- Mount and dismount are animated; wait with `until` on `g.boarding` clearing instead of a fixed sleep.
- Pressing F while still moving is a bail-out (ragdoll), not a normal get-off; brake first.
- Cars (F at a car door) and buses (F at the front door / G to hijack) are other entry points of this feature family not yet in the map.
