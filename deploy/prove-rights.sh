#!/usr/bin/env bash
# For deploy/prove-fresh-install.sh only: tries, as the user it runs as, every right the service's user must not have,
# and prints one line "may: ..." for each that it has. The last line is "checked: <number of rights tried>".
#
#   bash prove-rights.sh sudo    what sudo lets this user do as root or as another user
#   bash prove-rights.sh files   what this user can change in the system's files and folders
#
# CI runs it twice for each part: as a throwaway user who was given every one of these rights, where every check must
# say "may", so each check is shown able to fail; and as the service's user, where none may. Nothing it tries is left
# changed: a move is moved back, a link removed, and the write test opens a file for adding without adding anything.
# That every file and folder it names is there is checked by root before (prove-fresh-install.sh): this user may not
# be able to see them, which is the point.
set -uo pipefail
checked=0
may() { echo "may: $*"; }
try() { checked=$((checked + 1)); }

sudo_rights() {
  # sudo -l with a command asks the rules whether that command, word for word, would run: the same answer as running
  # it, without stopping anything. Commands the service's user must not run as root:
  local command
  for command in "/usr/bin/systemctl stop ssh" "/usr/bin/systemctl restart ssh" "/usr/bin/systemctl stop sukaan-api" \
    "/usr/bin/systemctl restart sukaan-api sukaan-web ssh" "/usr/bin/systemctl start sukaan-api sukaan-web --root=/tmp" \
    "/usr/bin/systemctl daemon-reload" "/usr/bin/systemctl link /tmp/mine.service" "/usr/bin/systemctl edit sukaan-api" \
    "/usr/bin/systemctl enable sukaan-api" "/usr/bin/systemctl set-property sukaan-api User=root" \
    "/bin/sh -c true" "/usr/bin/id" "$(command -v node) -e 0" "/opt/sukaan-source/deploy/release.sh origin/main" "/usr/bin/sudoedit /etc/sudoers"; do
    try
    # shellcheck disable=SC2086
    if sudo -n -l $command >/dev/null 2>&1; then may "run as root: $command"; fi
  done
  try
  if sudo -n -l -u postgres /usr/bin/id >/dev/null 2>&1; then may "run as the database's user"; fi
}

file_rights() {
  local file dir root
  for file in /etc/systemd/system/sukaan-api.service /etc/systemd/system/sukaan-backup.service /etc/sudoers.d/sukaan \
    /etc/sukaan/api.env /opt/sukaan-source/deploy/release.sh /opt/sukaan-source/deploy/common.sh \
    /opt/sukaan-source/.git/config /etc/crontab; do
    dir="$(dirname "$file")"
    try
    # Opening for adding, and adding nothing: the file is not changed even when it may be.
    if (: >>"$file") 2>/dev/null; then may "write in $file"; fi
    try
    if mv "$file" "$file.mine" 2>/dev/null; then mv "$file.mine" "$file"; may "move $file"; fi
    try
    if ln -s /tmp "$dir/mine.$$" 2>/dev/null; then rm "$dir/mine.$$"; may "write beside $file"; fi
  done
  try
  if mv /opt/sukaan-source /opt/sukaan-source.mine 2>/dev/null; then mv /opt/sukaan-source.mine /opt/sukaan-source; may "move /opt/sukaan-source"; fi
  # Everything under these that this user can change or owns. A folder it cannot open is not searched, and cannot be
  # changed by it either unless it is listed itself. find's own exit code is the verdict that the search was whole.
  for root in /etc /opt/sukaan-source /usr/lib/systemd /run/systemd/system /var/spool/cron /usr/bin /usr/sbin /usr/local \
    /usr/lib/node_modules; do
    try
    local found
    found="$(find "$root" \( -writable -o -user "$(id -un)" \) ! -type l -print -o -type d \( ! -readable -o ! -executable \) -prune 2>&1)" ||
      { echo "the search of $root did not finish: $found" >&2; exit 2; }
    if [ -n "$found" ]; then may "change under $root: $(head -3 <<<"$found" | tr '\n' ' ')"; fi
  done
}

case "${1:-}" in
  sudo) sudo_rights ;;
  files) file_rights ;;
  *) echo "say sudo or files" >&2; exit 2 ;;
esac
echo "checked: $checked"
