#!/bin/bash
# Updates Pastel OS to the newest version on GitHub: shows what is new, downloads it and installs it.
# Your settings stay as they are. Usage: scripts/update.sh [--check]   (--check only looks)
set -euo pipefail

die() { echo "$*" >&2; exit 1; }

# Everything runs from this function: bash has read all of it before the update replaces this file.
main() {
    case "${1:-}" in
        ""|--check) ;;
        *) die "Usage: scripts/update.sh [--check]" ;;
    esac
    cd "$(dirname "$0")/.."
    command -v git >/dev/null || die "git is missing: sudo apt install git"
    [ -e .git ] || die "This folder was not made with git clone, so it cannot update itself. See Install in README.md."
    git rev-parse -q --verify '@{upstream}' >/dev/null 2>&1 || die "This copy is not on a branch that follows GitHub. Go back with: git switch main"

    echo "Looking for a new version…"
    git fetch -q || die "Could not reach GitHub. Nothing was changed."
    local old new count ver supported
    old=$(git rev-parse HEAD)
    new=$(git rev-parse '@{upstream}')
    count=$(git rev-list --count "$old..$new")
    if [ "$count" = 0 ]; then
        echo "Pastel OS is up to date ($(git log -1 --format='%h, %cs'))."
        return
    fi
    echo "New since $(git log -1 --format=%cs):"
    git log --format='  - %s' "$old..$new"
    if [ "${1:-}" = --check ]; then
        echo "Install with: scripts/update.sh"
        return
    fi

    # stop before anything changes when the update could not work here
    git merge-base --is-ancestor "$old" "$new" || die "This copy has commits of its own, so it cannot simply move forward. Nothing was changed."
    if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
        git status --short --untracked-files=no >&2
        die "You changed the files above. Put them aside with 'git stash', then update again. Nothing was changed."
    fi
    ver=$(gnome-shell --version 2>/dev/null | grep -oE '[0-9]+' | head -1 || true)
    supported=$(git show "$new:extensions/pastel-drop@pastel-os/metadata.json" | python3 -c 'import json, sys; print(*json.load(sys.stdin)["shell-version"])')
    case " $supported " in
        *" $ver "*) ;;
        *) die "The new version is for GNOME $supported; this is GNOME ${ver:-unknown}. Nothing was changed." ;;
    esac

    git merge -q --ff-only "$new" || die "The update could not be applied. Nothing was changed."
    if ! PASTEL_UPDATE=1 bash scripts/install.sh; then
        git reset -q --keep "$old"
        die "The installer stopped (see above), so the files are back at the version you had. Fix that and run scripts/update.sh again."
    fi
    echo
    echo "Updated to $(git log -1 --format='%h, %cs')."
    if git diff --quiet "$old" "$new" -- extensions; then
        echo "Restart Pastel Settings if it is open."
    else
        echo "Log out and back in to start using it."
    fi
}

main "$@"
exit
