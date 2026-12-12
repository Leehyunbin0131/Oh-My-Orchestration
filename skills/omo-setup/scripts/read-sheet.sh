#!/bin/sh
# Print the Oh-My-Orchestration machine sheet as UTF-8 with LF line endings.
# Adapted from t3-pstack setup-pstack/scripts/read-sheet.sh (MIT).
# See my-orchestration/library/NOTICE.md.
#
# Usage: read-sheet.sh [--path | <file>]
#   (no args)  read the machine sheet at the resolved path
#   --path     print the resolved path and exit 0
#   <file>     read <file> instead
# Exit: 0 printed, 1 missing (no sheet; silent), 2 usage,
#       3 decode error (undecodable UTF-16LE or a NUL byte),
#       4 the path exists or cannot be traversed as a readable regular file
#         (inaccessible or non-directory ancestor, directory, dangling symlink,
#         FIFO or other special file, or unreadable).
set -eu

usage() {
	printf 'usage: read-sheet.sh [--path | <file>]\n' >&2
	exit 2
}

resolve_path() {
	case "${XDG_CONFIG_HOME:-}" in
	/*)
		printf '%s/oh-my-orchestration/models.md\n' "$XDG_CONFIG_HOME"
		;;
	*)
		if [ -z "${HOME:-}" ]; then
			printf 'read-sheet.sh: HOME is not set\n' >&2
			exit 2
		fi
		printf '%s/.config/oh-my-orchestration/models.md\n' "$HOME"
		;;
	esac
}

# Strip a UTF-8 BOM from the first line and a CR from every line. awk ends
# the last line with a newline, so the output has exactly one at the end.
normalize() {
	LC_ALL=C awk 'NR == 1 { sub(/^\357\273\277/, "") } { sub(/\r$/, ""); print }'
}

case $# in
0)
	sheet=$(resolve_path)
	;;
1)
	case $1 in
	--path)
		resolve_path
		exit 0
		;;
	--*)
		usage
		;;
	-*)
		# Keep a file name that starts with "-" from reading as an option.
		sheet=./$1
		;;
	*)
		sheet=$1
		;;
	esac
	;;
*)
	usage
	;;
esac

# Distinguish an inaccessible or non-directory ancestor from a missing sheet:
# POSIX `[ -e "$sheet" ]` returns false on both ENOENT and EACCES.
# Preserve any trailing newline in an ancestor directory name.
nl='
'
check_ancestors() {
	dir=$(dirname -- "$1"; printf x)
	dir=${dir%"${nl}x"}
	while :; do
		if [ -d "$dir" ]; then
			if [ ! -x "$dir" ]; then
				printf 'read-sheet.sh: cannot access %s (directory %s is not searchable)\n' "$1" "$dir" >&2
				exit 4
			fi
		elif [ -e "$dir" ] || [ -L "$dir" ]; then
			printf 'read-sheet.sh: cannot access %s (%s is not a directory)\n' "$1" "$dir" >&2
			exit 4
		fi
		parent=$(dirname -- "$dir"; printf x)
		parent=${parent%"${nl}x"}
		[ "$parent" = "$dir" ] && break
		dir=$parent
	done
}

if [ ! -e "$sheet" ] && [ ! -L "$sheet" ]; then
	check_ancestors "$sheet"
	exit 1
fi
# -f and -r follow symlinks, so a link to a readable regular file passes.
if [ ! -f "$sheet" ]; then
	printf 'read-sheet.sh: %s is not a regular file (a directory, dangling symlink, or special file)\n' "$sheet" >&2
	exit 4
fi
if [ ! -r "$sheet" ]; then
	printf 'read-sheet.sh: %s is not readable\n' "$sheet" >&2
	exit 4
fi

# Decode into a temp file: command substitution would silently drop NUL bytes.
tmp_out=$(mktemp) || exit 3
trap 'rm -f -- "$tmp_out"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

src=$sheet
bom=$(od -An -tx1 -N2 "$sheet" | tr -d ' \t\n')
if [ "$bom" = "fffe" ]; then
	if ! iconv -f UTF-16LE -t UTF-8 "$sheet" >"$tmp_out" 2>/dev/null; then
		printf 'read-sheet.sh: %s is not valid UTF-16LE\n' "$sheet" >&2
		exit 3
	fi
	src=$tmp_out
fi
if [ "$(LC_ALL=C tr -cd '\000' <"$src" | wc -c)" -ne 0 ]; then
	printf 'read-sheet.sh: NUL byte in %s\n' "$sheet" >&2
	exit 3
fi
normalize <"$src"
