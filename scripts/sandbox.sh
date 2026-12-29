#!/bin/sh
# Opens the page on a copy of this setup, so clicks don't reach the real lists,
# which are pushed automatically. Tailscale, Homebrew and npm tools are still the
# real ones: sharing a port or uninstalling an app here does it for real. Skills,
# plugins and MCP servers are copies. Prints the address.
set -e
cd "$(dirname "$0")/.."
copy="${TMPDIR:-/tmp}/hangar-sandbox"
state=.local/state/mise/history

if [ -f "$copy/.cache/hangar/page.json" ]; then
  kill "$(jq .pid "$copy/.cache/hangar/page.json")" 2>/dev/null || true
fi
rm -rf "$copy"
mkdir -p "$copy/.config" "$copy/.claude/plugins" "$copy/.codex" \
  "$copy/.agents" "$copy/.local/state/mise" "$copy/.cache/hangar"
cp -R ~/.config/mise "$copy/.config/"
cp -R ~/.agents/skills ~/.agents/.skill-lock.json "$copy/.agents/"
cp -R ~/.claude/skills "$copy/.claude/"
cp ~/.claude/plugins/*.json "$copy/.claude/plugins/"
jq '{mcpServers}' ~/.claude.json >"$copy/.claude.json"
cp ~/.codex/config.toml "$copy/.codex/"
cp -R "$HOME/$state" "$copy/$state"
mkdir -p "$copy/.local/share"
[ ! -d ~/.local/share/t3-pstack ] ||
  cp -R ~/.local/share/t3-pstack "$copy/.local/share/"
for file in .zshrc .zshenv .zprofile .gitconfig .config/nvim .config/starship.toml; do
  [ ! -e ~/"$file" ] || cp -RL ~/"$file" "$copy/$file"
done
[ ! -d ~/.cache/hangar/icons ] || cp -R ~/.cache/hangar/icons "$copy/.cache/hangar/"
ln -s ~/.vite-plus "$copy/.vite-plus"

HOME="$copy" HANGAR_PORT=4748 ~/.vite-plus/bin/node dist/hangar.mjs open --no-browser
