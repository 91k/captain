#!/bin/sh
# Captain installer for macOS and Linux:
#   curl -fsSL https://captain.udp.re/install.sh | sh
# Installs into ~/.captain without sudo. Running it again updates Captain.
set -eu

main() {
  site="${CAPTAIN_SITE:-https://captain.udp.re}"
  home="${CAPTAIN_HOME:-$HOME/.captain}"
  mkdir -p "$home/bin"
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT

  # Use Node 22 or newer if it is there, else a private copy.
  node="$(command -v node || true)"
  ok() { [ -x "$1" ] && "$1" -e 'process.exit(+process.versions.node.split(".")[0] >= 22 ? 0 : 1)' 2>/dev/null; }
  if ! ok "$node" || ! command -v npm >/dev/null; then
    node="$home/node/bin/node"
    if ! ok "$node"; then
      case "$(uname -s)" in Darwin) os=darwin ;; Linux) os=linux ;; *) fail "unsupported system: $(uname -s)" ;; esac
      case "$(uname -m)" in x86_64 | amd64) arch=x64 ;; arm64 | aarch64) arch=arm64 ;; *) fail "unsupported processor: $(uname -m)" ;; esac
      echo "Downloading Node.js..."
      base=https://nodejs.org/dist/latest-v22.x
      curl -fsSL "$base/SHASUMS256.txt" -o "$tmp/sums"
      line="$(grep -- "-$os-$arch\.tar\.gz\$" "$tmp/sums")"
      file="${line##* }"
      curl -fsSL "$base/$file" -o "$tmp/$file"
      if command -v sha256sum >/dev/null; then sum="$(sha256sum "$tmp/$file")"; else sum="$(shasum -a 256 "$tmp/$file")"; fi
      [ "${sum%% *}" = "${line%% *}" ] || fail "the Node.js download is damaged"
      rm -rf "$home/node"
      mkdir -p "$home/node"
      tar -xzf "$tmp/$file" -C "$home/node" --strip-components=1
      ok "$node" || fail "Node.js does not run on this system. Install Node.js 22 or newer and try again."
    fi
    PATH="$home/node/bin:$PATH"
    export PATH
  fi

  curl -fsSL "$site/release/captain.mjs" -o "$tmp/captain.mjs"
  CAPTAIN_HOME="$home" "$node" "$tmp/captain.mjs" install </dev/null

  cat >"$home/bin/captain" <<SHIM
#!/bin/sh
export CAPTAIN_HOME="$home"
export PATH="$(dirname "$node"):\$PATH"
exec "$node" "$home/app/\$(cat "$home/current")/scripts/captain.mjs" "\$@"
SHIM
  chmod +x "$home/bin/captain"

  case ":$PATH:" in
    *":$home/bin:"*) ;;
    *)
      case "${SHELL:-}" in */zsh) rc="$HOME/.zshrc" ;; */bash) rc="$HOME/.bashrc" ;; *) rc="$HOME/.profile" ;; esac
      if ! grep -qsF "$home/bin" "$rc"; then printf '\nexport PATH="%s/bin:$PATH"  # captain\n' "$home" >>"$rc"; fi
      ;;
  esac
}

fail() {
  echo "error: $1" >&2
  exit 1
}

# Called last, so a download that is cut off runs nothing.
main
