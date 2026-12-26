# ClamAV GUI

A modern desktop front-end for [ClamAV](https://www.clamav.net/) on Windows, built with
Electron, React, and TypeScript.

![status](https://img.shields.io/badge/engine-ClamAV%201.5.x-3fd8c2)
![platform](https://img.shields.io/badge/platform-Windows%20x64-0d2431)

![ClamAV GUI scanning with radar threat blips](assets/screenshot-scanning.png)

## One-Click Download & Install

1. Go to the **[Latest Release](https://github.com/thebestryan/ClamAV-GUI/releases/latest)** page and download **`ClamAV.GUI.Setup.<version>.exe`** under **Assets**.
2. Double-click the downloaded installer. *(If Windows SmartScreen shows a blue prompt because the installer isn't commercially code-signed, click **More info** → **Run anyway**.)*
3. That's it — ClamAV GUI installs automatically, adds a Desktop and Start Menu shortcut, and opens ready to scan. ClamAV and virus definitions are bundled inside, and the app automatically checks for both **virus definition updates** and **app updates** every time it opens.

## Features

- **Select-then-Scan** — pick any file or folder (or drop it straight onto the radar) and click **Start scan** when ready
- **Live radar with threat-type blips** — detections appear on the radar with category icons (horsehead for Trojans, worm for Worms, padlock for Ransomware, eye for Spyware, and more) alongside exact file counts and live engine logs
- **Multi-threaded background scanning** — choose up to your CPU's logical threads minus 4 in Settings (using `clamd` + `clamdscan --multiscan` silently in the background with no extra windows, shutting down automatically after each scan to free RAM)
- **Pause & Resume** — stops background scanner processes immediately to free CPU/RAM while remembering every scanned file so you can resume right where you left off
- **Loop-safe deep recursion** — scans up to 64 folder levels deep while skipping symlinks/junctions and tracking real directory paths so circular shortcuts never loop
- **One-click Quarantine** — isolates detected files into an app-controlled folder with a `.quarantined` suffix so they cannot run
- **Automatic updates** — checks `database.clamav.net` (`freshclam`) for fresh virus definitions and checks GitHub Releases to self-update the app automatically
- **Scan History** — keeps a local record of past scans and detections

## Development

For local development, the app looks for `clamscan.exe` in the folder set in **Settings**, or auto-detects a sibling folder whose name contains `clamav` (e.g. `..\clamav-1.5.1.win.x64`).

```powershell
npm install
npm run dev        # develop with hot reload
npm run build      # type-check + production build
npm run lint       # run ESLint
npm run e2e        # drive the built app end-to-end with Playwright
npm run package    # build the Windows one-click NSIS installer into release/
```
