# TIDAL Filter Player

> **Windows only.** This tool currently supports the TIDAL desktop app on Windows
> (`%LOCALAPPDATA%\TIDAL\app-*`). macOS and Linux are not supported.

Unofficial add-on for the **TIDAL desktop app** (tested with TIDAL 2.49.0).
It makes playback of a **filtered track list** follow the rows you see.

## Why this exists

TIDAL track lists (for example **My Collection → Tracks**) have an inline filter
box. Typing there hides non-matching rows, but TIDAL's playback queue still used
the **full, unfiltered list**.

Example (placeholder names):

- A track list has 1,000 songs. You type `moon` in the filter box and see only 6
  rows: `Moonlight Drive`, `Moonlight`, `Moon Song`, `Harvest Moon`, `Moon River`,
  `Blue Moon`.
- **Before:** you play `Moonlight` (row 2) and TIDAL continues with the next song
  of the **unfiltered** 1,000-song list instead of `Moon Song`.
- **After:** playing `Moonlight` continues with `Moon Song` → `Harvest Moon` →
  `Moon River` → `Blue Moon` — the filtered rows in the order shown.
- Without a filter, playback behaves exactly as before. Searching and playing a
  search result still uses TIDAL's related tracks/radio.

## What you get

- Playing a row in a filtered track list queues the **displayed filtered rows**,
  starting at the row you clicked
- Works with the normal filter box in track lists (e.g. My Collection → Tracks)
- Double-click / Enter / play icon on a filtered row all use the same playback path
- No changes to search, library data, playlists or the unfiltered list
- Safe fallback: if TIDAL changes its web bundle and the patch patterns no longer
  match, the original code is served unchanged (playback stays as TIDAL made it)

## Requirements

- Windows with the TIDAL desktop app installed (tested with TIDAL 2.49.0 / web client 2026.12.15)
- [Node.js](https://nodejs.org/) 20+ (install step only; downloads `@electron/asar`)
- Python 3.10+ (or simply double-click `install.cmd`)

## Install

1. **Close TIDAL completely.**
2. In this folder double-click **`install.cmd`**, or run:

   ```powershell
   python apply_patch.py
   ```

   The script downloads its Node dependency on first run, copies `hook.js` to
   `%APPDATA%\TIDAL\tidal-filter-player\hook.js`, backs up the original
   `resources\app.asar` as `app.asar.orig`, and appends a one-line loader to
   `app/main.js` inside the app archive.
3. **Start TIDAL**, open a track list (e.g. My Collection → Tracks), type in the
   filter box and press play on a filtered row. The following tracks are the next
   filtered rows.

### Check it works

Log file: `%APPDATA%\TIDAL\tidal-filter-player\filter-player.log`

You should see `hook installed` and, when a track list loads,
`mediaTable chunk seen {..., "patched":true}`.

## Update and uninstall

- **TIDAL update:** TIDAL installs updates into a fresh `app-x.y.z` folder without
  the patch. Close TIDAL and run `install.cmd` again.
- **Uninstall:** close TIDAL and run `python apply_patch.py --uninstall`. This
  removes this tool's loader and restores the original `app.asar` if no other
  companion tool is installed.

## Privacy

- Runs **entirely on your PC**. No telemetry, no analytics, no third-party servers.
- Does not read your library, account or listening data. It only rewrites a
  JavaScript file TIDAL loads for its own interface.
- Local log contains only timestamps, the script URL/size and whether it was
  patched.
- Uninstalling does not delete the log folder. Delete
  `%APPDATA%\TIDAL\tidal-filter-player` manually if you want it gone.

## How it works

1. `apply_patch.py` adds a tiny loader to `app/main.js` inside
   `resources/app.asar` (preserving the archive's unpacked files).
2. On start `hook.js` uses Electron's debugger connection (CDP) to intercept the
   lazy-loaded `assets/mediaTable-*.js` script before TIDAL runs it.
3. The script is patched in memory: the track table gets access to a dispatch
   function, and when a filter is active, its row-play handler sends TIDAL's own
   `playQueue/ADD_ALREADY_LOADED_ITEMS_TO_QUEUE` action with the filtered track IDs
   in displayed order, starting at the clicked row.
4. If no filter is active (or the patterns don't match after a TIDAL web update),
   the original script is served and nothing changes.

## Files and sizes

Sizes are approximate (1 KB = 1,000 bytes).

| File | Size | What it is |
| --- | ---: | --- |
| `hook.js` | 18.1 KB | The tool itself: patches the track-list script in memory |
| `apply_patch.py` | 7.5 KB | Installer / uninstaller / re-apply after updates |
| `pack_asar.mjs` | 3.0 KB | Repacks the patched `app.asar` (keeps unpacked files) |
| `extract_asar.mjs` | 0.4 KB | Unpacks `app.asar` for patching |
| `install.cmd` | 0.1 KB | Double-click installer |
| `package.json` | 0.3 KB | Node dependency (`@electron/asar`) |
| `package-lock.json` | 4.3 KB | Locked dependency version |
| `README.md` | 6.3 KB | This guide |
| `LICENSE` | 1.1 KB | MIT license |
| `.gitignore` | 0.1 KB | Keeps local/build files out of git |

At runtime (outside the repo, in `%APPDATA%\TIDAL\tidal-filter-player\`):
`hook.js` copy, `filter-player.log`. Delete that folder to reset everything.

## Optional self-test (debugging)

With TIDAL closed, run it from a terminal with a filter text that matches
something in your own track list:

```powershell
$env:TFP_SELFTEST_FILTER="rock"
& "$env:LOCALAPPDATA\TIDAL\app-2.49.0\TIDAL.exe"
```

It opens My Collection → Tracks, types the filter, plays a filtered row, logs the
next few titles and a screenshot next to the log, then quits TIDAL.

## Troubleshooting

- **Still continues with unfiltered tracks after a TIDAL update:** run
  `install.cmd` again.
- **Log says `"patched":false`:** TIDAL changed its web bundle. The tool stays
  inactive (TIDAL's original behaviour) until the patterns in `hook.js` are
  updated.
- Companion tool: **TIDAL Personal Search** adds own-library results to TIDAL
  search. Both can be installed together in any order; they share one CDP
  connection.

## Disclaimer

Unofficial project, not affiliated with or endorsed by TIDAL. It modifies your
local TIDAL installation (a backup `app.asar.orig` is created). Use at your own
risk.

## License

MIT — see `LICENSE`.
