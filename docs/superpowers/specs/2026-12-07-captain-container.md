# captain — container engine: Sway + wayvnc

Date: 2026-12-07
Author: George (udp.re), with Claude
Status: **migrated from weston and verified on the host.** No live solve has run
in the container: there was no `LIQUID_API_KEY` in this slice.
Companion to: `2026-12-07-captain-api.md` (its A5 arm), `2026-12-07-captain-modules.md`

## Intent

Headful Chromium has to render somewhere, and somebody has to be able to watch
it. weston could do the first and not the second: its VNC backend offers no
`None` security type and has no option to set a password, so no credential can
ever succeed, and wayvnc cannot attach to it. Sway plus wayvnc does both, and it
is the combination the cf_clearance write-up used for the same purpose.

## What changed

| File | Change |
|---|---|
| `Dockerfile` | `weston` replaced by `sway` + `wayvnc`, installed **after** the unchanged `npm install` and `npx patchright install --with-deps chromium` layers so the expensive browser layer stays cached. `dbus`, `openssl`, `ca-certificates`, `fonts-liberation`, `novnc`, `websockify` kept. Base stays `node:22-trixie-slim`. |
| `entrypoint.sh` | `sway -c /dev/null` under `WLR_BACKENDS=headless WLR_RENDERER=pixman WLR_HEADLESS_OUTPUTS=1`; `SWAYSOCK` pinned so `swaymsg` can find sway's IPC socket; output mode set to `CAPTAIN_VIEWPORT_W`x`CAPTAIN_VIEWPORT_H`; wayvnc on container loopback; websockify bridge to noVNC; both ports waited for. Every weston TLS path is gone: no VNC certificate, no `CAPTAIN_VNC_TLS*`. |
| `docker-compose.yml` | Publishes **only** `127.0.0.1:6080` (the noVNC bridge). The Chromium flags, `shm_size: 2g`, the `./out` mount, `extra_hosts` and the idle command are unchanged. |

## Measured after the migration

- **Build.** First build 2m30s, because removing the weston apt layer from above
  the browser layer invalidated it once; every build since is fully cached
  (5.9s, then 1.5s) and stays cached across entrypoint and compose edits.
- **Compositor.** One headless output, `HEADLESS-1`, active, `current_mode`
  1280x800 - the configured viewport.
- **wayvnc.** RFB `003.008` with exactly one security type, `None` (1); raw
  bytes `52 46 42 20 30 30 33 2e 30 30 38 0a 01 01`.
- **noVNC from the host.** `GET /vnc.html` 200 with 17,810 bytes; a WebSocket to
  `ws://127.0.0.1:6080/websockify` with the `binary` subprotocol returns the
  `RFB 003.008` banner.
- **Browser.** A headful page screenshot is 1280x800 and not blank; WebGL is
  true with renderer `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM
  10.0.0) (0x0000C0DE)), SwiftShader driver)` and `navigator.webdriver` false.
  There is no X server and no Xwayland in the image, so this is the Wayland
  ozone path.
- **Solve path.** `node dist/apps/cli/solve.js --help` exits 0. A run with no API
  key starts the proxy, loads the widget page under the target hostname
  (`coDecoded` `https://example.com:443`), reaches the model call and fails there
  with `status: error`, `reason: internal`; teardown records `browserClosed` and
  `contextClosed` true; exit 1. Both entry paths work
  (`docker compose run --rm solver ...` and `--service-ports`), and
  `CAPTAIN_NOVNC=0` turns the bridge off.
- **Clean-up.** `docker compose down` removes the container and the network; no
  captain container is left running.

## Decisions

1. **wayvnc stays on the container's loopback and 5900 is not published.** A
   published 5900 is accepted by Docker and then closed with no bytes, which is
   a trap rather than a feature. The bridge runs inside the container and
   reaches wayvnc, which is the path that works. A native VNC client needs
   `wayvnc ... 0.0.0.0` plus a published 5900; that widens the exposure to the
   container's docker network, so it is not the default.
2. **The browser layer comes before the compositor layer.** The reverse order
   cost one full browser rebuild; this order keeps it cached.
3. **`SWAYSOCK` is pinned.** sway 1.10 names its IPC socket
   `sway-ipc.<uid>.<pid>.sock`, which `swaymsg` cannot guess, so the output mode
   would silently never be set.
4. **The wayland socket is discovered, not assumed.** sway 1.10 on wlroots 0.18
   ignores `WAYLAND_DISPLAY` and picks its own name, so a fixed wait would hang.
5. **A missing bridge warns; it never fails a run.** Viewing is a convenience,
   the solve is the work.

## Not verified

- **The HTTP API has never run inside the container.** The container gate was
  met with the CLI; publishing the API port and driving it from the host is
  still unexercised.
- **Nobody has confirmed watching a session through a browser.** The path was
  verified by handshake and banner probes, as before.
- Per-round element crops of a real challenge are now proven under Sway: the
  first live container solve wrote 8 grid crops.

## Open questions

1. Should the image install from the lockfile (`npm ci`)? It would make the
   image reproducible and cost one browser-layer rebuild.
2. Should sway and wayvnc versions be pinned, given that the socket-name and
   `WAYLAND_DISPLAY` behaviours already differ from what the docs say?
3. Is a native VNC client path worth the exposure, or is the browser bridge
   enough for every debugging need?
4. Does the software renderer change what the widget serves? That is still a
   container arm of the measurement run, not a settled fact.
