# Browser side of captain: headful Patchright Chromium under a headless Sway
# compositor with wayvnc for viewing.
#
# The image runs the HTTP API (dist/apps/api.js) by default. No secret is
# baked in: LIQUID_API_KEY and CAPTAIN_API_TOKEN are passed at run time.
#
# Base: Debian trixie, for two measured reasons. Node 22 is in the official
# node:22-trixie-slim image, so no extra repository is needed, and sway and
# wayvnc are packaged in trixie (weston's VNC backend cannot set a password, so
# it is unusable; see docs/superpowers/notes/article-ledger.md).
FROM node:22-trixie-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# A shared browser path, so the image works whatever user runs it.
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/patchright
# --with-deps installs the shared libraries headful Chromium needs.
RUN npx patchright install --with-deps chromium

# The compositor and the viewing path, installed after the browser layer so
# that layer stays cached: sway is the compositor, wayvnc publishes it, and
# noVNC's static client plus the websockify bridge let a browser reach wayvnc.
# dbus is what sway expects; openssl is what src/widgetProxy.ts calls to
# generate the certificate for the target host.
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y \
    sway wayvnc dbus openssl ca-certificates fonts-liberation novnc websockify \
    && rm -rf /var/lib/apt/lists/*

COPY tsconfig.json ./
COPY src ./src
RUN npm run build
COPY panel ./panel
RUN npm run build:panel && rm -rf panel/node_modules

ENV XDG_RUNTIME_DIR=/tmp/xdg \
    WAYLAND_DISPLAY=wayland-1 \
    XDG_SESSION_TYPE=wayland \
    CAPTAIN_BROWSER_ARGS=--ozone-platform=wayland \
    CAPTAIN_HEADLESS=false

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
EXPOSE 8787
ENTRYPOINT ["/entrypoint.sh"]
