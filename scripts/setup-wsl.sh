#!/usr/bin/env bash
# Vetoflux · Day 0 setup for WSL 2 (Ubuntu).
# Safe to run more than once: each step checks first and skips what is already there.
# It never reads or stores secrets. Steps that need sudo say so, and sudo asks for
# your password itself. Sign-ins (GitHub, Claude) are left for you to run.
#
# Usage:  bash scripts/setup-wsl.sh          # install + check
#         bash scripts/setup-wsl.sh --check  # only print the version check

set -euo pipefail

NODE_MAJOR=22
PYTHON_VERSION=3.12
BIN="$HOME/.local/bin"
mkdir -p "$BIN"
export PATH="$BIN:$PATH"

say()  { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
ok()   { printf '    \033[32m✓\033[0m %s\n' "$*"; }
warn() { printf '    \033[33m!\033[0m %s\n' "$*"; }
has()  { command -v "$1" >/dev/null 2>&1; }

check() {
  say "Version check"
  local tools=(git node pnpm uv python3 docker gitleaks semgrep gh claude jq)
  for t in "${tools[@]}"; do
    if has "$t"; then
      ok "$(printf '%-9s' "$t") $("$t" --version 2>/dev/null | head -n1)"
    else
      warn "$(printf '%-9s' "$t") missing"
    fi
  done
  if has uv; then ok "python ${PYTHON_VERSION} via uv: $(uv python find "$PYTHON_VERSION" 2>/dev/null || echo 'not installed')"; fi
  if has docker && ! docker info >/dev/null 2>&1; then
    warn "docker CLI found but the engine is not reachable: start Docker Desktop and enable WSL integration for this distro"
  fi
  case "$PWD" in /mnt/*) warn "You are under /mnt (Windows disk). Keep the repo in ~/code for speed.";; esac
}

if [[ "${1:-}" == "--check" ]]; then check; exit 0; fi

# 0. Must be WSL 2 Ubuntu -------------------------------------------------------
say "Checking the environment"
if ! grep -qi microsoft /proc/version; then warn "This does not look like WSL. Continuing anyway."; fi
if [[ -r /etc/os-release ]]; then . /etc/os-release; ok "Distro: ${PRETTY_NAME:-unknown}"; fi

# 1. Base packages (needs sudo) -------------------------------------------------
say "Base packages (sudo will ask for your Ubuntu password)"
PKGS=(build-essential unzip curl jq git ca-certificates gnupg)
MISSING=()
for p in "${PKGS[@]}"; do dpkg -s "$p" >/dev/null 2>&1 || MISSING+=("$p"); done
if ((${#MISSING[@]})); then
  sudo apt-get update
  sudo apt-get install -y "${MISSING[@]}"
else
  ok "already installed"
fi

# 2. Node via nvm ---------------------------------------------------------------
say "Node ${NODE_MAJOR} via nvm"
export NVM_DIR="$HOME/.nvm"
if [[ ! -s "$NVM_DIR/nvm.sh" ]]; then
  NVM_TAG=$(curl -fsSL https://api.github.com/repos/nvm-sh/nvm/releases/latest | jq -r .tag_name)
  curl -fsSL "https://raw.githubusercontent.com/nvm-sh/nvm/${NVM_TAG}/install.sh" | bash
fi
# shellcheck disable=SC1091
. "$NVM_DIR/nvm.sh"
nvm install "$NODE_MAJOR" >/dev/null
nvm alias default "$NODE_MAJOR" >/dev/null
ok "node $(node --version)"

# 3. pnpm via corepack ----------------------------------------------------------
say "pnpm via corepack"
corepack enable
corepack prepare pnpm@latest --activate >/dev/null
ok "pnpm $(pnpm --version)"

# 4. uv and Python --------------------------------------------------------------
say "uv and Python ${PYTHON_VERSION}"
if ! has uv; then curl -LsSf https://astral.sh/uv/install.sh | sh; fi
export PATH="$HOME/.local/bin:$HOME/.cargo/bin:$PATH"
uv python install "$PYTHON_VERSION"
ok "$(uv --version)"

# 5. Security tools -------------------------------------------------------------
say "gitleaks"
if ! has gitleaks; then
  GL_TAG=$(curl -fsSL https://api.github.com/repos/gitleaks/gitleaks/releases/latest | jq -r .tag_name)
  GL_VER=${GL_TAG#v}
  ARCH=$(uname -m); [[ "$ARCH" == "aarch64" ]] && ARCH=arm64 || ARCH=x64
  TMP=$(mktemp -d)
  curl -fsSL -o "$TMP/gl.tgz" "https://github.com/gitleaks/gitleaks/releases/download/${GL_TAG}/gitleaks_${GL_VER}_linux_${ARCH}.tar.gz"
  tar -xzf "$TMP/gl.tgz" -C "$TMP" gitleaks
  install -m 0755 "$TMP/gitleaks" "$BIN/gitleaks"
  rm -rf "$TMP"
fi
ok "$(gitleaks version)"

say "semgrep (uv tool)"
has semgrep || uv tool install semgrep
ok "semgrep $(semgrep --version 2>/dev/null)"

# 6. GitHub CLI (needs sudo) ----------------------------------------------------
say "GitHub CLI"
if ! has gh; then
  sudo mkdir -p -m 755 /etc/apt/keyrings
  curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg \
    | sudo tee /etc/apt/keyrings/githubcli-archive-keyring.gpg >/dev/null
  sudo chmod go+r /etc/apt/keyrings/githubcli-archive-keyring.gpg
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \
    | sudo tee /etc/apt/sources.list.d/github-cli.list >/dev/null
  sudo apt-get update && sudo apt-get install -y gh
fi
ok "$(gh --version | head -n1)"

# 7. Claude Code ----------------------------------------------------------------
say "Claude Code"
has claude || curl -fsSL https://claude.ai/install.sh | bash
ok "claude $(claude --version 2>/dev/null || echo 'installed — open a new terminal if not on PATH')"

# 8. Shell profile --------------------------------------------------------------
say "PATH in ~/.bashrc"
LINE='export PATH="$HOME/.local/bin:$PATH"'
grep -qxF "$LINE" "$HOME/.bashrc" || echo "$LINE" >> "$HOME/.bashrc"
ok "~/.local/bin is on PATH"

check

cat <<'EOF'

Next, only you can do these (they need your accounts or Windows):
  1. Docker Desktop on Windows → Settings → Resources → WSL integration → turn on Ubuntu
  2. git config --global user.name "Your Name"; git config --global user.email "you@example.com"
  3. ssh-keygen -t ed25519 -C "you@example.com"   then   gh auth login   (adds the key)
  4. claude   (sign in once with your Pro/Max account), then run: claude doctor
EOF
