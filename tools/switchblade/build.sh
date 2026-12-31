#!/usr/bin/env bash
set -euo pipefail
repo=$(cd "$(dirname "$0")/../.." && pwd)
here="$repo/tools/switchblade"
checkout="${SWITCHBLADE_ROOT:-$repo/.work/switchblade}"
commit=c78a3e013866d88da160529ed1e8f5937efa6dfc
if [[ ! -d "$checkout/.git" ]]; then
  git clone --depth 1 --branch v0.1.29 https://github.com/anomalyco/switchblade "$checkout"
fi
[[ "$(git -C "$checkout" rev-parse HEAD)" == "$commit" ]] || { echo 'Wrong Switchblade source revision' >&2; exit 1; }
if [[ ! -x "$checkout/.toolchain/0.0.28/blood" ]]; then
  bash "$checkout/scripts/install-toolchain.sh" linux-x86_64
fi
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
git -C "$checkout" archive "$commit" src libs scripts tools/web tools/build_plugin.blood plugins LICENSE | tar -xC "$stage"
cp "$here"/adapter.blood "$stage/src/dusk_adapter.blood"
ln -s "$checkout/.toolchain" "$stage/.toolchain"
ROOT="$stage"
. "$ROOT/scripts/toolchain.sh"
. "$ROOT/scripts/web-host.sh"
ensure_std_store
out="$repo/public/assets/switchblade/0.1.29-1"
mkdir -p "$out"
build_web_host "$here/host" dusk_web "$out/runtime.wasm" --opt z --lto full
cp "$stage/LICENSE" "$out/LICENSE.txt"
for plugin in coin-flip uuid; do
  target="$out/plugins/$plugin"
  mkdir -p "$target"
  (cd "$stage" && scripts/build-plugin.sh "plugins/$plugin" -o "$target/plugin.wasm")
  cp "$stage/plugins/$plugin/switchblade.toml" "$target/"
  chmod 644 "$target/plugin.wasm"
done
sha256sum "$out/runtime.wasm"
