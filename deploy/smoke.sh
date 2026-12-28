#!/usr/bin/env bash
# Probe local listeners and the certificate-backed proxy without bearer or login credentials.
set -euo pipefail
[[ $# == 1 && $1 =~ ^[a-z0-9][a-z0-9.-]+[a-z0-9]$ ]] || {
  echo "Usage: bash deploy/smoke.sh pilot.example.test" >&2
  exit 2
}
host=$1
request=(curl -q --noproxy '*' --silent --show-error --max-time 5 --connect-timeout 2)
probe="http://127.0.0.1:${PILOT_PROBE_PORT:-8767}"
"${request[@]}" --fail "$probe/metrics" | grep -x 'valo_hardened 1'
"${request[@]}" --fail "$probe/readyz" | grep -q '"ready":true'
edge=("${request[@]}" --proto '=https' --connect-to "$host:443:127.0.0.1:${VALO_TLS_PORT:-443}")
"${edge[@]}" --fail --dump-header - --output /dev/null "https://$host/" |
  grep -iq '^strict-transport-security: max-age='
for check in '/:200' '/app.js:200' '/style.css:200' '/v1/me:401' '/metrics:404' '/readyz:404' '/livez:404'; do
  status=$("${edge[@]}" -o /dev/null -w '%{http_code}' "https://$host${check%:*}")
  [[ $status == "${check#*:}" ]] || {
    echo "Unexpected HTTP $status for ${check%:*}" >&2
    exit 1
  }
done
echo 'Pilot readiness, local TLS, hosted assets, session boundary and private probes passed.'
