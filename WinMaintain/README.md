<div align="center">

# WinMaintain

**A safer, simpler way to maintain Windows.**

![Windows](https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-175ECD?style=flat-square)
![.NET](https://img.shields.io/badge/.NET-8-512BD4?style=flat-square)
![WPF](https://img.shields.io/badge/UI-WPF-175ECD?style=flat-square)
![Privacy](https://img.shields.io/badge/Runtime-offline-137653?style=flat-square)
![Safety](https://img.shields.io/badge/Mode-preview%20first-137653?style=flat-square)

**Review first. Clean only what you choose. Keep control.**

[Quick start](#run) · [Interface](#interface-preview) · [Features](#what-you-can-do) · [Safety](#cleanup-scope-literal-allowlist) · [Build](#build-and-test)

</div>

A native, portable Windows 10/11 x64 maintenance utility written in C# (.NET 8) and WPF. No installer, service, background agent, telemetry or third-party cleaner. It starts in **Preview** and never runs automatic deletion.

## Interface preview

<img src="docs/cleanup.png" alt="Native WinMaintain cleanup preview showing the sidebar, storage summary and exact file list" width="100%"/>

**Review before deleting.** The permanent deletion button only appears after the exact selection has been frozen and reviewed.

<img src="docs/review.png" alt="Native WinMaintain confirmation page with the exact reviewed files and explicit red deletion button" width="100%"/>

[Processes](docs/processes.png) · [Startup](docs/startup.png) · [System tools](docs/system-tools.png) · [Activity log](docs/activity.png) · [Compact window](docs/minimum-size.png)

These are actual Windows WPF client renders with synthetic demo data, not design mockups. No real user files or operating-system modifications are shown.

**Verified build:** [Windows CI — 33 native safety assertions, seven UI snapshots, portable EXE launch](https://github.com/pkrRepo00/pkrRepo00/actions/runs/53315205227). Download the `WinMaintain-win-x64` artifact from the successful run. See the [engineering audit](AUDIT.md) for fixes and remaining limitations.

## What you can do

| Workspace | Purpose |
|---|---|
| **Cleanup** | Scan read-only, compare logical sizes, select individual paths or one reviewed category, then freeze and review the exact deletion plan. |
| **Processes** | Inspect CPU, RAM and I/O; close only recognized optional current-user apps after confirmation. |
| **Startup** | Inspect startup entries and safely disable or restore supported user Run entries with a journal. |
| **System tools** | Use Windows Storage, Recycle Bin, power plans, confirmed SSD/HDD optimization and built-in repair commands. |
| **Activity log** | Read local outcomes, skipped and unattempted counts, before/after disk space and save a bounded report. |

### v1.1 highlights

- Clean Fluent-inspired native layout with a five-section navigation and readable summary cards.
- Separate review screen showing the exact frozen file selection; filter-hidden selections are counted, and any option change requires a fresh scan.
- Clearly separated dangerous actions, disabled Clean until review, and cancellation reporting that distinguishes deleted, skipped and unattempted files.
- Fresh identity/restore checks for privileged work; single-operation guard across app windows.
- Native WPF snapshot test uses **synthetic sample data**; it never runs actual cleaning, elevation, registry changes or repairs.

> [!IMPORTANT]
> WinMaintain is an unsigned portable utility, not an antivirus or a magic speed booster. Never elevate an untrusted copy. Review your files, back up important data, and understand that a restore point is not a file backup. Real repair and drive operations are not automatically tested.

## Run

1. Download the single `WinMaintain.exe` from the Windows build artifact or provided release package. Verify its SHA-256 against the accompanying checksum. The executable is not Authenticode-signed; Windows may display an unsigned-app warning. Inspect the source and checksum before deciding whether to run it. No installation or separate .NET installation is required.
2. Run normally, not as administrator. Click **Scan / Preview**; review file paths, sizes and notes. Select individual allowed files, or explicitly select a reviewed category. Click **Review selection**, inspect every selected path, then click **Delete reviewed files** and confirm. Cancellation stops between files, not during an OS repair.
3. Developer caches and Recycle Bin are off by default. Changing either invalidates the scan. Recycle Bin operations are separate in System tools; select them only if you understand the loss of cached downloads or discarded files.
4. **Administrator tools** opens a separate elevated window, limited to system scope. UAC approval is requested only on opening it; the new window still requires fresh scans and confirmations. If a system restore point cannot be created and verified, system modifications are blocked. The app never alters the restore-point frequency or System Protection settings.
5. Use **Processes**, **Startup**, **System tools**, and **Activity log**. Save reports (bounded; older entries can be truncated, paths may contain usernames) under `%LOCALAPPDATA%\WinMaintain`. The app retains local startup and power-plan rollback journals there. Do not erase those journals before undoing changes.

## Cleanup scope (literal allowlist)

Paths are resolved using Windows known folders, not arbitrary paths supplied by the user. Only current-user standard installations and local fixed NTFS deletion are supported. Redirected, unknown, network, linked, offline, locked and hard-linked files are skipped. A generic temp file cannot be proven disposable just by its name: review stale candidates individually. Never store important files in the temp directory.

| Category | Exact path / behavior |
|---|---|
| User temp | `%LOCALAPPDATA%\Temp` top-level .tmp/.temp files older than seven days; recovery-name exclusions |
| Windows temp | `%WINDIR%\Temp` same restriction, admin |
| Windows Update | `%WINDIR%\SoftwareDistribution\Download` preview only; Windows Storage settings handle cleanup rather than stopping Windows services |
| Delivery Optimization | Default location `%WINDIR%\ServiceProfiles\NetworkService\AppData\Local\Microsoft\Windows\DeliveryOptimization\Cache`; only individual caching File IDs via the built-in Get/Delete-DeliveryOptimizationCache cmdlets without IncludePinnedFiles. Nominal size, not guaranteed reclaim. No raw traversal or bulk-delete cmdlet |
| Thumbnails | `%LOCALAPPDATA%\Microsoft\Windows\Explorer\thumbcache_*.db` only |
| Archived WER | `%LOCALAPPDATA%\Microsoft\Windows\WER\ReportArchive` and `%PROGRAMDATA%\Microsoft\Windows\WER\ReportArchive` (system scope). Pending ReportQueue excluded |
| Dumps | `%LOCALAPPDATA%\CrashDumps\*.dmp`; `%WINDIR%\Minidump\*.dmp`; exact `%WINDIR%\MEMORY.DMP`. May be useful for diagnostics |
| DirectX | `%LOCALAPPDATA%\D3DSCache` |
| Chrome | `%LOCALAPPDATA%\Google\Chrome\User Data\{Default,Profile N}\{Cache,Code Cache,GPUCache}` |
| Edge | `%LOCALAPPDATA%\Microsoft\Edge\User Data\{Default,Profile N}\{Cache,Code Cache,GPUCache}` |
| Firefox | Standard desktop `%LOCALAPPDATA%\Mozilla\Firefox\Profiles\<profile>\cache2`; store/custom profiles unsupported |
| Recycle Bin | Windows Shell per fixed drive summary and native confirmation only. Open bin for individual item preview; permanently emptying a drive's bin is explicit and irreversible |
| pip | `%LOCALAPPDATA%\pip\Cache`, optional |
| npm | `%LOCALAPPDATA%\npm-cache\_cacache`, optional |
| NuGet | `%LOCALAPPDATA%\NuGet\v3-cache` HTTP cache only, optional; global packages retained |

Windows Update raw cache deletion is deliberately not implemented because Microsoft's repair instructions require pausing services, which violates the owner's constraints. Use Windows Storage settings. Browser sessions, history, bookmarks, passwords, cookies, Service Worker/website storage and browser profile data are never targets; close the browser before cleaning any of its cache folders. Installed packages, virtual environments, node_modules, NuGet global packages, personal known folders, Prefetch and the component store are not cleanup targets. System .NET extraction directory is excluded. No directory itself is deleted.

## Performance and repair

- Process table samples CPU percentage, working set RAM and read+write I/O throughput. I/O includes non-disk traffic; the **Disk activity** button opens Windows Resource Monitor for actual disk activity. Sort each metric column. Only recognized optional current-user desktop processes with an interactive window, stable identity and verified noncritical status may be closed or force-ended; every other process is read-only. Force-ending may lose unsaved work.
- Startup: lists current-user and machine Run entries and startup shortcuts; only recognized optional current-user Run apps may be disabled/re-enabled with an exact original-value journal. Shortcuts, unknown, machine and protected entries are read-only; Windows Startup settings handle other entries. No registry cleaning, RunOnce, task or service edits.
- Power plans: list installed schemes, select with admin and restore point, Undo last change. A conflicting external change is not overwritten.
- Drive optimization: match exactly one fixed physical device by reported serial and media type; only reliable SATA/ATA/NVMe/SAS SSD or HDD. Unknown, virtual, USB, RAID and Storage Spaces remain unmodified. Recheck disk/partition identity and type, create or reverify a restore point, then use `defrag /L` (SSD TRIM) or `defrag /D` (HDD). No general speed or storage-gain guarantee.
- Repairs: `ipconfig /flushdns`, `sfc /scannow`, `DISM /Online /Cleanup-Image /CheckHealth`, `/ScanHealth`, or `/RestoreHealth /LimitAccess /Source:<matching-local-Windows-folder> /NoRestart`. DISM Online means the installed Windows image; restore requires a local matching source with WinSxS, and LimitAccess prevents Windows Update repair downloads. Missing files or mismatched source may cause failure. No forced reboot. OS repair output and exit code are logged.
- Repair/drive commands cannot safely be interrupted by the app. Cancel is for the scanner and per-file cleanup. Restore points do not back up personal files and cannot reverse all cleanup, defrag/TRIM or repairs.

## Build and test

Use the official .NET 8 SDK on Windows x64 (developer build can fetch Microsoft reference/runtime packs; the installed app does not need internet). No third-party application packages. Run:
```powershell
dotnet restore WinMaintain.sln
dotnet run --project tests/WinMaintain.Tests -c Release
dotnet run --project tests/WinMaintain.UiSnapshots -c Release -- artifacts/ui
dotnet publish src/WinMaintain.App -c Release -r win-x64 --self-contained true -o artifacts/win-x64
Get-FileHash artifacts/win-x64/WinMaintain.exe -Algorithm SHA256
```
Or run `build.ps1` from a PowerShell session. Publish uses PublishSingleFile, IncludeNativeLibrariesForSelfExtract, compression and no trimming. Microsoft .NET may extract native runtime DLLs under %TEMP%\.net during execution; there is still just one distributed executable. Build for win-x64, not native Arm64 or 32-bit Windows.

See [SECURITY.md](SECURITY.md) and [TESTING.md](TESTING.md). All destructive automated tests operate only on freshly generated dummy folders, never on actual Windows caches, registry settings, user files or real disks.

### Official references

- [Single-file .NET deployment](https://learn.microsoft.com/en-us/dotnet/core/deploying/single-file/)
- [Windows reparse points](https://learn.microsoft.com/en-us/windows/win32/fileio/reparse-points)
- [Windows restore points](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.management/checkpoint-computer)
- [Delivery Optimization deletion](https://learn.microsoft.com/en-us/powershell/module/deliveryoptimization/delete-deliveryoptimizationcache)
- [Windows defrag and TRIM](https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/defrag)
- [DISM local source and LimitAccess](https://learn.microsoft.com/en-us/windows-hardware/manufacture/desktop/dism-operating-system-package-servicing-command-line-options)
- [Windows Run keys](https://learn.microsoft.com/en-us/windows/win32/setupapi/run-and-runonce-registry-keys)
