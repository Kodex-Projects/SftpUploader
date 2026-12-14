# macOS disk image window

`background.svg` is the master (660x400 points: the DMG window). `background.png` is its render at 2x (1320x800 pixels, marked 144 dpi so Finder shows it at 660x400 points), which `src-tauri/tauri.conf.json` (`bundle.macOS.dmg.background`) uses. It is in the app's dark palette (background `#191a1b`, amber `#f5a02a` arrow, muted `#9aa0a8` text).

The layout in `tauri.conf.json` must match the artwork: window 660x400, the app icon centred at (180, 170), the Applications link at (480, 170), the arrow between them.

A background is also what keeps the hidden `.VolumeIcon.icns` and `.background` out of the window: the DMG script moves hidden files outside it only when there is one, so without it they take the first grid slot (visible when Finder shows hidden files, an empty gap above the icons when not).

Render after editing the SVG (Playwright comes from `gui/`, so run `npm ci` there first):

```sh
node scripts/render-dmg-background.mjs
sips -s dpiWidth 144 -s dpiHeight 144 assets/dmg/background.png
```
