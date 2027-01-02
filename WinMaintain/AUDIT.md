# v1.1 engineering audit

The prior preview-first allowlist, native handle identity and directory reparse/hard-link safeguards remain intact. Claude Sonnet 5.6 was consulted separately on general architectural audit and UI design; suggestions were independently checked against this code and are not verification evidence.

| Finding in v1.0 | v1.1 change |
|---|---|
| Selected rows hidden by category filter were not identified in the confirmation flow. | Hidden count + separate review page, frozen copy of the exact selected rows; edits/options require fresh review/scan. |
| Developer cache toggles allowed stale displayed options; cancelled/failed scans could leave intermediate data. | Invalidate preview on option changes; discard incomplete scans, disable deletion until valid review. |
| Cancellation counted all unattempted files as skipped, and generic completion status overwrote partial outcomes. | Separate removed/skipped/not attempted; status and log reflect partial result. |
| Browser process check occurred before all deletion attempts. | Evaluate the browser-running guard immediately before each file deletion; preserve native identity verification. |
| One operation per window only. | Named session mutex blocks simultaneous WinMaintain operations across windows; lock failure refuses operation. |
| A cached restore marker was trusted for one hour without checking it still existed. | Verify the exact existing marker before reuse; fail closed if fresh creation cannot be verified. |
| Same-type drive remount could satisfy a letter/type-only recheck. | Require a hashed physical disk/partition identity and recheck before optimization. Unknown/ambiguous devices are refused. |
| Local DISM path checked the parent but not WinSxS as a directory object. | Hold verified WinSxS directory guard through the repair; LimitAccess and no automatic reboot unchanged. |
| Repair result 3010 was shown as complete. | Report pending reboot separately; no reboot triggered. |
| Activity output and memory could grow without bound. | Bound local log memory and UI queue, explicitly note truncation; report paths may include usernames. |

## Remaining limits
- Windows-native tests use dummy folders; actual Windows caches, process termination, registry changes, Recycle Bin, restores, power plans and physical disk optimization are not exercised automatically.
- Power/startup journals are conflict-checked but are not crash-proof transactional OS operations. External processes may change state independently. The session mutex is not a system-wide lock; multi-user sessions remain untested.
- The app is unsigned and portable; elevation from a user-writable or untrusted directory is unsafe. UAC and app confirmation are not a cryptographic trust guarantee. Use a trusted verified copy or keep it in normal mode.
- WPF snapshot captures real client content with synthetic data, not OS chrome, dialogs, true monitor scaling or live accessibility validation. Verify physical Windows 10/11 and high-contrast/keyboard behavior before claiming complete accessibility.
- Do not expand cleanup roots or add aggressive "optimizer" behavior to solve edge cases.
