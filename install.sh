#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

# Paths
NATIVE_HOST="$SCRIPT_DIR/host/native-host.js"
CLI="$SCRIPT_DIR/cli/tabs.js"
MANIFEST_TEMPLATE="$SCRIPT_DIR/host/tab_manager.json"

# macOS native messaging hosts directory
NATIVE_HOSTS_DIR="$HOME/Library/Application Support/Mozilla/NativeMessagingHosts"

echo "=== Firefox Tab Manager installer ==="
echo

# Make scripts executable
chmod +x "$NATIVE_HOST"
chmod +x "$CLI"
echo "Made scripts executable."

# Install native messaging manifest
mkdir -p "$NATIVE_HOSTS_DIR"
sed "s|__NATIVE_HOST_PATH__|$NATIVE_HOST|" "$MANIFEST_TEMPLATE" > "$NATIVE_HOSTS_DIR/tab_manager.json"
echo "Installed native messaging manifest to:"
echo "  $NATIVE_HOSTS_DIR/tab_manager.json"

# Symlink CLI
if [ -L "$HOME/bin/tabs" ]; then
    rm "$HOME/bin/tabs"
fi
ln -s "$CLI" "$HOME/bin/tabs"
echo "Symlinked CLI to ~/bin/tabs"

echo
echo "=== Done ==="
echo
echo "Next steps:"
echo "  1. For development: load the extension via about:debugging"
echo "     -> Load Temporary Add-on -> select $SCRIPT_DIR/extension/manifest.json"
echo
echo "  2. For permanent install: sign with web-ext and install the .xpi"
echo "     See README.md for details."
echo
echo "  3. Test it: tabs list"
