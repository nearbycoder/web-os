#!/usr/bin/env python3
"""Cross-build the optional utility and put complete archives in artifacts/."""
import concurrent.futures
import hashlib
import os
from pathlib import Path
import subprocess
import tempfile
import zipfile

repo = Path(__file__).resolve().parent.parent
src = repo / "connect"
out = repo / "artifacts" / "connect"
out.mkdir(parents=True, exist_ok=True)
common = ["go", "build", "-trimpath", "-buildvcs=false", "-ldflags=-s -w -buildid="]
targets = [(system, cpu) for system in ("linux", "darwin", "windows") for cpu in ("amd64", "arm64")]
subprocess.run(["go", "mod", "download"], cwd=src, check=True)
mod_dir = Path(subprocess.check_output(["go","list","-m","-f","{{.Dir}}","github.com/coder/websocket"], cwd=src, text=True).strip())
go_root = Path(subprocess.check_output(["go","env","GOROOT"], cwd=src, text=True).strip())

go_license = go_root / "LICENSE"
if not go_license.exists():
    go_license = Path("/usr/share/licenses/go/LICENSE")

def pack(target):
    system, cpu = target
    exe = "dusk-connect.exe" if system == "windows" else "dusk-connect"
    archive = out / f"dusk-connect-{system}-{cpu}.zip"
    with tempfile.TemporaryDirectory() as td, zipfile.ZipFile(archive, "w") as z:
        def add(name, content, perm=0o644):
            info = zipfile.ZipInfo(f"Dusk Connect/{name}", date_time=(2026,1,1,0,0,0))
            info.create_system = 3
            info.external_attr = (0o100000 | perm) << 16
            z.writestr(info, content, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
        binary = Path(td)/exe
        subprocess.run(common+["-o", str(binary), "."], cwd=src, check=True,
                       env={**os.environ, "CGO_ENABLED":"0","GOOS":system,"GOARCH":cpu,"GOMAXPROCS":"6"})
        add(exe, binary.read_bytes(), 0o755)
        add("README.md", (src/"README.md").read_bytes())
        add("LICENSE.txt", (repo/"LICENSE").read_bytes())
        add("third-party/websocket.txt", (mod_dir/"LICENSE.txt").read_bytes())
        add("third-party/go.txt", go_license.read_bytes())
        for label, args in (("Start on this computer", ""), ("Start with Tailscale"," -tailnet")):
            if system=="windows":
                add(label+".cmd", '@echo off\r\n"%~dp0dusk-connect.exe"'+args+"\r\npause\r\n")
            else:
                ext = ".command" if system=="darwin" else ".sh"
                add(label+ext, '#!/bin/sh\ncd -P "$(dirname "$0")" || exit 1\nexec ./dusk-connect'+args+"\n",0o755)
    with zipfile.ZipFile(archive) as z:
        if z.testzip() is not None:
            raise RuntimeError(f"Bad archive {archive}")
    return hashlib.sha256(archive.read_bytes()).hexdigest()+"  "+archive.name

with concurrent.futures.ThreadPoolExecutor(4) as pool:
    checksums = "\n".join(sorted(pool.map(pack, targets)))+"\n"
(out/"SHA256SUMS").write_text(checksums)
print(checksums,end="")
