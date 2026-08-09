# ClamAV GUI

A modern desktop front-end for [ClamAV](https://www.clamav.net/) on Windows, built with
Electron, React, and TypeScript.

![status](https://img.shields.io/badge/engine-ClamAV%201.5.x-3fd8c2)

## Features

- **Scan** any file or folder — pick it, or drop it straight onto the sonar
- **Live progress** with file counts, detections pinging on the sonar, and the raw engine log
- **Quarantine** detected files into an app-controlled folder with one click
- **Update** virus definitions with freshclam, streamed into the app
- **History** of every scan, with detections preserved
- **Auto-detection** of a sibling `clamav-*` folder — portable-friendly, no install required

## Download

Grab the one-click installer from the [latest release](https://github.com/thebestryan/ClamAV-GUI/releases/latest) —
double-click `ClamAV.GUI.Setup.exe`, and the app installs silently, adds a desktop
shortcut, and opens itself. ClamAV and virus definitions are bundled; nothing else
to install. While this repo is private, downloading requires being signed in to a
GitHub account with access.

## Getting started

The app looks for `clamscan.exe` in the folder set in Settings, or auto-detects a
sibling folder whose name contains `clamav` (e.g. `..\clamav-1.5.1.win.x64`). The
ClamAV folder needs a `database` subfolder with definitions (`main.cvd`, `daily.cvd`,
`bytecode.cvd`) — run **Update** inside the app to fetch them.

```powershell
npm install
npm run dev        # develop with hot reload
npm run build      # type-check + production build
npm run package    # build a Windows installer (electron-builder)
npm run e2e        # build, then drive the real app end-to-end
```

## Notes

- Scanning uses `clamscan.exe` directly, so the virus database is loaded at the start
  of every scan (about 10–15 seconds before the first file is scanned).
- Quarantined files are renamed with a `.quarantined` suffix and moved to the app's
  data folder so they cannot be executed in place.
