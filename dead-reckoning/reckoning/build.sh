#!/usr/bin/env bash
# Rebuilds the committed artifacts: data/world.bin, and pkg/ (the wasm module and its JS glue).
#
# Usage: ./build.sh [all|wasm|globe|data|test]   (default: all)
#   all    data, then wasm
#   wasm   full engine into pkg/ (committed)
#   globe  renderer half only into dev/pkg/ (git-ignored), for dev/globe.html?local
#   data   data/world.bin from Natural Earth
#   test   cargo test for the whole workspace
#
# Needs: cargo with the wasm32-unknown-unknown target (rustup target add wasm32-unknown-unknown),
# the wasm-bindgen CLI at the exact version pinned in Cargo.lock
# (cargo install wasm-bindgen-cli --version <version> --locked), plus curl and sha256sum for the data step.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

# Natural Earth sources are fetched at a pinned tag into a git-ignored cache; only the outputs are committed.
NE_TAG="v5.1.2"
NE_BASE="https://raw.githubusercontent.com/nvkelso/natural-earth-vector/${NE_TAG}/geojson"
NE_FILES=(
  "ne_50m_admin_0_countries.geojson 3e458fc036ad0a66411f2c1e6cac49c5d7bfb81cb1123bc513b22511a2b7fdeb"
  "ne_50m_lakes.geojson d350b75978b26fe839b797c2c529b2fb8f47fb3983c03f4964e36d5df9378a52"
  "ne_10m_populated_places_simple.geojson fd3fa867a320cbd5c5b6bb5bc550afeec2939fb2cef688e508007282a55ac42f"
)
CACHE="tools/cache"

die() { echo "build.sh: $*" >&2; exit 1; }

need() { command -v "$1" >/dev/null 2>&1 || die "$1 is not installed. $2"; }

build_data() {
  need cargo "Install Rust from https://rustup.rs."
  need curl "It is needed to download Natural Earth data."
  need sha256sum "It is needed to verify Natural Earth data."
  mkdir -p "$CACHE"
  local entry name sum
  for entry in "${NE_FILES[@]}"; do
    read -r name sum <<<"$entry"
    if ! echo "$sum  $CACHE/$name" | sha256sum --check --status 2>/dev/null; then
      echo "Downloading $name ($NE_TAG)"
      curl --fail --silent --show-error --location --output "$CACHE/$name" "$NE_BASE/$name"
      echo "$sum  $CACHE/$name" | sha256sum --check --status || die "$name does not match its pinned checksum."
    fi
  done
  # Written beside the target and moved into place, so a page loading during a build never reads half a file.
  local tmp="data/world.bin.tmp.$$"
  cargo run --locked --release --package geodata -- "$CACHE" "$tmp"
  mv "$tmp" data/world.bin
}

# Usage: build_wasm <out dir> [extra cargo args]
build_wasm() {
  local out="$1"
  shift
  need cargo "Install Rust from https://rustup.rs."
  need wasm-bindgen "Run: cargo install wasm-bindgen-cli --version $(crate_version) --locked"
  local want have
  want="$(crate_version)"
  have="$(wasm-bindgen --version | awk '{print $2}')"
  [[ "$want" == "$have" ]] || die "wasm-bindgen CLI is $have but the crate is pinned to $want. Run: cargo install wasm-bindgen-cli --version $want --locked"
  # Panic messages embed source paths; remapping keeps the home directory out of the committed wasm.
  RUSTFLAGS="${RUSTFLAGS:-} --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}/registry/src/=crates/" \
    cargo build --locked --release --target wasm32-unknown-unknown --package reckoning-engine "$@"
  # The output is swapped in whole, so a failed build never leaves the page with half a pkg directory.
  local tmp="$out.tmp.$$"
  rm -rf "$tmp"
  wasm-bindgen --target web --out-dir "$tmp" --remove-name-section --remove-producers-section \
    target/wasm32-unknown-unknown/release/reckoning_engine.wasm
  local old="$out.old.$$"
  rm -rf "$old"
  if [[ -e "$out" ]]; then mv "$out" "$old"; fi
  mv "$tmp" "$out"
  rm -rf "$old"
}

# The wasm-bindgen crate version recorded in Cargo.lock.
crate_version() {
  awk '/^name = "wasm-bindgen"$/ { getline; gsub(/[^0-9.]/, ""); print; exit }' Cargo.lock
}

report() {
  echo "Artifacts:"
  wc -c data/world.bin pkg/*.wasm pkg/*.js | sed 's/^/  /'
}

case "${1:-all}" in
  all) build_data; build_wasm pkg; report ;;
  wasm) build_wasm pkg; report ;;
  globe) build_wasm dev/pkg --no-default-features --features globe ;;
  data) build_data; report ;;
  test) cargo test --locked --workspace ;;
  *) die "unknown command '$1'. Use all, wasm, globe, data or test." ;;
esac
