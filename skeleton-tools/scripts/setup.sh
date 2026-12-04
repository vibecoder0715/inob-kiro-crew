#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

echo "=== inob (Intelligent Objects) Setup ==="

if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js is not installed. Please install Node.js >= 22.18 from https://nodejs.org/" >&2
  exit 1
fi

NODE_VER="$(node -v | sed 's/^v//')"
MAJ="${NODE_VER%%.*}"
REST="${NODE_VER#*.}"
MIN="${REST%%.*}"
if [ "$MAJ" -lt 22 ] || { [ "$MAJ" -eq 22 ] && [ "$MIN" -lt 18 ]; }; then
  echo "[ERROR] Node.js $NODE_VER detected, but >= 22.18 is required." >&2
  exit 1
fi
echo "[OK] Node.js v$NODE_VER"

echo ""
echo "Installing workspace dependencies (npm install)..."
npm install

echo ""
echo "Building core skeleton and helper tools (npm run build)..."
npm run build

echo ""
echo "Validating object assets (npm run validate:all)..."
npm run validate:all

echo ""
echo "Checking optional local services:"
if command -v curl >/dev/null 2>&1 && curl -fsS --max-time 2 http://127.0.0.1:11434/api/tags >/dev/null 2>&1; then
  echo "  [OK] Ollama is running on http://127.0.0.1:11434"
else
  echo "  [INFO] Ollama not detected on 127.0.0.1:11434 (optional: run 'ollama pull qwen3:8b' for local AI; apps still work offline)."
fi
if command -v curl >/dev/null 2>&1 && curl -fsS --max-time 1 http://127.0.0.1:9880 >/dev/null 2>&1; then
  echo "  [OK] Local TTS server detected on 127.0.0.1:9880"
else
  echo "  [INFO] GPT-SoVITS not detected on 127.0.0.1:9880 (optional: apps automatically fall back to browser Web Speech)."
fi

echo ""
echo "========================================"
echo "Setup complete!"
echo "Run either app locally from the repo root:"
echo "  Dr. Bonez:      npm run dev:bonez     (or: cd dr-bonez && npm run dev)"
echo "  Slash It Out!:  npm run dev:slash     (or: cd slash-it-out && npm run dev)"
echo "========================================"
