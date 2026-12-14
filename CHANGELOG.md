# Changelog

Kept by hand. Versions are CalVer `YYYY.M.MICRO`; the tag is `v` plus the version.

## Unreleased

- macOS disk image: a dark background in the app's colours with an arrow to Applications; the hidden volume icon no longer takes a place in the window (no gap above the icons).
- Less memory on large Sources: an incremental Run over 100,000 unchanged files peaks about a third lower (941 instead of 1,381 bytes per file), a first Run about 15% lower.
- `upload.adaptive_parallel_uploads` (off by default): fewer files upload at once while the upload speed is down (`upload.min_parallel_uploads`, `upload.adaptive_slowdown_percent`) or when connections drop and uploads fail, and more again once the server copes, so a busy server is not pushed into dropping uploads.
- Desktop app: **Create Data Directory** on the Upload and Settings screens; a Machine Config with the defaults (commented out) is written when the app opens without one; every setting has a plain label, "More settings" is grouped by section, and the `config.toml` key shows on hover; select boxes and text areas follow the dark theme; help tips sit a little apart from their text and always show in full, inside the window and above the side menu.
- Rust and Tauri rewrite: the `sftpuploader` command-line binary (headless Runs, terminal UI, scheduler samples) and the SftpUploader desktop app.
- Release builds: CLI archives for linux-x64, linux-arm64 (static), macos-arm64 and windows-x64; desktop app as a per-user NSIS installer that needs no administrator rights, a macOS disk image, an AppImage and a `.deb`; `SHA256SUMS`, build attestations, a third-party licence file and a CycloneDX SBOM.
