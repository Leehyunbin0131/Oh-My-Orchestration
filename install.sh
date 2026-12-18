#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LANG_CODE="${HSTACK_LANG:-en}"
TMP_DIR=""

cleanup() {
  if [[ -n "$TMP_DIR" && -d "$TMP_DIR" ]]; then
    rm -rf -- "$TMP_DIR"
  fi
}
trap cleanup EXIT

usage() {
  cat <<'EOF'
Usage: ./install.sh [OPTIONS]

Install hstack skills into ~/.claude/skills/, ~/.codex/skills/,
and each detected T3 Code Antigravity profile's config/skills/ directory.
Set T3CODE_HOME for a custom T3 Code home (default: ~/.t3).
Set GEMINI_SKILLS_DIR to install into a single directory.
Set HSTACK_LANG=ko (or pass --lang ko) for Korean skill descriptions.
Earlier omo-* and my-orchestration installs are moved to hstack-legacy.*
next to the skills directory.

Options:
  (default)       Install hstack:mode, its library, and all on-demand hstack skills
  --lang en|ko    Language for installed skill descriptions (default: en)
  -h, --help      Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --lang)
      if [[ $# -lt 2 || -z "$2" ]]; then
        echo "Error: --lang requires a value (en or ko)" >&2
        usage >&2
        exit 1
      fi
      LANG_CODE="$2"
      shift 2
      ;;
    --lang=*)
      LANG_CODE="${1#--lang=}"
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

case "$LANG_CODE" in
  en|ko) ;;
  *)
    echo "Error: unsupported language '$LANG_CODE' (expected: en or ko)" >&2
    usage >&2
    exit 1
    ;;
esac

if [[ "$LANG_CODE" != "en" ]]; then
  TMP_DIR="$(mktemp -d)"
fi

lookup_localized_description() {
  local lang="$1"
  local target_name="$2"
  local table="$SCRIPT_DIR/templates/descriptions.$lang.tsv"
  local key val

  if [[ ! -f "$table" ]]; then
    echo "Error: description table not found at $table" >&2
    exit 1
  fi

  while IFS=$'\t' read -r key val || [[ -n "$key" ]]; do
    [[ -z "$key" || "$key" == \#* ]] && continue
    val="${val%$'\r'}"
    if [[ "$key" == "$target_name" ]]; then
      printf '%s\n' "$val"
      return 0
    fi
  done < "$table"

  echo "Error: missing $lang description for '$target_name' in $table" >&2
  exit 1
}

render_skill_md() {
  local src="$1"
  local desc="$2"
  local out="$3"
  local escaped="${desc//\\/\\\\}"
  escaped="${escaped//\"/\\\"}"
  local state="start"
  local replaced=0
  local line

  {
    while IFS= read -r line || [[ -n "$line" ]]; do
      if [[ "$state" == "start" && "$line" == "---" ]]; then
        state="fm"
        printf '%s\n' "$line"
      elif [[ "$state" == "fm" || "$state" == "fm_desc" ]]; then
        if [[ "$state" == "fm_desc" ]]; then
          if [[ "$line" == "---" ]]; then
            state="body"
            printf '%s\n' "$line"
            continue
          elif [[ "$line" == [[:space:]]* ]]; then
            continue
          else
            state="fm"
          fi
        fi
        if [[ "$line" == "---" ]]; then
          state="body"
          printf '%s\n' "$line"
        elif [[ "$line" == description:* ]]; then
          printf 'description: "%s"\n' "$escaped"
          replaced=1
          state="fm_desc"
        else
          printf '%s\n' "$line"
        fi
      else
        printf '%s\n' "$line"
      fi
    done
  } < "$src" > "$out"

  if (( replaced == 0 )); then
    echo "Error: frontmatter description not found in $src" >&2
    exit 1
  fi
}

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

  local src_skill="$src"
  if [[ "$LANG_CODE" != "en" ]]; then
    src_skill="$TMP_DIR/$name.SKILL.md"
    if [[ ! -f "$src_skill" ]]; then
      local desc
      desc="$(lookup_localized_description "$LANG_CODE" "$name")"
      render_skill_md "$src" "$desc" "$src_skill"
    fi
  fi

  mkdir -p "$dest_dir"

  local file src_file backup
  for file in SKILL.md models.md; do
    if [[ "$file" == "SKILL.md" ]]; then
      src_file="$src_skill"
    else
      src_file="$src_dir/$file"
    fi
    if [[ -f "$src_file" && -f "$dest_dir/$file" ]] && ! cmp -s "$src_file" "$dest_dir/$file"; then
      backup="$dest_dir/$file.bak.$(date +%Y%m%d%H%M%S)"
      cp "$dest_dir/$file" "$backup"
      echo "Backed up existing $name/$file to $backup"
    fi
  done

  cp -RPp "$src_dir/." "$dest_dir/"
  if [[ "$LANG_CODE" != "en" ]]; then
    cp "$src_skill" "$dest"
  fi
  echo "Installed $name skill to $dest"
}

# Print the folders this project installed under earlier names. Anything that
# does not match a bundled skill by folder and registered name is left alone.
legacy_skills() {
  local skills_root="$1"
  local legacy="$skills_root/my-orchestration"
  local skill_dir slug

  if [[ -f "$legacy/SKILL.md" && -f "$legacy/library/worker.md" ]] &&
    grep -Fqx -- '# Hub-and-Spoke Director with Lazy Leaves' "$legacy/SKILL.md"; then
    printf '%s\n' my-orchestration
  fi

  for skill_dir in "$SCRIPT_DIR"/skills/hstack-*/; do
    slug="${skill_dir%/}"
    slug="${slug##*/hstack-}"
    legacy="$skills_root/omo-$slug"
    if [[ -f "$legacy/SKILL.md" ]] && tr -d '\r' < "$legacy/SKILL.md" | grep -x -- "name: omo[:-]$slug" > /dev/null; then
      printf '%s\n' "omo-$slug"
    fi
  done
}

# Move earlier installs outside the skills directory so their commands disappear.
archive_legacy_skills() {
  local skills_root="$1"
  local names name backup_dir

  names="$(legacy_skills "$skills_root")"
  [[ -n "$names" ]] || return 0
  backup_dir="$(mktemp -d "$skills_root/../hstack-legacy.XXXXXXXX")"
  while IFS= read -r name; do
    mv -- "$skills_root/$name" "$backup_dir/"
    echo "Archived the previous $name skill to $backup_dir/$name"
  done <<< "$names"
}

if [[ -n "${GEMINI_SKILLS_DIR:-}" ]]; then
  skills_roots=("$GEMINI_SKILLS_DIR")
else
  skills_roots=("$HOME/.claude/skills" "$HOME/.codex/skills")
  if [[ -d "$HOME/.gemini/config" ]]; then
    skills_roots+=("$HOME/.gemini/config/skills")
  fi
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

  for skill_dir in "$SCRIPT_DIR"/skills/hstack-*/; do
    skill_dir="${skill_dir%/}"
    install_skill "$skills_root" "${skill_dir##*/}"
  done
  archive_legacy_skills "$skills_root"
done

echo 'Run /hstack:setup (Codex: $hstack:setup) in T3 to choose or update local delegate models.'
