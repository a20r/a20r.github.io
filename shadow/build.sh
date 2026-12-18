#!/bin/sh
# Builds the wasm engine and copies it next to the page.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
target_dir=${CARGO_TARGET_DIR:-"$here/engine/target"}

cd "$here/engine"
cargo build --release --target wasm32-unknown-unknown -p umbra

built="$target_dir/wasm32-unknown-unknown/release/umbra.wasm"
out="$here/umbra.wasm"

# wasm-opt is optional. The feature list matches the default wasm features of the Rust toolchain, no SIMD.
if command -v wasm-opt >/dev/null 2>&1 && wasm-opt -O3 \
    --enable-bulk-memory --enable-mutable-globals --enable-nontrapping-float-to-int \
    --enable-sign-ext --enable-multivalue --enable-reference-types \
    "$built" -o "$out.tmp" 2>/dev/null; then
  mv "$out.tmp" "$out"
else
  rm -f "$out.tmp"
  cp "$built" "$out"
fi

ls -l "$out"
