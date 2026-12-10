#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

INSTALL_ORCH=1
INSTALL_DOCS=0

usage() {
  cat <<'EOF'
Usage: ./install.sh [OPTIONS]

Install Oh-My-Orchestration skills into ~/.claude/skills/, ~/.codex/skills/,
and each detected T3 Code Antigravity profile's config/skills/ directory.
Set T3CODE_HOME for a custom T3 Code home (default: ~/.t3).
Set GEMINI_SKILLS_DIR to install into a single directory.

Options:
  (default)       Install my-orchestration, its library, and all omo-* skills
  --with-docs     Install the core bundle and optional write-docs
  --all           Alias for --with-docs
  --docs-only     Install optional write-docs only
  -h, --help      Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --with-docs|--all)
      INSTALL_ORCH=1
      INSTALL_DOCS=1
      shift
      ;;
    --docs-only)
      INSTALL_ORCH=0
      INSTALL_DOCS=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Error: unknown option '$1'" >&2
      usage >&2
      exit 1
      ;;
  esac
done

install_skill() {
  local skills_root="$1"
  local name="$2"
  local src_dir="$SCRIPT_DIR/skills/$name"
  local src="$src_dir/SKILL.md"
  local dest_dir="$skills_root/$name"
  local dest="$dest_dir/SKILL.md"

  if [[ ! -f "$src" ]]; then
    echo "Error: source skill not found at $src" >&2
    exit 1
  fi

  mkdir -p "$dest_dir"

  if [[ -f "$dest" ]] && ! cmp -s "$src" "$dest"; then
    local backup="${dest}.bak.$(date +%Y%m%d%H%M%S)"
    cp "$dest" "$backup"
    echo "Backed up existing $name/SKILL.md to $backup"
  fi

  cp -RPp "$src_dir/." "$dest_dir/"
  echo "Installed $name skill to $dest"
}

if [[ -n "${GEMINI_SKILLS_DIR:-}" ]]; then
  skills_roots=("$GEMINI_SKILLS_DIR")
else
  skills_roots=("$HOME/.claude/skills" "$HOME/.codex/skills")
  for profile_config in "${T3CODE_HOME:-$HOME/.t3}"/userdata/providers/antigravity/*/config; do
    if [[ -d "$profile_config" ]]; then
      skills_roots+=("$profile_config/skills")
    fi
  done
fi

for skills_root in "${skills_roots[@]}"; do
  # T3 can link a profile's skills directory to a missing shared directory.
  if [[ -L "$skills_root" && ! -e "$skills_root" ]]; then
    link_target="$(readlink "$skills_root")"
    if [[ "$link_target" != /* ]]; then
      link_target="$(dirname "$skills_root")/$link_target"
    fi
    mkdir -p -- "$link_target"
  fi

  if [[ "$INSTALL_ORCH" -eq 1 ]]; then
    install_skill "$skills_root" "my-orchestration"
    for skill_dir in "$SCRIPT_DIR"/skills/omo-*/; do
      skill_dir="${skill_dir%/}"
      install_skill "$skills_root" "${skill_dir##*/}"
    done
  fi

  if [[ "$INSTALL_DOCS" -eq 1 ]]; then
    install_skill "$skills_root" "write-docs"
  fi
done
