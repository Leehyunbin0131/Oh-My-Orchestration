#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

usage() {
  cat <<'EOF'
Usage: ./install.sh [OPTIONS]

Install Oh-My-Orchestration skills into ~/.claude/skills/, ~/.codex/skills/,
and each detected T3 Code Antigravity profile's config/skills/ directory.
Set T3CODE_HOME for a custom T3 Code home (default: ~/.t3).
Set GEMINI_SKILLS_DIR to install into a single directory.

Options:
  (default)       Install omo:mode, its library, and all on-demand OMO skills
  -h, --help      Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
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

  local file backup
  for file in SKILL.md models.md; do
    if [[ -f "$src_dir/$file" && -f "$dest_dir/$file" ]] && ! cmp -s "$src_dir/$file" "$dest_dir/$file"; then
      backup="$dest_dir/$file.bak.$(date +%Y%m%d%H%M%S)"
      cp "$dest_dir/$file" "$backup"
      echo "Backed up existing $name/$file to $backup"
    fi
  done

  cp -RPp "$src_dir/." "$dest_dir/"
  echo "Installed $name skill to $dest"
}

archive_legacy_director() {
  local skills_root="$1"
  local legacy="$skills_root/my-orchestration"
  local backup_dir

  if [[ -f "$legacy/SKILL.md" && -f "$legacy/library/worker.md" ]] &&
    grep -Fqx -- '# Hub-and-Spoke Director with Lazy Leaves' "$legacy/SKILL.md"; then
    backup_dir=$(mktemp -d "$skills_root/../omo-legacy.XXXXXXXX")
    mv -- "$legacy" "$backup_dir/"
    echo "Archived the previous OMO Director to $backup_dir/my-orchestration"
  fi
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

  for skill_dir in "$SCRIPT_DIR"/skills/omo-*/; do
    skill_dir="${skill_dir%/}"
    install_skill "$skills_root" "${skill_dir##*/}"
  done
  archive_legacy_director "$skills_root"
done

echo 'Run /omo:setup (Codex: $omo:setup) in T3 to choose or update local delegate models.'
