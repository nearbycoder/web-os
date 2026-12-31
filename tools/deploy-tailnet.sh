#!/usr/bin/env bash
# Publish a static Dusk release on the current user's Tailscale node.
# No shell API, public Funnel, host port on the LAN, or system-wide unit.
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
action=${1:-deploy}
local_port=${DUSK_LOCAL_PORT:-42973}
https_port=${DUSK_HTTPS_PORT:-8493}
root="$HOME/.local/share/dusk-os"
unit="$HOME/.config/systemd/user/dusk-os.service"
service=dusk-os.service
proxy="http://127.0.0.1:$local_port"
owner="Dusk OS static host v1 · $local_port · $https_port"
die() { printf '%s\n' "$*" >&2; exit 1; }
for p in "$local_port" "$https_port"; do
  [[ $p =~ ^[1-9][0-9]{0,4}$ ]] && (( p < 65536 )) || die "Expected numeric ports from 1 to 65535"
done
[[ $action == deploy || $action == status || $action == stop ]] || die "Usage: $0 [deploy|status|stop]"
[[ ! -L $root && ! -L $unit ]] || die "Refusing to replace a symlink"
owned=false
if [[ -e $root || -e $unit ]]; then
  [[ -f $root/.owner && "$(cat "$root/.owner")" == "$owner" ]] || die "Existing directory, unit or ports belong to another installation"
  if [[ -e $unit ]]; then grep -Fxq "# $owner" "$unit" || die "Unit is not managed by Dusk"; fi
  owned=true
fi
host=$(tailscale status --json | node -e '
  const x=JSON.parse(require("node:fs").readFileSync(0,"utf8"))
  if(x.BackendState!=="Running"||!x.Self.Online||!x.Self.DNSName)process.exit(1)
  process.stdout.write(x.Self.DNSName.replace(/\.$/,""))
') || die "Sign this host in to Tailscale first"
url="https://$host:$https_port/"
# Never repurpose another service or edit any other tailnet routes.
check_route() {
  tailscale serve status --json | node -e '
    const t=JSON.parse(require("node:fs").readFileSync(0,"utf8"))||{}
    const [port,proxy,owner,host]=process.argv.slice(1)
    const k=host+":"+port, same=s=>s.endsWith(":"+port)
    if(Object.entries(t.AllowFunnel||{}).some(([s,on])=>same(s)&&on))process.exit(1)
    const names=Object.keys(t.Web||{}).filter(same)
    if(!t.TCP?.[port]&&!names.length){console.log("free");process.exit(0)}
    const handlers=t.Web?.[k]?.Handlers
    if(owner==="true"&&t.TCP?.[port]?.HTTPS&&names.length===1&&handlers?.["/"]?.Proxy===proxy&&Object.keys(handlers).length===1)console.log("ours")
    else process.exit(1)
  ' "$https_port" "$proxy" "$owned" "$host"
}
route=$(check_route) || die "HTTPS port $https_port is already assigned. Choose a different DUSK_HTTPS_PORT."
case $action in
  status)
    [[ $route == ours ]] && systemctl --user is-active --quiet "$service" || die "Dusk is stopped"
    curl --fail --silent --show-error --max-time 15 --output /dev/null "$url"
    echo "$url"
    exit 0;;
  stop)
    [[ $owned == true ]] || die "Dusk is not installed"
    if [[ $route == ours ]]; then tailscale serve --https="$https_port" off; fi
    systemctl --user disable --now "$service"
    echo "Stopped Dusk. Kept releases, service definition and browser data."
    exit 0;;
esac
[[ -s dist/index.html && -s dist/boot-files.json && -s dist/os/linux/debian.erofs && -s dist/os/blood/bloodykernel.gz ]] || die "Build with npm run build first"
if [[ $owned == false ]]; then
  if systemctl --user cat "$service" >/dev/null 2>&1; then die "$service already exists"; fi
fi
if ! systemctl --user is-active --quiet "$service"; then
  node -e 'require("node:net").createServer().once("error",()=>process.exit(1)).listen(+process.argv[1],"127.0.0.1",function(){this.close()})' "$local_port" || die "Local port $local_port is in use"
fi
umask 077
mkdir -p "$root/releases" "$(dirname "$unit")"
printf '%s\n' "$owner" >"$root/.owner"
owned=true
release=$(mktemp -d "$root/releases/$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
mkdir "$release/tools"
cp -R dist "$release/dist"
cp tools/serve.mjs "$release/tools/"
# Make the published bundle independent of the working checkout.
old=$(readlink "$root/current" || true)
select_release() {
  ln -s "$1" "$root/pending-$$"
  mv -Tf "$root/pending-$$" "$root/current"
}
node_path=$(command -v node)
cat >"$unit.tmp-$$" <<EOF
# $owner
[Unit]
Description=Dusk OS static files on loopback

[Service]
Type=simple
Environment=PORT=$local_port
ExecStart="$node_path" "%h/.local/share/dusk-os/current/tools/serve.mjs"
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
UMask=0077

[Install]
WantedBy=default.target
EOF
mv -f "$unit.tmp-$$" "$unit"
select_release "$release"
systemctl --user daemon-reload
systemctl --user enable "$service"
if ! systemctl --user restart "$service" || ! curl --retry 4 --retry-connrefused --retry-delay 1 -fs "$proxy/boot-files.json" | cmp -s - dist/boot-files.json; then
  if [[ -n $old ]]; then select_release "$old";systemctl --user restart "$service";fi
  die "The new local server failed its release check"
fi
if [[ $route == free ]]; then
  [[ "$(check_route)" == free ]] || die "The target HTTPS port changed while preparing this release"
  tailscale serve --bg --yes --https="$https_port" "$proxy"
fi
[[ "$(check_route)" == ours ]] || die "Private Serve route could not be verified"
curl --retry 3 --max-time 30 --fail --silent --show-error "${url}boot-files.json" | cmp -s - dist/boot-files.json || die "The tailnet address did not return the new release"
echo "$url"
