Original 1K JPEG color, OpenGL normal and roughness maps from Poly Haven, CC0.
- https://polyhaven.com/a/granite_tile
- https://polyhaven.com/a/granite_tile_03
- https://polyhaven.com/a/concrete_wall_004

Public domain photography for fictional cultural posters. Scaled to WebP for the game.
- canal.webp https://commons.wikimedia.org/wiki/File:Kanal_in_Suzhou.jpg
- garden.webp https://commons.wikimedia.org/wiki/File:Humble_Administrator%27s_Garden.JPG
- museum.webp https://commons.wikimedia.org/wiki/File:Suzhoubowuguan.jpg

car-floor.png, car-wall.png and platform-floor.png are original diffuse light bakes from the game geometry. See scripts/blender/metro_light.py.

The thirteen hall-*.png maps store diffuse lighting for the station floors. To regenerate them from the game geometry on macOS, run these commands from the project root.

```sh
BAKE_SECTIONS=1 node scripts/metro-view.mjs
BAKE_HALLS=1 METRO_SAMPLES=40 /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 --python scripts/blender/metro_light.py
```

The rail-*.webp files are Cycles diffuse irradiance maps for Suzhou railway station. Blender builds the second UV set for rail-walls.webp together with the station mesh. Regenerate both from the same geometry. The city renderer adds direct light, contact shadows and view-dependent reflections. Install the WebP command line tools (`cwebp`) before baking.

```sh
BLENDER=/Applications/Blender.app/Contents/MacOS/Blender
"$BLENDER" -b --factory-startup --python-exit-code 1 --python scripts/blender/suzhou_station.py
node scripts/compress-glb.mjs public/models/suzhou-station.glb
SZ_RAIL_ATLAS=1 "$BLENDER" -b --factory-startup --python-exit-code 1 --python scripts/blender/railway_light.py
"$BLENDER" -b --factory-startup --python-exit-code 1 --python scripts/blender/railway_light.py
```

See [the station notes](../../../docs/metro.md) for the editable .blend file, packed signs and walking tests.
