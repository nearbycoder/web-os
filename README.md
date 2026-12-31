# Dusk OS

A desktop that runs on the visiting device. [unkernel](https://github.com/pithings/unkernel) runs Debian or Alpine Linux in the browser. A separate x86-64 terminal runs [Bloody Kernel](https://github.com/Ataraxy-Labs/bloodykernel) with an Alpine filesystem.

The desktop is served as static files. CPU, memory and disk storage come from the visitor's device. Each browser profile and site address has its own disks. Connections to a private Tailscale network are optional.

## Start

Open [os.nearbycoder.com](https://os.nearbycoder.com) in a current browser. Choose the full-screen button on the right of the menu bar or use **Dusk OS → Install on this device**. On an iPhone, use Safari’s **Share → Add to Home Screen**. On Android, use Chrome’s **Add to Home screen → Install**. On touch devices, tap an app to start and use the home button to return.

Right-click an icon or hold it on a touchscreen for shortcut actions. With the keyboard, focus an icon and press Shift+F10. Use F2 to rename it.

- **Settings → Session** controls desktop recovery. After refresh, Dusk reopens windows, folders, browser history, editor drafts and shell tabs. Shells start fresh. Graphical apps launched from App Center, including Linux Firefox, have a **Reopen** button in their saved spot. This starts a new process on demand. Use **Suspend Linux** before leaving to resume running processes on this device. Clearing site data removes local recovery and disks.
- **Switchblade** opens from the desktop, the search icon or Alt+Space. Find apps and home files, type an expression, or choose **Plugins → Add plugin**. Give an enabled command a desktop **Icon menu** to use it with a right-click or long press. See the [plugin guide](docs/SWITCHBLADE.md).
- **Files** and **Text Editor** work with the main Linux disk. Upload or download files explicitly. Under **Settings → Storage** you can export a backup or save boot files for offline use. A saved copy stays on that release until you choose **Update offline copy** and reload.
- **App Center** installs Linux packages and launches command-line and Wayland programs. Try `npm ping` or `npx --yes cowsay Hello` in Terminal. The first Node command downloads the runtime. Public npm reads use the device’s connection. Private registries, publishing and arbitrary guest sockets require a separate network configuration.
- **Browser** has web search, bookmarks, npm and Wikipedia results, and previews for guest web servers such as `localhost:3000`. External sites may require a device tab. **Linux Firefox** installs Firefox ESR inside Debian. For its external web traffic, use Dusk Connect, a Tailscale exit node or a trusted Wisp server.
- Choose **Browser → YouTube** to search by title. Searches open in Linux Firefox when Debian has Linux web access, or in a new device tab. Paste a YouTube video, Short, live stream or playlist link into **Browser** for the [official embedded player](https://developers.google.com/youtube/player_parameters) where supported. The YouTube homepage, search, login and videos that require a full browser can open in a device tab. With Linux web access set up, **Open in Linux Firefox** opens the address in a Debian window inside Dusk.
- **Bloody Kernel** opens a second machine with x86-64 Alpine tools. Type `exit` at the root prompt to sync and power off. Use **Exchange** with `dusk-get` and `dusk-send FILE` to transfer files. The disk has its own backup and restore controls.
- **Remote Access → Sign in with Tailscale** connects the main guest without rebooting and offers key-only SSH. Choose an exit node to route Linux internet traffic and package downloads over your tailnet. The client device must stay awake with the tab running. Opening the public address on another device starts its own machine.

## Take your desktop with you

1. Run [Dusk Connect](connect/README.md) on a computer you own using **Start with Tailscale**. This optional helper has no public endpoint. [Download builds](https://github.com/nearbycoder/web-os/releases) for Linux, Windows and macOS.
2. On each device, open **Remote Access → Sign in with Tailscale**, choose the same computer, and select **Use for internet & sync**. Use the same distribution on both. If you already use a Tailscale exit node, select **Sync desktop**.
3. Wait for the saved status before switching devices. Choose **Open tailnet desktop** when connecting another device for the first time. If both devices changed the desktop, review which copy to keep.

Dusk saves window layout, open folders, shortcuts and pins to your computer. If you enable **Include unsaved text drafts** on both devices, public home folder drafts can travel as unsaved copies. Files, credentials, installed apps, browser history and processes stay on each device. The browser keeps a recovery copy even when offline. To start offline, save boot files while connected.

Selecting a Tailscale computer routes web traffic and package downloads through it. If it disconnects, downloads wait for that route until you explicitly switch back to browser mirrors. Dusk Connect supports public IPv4 sites on ports 80 and 443. A Tailscale exit node takes precedence for the main guest. You can also use **Use this computer** with the local helper for web access without sharing desktop sessions.

## Build and host

Use Linux, Node.js 24.20 or newer, npm, curl, GNU tar, xz, fakeroot and e2fsprogs. The builder uses sparse files and needs no mounts or root. On Linux x86-64 you can set `DUSK_PORTABLE_TOOLS=1` to use pinned local copies of the disk tools.

```sh
npm ci
npm run typecheck
npm test
npm run build
npm start
```

Visit [localhost:42971](http://127.0.0.1:42971). The first build fetches pinned, verified releases. Use `npm run dev` while editing. The generated `dist/` directory is the entire runtime. Host its contents at the root of a dedicated HTTPS origin. Keep `.gz` files as binary gzip archives, serve WebAssembly as `application/wasm` and enable byte ranges. See [public/_headers](public/_headers) or [vercel.json](vercel.json) for cross-origin isolation and caching headers. Basic hosts without these headers rely on a service worker and a reload.

The linked Vercel project automatically builds changes to `main`. Merging a pull request into `main` deploys the resulting commit. There are no service credentials or server-side VM processes in the public app.

For private hosting on a Linux machine already signed in to Tailscale, run `tools/deploy-tailnet.sh` after building. It sets up a user service on loopback and Tailscale Serve over HTTPS. Check it with `tools/deploy-tailnet.sh status` and disable it with `tools/deploy-tailnet.sh stop`. This is separate from signing the guest in to a tailnet.

## Tests

Run `npm run e2e` against the local build with Playwright Chromium installed. Use `FF=1` or `WK=1` to test Firefox or WebKit. `node tests/graphical-recovery.mjs` installs Galculator inside Debian and verifies reload, restart and dismissal. Add `GRAPHICAL=1` to the Debian tailnet test to check handoff without installing software on the receiving computer. Use `GRAPHICAL=firefox` to include a fresh Firefox installation, the YouTube homepage and a second link in the same Firefox session. `node tests/portable.mjs` exercises offline startup, including the launcher. Run `node tests/switchblade.mjs debian` or `MOBILE=1 node tests/switchblade.mjs alpine` for plugin and recovery checks. Run `node tests/youtube.mjs` for browser navigation or set `YT_LIVE=1 YT_PLAY=1` to check an actual video using Chromium. In the connect directory, run `go test -race ./...` and `go vet ./...`.

For a two-device integration test, start the local build with `npm start`, then run `UNKERNEL_HEADSCALE=/path/to/headscale node tests/tailnet.mjs debian`. Repeat with `alpine`. This uses Go, Headscale 0.29.9 and a temporary userspace tailscaled on loopback. Set `UNKERNEL_TAILSCALE_DIR` if the Tailscale programs are outside /usr/bin. It exercises desktop handoff, conflicts and real package installs. Set `SKIPNET=1` to skip public downloads. Add `BULK=3` to verify three 64 MiB transfers from the isolated test computer without contacting a public server.

## Limits

The main machine supports up to 4 GiB RAM, plus optional swap. Its sparse virtual disk can grow to 1 TiB subject to the browser's storage quota and real free space. Bloody Kernel supports up to 2047 MiB RAM and a separate 64 GiB disk. Mobile defaults are smaller. Browser data can be evicted or cleared. Back up any important disks before changing browsers, domains or profiles. Treat backups as private.

Only trusted guest applications should be installed. Native hardware, graphics, networking and CPU support vary. A browser tab can be suspended by the OS. Guest programs cannot assume access to arbitrary host files or peripherals.

## License

Dusk's original code is [MIT licensed](LICENSE). Third-party software, including the kernels, operating system images, fonts and emulators, retains its respective licenses. See [third-party notices and sources](docs/NOTICES.md).
