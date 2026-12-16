#!/bin/bash
# Run a per-user studio and keep DSH's launch-token URL out of the shared journal.
#
# DSH prints "dsh web: <url>" once. The URL is a bearer credential for that process, so
# this wrapper writes it to ~/.rhobuilder/url (0600) and forwards every other line to the
# journal unchanged.
set -uo pipefail
umask 077

# @state:SM-LAUNCH-001
if [ -n "${STATE_DIRECTORY:-}" ]; then
  export HOME="$STATE_DIRECTORY"
  export XDG_CACHE_HOME="$STATE_DIRECTORY/.cache"
fi
url_file="${RHOBUILDER_URL_FILE:-${STATE_DIRECTORY:-$HOME}/.rhobuilder/url}"
url_dir="$(dirname "$url_file")"
mkdir -p "$url_dir"
# A launch URL belongs to one process. Remove any leftover from an earlier run before
# this process can publish its own, so a stale token is never paired with a new unit.
rm -f -- "$url_file"

"$@" 2>&1 | while IFS= read -r line; do
  case "$line" in
    "dsh web: "*)
      value=${line#dsh web: }
      # @state:SM-LAUNCH-002
      temporary=$(mktemp "$url_dir/.url.XXXXXX")
      printf '%s\n' "$value" >"$temporary"
      chmod 600 "$temporary"
      mv "$temporary" "$url_file"
      ;;
    *)
      printf '%s\n' "$line" >&2
      ;;
  esac
done

# With pipefail this is the launcher's status.
exit "$?"
