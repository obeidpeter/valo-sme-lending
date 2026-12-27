#!/usr/bin/env bash
# Root-only activation from a verified build. No database changes or automatic schema rollback.
set -euo pipefail
umask 022
unset PILOT_PROBE_PORT VALO_TLS_PORT
[[ $EUID == 0 && $# == 3 && -f $1 && $2 =~ ^[a-f0-9]{64}$ && $3 =~ ^[a-z0-9][a-z0-9.-]+[a-z0-9]$ ]] || {
  echo "Usage as root: bash deploy/activate.sh release.tar.gz TRUSTED_SHA256 pilot.example.test" >&2
  exit 2
}
root=/opt/valo
install -d -m 0755 "$root" "$root/releases"
exec 9>"$root/activate.lock"
flock -n 9 || { echo 'Another deployment is in progress.' >&2; exit 1; }
work=$(mktemp -d "$root/.activate.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cp -- "$1" "$work/archive"
echo "$2  $work/archive" | sha256sum --check --status || { echo 'Release digest mismatch.' >&2; exit 1; }
nginx -t
mkdir "$work/app"
tar --extract --gzip --file="$work/archive" --directory="$work/app" --no-same-owner --no-same-permissions
[[ -f "$work/app/backend/server.mjs" && -d "$work/app/backend/migrations" ]]
release="$root/releases/$2-${work##*.}"
mv -T "$work/app" "$release"
if [[ -L "$root/current" ]]; then echo "Previous release: $(readlink "$root/current")"; fi
ln -s "$release" "$work/current"
mv -Tf "$work/current" "$root/current"

# The unit's ExecStartPre checks the hardened configuration and exact schema before binding.
if systemctl restart valo-pilot.service; then
  for attempt in {1..15}; do
    if curl -q --noproxy '*' -fsS --max-time 2 http://127.0.0.1:8767/readyz -o /dev/null 2>/dev/null; then
      if bash "$(dirname "$0")/smoke.sh" "$3"; then
        echo "Ready: $release"
        exit 0
      fi
      break
    fi
    sleep 1
  done
fi
systemctl stop valo-pilot.service
echo 'Pilot stopped after failed activation. Keep ingress closed and follow the rollback guide.' >&2
exit 1
