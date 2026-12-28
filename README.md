<img src="assets/icon.svg" width="64" height="64" alt="">

# Hangar, and the dot command

Shows what is on this machine, and what should be. `dot` prints an overview, `dot open` shows Hangar, a page where you keep, ignore, view or uninstall what you installed, and `dot share PORT` lets your other machines open a local port through Tailscale. Agents use `dot list --json` and the same commands; the skill that tells them how is in `~/.config/mise/agents/skills/hangar`.

The lists it reads are in `~/.config/mise`; the README there explains the workflow. This repo holds only the tool.

A list can have one beside it for a profile: `agents.work.toml` and `agents/mcp.work.toml` count only where `dot profile` says work, and there `dot apply` has mise read `config.work.toml` too.

## Work on it

```sh
vp install
vp run check    # format, lint, types and tests
vp run sandbox  # build, then open the page on a copy of your setup
vp run start    # build, then open the page with your real lists
vp run deploy   # build, then install it in ~/.local/share/dot
```

This is the `dot` branch of `dotfiles-sync`. mise writes the `main` branch, so never merge the two. The code is not in the synced folder itself: mise checks every synced version for secrets, code sets that check off, and then nothing syncs any more.

`vp run start` writes to your real lists when you click Keep or Ignore. Uninstalling an app or tool is real everywhere, also in the sandbox: Homebrew has no copy. Skills are safe to remove there.

Without a terminal, `SUDO_ASKPASS` answers the password question of Homebrew's installers. They also replace an App Store copy cleanly, as OneNote, Excel, Word and PowerPoint showed.

macOS lets a program change apps only with the App Management permission, and gives `dot` that of the app it was started from. A test with an app that `dot` or its terminal installed proves little: Itsycal, installed that way, could be moved while Rex was refused.

## Where things are

| Path | Holds |
| --- | --- |
| `src/shared` | Data types and the calls between page and command (Effect RPC) |
| `src/cli` | The command and the local server, as Effect services |
| `src/web` | The page: Solid 2 with Solid Router, Effect atoms, Solid UI on UI SDK |
| `src/web/components/ui` | Copied in by `solidui-cli`; not linted, so updates stay easy to compare |
| `bin/dot` | Starts the built command with the Node that Vite+ manages |

Linting uses Ultracite's core, Solid and Vitest presets, plus Effect's own rules. `vite.config.ts` says why some rules are off.
