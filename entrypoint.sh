#!/bin/sh
# Starts a headless Sway compositor, publishes it with wayvnc, bridges that to
# a browser with noVNC, then runs the given command inside that session. With no
# command it runs the HTTP API (src/apps/api.ts).
#
# Two measured limits shape the defaults:
#   - wayvnc binds to 127.0.0.1 inside the container, so the noVNC bridge has
#     to run inside the container too: a published 5900 port never reaches it,
#     which is why compose publishes only the bridge.
#   - the published port stays on 127.0.0.1, which is what makes wayvnc's
#     plaintext acceptable here.
set -e

: "${XDG_RUNTIME_DIR:=/tmp/xdg}"
mkdir -p "$XDG_RUNTIME_DIR"
chmod 700 "$XDG_RUNTIME_DIR"

WIDTH="${CAPTAIN_VIEWPORT_W:-1280}"
HEIGHT="${CAPTAIN_VIEWPORT_H:-800}"
PORT="${CAPTAIN_VNC_PORT:-5900}"
NOVNC_PORT="${CAPTAIN_NOVNC_PORT:-6080}"
NOVNC="${CAPTAIN_NOVNC:-1}"

export WLR_BACKENDS=headless
export WLR_RENDERER=pixman
export WLR_HEADLESS_OUTPUTS=1
export XDG_SESSION_TYPE=wayland
export CAPTAIN_HEADLESS=false

# sway 1.10 names its IPC socket sway-ipc.<uid>.<pid>.sock, which swaymsg
# cannot guess; SWAYSOCK pins the path for both.
export SWAYSOCK="$XDG_RUNTIME_DIR/sway-ipc.sock"

# Every window floats at its own size: a solve opens one browser window per
# tab, and Sway's default tiling would cut ten of them into slivers.
SWAY_CONF="$XDG_RUNTIME_DIR/sway.conf"
echo 'for_window [app_id=".*"] floating enable' >"$SWAY_CONF"

SWAY_LOG="$XDG_RUNTIME_DIR/sway.log"
sway -c "$SWAY_CONF" >"$SWAY_LOG" 2>&1 &

# Wait for sway's wayland socket, at most about twenty seconds. sway 1.10 on
# wlroots 0.18 ignores WAYLAND_DISPLAY and picks its own name, so take the
# socket it actually created.
i=0
SOCKET=""
while [ -z "$SOCKET" ]; do
  for f in "$XDG_RUNTIME_DIR"/wayland-*; do
    if [ -S "$f" ]; then
      SOCKET="${f##*/}"
      break
    fi
  done
  if [ -n "$SOCKET" ]; then
    break
  fi
  i=$((i + 1))
  if [ "$i" -ge 100 ]; then
    echo "entrypoint: sway did not create a wayland socket in $XDG_RUNTIME_DIR" >&2
    cat "$SWAY_LOG" >&2
    exit 1
  fi
  sleep 0.2
done
export WAYLAND_DISPLAY="$SOCKET"

# Match the output to the configured viewport. Best effort: the browser's own
# viewport comes from CAPTAIN_VIEWPORT_W/H, so a failure here is not fatal.
i=0
until swaymsg output HEADLESS-1 mode "${WIDTH}x${HEIGHT}" >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -ge 5 ]; then
    echo "entrypoint: swaymsg could not set HEADLESS-1 to ${WIDTH}x${HEIGHT}, continuing" >&2
    break
  fi
  sleep 0.5
done

WAYVNC_LOG="$XDG_RUNTIME_DIR/wayvnc.log"
wayvnc -o HEADLESS-1 127.0.0.1 "$PORT" >"$WAYVNC_LOG" 2>&1 &

# Wait for the VNC port to accept a connection, at most about ten seconds.
i=0
while ! bash -c "exec 3<>/dev/tcp/127.0.0.1/$PORT" 2>/dev/null; do
  i=$((i + 1))
  if [ "$i" -ge 50 ]; then
    echo "entrypoint: wayvnc did not open port $PORT" >&2
    cat "$WAYVNC_LOG" >&2
    exit 1
  fi
  sleep 0.2
done

# Browser access: noVNC's client is served from the same port as the bridge.
# A missing bridge is a warning, never a failed run: viewing is a convenience,
# the solve is the work.
if [ "$NOVNC" != "0" ]; then
  websockify --web /usr/share/novnc "$NOVNC_PORT" "localhost:$PORT" &
  i=0
  while ! bash -c "exec 3<>/dev/tcp/127.0.0.1/$NOVNC_PORT" 2>/dev/null; do
    i=$((i + 1))
    if [ "$i" -ge 50 ]; then
      echo "entrypoint: the noVNC bridge did not open port $NOVNC_PORT, continuing" >&2
      break
    fi
    sleep 0.2
  done
fi

if [ "$#" -eq 0 ]; then
  set -- node dist/apps/api.js
fi

exec "$@"
