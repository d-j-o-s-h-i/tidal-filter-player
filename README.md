# TIDAL Filter Player

Unofficial mod for the **TIDAL desktop app** (Windows). It fixes playback of
**filtered track lists**:

When you type in the inline filter box of a track list (for example
**My Collection → Tracks**), TIDAL shows only the matching rows, but playing a
row used to continue with the next row of the **unfiltered** list. With this tool,
playing a row while a filter is active queues the **filtered rows in displayed
order**, starting at the row you played.

Normal search behaviour is untouched: playing a track from search still continues
with TIDAL's related tracks/radio.

> **Windows only.** This tool currently supports the TIDAL desktop app on Windows
> (`%LOCALAPPDATA%\TIDAL\app-*`). macOS and Linux are not supported.

## Requirements

- Windows, TIDAL desktop app installed (tested with TIDAL **2.49.0** / web client 2026.12.15)
- [Node.js](https://nodejs.org/) 20+ (install step only; uses `@electron/asar`)
- Python 3.10+ (or just double-click `install.cmd`)

## Install

1. Close TIDAL completely.
2. In this folder run `install.cmd`, or:

   ```powershell
   python apply_patch.py
   ```

   The script installs the npm dependency on first run, copies `hook.js` to
   `%APPDATA%\TIDAL\tidal-filter-player\hook.js`, backs up the original
   `resources\app.asar` as `app.asar.orig` and appends a one-line loader to
   `app/main.js` inside the asar.
3. Start TIDAL, open a track list, type in its filter box and play a filtered row.

Check `%APPDATA%\TIDAL\tidal-filter-player\filter-player.log` for status lines
(`hook installed`, `mediaTable chunk seen {..., "patched":true}`).

## Update / uninstall

- **After a TIDAL update** the app installs a fresh `app-x.y.z` folder without the
  patch: close TIDAL and run `install.cmd` again.
- **Uninstall**: close TIDAL and run `python apply_patch.py --uninstall`
  (restores the original `app.asar` if no other tool is installed).

## What it does (technical)

- `apply_patch.py` / `pack_asar.mjs` / `extract_asar.mjs` add a small loader to
  `app/main.js` inside `resources/app.asar`, preserving the original unpacked
  files (`resources/win`, `node_modules/jszip`).
- On start `hook.js` registers with a shared CDP broker that attaches the Electron
  debugger to the `desktop.tidal.com` window and intercepts the lazy-loaded
  `assets/mediaTable-*.js` chunk before it is executed.
- The chunk is patched in memory (pattern-based): the connected media table gets a
  dispatch prop, and when the inline filter is active (`isFilterActive` and a
  non-empty filter), its row-play callback dispatches TIDAL's existing
  `playQueue/ADD_ALREADY_LOADED_ITEMS_TO_QUEUE` action with the **filtered item
  ids in displayed order**, `fromIndex` = the clicked row's position in the
  filtered list and `clearActives: true`.
- If a filter is not active, or the chunk structure changes after a TIDAL web
  update (patterns not found, logged as `"patched":false`), the original chunk is
  served and playback behaves exactly as before.

## Privacy

- Everything runs locally. No telemetry, no analytics, no network requests to
  third-party servers. The hook does not read your library or account data; it
  only rewrites a JavaScript asset served to the TIDAL window.
- The log contains only timestamps, the chunk URL/size and whether it was patched.
- Uninstalling does not delete the local log folder; delete
  `%APPDATA%\TIDAL\tidal-filter-player` manually if you want it gone.

## Self-test (optional, for debugging)

Run TIDAL from a terminal with a filter text that matches something in your
collection:

```powershell
$env:TFP_SELFTEST_FILTER="rock"
& "$env:LOCALAPPDATA\TIDAL\app-2.49.0\TIDAL.exe"
```

It navigates to My Collection → Tracks, types the filter, plays a filtered row,
logs the next titles and a screenshot to `%APPDATA%\TIDAL\tidal-filter-player\`,
then quits TIDAL.

## Coexistence with TIDAL Personal Search

Both tools share an identical CDP broker (stored on `globalThis.__tidalToolsBroker`)
so they can be installed together without fighting over the Electron debugger.
Install / uninstall in any order. For own-library prioritised search see the
companion tool **tidal-personal-search**.

## Disclaimer

Unofficial project, not affiliated with or endorsed by TIDAL. It modifies your
local TIDAL installation (a backup `app.asar.orig` is created). TIDAL updates or
web-client changes can break the injection patterns; the hook then falls back to
the original chunk. Use at your own risk.

## License

MIT — see `LICENSE`.
