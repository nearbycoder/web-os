# Dusk OS

A desktop that runs on the visiting device. [unkernel](https://github.com/pithings/unkernel) runs Debian or Alpine Linux in the browser. A separate x86-64 terminal runs [Bloody Kernel](https://github.com/Ataraxy-Labs/bloodykernel) with an Alpine filesystem.

The desktop is served as static files. CPU, memory and disk storage come from the visitor's device. Each browser profile and site address has its own disks. Connections to a private Tailscale network are optional.

Dusk's original code is [MIT licensed](LICENSE). Third-party software, including the kernels, operating system images, fonts and emulators, retains its respective licenses.
