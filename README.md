# TIDAL Filter Player

**Windows only** · TIDAL desktop app (tested 2.49.0) · unofficial mod

Fixes playback of a **filtered track list** in TIDAL. When you type in the filter
box (e.g. My Collection → Tracks) and play a row, playback now continues with the
next **displayed filtered row** instead of the next row of the full unfiltered
list. Without a filter, nothing changes. Search playback still uses related radio.

> **Example:** filter a list by `moon` and you see `Moonlight`, `Moon Song`,
> `Blue Moon`. Playing `Moonlight` continues with `Moon Song`, then `Blue Moon` —
> not the hidden songs of the full list.

## Install

1. Close TIDAL.
2. Double-click **`install.cmd`** (or run `python apply_patch.py`). Needs Python
   3.10+ and Node.js 20+.
3. Start TIDAL, open a track list, type in its filter box and play a filtered row.

After a TIDAL update: close TIDAL and run `install.cmd` again.
Uninstall: close TIDAL, run `python apply_patch.py --uninstall`.

## Files and sizes

Sizes in KB (1 KB = 1,000 bytes, rounded).

| File | Size | Purpose |
| --- | ---: | --- |
| `hook.js` | 18.1 | The tool: patches the track-list script in memory |
| `apply_patch.py` | 7.5 | Installer / uninstaller |
| `pack_asar.mjs` | 3.0 | Repacks `app.asar` |
| `extract_asar.mjs` | 0.4 | Unpacks `app.asar` |
| `install.cmd` | 0.1 | Double-click installer |
| `package-lock.json` | 4.3 | Locked Node dependency |
| `package.json` | 0.3 | Node dependency (`@electron/asar`) |
| `README.md` | 2.1 | This guide |
| `LICENSE` | 1.1 | MIT license |
| `.gitignore` | 0.1 | Ignores local/build files |

## Good to know

- **Local only:** no telemetry, no library/account access; it only rewrites a
  script TIDAL loads. Log: `%APPDATA%\TIDAL\tidal-filter-player\filter-player.log`.
- **Safe fallback:** if a TIDAL web update breaks the patterns, the original
  script is served unchanged and TIDAL behaves normally.
- **Companion:** [TIDAL Personal Search](https://github.com/d-j-o-s-h-i/tidal-personal-search)
  adds own-library results to TIDAL search. Both install together fine.
