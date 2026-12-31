# Work of others

This kernel was written from scratch, and no Linux source was copied. We searched the main folders of Linux 7.3 and the Linux Test Project for phrases of eight words that are also in this repository. The test project had none. What we know to be the same as in Linux is listed here, and it is there on purpose.

## The same as in Linux, because programs read it

| What | Where in `kernel/` |
|---|---|
| Numbers and layouts: system calls, flags, errors, structures | everywhere |
| Table headings and field names in `/proc` and `/sys`, such as those of `/proc/net/tcp`, `/proc/net/dev`, `/proc/net/route` and `/proc/sysvipc/shm` | `src/proc.blood`, `src/procdata.blood`, `src/procmore.blood`, `src/ipc.blood`, `src/packet.blood` |
| Messages of the check for eBPF programs, such as "R1 unbounded memory access, make sure to bounds check any such access". Tools look for these words | `src/bpf.blood` |
| Formats of the events in tracefs | `src/tracefs.blood` |
| Lines in the kernel's log when memory runs out | `src/spent.blood`, `src/limits.blood` |
| The names of the build settings in `/proc/config.gz` | `src/config.blood`, `x86/config.sh` |
| 769 settings below `/proc/sys` with their values, recorded from a running Linux 6.17 | `src/procdata.blood` |
| The 40 weights of the nice values, from 88761 for -20 to 15 for 19 | `src/turns.blood` |

The weights are Linux's own numbers. They follow a rule, 1024 for nice 0 and about 1.25 times as much for each step, but Linux's values are up to 1.7% away from it. Programs can read them back through `cpu.weight` and `cpu.weight.nice` of a control group. With values computed from the rule, 16 of the 40 answers there would differ from Linux's, so the numbers are kept as they are.

`tests/linux` holds what our own test programs printed on a running Linux 6.18.

## Other projects

| What | Where | License |
|---|---|---|
| Blood's standard library and runtime | not in the source, but built into `out/bloodykernel` | MIT, Copyright (c) 2026 Anomaly |
| The numbers of system calls on x86-64 and arm64, from the lists in musl | `kernel/x86/calls.blood` | MIT, Copyright (c) 2005-2020 Rich Felker and others |

Written from public standards: ChaCha20 (RFC 8439), BLAKE2s (RFC 7693), TCP (RFC 5961, 6298, 6675, 7323, 9438), VXLAN (RFC 7348), HKDF (RFC 5869), XChaCha20 (draft-irtf-cfrg-xchacha), the [WireGuard paper](https://www.wireguard.com/papers/wireguard.pdf), LZ4, xz, ext4, FAT, squashfs, virtio.

The disks that `tools/disk.sh` makes contain Alpine or Ubuntu with their own programs and licenses. They are not part of this repository. If you pass such a disk on, their licenses apply to you.

## Blood's license

Parts of Blood's standard library and runtime are inside every kernel you build. Some of that follows the work of others, such as Zstandard, libdeflate and the Unicode tables. Blood's `THIRD-PARTY-NOTICES.md` names them, and our releases carry a copy in `licenses/`. Blood itself comes with this notice:

```
MIT License

Copyright (c) 2026 Anomaly

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## musl's license

```
Copyright © 2005-2020 Rich Felker, et al.

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```
