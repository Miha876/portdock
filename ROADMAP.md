# 1.0 release checks

- Exercise Windows TCP enumeration, process tree cleanup, tray lifecycle and thumbnail capture on an unrestricted Windows 10 and 11 host.
- Test CLI activation from a cold start and an existing instance. Check HMR and Host handling against Vite, Next.js and FastAPI.
- Test upgrades and rollback with copies of existing configurations.
- Measure idle CPU and working set with WebView2 included. Report child servers separately.
- Verify update signatures and checksums before promoting the first stable 1.0 release.
- Evaluate winget and Scoop after the stable release has an immutable download URL. Local HTTPS will require a separate opt-in certificate workflow.
