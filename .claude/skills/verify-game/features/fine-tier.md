# Fine tier: the nearest car and scooter drawn in detail

On the high picture tier the one or two cars and two-wheelers nearest the camera are drawn from a much finer body (`src/vehicles/fineTier.ts`, ISSUES V49): pockets for the lamps and grille, grooves for the doors' shut lines, shaped mirrors, wheels with brakes behind them; the step-through scooter, its delivery box and the rider's helmet from `public/models/ebike.glb`. Everything a car can do (doors, boot, dents, broken glass, fire) must work on the fine body as on the ordinary one, and a vehicle must change between the two without a jump.

## Sub-features

- `scooter` — the spawn scooter is fine while near; riding it the player wears a helmet, the wheels turn, the lower fork steers with the front wheel, the centre stand goes up.
- `car` — a saloon beside the player is fine with a brake behind each wheel; F opens the driver's door on it, and the open door is the piece of the body cut out along its shut lines (`src/vehicles/panels.ts`: curved skin, window frame along the pillar and roof, mirror, handle, a lining behind), the same piece from the moment it leaves its seat to wide open; driving, the wheels turn and the brakes don't; struck, its panels come loose; alight, it burns; beyond 16 m it is back to its ordinary body.

## Driving it with drive.mjs

Preconditions:

- `QUERY="force&quality=high&time=16:00"` (the fine tier is high tier only; `&vnear=0` switches it off for comparison).

- Scooter: `QUERY="force&quality=high&time=16:00" node .claude/skills/verify-game/drive.mjs run fine-scooter .claude/skills/verify-game/features/journeys/fine-scooter.json`
- Car: `QUERY="force&quality=high&time=16:00" node .claude/skills/verify-game/drive.mjs run fine-car .claude/skills/verify-game/features/journeys/fine-car.json`

## Gotchas

- The car journey sets its scene with setters (teleports the player to the open square at 东郊门, spawns a saloon, strikes it through the game's own `damage` (fleet.ts, by `import('/src/vehicles/fleet.ts')`: dents, panels, glass), ignites it through `g.wrecks`): proof of the fine body under those states, not of the player's path to them. Getting in, driving and getting out are by keys.
- Strike a car with `damage`, not `g.wrecks.harm`: `harm` is only the panels and glass, the dents are put in by `damage` (the journey read `dents: 0` for that reason, not because the fine body could not dent).
- `wreck.fire` is the seconds a car has been alight: 0 the moment it is lit, -1 not burning. Assert `fire > 1.5 && !blown && g.flames.alive > 0` a couple of seconds after `ignite`, before the fuse (7–10 s) runs out.
- Before a picture of something beside the player, turn the camera with `g.view.yaw = Math.atan2(px - cx, -(py - cy))` (map coordinates, the player at p, the thing at c): the camera goes behind the player on the far side from the thing. Left as it falls, it sat inside a tree.
- `window.__fineWarm` (dev build): `got()` the fine bodies the worker has sent back, `owed()` those still to come, `took` what each kind of wheel took on the main thread (ms).
- The car journey's player stands on the car's right (the car faces south, heading 0, its left to the east), so the door he opens is the right front one (`bit` 8), not the driver's.
- A hanging door or lid: `v.wreck.hinges[i]` (`bit` 1 bonnet, 2/4 left front/rear door, 8/16 right, 32 boot lid; `held` on a door opened by hand; `mesh.geometry` must be `panelOf(v.object.geometry, glass, carShape(v.model), bit).skin`, and changes with the body when the car goes fine or back). `data/cache/vi/doors.sh <prefix> door|lids|shut|none` shoots six kinds of car with them open (shut: hung at 0.002 rad, for a pixel difference against none).
- `window.__fine.count('car' | 'cycle')` says how many are drawn fine now; a loose vehicle's `fine` flag says whether it is.
- Don't assert a wheel's angle against a fixed number: `sway.spin` wraps at 2π.
- 观前街 at the spawn is narrow: steer for a third of a second at most, or the scooter ends up in a shop front, lying on its side with its stand up (that is the game, not the fine tier). The centre stand comes down a second or two after getting off, not at once.
