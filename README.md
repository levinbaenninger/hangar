<img src="assets/icon.svg" width="64" height="64" alt="">

# Hangar

See what is installed on your machines, and decide what stays.

Over time a computer collects apps, command line tools, agent skills and MCP servers that no dotfiles repo knows about. Hangar compares what is installed with your lists. For everything else it asks: keep, ignore or uninstall? What you keep goes on a list, and your next machine gets it too.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/today-dark.png">
  <img src="assets/today-light.png" alt="Hangar's Today page. One tool is missing, and four things wait for a decision.">
</picture>

It is a command, `hangar`, with a page that runs only on your own machine.

```sh
hangar                # what is missing or undecided
hangar open           # the same on a page, where you can decide
hangar add jq         # put it on the list
hangar ignore vlc     # stop reporting it
hangar remove vlc     # uninstall it and take it off the list
hangar apply          # install what the lists want
hangar share 5173     # let your other machines open a local port, through Tailscale
```

## What it covers

- **Apps and command line tools** from [Homebrew](https://brew.sh). It can also hand over apps you downloaded yourself.
- **For coding agents:** skills, Claude Code plugins, and the MCP servers of Claude Code and Codex.
- **npm tools** installed with [Vite+](https://viteplus.dev).
- **Dotfiles** that [mise](https://mise.jdx.dev/dotfiles.html) tracks and syncs: what is tracked, and whether edits get pushed.
- **Machines** on your [Tailscale](https://tailscale.com) network: which are online, whose key expires, and which ports they share.

You need macOS or Linux, also in WSL, with Homebrew. The rest is optional: without Tailscale or mise, for example, that part stays empty or says why. One thing to know: when your lists name a skill, a Claude plugin or an MCP server and Claude Code is not there, `hangar apply` installs it with Anthropic's own script.

Hangar is young and made for one person's setup first. Expect rough edges.

## Install

```sh
mkdir -p ~/.local/bin
curl -fsSL https://raw.githubusercontent.com/levinbaenninger/hangar/main/bin/hangar -o ~/.local/bin/hangar
chmod +x ~/.local/bin/hangar
hangar
```

`~/.local/bin` has to be on your `PATH`. The first start builds Hangar in `~/.local/share/hangar`. It installs Vite+ in `~/.vite-plus` if you don't have it. `hangar update` updates Hangar later.

## Your lists

They are plain files in `~/.config/mise`, so they fit into the dotfiles mise syncs. You can edit them by hand. None of them has to exist: the first thing you keep creates its list.

| File | Holds |
| --- | --- |
| `Brewfile` | Apps and tools. The comment above a block is its heading in Hangar. |
| `agents.toml` | Skills, Claude plugins, npm tools, and what to ignore |
| `agents/mcp.toml` | MCP servers |
| `shares.toml` | Ports each machine shares |
| `config.toml` | mise's own file, which says what dotfiles it tracks |
| `hooks/after-apply`, `hooks/after-update` | Scripts of your own that `hangar apply` and `hangar update` run last |

```toml
# agents.toml
[skills] # for Claude Code and Codex: name = "GitHub repo"
improve = "shadcn/improve"

[codex-skills] # for Codex only

[claude-plugins] # "plugin@marketplace" = "repo of the marketplace"

[plugin-folders] # plugins another program loads: "folder" = "repo"

[npm] # name = "why"
vercel = "deploys things"

[ignore] # name = "why"
vlc = "came with the machine"
```

### Different machines

Say what a machine is for with `hangar profile work`. Then `hangar assign figma --to work` wants an app only there. `agents.work.toml`, `agents/mcp.work.toml` and mise's `config.work.toml` count only on those machines too.

The Brewfile is Ruby, so `if OS.mac?` works as well. Hangar shows what is meant for other machines, with a label.

## Safety

- The page is served to `127.0.0.1` only, and only that page can call the server.
- Nothing is uninstalled unless you say so. `hangar remove` doesn't ask again, the page does.
- Hangar hides values that look like secrets in MCP servers. Still, never put a secret into a list that gets synced.
- On a Mac, uninstalling or moving an app needs the App Management permission for the app you started `hangar` from, such as your terminal.

## For agents

`hangar list --json` says everything Hangar knows, and every command works without the page.

## Work on it

```sh
vp install
vp run check    # format, lint, types and tests
vp run demo     # the page with made-up data
vp run sandbox  # the page on a copy of your own setup
vp run deploy   # build and install it for yourself
```

In the sandbox your lists are copies, but Homebrew, Tailscale and npm tools are the real ones. Uninstalling an app there uninstalls it.

| Path | Holds |
| --- | --- |
| `src/shared` | Types, and the calls between page and command (Effect RPC) |
| `src/cli/commands` | What you type in a terminal |
| `src/cli/kinds` | What is special about apps, tools, skills, plugins, MCP servers and npm tools. Start here to add another kind. |
| `src/cli/lists` | Reads and edits the lists, and keeps your comments and order |
| `src/cli/homebrew`, `mac`, `agents`, `network` | What each of these says about the machine |
| `src/cli/server` | Serves the page |
| `src/web` | The page, one folder per feature: Solid 2, Effect atoms, Solid UI |
| `src/web/components/ui` | Copied in by `solidui-cli` and not linted, so updates stay easy to compare |

## License

[MIT](LICENSE)
