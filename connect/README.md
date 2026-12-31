# Dusk Connect

This optional utility runs on a computer you control. Dusk OS works without it for public packages and the built-in browser. Use Connect for general HTTP and HTTPS in Linux apps, or to carry a desktop between devices on your Tailscale network.

## Start

1. Download the matching ZIP from [Dusk Connect releases](https://github.com/nearbycoder/web-os/releases) and extract it. The binaries are unsigned. Review the source or build locally if your platform blocks the download.
2. Run **Start on this computer** for browser access on this computer only. For your phone, tablet or another computer, sign in to Tailscale first and run **Start with Tailscale** on the computer that should save your desktop. The Tailscale command line program must be on the system path, and a local Tailscale IPv4 interface is required. Use a personal, untagged device.
3. Open [Dusk OS](https://os.nearbycoder.com) and open **Remote Access** from the menu bar. Select **Use this computer** for local access. Allow local network access if your browser asks.
4. For private access, select **Sign in with Tailscale** on each device, choose the computer running Connect, then select **Use for internet & sync**. An existing Tailscale exit node takes priority for the main guest. You can use Connect for desktop sync alone when you already have an exit node.
5. Leave the utility open while using it. Press Ctrl+C in its terminal to stop. To disconnect in Dusk, choose **Stop sync** and **Use browser mirrors**.

Only the computer running Connect needs a native helper. The browser on the visiting device runs Linux and signs in to Tailscale directly. Your tailnet policy must allow TCP port 43127 from the guest to your computer. No public DNS record, port forwarding, Funnel or reverse proxy is needed.

## What moves between devices

Dusk syncs desktop layout, window order, minimization, shortcuts, Dock pins and open folders under your Linux home. You may opt in to include unsaved text drafts in non-hidden home folders. A draft is restored as a new document for you to save. The service keeps a single versioned JSON file per distribution in the OS user configuration directory under `dusk-connect/sessions`. Store only data you are comfortable saving on that machine. These files are ordinary files on disk. Use disk encryption if needed.

Linux filesystems, installed programs, terminal commands, browser page history, machine keys and live processes stay on the originating device. Save a disk backup in Settings to transfer a complete Linux disk. The x86 disk has separate controls. Desktop changes are saved in the browser first. If another computer changed the saved desktop while you were offline, Remote Access asks which version to keep. Wait for the saved status before changing devices. Stopping sync preserves the file on the computer. To delete it, stop sync on your devices and remove its JSON file.

## Network limits

- The loopback endpoint listens only on `127.0.0.1:43127` and checks the exact browser origin and Host header. It serves no sync API. Loopback is a local trust boundary. A program already running as a local user can also connect.
- The optional Tailscale endpoint listens only on your Tailscale IPv4 address. The helper verifies the actual source with `tailscale whois` and checks that both devices belong to the same Tailscale account. No authentication keys are sent to the helper. Any program on a permitted device can access the shared session. Use Tailscale access controls to limit those devices.
- Connect permits public IPv4 destinations on TCP ports 80 and 443. It resolves names on that computer, screens all results and connects to a checked numeric address. It rejects private, local, Tailscale and reserved ranges. It does not inspect TLS contents. Destination names and plain HTTP data are visible to the computer. With an exit node selected, the Tailscale client routes main-guest traffic itself.
- The built-in web view and external tabs use browser networking. Browser policies may block loopback WebSockets. Use the Tailscale route on affected devices. Choosing Connect permits Linux software to use the connection until you switch it off. Only run software you trust.

## Build from source

With Go 1.26 or newer in the `connect` directory, run the following.

```sh
go test ./...
go build -trimpath -o dusk-connect .
./dusk-connect
# Alternatively, enable sharing with your own Tailscale devices
./dusk-connect -tailnet
```

On a self-hosted site, pass `-origin https://your-host.example` to set one exact origin. Local development can use `-origin http://127.0.0.1:42971`. Disable the loopback listener with `-tailnet -local=false`. The release archives are built from the repository root with `python3 tools/package-connect.py`.

On Linux with a personal Tailscale address and a systemd user session, `tools/install-connect.sh` builds and starts the companion on login. Run `tools/install-connect.sh status` to check it or `tools/install-connect.sh stop` to disable it. Stopping keeps your saved desktops.
