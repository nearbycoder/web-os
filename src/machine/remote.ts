// Only single, unadorned OpenSSH Ed25519 public keys are accepted.
// Decode the two SSH wire strings as well as checking the printable form.
// Comments are discarded and options (forced commands, forwarding) rejected.
export function publicKey(value:string) {
  const match=/^ssh-ed25519[ \t]+([A-Za-z0-9+/]{68})(?:[ \t]+[^\r\n\0]*)?$/.exec(value.trim())
  if(match?.[1]) {
    const bytes=atob(match[1])
    if(bytes.startsWith("\0\0\0\x0bssh-ed25519\0\0\0\x20")&&bytes.length===51)
      return "ssh-ed25519 "+match[1]
  }
  throw Error("Use one Ed25519 public key from the .pub file, beginning with ssh-ed25519. Never paste a private key.")
}

export function tailnetAddress(ip:string) {
  const octets=ip.split(".")
  return octets.length===4&&octets.every(n=>String(Number(n))===n&&Number.isInteger(+n)&&+n>=0&&+n<=255)&&
    octets[0]==="100"&&Number(octets[1])>=64&&Number(octets[1])<128
}

// A standalone, unprivileged guest service. Keep its keys separate from the
// user's normal SSH config. The home and host key persist, authorization is
// removed on Stop. Check /proc before trusting a PID left by a previous boot.
const common=String.raw`set -eu
umask 077
[ "$(id -un)" = user ] || { echo 'SSH requires the standard Linux user account.' >&2; exit 1; }
dir="$HOME/.config/dusk-ssh"
is_server() {
  case "$1" in ''|*[!0-9]*) return 1;;esac
  [ -r "/proc/$1/comm" ] && [ "$(cat "/proc/$1/comm")" = dropbear ] &&
    tr '\000' '\n' <"/proc/$1/cmdline" | grep -Fxq "$dir/server.pid"
}
running() {
  [ -f "$dir/server.pid" ] && is_server "$(cat "$dir/server.pid")"
}
status() {
  if running; then
    cat "$dir/address"
    dropbearkey -y -f "$dir/host-ed25519" | awk '/Fingerprint:/{print $2}'
  fi
}
`
export const sshStatus=common+"status"
export const sshStart=common+String.raw`
if running; then echo "SSH is running. Stop it before changing keys." >&2; exit 1; fi
ip -4 addr show tailscale0 | grep -Fq "inet $1/" || { echo "Wait for Linux to get its Tailscale address, then try again." >&2; exit 1; }
[ ! -L "$dir" ] || exit 1
mkdir -p "$dir"
chmod 700 "$dir"
cd "$dir"
rm -f authorized_keys server.pid address startup.log
if [ ! -f host-ed25519 ]; then dropbearkey -t ed25519 -f host-ed25519 >/dev/null; fi
cat > authorized_keys
printf '%s\n' "$1" > address
dropbear -s -w -j -k -G user -p "$1:2222" -D "$dir" -P "$dir/server.pid" -r "$dir/host-ed25519" </dev/null >startup.log 2>&1 || {
  rm -f authorized_keys; cat startup.log >&2; exit 1;
}
for i in 1 2 3 4 5 6 7 8 9 10; do
  if running; then status; exit 0; fi
  sleep 0.1
done
rm -f authorized_keys
cat startup.log >&2; echo "Could not start the SSH listener on this address." >&2; exit 1`

export const sshStop=common+String.raw`
[ -d "$dir" ] && [ ! -L "$dir" ] || exit 0
rm -f "$dir/authorized_keys"
if running; then kill "$(cat "$dir/server.pid")" 2>/dev/null || :; fi
# Disconnect existing transports too, leaving unrelated guest servers alone.
for d in /proc/[0-9]*; do
  pid=$(basename "$d")
  if is_server "$pid" 2>/dev/null; then kill "$pid" 2>/dev/null || :; fi
done
if running; then sleep 0.2; fi
if running; then echo "The SSH process is still stopping." >&2; exit 1; fi
rm -f "$dir/server.pid" "$dir/address"`

export function readService(text:string) {
  const [ip="",fingerprint=""]=text.trim().split("\n")
  return tailnetAddress(ip)?{ip,fingerprint}:null
}
