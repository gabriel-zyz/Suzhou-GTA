# Title menu start

Without `?force`/`?play`, the game opens on the title: logo, language switch (中文 / English), menu 开始游戏 / 操作说明 / 设置 over a slow fly-over of the town. 开始游戏 brings the camera down to the player and hands over the controls.

## Sub-features

- `title-shown` — the menu is up with its three items.
- `title-start` — clicking 开始游戏 starts play; W then moves the player.
- `title-lang` — `#title-lang button[data-lang]` switches the UI language (not in the journey yet).

## How to get to it (user POV)

- Open the game's root URL; click 开始游戏 or press Enter on it.

## Driving it with drive.mjs

Preconditions:

- `QUERY='title&lang=zh'` (Chinese menu; default headless language is English).

- **Shown:** `until` `#title-menu button` exists and `#title-menu` is not hidden → items `["开始游戏","操作说明","设置"]`.
- **Start:** `{"click":"#title-menu button"}`, wait 4 s for the camera to come down.
- **Control:** hold W 2 s → player moved > 1 m.
- Full journey: `QUERY='title&lang=zh' node .claude/skills/verify-game/drive.mjs run title-start .claude/skills/verify-game/features/journeys/title-start.json`

## Gotchas

- `?force`, `?play`, `?spawn` and `?check` all skip the title; only `?title` (or no parameter) shows it.
- The start click would ask for pointer lock; headless refuses quietly, which is fine.
