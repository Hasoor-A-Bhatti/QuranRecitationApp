#!/bin/bash
set -euo pipefail

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

echo "=== Xcode Cloud post-clone: Minnatus Samee (Capacitor 8 + SwiftPM) ==="

# Ensure a working Node 22+ binary is available on Apple's cloud Mac runner.
# Download the official self-contained Node.js macOS tarball instead of Homebrew
# node@22, whose bottle can fail with mismatched Homebrew dylib versions
# (e.g. libsimdjson) on Xcode Cloud images.
NEED_NODE=1
if command -v node >/dev/null 2>&1; then
  if NODE_MAJOR="$(node -p 'parseInt(process.versions.node.split(".")[0], 10)' 2>/dev/null)" && [ "${NODE_MAJOR:-0}" -ge 22 ]; then
    NEED_NODE=0
  fi
fi

if [ "$NEED_NODE" -eq 1 ]; then
  NODE_VERSION="22.18.0"
  case "$(uname -m)" in
    arm64)
      NODE_ARCH="arm64"
      NODE_SHA256="2c12913cba67af77ded8a399df3fd91c2e7f8628c7079da40bb9ff33bf00dfc0"
      ;;
    x86_64)
      NODE_ARCH="x64"
      NODE_SHA256="9c8aa1e5ff5780b38cc1134e2263d84e2f4308eb84c02515e3af33936ca02cdc"
      ;;
    *)
      echo "Unsupported architecture: $(uname -m)" >&2
      exit 1
      ;;
  esac

  WORK_TMP="${TMPDIR:-/tmp}"
  WORK_TMP="${WORK_TMP%/}"
  NODE_DIST="node-v${NODE_VERSION}-darwin-${NODE_ARCH}"
  NODE_TARBALL="${NODE_DIST}.tar.gz"
  NODE_DIR="${WORK_TMP}/${NODE_DIST}"

  if [ ! -x "${NODE_DIR}/bin/node" ]; then
    echo "Downloading official Node.js v${NODE_VERSION} (${NODE_ARCH})..."
    TAR_PATH="${WORK_TMP}/${NODE_TARBALL}"
    curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/${NODE_TARBALL}" -o "${TAR_PATH}"
    echo "${NODE_SHA256}  ${TAR_PATH}" | shasum -a 256 -c -
    tar -xzf "${TAR_PATH}" -C "${WORK_TMP}"
    rm -f "${TAR_PATH}"
  fi

  export PATH="${NODE_DIR}/bin:$PATH"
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
