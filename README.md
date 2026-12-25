# Reverse Log Viewer

See the latest log entry at the top of your editor. New lines appear above older ones as the file grows. The view is read-only and leaves your source file unchanged.

## Open a log

Right-click a local file in Explorer and choose **Open Reverse Log**, or run **Reverse Log: Open Reverse Log** from the Command Palette.

To always open a file type this way, choose **Open With… → Configure Default Editor for… → Reverse Log Viewer**. The editor supports `.log`, `.txt`, `.json`, `.jsonl` and `.ndjson`.

## ANSI terminal colors

Logs keep the 16 standard and bright foreground colors from your VS Code terminal theme, along with bold text. For example, `\x1b[1;31mERROR\x1b[0m` appears as bold red **ERROR**. Copying it gives you just `ERROR`.

The viewer recognizes ESC characters, literal `\x1b` and `\u001b` escapes, and short forms such as `[32mOK[0m`. Styling resets on each line. Background colors, 256-color palettes and true color are unsupported.

## Live updates and JSON

The viewer checks for saved changes once a second and reads appended data incrementally. Use **Refresh** to reload after an in-place edit. Enable **Preserve Scroll Position** to keep reading an older entry while new ones arrive.

JSON Lines records appear newest first, with each record indented for readability. A complete `.json` document that fits in the 8 MiB window keeps its original structure and order. Run **Reverse Log: Toggle Pretty JSON** for strict line reversal. Multiline stack traces reverse line by line.

## Settings

Search for `reverseLog` in VS Code Settings.

| Setting | Default | Purpose |
| --- | --- | --- |
| `reverseLog.ansiColors` | On | Turn off to inspect raw color codes. |
| `reverseLog.watch` | On | Refresh when the file changes. |
| `reverseLog.intervalMs` | 1000 | Check every 250–60,000 ms. |
| `reverseLog.preserveScrollPosition` | Off | Keep the current entry in view. |
| `reverseLog.prettyJson` | On | Indent JSON documents and records. |
| `reverseLog.maxLines` | 5000 | Limit source lines in line mode. |
| `reverseLog.extensions` | txt, log, json, jsonl, ndjson | Choose file types for **Open Reverse Log**. |

Requires VS Code 1.95 or later. The viewer reads the last 8 MiB of local UTF-8 files and skips any partial record at the start of that window.
