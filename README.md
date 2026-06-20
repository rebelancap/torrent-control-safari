# Torrent Control for Safari

A Safari Web Extension port of [Mika-/torrent-control](https://github.com/Mika-/torrent-control)
for **macOS and iOS/iPadOS**. Send magnet links and `.torrent` files to a
remote BitTorrent client (qBittorrent, Transmission, Deluge, and others) right
from Safari.

> Based on torrent-control `0.2.48`. See [Updating from upstream](#updating-from-upstream).

## Features

- Add magnets and `.torrent` files to your torrent client without leaving Safari.
- **macOS:** right-click a link → *Torrent Control* → add (with label / server / paused / advanced options), or auto-add on click via *Catch torrent URLs*.
- **iOS/iPadOS:** tap a magnet or `.torrent` link → a native bottom-sheet picker (choose label, server, paused).
- Multiple servers, per-server client type, labels/categories, and custom URL-matching regexes for trackers whose download links don't end in `.torrent`.

## Install

### Option A — Sideload the iOS `.ipa`

Download the `.ipa` from [Releases](../../releases) and install it with
[SideStore](https://sidestore.io) or [Sideloadly](https://sideloadly.io) using
your own Apple ID (they re-sign it for you). Then enable the extension in
Safari as above.

### Option B — Build from source (macOS + iOS)

1. Open `Torrent Control/Torrent Control.xcodeproj` in Xcode.
2. In **Signing & Capabilities**, select your own Team (signing is automatic).
3. Pick the **Torrent Control (macOS)** or **Torrent Control (iOS)** scheme and Run (⌘R).
4. Enable the extension:
   - **macOS:** Safari → Settings → Extensions → enable *Torrent Control*.
   - **iOS:** Safari → Page Settings (the **aA** button) → Manage Extensions → enable *Torrent Control*.

## Configure

Open the extension's settings (tap/click *Torrent Control* in Safari's
extensions menu) and add your server: URL (e.g. `http://host:port`), optional
username/password, client type, and default label. For private trackers whose
download links don't contain `.torrent`, add a regex under *Custom URL matching
regular expressions* (e.g. `/\/download\.php\?id=\d+/`).

## Updating from upstream

This port tracks upstream's extension code (`src/`) plus Safari-specific
patches in `Torrent Control/Shared (Extension)/Resources/`. The `upstream/`
folder is a **git submodule** pinned to the exact torrent-control commit this
port was built from (`772668c`, version 0.2.48), so the original source is
always one click away on GitHub. It's reference-only — the shipped code lives in
the resources folder — so a plain clone doesn't need it. To fetch it, clone with
`--recursive` or run `git submodule update --init`.

To pull newer upstream changes:

```sh
git submodule update --remote upstream                         # advance to upstream's latest
diff -ru "upstream/src" "Torrent Control/Shared (Extension)/Resources"
```

Merge the upstream changes you want by hand, keeping the Safari adaptations
(Blob-over-messaging in `content-script.js`, the iOS tap picker, the
`contextMenus.create` guard, the catch-URLs click interception), then rebuild
and test on both platforms. Commit the moved submodule pointer with
`git add upstream && git commit` so the repo records the new base version.

## Credits & License

- Original extension: [Mika-/torrent-control](https://github.com/Mika-/torrent-control) (MIT).
- This Safari/iOS port is also MIT-licensed. See [LICENSE](LICENSE).
