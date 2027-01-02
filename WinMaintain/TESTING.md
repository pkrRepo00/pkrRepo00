# Verification

The local build environment is Linux x64 with official Microsoft .NET SDK 8.0.428. Cross-publish targets Windows x64. The program itself was not run on the Linux machine.

The console tests in tests/WinMaintain.Tests create a unique disposable temp fixture and separate sentinel files. They test default preview/unselected state, exact boundary enforcement, protected nested paths, forged rules, cancellation, admin/preview-only gating, optional categories, changed/replaced files, generic temp restrictions, hard-link stamp rejection, traversal, directory symlink rejection, and verified deletion of only the intended fixture. On Windows the same tests additionally exercise real Win32 handles, junctions, hard links, file identity and locked-file behavior. On Linux the test double exercises the actual policy/scan/clean engine; Windows-only Win32 behavior is NOT claimed from Linux tests.

Manual Windows test checklist (do not perform destructive tests on actual user/system directories):
- Run the console tests on Windows 10/11, local NTFS. Confirm all sentinel assertions pass.
- Open the portable exe normally; ensure no UAC until Administrator tools. Scan Preview, confirm nothing is selected/deleted. Inspect category and per-file sizes.
- Use test-only fixture folders for destructive tests, not real system cleanup. Do not alter the live device merely to test this program.
- Review Startup, Process, Power, Drive and Repair panels read-only. Verify unknown media and protected processes are read-only.
- Confirm logs include actions, errors and before/after free space. Inspect the generated report before sharing.
- Do not run real SFC/DISM repair, drive optimization, registry edits, restore-point creation, Recycle Bin emptying or Windows Update/DO deletion as automated destructive tests. Those actions require user choice on the actual Windows machine and cannot be verified from Linux.
- The WPF layout is built by MSBuild; interactive Windows GUI, UAC, actual hardware media detection, real repair commands, and OS-specific cache layouts need hands-on target validation.

The Windows CI workflow runs fixture tests and publishes a self-contained single file after they pass. A CI Windows Server runner can verify native NTFS behavior and build without proving Windows 10/11 interactive UI, physical SSD/HDD or repair operations.
PASS: preview is read-only and not selected by default
PASS: sibling and protected nested directory excluded
PASS: forged candidates outside allowlist or protected path cannot delete
PASS: unregistered allowlist rule denied
PASS: unselected file cannot delete
PASS: cancelled cleanup never deletes
PASS: administrator category denied in normal scope
PASS: preview-only Windows update rule not deletable
PASS: developer caches excluded by default
PASS: stale snapshot skipped after change
PASS: replaced file skipped
PASS: fresh temporary file excluded
PASS: personal file extension excluded from generic temp
PASS: recovery file excluded
PASS: known stale temporary file eligible
PASS: multi-link file denied
PASS: traversal path denied
PASS: directory symlink/junction never traversed
PASS: filesystem guard rejects linked ancestor
PASS: only intended dummy file deleted; outside sentinels unchanged
PASS: 20 assertions; platform Unix 6.18.64.0. Windows-native deletion tests run only on Windows.

## Windows CI result (1 January 2027 IST)

[Windows test/build run](https://github.com/pkrRepo00/pkrRepo00/actions/runs/53047730651) on Windows NT 10.0.26100.0 passed all **26 assertions**, including actual Windows junction, hard link, same-size/same-time changed identity, locked file, alternate stream and device-path rejection. The final assertions confirmed the only intended dummy file was deleted while external and protected sentinels remained intact. The single-file Windows publish also completed. No destructive real-system operations were performed.

## v1.1 regression coverage
- Frozen review, optional scope, broad-root denial, runtime browser guard, and cancellation accounting use dummy fixtures only.
- Windows snapshot host renders actual WPF views with synthetic values; no native mutation invoked.
- See current Windows CI run for build, test and snapshot evidence.
