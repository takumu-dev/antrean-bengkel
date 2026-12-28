#!/bin/sh
# Runs all checks on one commit, in a clean copy. Files that are not in the commit cannot hide a
# failure.
#   scripts/check-commit.sh [commit]           runs the checks, and remembers a pass
#   scripts/check-commit.sh [commit] --report  also shows the result on GitHub as "Local checks"
set -eu
# Git sets variables for its hooks. They would point the commands below to the wrong repository.
unset $(git rev-parse --local-env-vars)
cd "$(dirname "$0")/.."

report=false
name=HEAD
for argument in "$@"; do
  case "$argument" in
    --report) report=true ;;
    *) name=$argument ;;
  esac
done
commit=$(git rev-parse --verify "$name^{commit}")
passed="$(git rev-parse --absolute-git-dir)/passed-checks"

# "set -e" has no effect in a function that an "if" calls, so each step has its own "&&".
run_checks() {
  cache=${XDG_CACHE_HOME:-$HOME/.cache}/antrean-bengkel
  mkdir -p "$cache" && copy=$(mktemp -d "$cache/check.XXXXXX") || return 1
  trap 'rm -rf "$copy"' EXIT
  trap 'exit 1' INT TERM
  git clone --quiet --no-checkout . "$copy" &&
    git -C "$copy" checkout --quiet --detach "$commit" &&
    pnpm --dir "$copy" install --frozen-lockfile &&
    pnpm --dir "$copy" run check &&
    echo "$commit" >>"$passed"
}

show() {
  [ "$report" = true ] || return 0
  gh api --silent "repos/{owner}/{repo}/statuses/$commit" \
    -f context="Local checks" -f state="$1" -f description="$2"
}

if grep -qxF "$commit" "$passed" 2>/dev/null; then
  echo "All checks passed before for $commit."
elif ! run_checks; then
  show failure "A check failed"
  echo "A check failed for $commit." >&2
  exit 1
fi
show success "Format, types, static analysis and all tests passed"
