#!/bin/bash
# Create bootable x86 volumes from a stock Alpine minirootfs. No mount / root.
set -euo pipefail
# Vercel and some distribution build jobs already run under fakeroot.
# A nested fakeroot exits before the image can be built.
as_owner=()
if [[ -z ${FAKEROOTKEY:-} && $(id -u) != 0 ]]; then as_owner=(fakeroot); fi
for tool in "${as_owner[@]}" mkfs.ext4 e2fsck node; do
  command -v "$tool" >/dev/null || { echo "Install $tool to prepare the x86 disk" >&2; exit 1; }
done
base=$(realpath "$1")
out=$(realpath -m "$2")
shift 2
tmp=$(mktemp -d .work/blood-disk.XXXXXXXX)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/root"
"${as_owner[@]}" bash -euo pipefail -c '
  tar xf "$1" -C "$2/root"
  cd "$2"
  mkdir -p root/{sys,proc,dev,run,tmp,root}
  install -m 755 "$3/init" root/sbin/dusk
  for f in dusk-get dusk-send; do
    install -D -m 755 "$3/$f" "root/usr/local/bin/$f"
    chown 0:0 "root/usr/local/bin/$f"
  done
  for cmd in node npm npx; do
    install -D -m 755 "$3/node" "root/usr/local/bin/$cmd"
    chown 0:0 "root/usr/local/bin/$cmd"
  done
  printf "registry=http://npm.dusk.internal/\naudit=false\nupdate-notifier=false\nfund=false\nomit-lockfile-registry-resolved=true\n" >root/etc/dusk-npmrc
  chown 0:0 root/etc/dusk-npmrc
  shift 3
  printf "nameserver 10.0.2.3\n" >root/etc/resolv.conf
  printf "127.0.0.1 localhost blood\n" >root/etc/hosts
  printf "http://dl-cdn.alpinelinux.org/alpine/v3.24/%s\n" main community >root/etc/apk/repositories
  for f in root/etc/{resolv.conf,hosts,apk/repositories} root/sbin/dusk; do chown 0:0 "$f"; done
  for size in "$@"; do
    truncate -s "$size"M "$size".ext4
    density=16384
    if (( size >= 16384 )); then density=65536; fi
    mkfs.ext4 -i "$density" -q -L DuskBlood -F -b 4096 -I 256 -O ^orphan_file,^metadata_csum_seed -d root "$size".ext4
    e2fsck -fn "$size".ext4
  done
' -- "$base" "$tmp" "$(realpath guest/blood)" "$@"
for size in "$@"; do
  node tools/sparse.mjs "$tmp/$size.ext4" >"$tmp/$size.gz"
  mv "$tmp/$size.gz" "$out/alpine-$size.disk.gz"
done
