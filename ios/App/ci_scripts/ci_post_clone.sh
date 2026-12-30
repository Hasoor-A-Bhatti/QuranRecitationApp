#!/bin/bash
set -euo pipefail

export HOMEBREW_NO_AUTO_UPDATE=1
export HOMEBREW_NO_INSTALL_CLEANUP=1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

echo "=== Xcode Cloud post-clone: Minnatus Samee (Capacitor 8 + SwiftPM) ==="

# Ensure Node 22+ is available on Apple's cloud Mac runner
NEED_NODE=1
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -p 'parseInt(process.versions.node.split(".")[0], 10)')"
  if [ "$NODE_MAJOR" -ge 22 ]; then
    NEED_NODE=0
  fi
fi

if [ "$NEED_NODE" -eq 1 ]; then
  echo "Installing node@22 via Homebrew..."
  brew install node@22
  NODE_PREFIX="$(brew --prefix node@22)"
  export PATH="$NODE_PREFIX/bin:$PATH"
fi

echo "Using node $(node -v), npm $(npm -v)"

REPO_ROOT="${CI_PRIMARY_REPOSITORY_PATH:-$(cd "$(dirname "$0")/../../.." && pwd)}"
cd "$REPO_ROOT"
echo "Repository root: $(pwd)"

# 1. Install JS dependencies (also provides local node_modules/@capacitor/* packages for CapApp-SPM)
echo "Running npm ci..."
npm ci

# 2. Typecheck + build Vite bundle (dist/)
echo "Running npm run build..."
npm run build

# 3. Sync dist/ and public/data/ into ios/App/App/public/ and generate Capacitor config files
echo "Running npx cap sync ios..."
npx cap sync ios

echo "=== Xcode Cloud post-clone complete ==="
