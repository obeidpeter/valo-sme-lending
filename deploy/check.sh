#!/usr/bin/env bash
# Run with no secrets or privileges. Nothing is installed on the host.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$PATH:/usr/sbin"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
for script in deploy/*.sh; do bash -n "$script"; done
for unit in deploy/valo-pilot.service ops/recovery/valo-backup.{service,timer}; do
  sed "s|/usr/bin/node |$(command -v node) |g" "$unit" > "$work/${unit##*/}"
done
if [[ -d /run/systemd || $EUID == 0 ]]; then
  systemd-analyze verify --man=no --recursive-errors=no "$work"/valo-*.{service,timer}
else
  # Minimal containers without a system manager only support the user parser.
  # CI and the destination host must verify the complete system unit.
  [[ ${CI:-false} != true ]] || exit 1
  echo 'No system manager. Checking unit syntax in user mode, excluding DynamicUser.'
  sed '/^DynamicUser=/d' "$work/valo-pilot.service" > "$work/valo-user.service"
  XDG_RUNTIME_DIR="$work" systemd-analyze --user verify --man=no --recursive-errors=no \
    "$work/valo-user.service" "$work/valo-backup.service" "$work/valo-backup.timer"
fi
bash deploy/stage.sh "$work/build.tar.gz"
tar -xf "$work/build.tar.gz" -C "$work"
for item in .env .git node_modules/esbuild backend/migrate.mjs backend/admin.mjs backend/browser-fixture.mjs; do
  [[ ! -e "$work/$item" ]] || { echo "Unexpected release input: $item" >&2; exit 1; }
done
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=pilot.example.test \
  -addext subjectAltName=DNS:pilot.example.test -keyout "$work/privkey.pem" -out "$work/fullchain.pem" 2>/dev/null
node deploy/check-edge.mjs "$work"
