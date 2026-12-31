#!/usr/bin/env bash
# A per-user companion for Linux computers already signed in to Tailscale.
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
umask 077
root="$HOME/.local/share/dusk-connect"
service=dusk-connect.service
unit="$HOME/.config/systemd/user/$service"
owner='Dusk Connect user service v1'
die(){ printf '%s\n' "$*" >&2; exit 1; }
action=${1:-install}
[[ $action == install || $action == stop || $action == status ]] || die "Usage: $0 [install|status|stop]"
[[ ! -L $root && ! -L $unit ]] || die "Refusing to replace a symlink"
if [[ -e $root || -e $unit ]]; then
  [[ -f $root/.owner && "$(cat "$root/.owner")" == "$owner" ]] || die "Existing installation is not managed by this script"
  if [[ -e $unit ]]; then grep -Fxq "# $owner" "$unit" || die "Unrecognized user service"; fi
elif [[ $action != install ]]; then
  die "Dusk Connect has not been installed"
elif systemctl --user cat "$service" >/dev/null 2>&1; then
  die "$service already exists"
fi
if [[ $action == stop ]]; then
  systemctl --user disable --now "$service"
  echo "Stopped Dusk Connect. Kept saved desktops."
  exit 0
fi
ip=$(tailscale ip -4) || die "Sign this computer in to Tailscale first"
[[ $ip =~ ^100\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "A Tailscale IPv4 interface is required"
check(){
  systemctl --user is-active --quiet "$service" &&
    curl --noproxy '*' --silent --fail --max-time 10 --retry 3 --retry-delay 1 --retry-connrefused \
    -H "X-Dusk-Client: 1" "http://$ip:43127/v1/ready" | grep -q '"service":"dusk-connect"'
}
if [[ $action == status ]]; then
  check || die "Dusk Connect is unavailable"
  echo "Dusk Connect is running for this Tailscale user."
  exit 0
fi
if ! systemctl --user is-active --quiet "$service"; then
  python3 - "$ip" <<'PY'
import socket, sys
for host in ("127.0.0.1", sys.argv[1]):
    with socket.socket() as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        s.bind((host, 43127))
PY
fi
mkdir -p "$root" "$(dirname "$unit")"
printf '%s\n' "$owner" >"$root/.owner"
stage=$(mktemp -d "$root/build.XXXXXX")
trap 'rm -rf -- "$stage"' EXIT
(cd connect && go test ./... && CGO_ENABLED=0 go build -trimpath -buildvcs=false -ldflags='-s -w -buildid=' -o "$stage/dusk-connect" .)
cat >"$stage/unit" <<EOF
# $owner
[Unit]
Description=Dusk Connect for the browser and your Tailscale devices
After=network-online.target

[Service]
Type=simple
ExecStart="%h/.local/share/dusk-connect/dusk-connect" -tailnet
Restart=on-failure
RestartSec=10
UMask=0077
NoNewPrivileges=true

[Install]
WantedBy=default.target
EOF
if [[ -f $root/dusk-connect && -f $unit ]]; then
  cp "$root/dusk-connect" "$stage/previous"
  cp "$unit" "$stage/old-unit"
fi
mv -f "$stage/dusk-connect" "$root/dusk-connect"
mv -f "$stage/unit" "$unit"
systemctl --user daemon-reload
systemctl --user enable "$service"
if ! systemctl --user restart "$service" || ! check; then
  if [[ -f $stage/previous ]]; then
    mv -f "$stage/previous" "$root/dusk-connect"
    mv -f "$stage/old-unit" "$unit"
    systemctl --user daemon-reload
    systemctl --user restart "$service"
  else
    systemctl --user disable --now "$service"
  fi
  die "Dusk Connect could not verify your local Tailscale identity. Check journalctl --user -u $service."
fi
echo "Dusk Connect is ready. Open Remote Access in Dusk and choose this computer."
