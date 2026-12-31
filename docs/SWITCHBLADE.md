# Switchblade in Dusk

Click **Switchblade** or the top bar search icon, or press **Alt+Space**. **Ctrl+Space** also works when your device lets the browser handle it. Type an app, a folder, a visible filename from Home or a calculation such as `sqrt(49)`. Use the arrow keys and Enter, or tap a result. Escape goes back.

The launcher uses [Switchblade 0.1.29](https://github.com/anomalyco/switchblade/tree/c78a3e013866d88da160529ed1e8f5937efa6dfc) compiled to WebAssembly. Dusk supplies the window, Linux integration and permission prompts. The device runs it locally, including offline after **Settings → Storage → Save for offline use**. Try **Flip a Coin** and **Generate UUIDs** to see the two included plugins. When a command produces text, use **Copy** to put it on the device clipboard.

## Install your first plugin

1. Open **Switchblade → Plugins → Add plugin**. Edit the example or choose `switchblade.toml` and, if the plugin needs one, its `.wasm` file. You can select both together.
2. Choose **Review plugin**. Check the permissions, destinations, programs and arguments. Only enable code you trust.
3. Choose **Install & enable**. Expand the plugin and select a command to try it. You can also find it by name in search.
4. For a shortcut, use **Icon menu** next to the command. Pick an icon such as **Home**, then right-click or long-press that icon. **Shift+F10** opens the same menu with the keyboard. Choose **None** to remove the shortcut.

Here is a complete `switchblade.toml` to paste into the editor.

```toml
schema = 1
slug = "desk-tools"
title = "Desk tools"

[[commands]]
name = "disk"
title = "Show disk space"
argv = ["df", "-h", "/data"]

[[commands]]
name = "wiki"
title = "Search Wikipedia"
url = "https://en.wikipedia.org/wiki/Special:Search?search={arg}"
arg = "Search term"
```

Select **Show disk space**. Inspect the command and choose **Run in Linux** to open a terminal with the result. **Search Wikipedia** asks for a term, encodes it into the URL and shows the link for you to open in a device tab.

## From Terminal

These commands are available in the main Debian or Alpine guest.

```sh
switchblade
switchblade hello.sh
switchblade calc "6 * 7"
switchblade ext
switchblade ext list
switchblade ext path
```

The last command prints `~/.config/switchblade/extensions` as an absolute path. You can create a folder there that matches your plugin's slug, put `switchblade.toml` and any declared WebAssembly file inside it, then use **Plugins → Refresh plugins**. New and changed files start disabled until you approve that version. Installing through the editor stages and checks a new directory before swapping it into place.

The bundled files live under `~/.local/share/switchblade/dusk/0.1.29-1/`. User extensions take a separate path so updates to Dusk leave them alone. **Remove** moves a custom plugin into `~/.local/share/switchblade/dusk/removed/`. This directory also holds previous versions from updates. Disabling a plugin removes its icon menu shortcuts. Private plugin data lives in `~/.local/share/switchblade/dusk/stores/` and is scoped to the plugin and the approved version.

## Compatibility and permissions

- [Schema 1 extensions](https://github.com/anomalyco/switchblade/blob/v0.1.29/docs/EXTENSIONS.md) can open HTTP or HTTPS links or supply an argument list for a Linux program. One explicit prompt is supported. Dusk passes each argument separately and asks before launching the program. A program, including an interpreter or shell named in a manifest, runs with your Linux user's permissions. Review its full arguments.
- [Schema 2 plugins](https://github.com/anomalyco/switchblade/blob/v0.1.29/docs/PLUGINS.md) use the Switchblade ABI 1 interpreter. Dusk supports commands with text output, lists, grids, text details and inline results. Inline commands open explicitly. The host can show a message, display text for copying and save plugin-specific key/value data. A worker enforces an execution timeout in addition to the interpreter's instruction budget. Closing the command ends its worker.
- Clipboard reads, automatic paste, selected text, direct plugin network requests, secrets, forms, widgets, background hooks, AI and macOS integrations are unavailable. A confirmed Linux command uses the Linux network settings and can read or modify Linux files.
- Use lowercase letters, numbers, hyphens and underscores for slugs and command names. Begin with a letter or number. Use up to 64 characters per name, 64 commands per plugin, 32 custom plugins, 64 KiB per manifest and 1 MiB per WebAssembly file. Plugin storage has a 128 KiB data budget. There are up to four plugin actions per icon and 18 total.
- **Settings → Session** recovers searches and unfinished manifest edits on this device. Reattach any newly selected WebAssembly file after a refresh. Dusk never restarts a plugin action on refresh. Tailscale desktop sync shares the window layout only for Switchblade. Plugin code, drafts, permissions, icon assignments and data stay local. Use a Linux disk backup before clearing site data.

## Rebuild and test

The compiled runtime, sample plugins and [license](../public/assets/switchblade/0.1.29-1/LICENSE.txt) are in the repository. Ordinary site builds use these files. On Linux x86-64, run `tools/switchblade/build.sh` to regenerate them. The script checks out the pinned upstream tag, installs the verified Blood 0.0.28 toolchain when needed, stages the upstream sources with the [Dusk adapter](../tools/switchblade/adapter.blood) and builds the [worker interface](../tools/switchblade/host). To use an existing checkout, set `SWITCHBLADE_ROOT` to the pinned source directory.

```sh
npm run typecheck
npm test
npm run build
node tests/switchblade.mjs debian
MOBILE=1 node tests/switchblade.mjs alpine
node tests/portable.mjs
```

The browser tests use Playwright. Set `FF=1` or `WK=1` to run the launcher checks with Firefox or WebKit.
