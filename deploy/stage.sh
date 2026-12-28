#!/usr/bin/env bash
# Build on a clean Linux builder matching the target architecture and libc.
set -euo pipefail
umask 022
[[ $# == 1 && $1 == /* && ! -e $1 ]] || {
  echo "Usage: bash deploy/stage.sh /absolute/new-archive.tar.gz" >&2
  exit 2
}
archive=$1
cd "$(dirname "$0")/.."
node -e 'if (process.platform !== "linux" || !process.versions.node.startsWith("24.")) throw Error("Use Linux and Node 24")'
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
stage="$work/app"
mkdir -p "$stage"/{assets,backend/migrations,ui,ops/recovery,ops/monitoring}

# Only the hosted edition and its locked production dependencies. No development
# server, test keys, fixtures, .env, migration runner or administrative CLI.
cp package.json package-lock.json bundle.mjs engine.mjs pilot-terms.mjs "$stage/"
cp backend/{affordability,agreements,analytics,auth,config,db,funding,monitoring,operations}.mjs \
   backend/{provider,repayments,runtime,scans,schema,server,service,servicing,underwriting,validation,verification,web}.mjs "$stage/backend/"
cp backend/migrations/[0-9][0-9][0-9]_*.sql "$stage/backend/migrations/"
cp ops/recovery/{recovery.mjs,offsite.py,valo-backup.service,valo-backup.timer} "$stage/ops/recovery/"
cp ops/monitoring/{prometheus.yml,alerts.yml,alertmanager.yml,exercise.mjs,evidence.mjs} "$stage/ops/monitoring/"
cp ops/readiness.mjs "$stage/ops/"
# Ship just the register used by the read-only operator command, without the demo router.
node --input-type=module -e '
  import { register } from "./ui/decisions.mjs"
  console.log("export const register = " + JSON.stringify(register.map(({ topic, status }) => ({ topic, status }))))
' > "$stage/ui/decisions.mjs"
cp ui/{collections,credit,funding,lender-desk,pilot,pilot-forms,pilot-outputs,pilot-views,reports,servicing,verification,widgets}.mjs \
   ui/{base,stacked-table,access,pilot,credit,funding,servicing,lender-desk}.css ui/page.html "$stage/ui/"
cp assets/{dmmono-400,fraunces-400,fraunces-400i,inter-400,inter-600}.woff2 \
   assets/{podium.avif,podium.webp,FONTS.txt} "$stage/assets/"

(
  cd "$stage"
  npm ci --omit=dev --ignore-scripts --no-fund --no-audit
  node --input-type=module <<'NODE'
import { createServer } from './backend/server.mjs'
import { migrationFiles } from './backend/schema.mjs'
import { readiness } from './ops/readiness.mjs'
const closed = await readiness(async () => null)
if (closed.technicalChecksPassed || closed.liveAuthorised) throw Error('Readiness did not fail closed')
await migrationFiles()
createServer({ pool: null, authenticate: null, web: { origin: 'https://pilot.example.test' } })
NODE
  # The source checkout may use a private umask. The install is immutable to
  # both service accounts and contains no credentials.
  chmod -R u=rwX,go=rX .
  tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner -cf - . | gzip -n > "$work/release.tar.gz"
)
# Publish only a fully built artifact, never replace an earlier release.
cp --no-clobber "$work/release.tar.gz" "$archive"
cmp "$work/release.tar.gz" "$archive"
sha256sum "$archive"
