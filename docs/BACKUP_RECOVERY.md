# Personal data backup and recovery

## What survives a loss

`backup-user-data.yml` runs at 01:17 UTC daily. It writes one encrypted GitHub Actions artifact per successful run and attempt, outside Railway. Retention is 90 days, subject to repository settings. A new export never overwrites an earlier artifact. With 90 daily copies, average artifact size in MB times 90 estimates steady-state storage in MB before manual reruns. Compression happens before authenticated encryption. Check actual retained storage and included allowance in GitHub billing.

| Priority | Data covered | Recovery point target | Recovery time target |
| --- | --- | --- | --- |
| First | Synced personal records on the server allowlist, including holdings, notes, watchlists, thesis, saved layouts and screens | Latest verified nightly export, approximately 24 hours | 4 hours after obtaining an intact artifact, key and clean database |
| First | Committed trade rows and import metadata, US book, active and paused price-alert definitions in new exports | Same nightly target | 4 hours, with separate alert review before reactivation |
| Second | Server event archives, extracted guidance and earnings, AI research, credibility history and earlier personal revisions | Requires a separate database snapshot or point-in-time recovery. Verify its timestamp and coverage separately. | Aim for 24 hours once a usable database copy is available |
| Rebuild | Market prices, indexes and computed snapshots | Last permitted provider history | Aim for 1–3 days, subject to data availability and quotas |

Targets assume daily workflow success. A missed run increases potential loss. Unsynced browser edits, uncommitted uploads, original broker spreadsheets, notification queues, sent events, login sessions, push keys, credentials and deployment settings are outside this export. The US book uses a separate durable read after the read-only PostgreSQL transaction. If a failure spans those reads, compare account and file timestamps.

The user export covers current personal values and recreates one history checkpoint per key. A database backup is required for the full history. Check Railway's database backup and restore settings and the latest successful timestamp before relying on them. Point-in-time recovery and long-term retention are unconfirmed. Keep an independently accessible copy of important encrypted artifacts and matching passphrases in separate secure locations. A GitHub account or repository loss can otherwise remove access to every off-site copy.

## What counts as a verified backup

1. Confirm the scheduled workflow actually ran. A successful export request or application timestamp alone does not establish recovery.
2. Check both isolated restore steps and artifact upload. The workflow tests a synthetic fixture first. It rejects absent or stale timestamps, empty established books and incorrect hashes. It encrypts the export, removes plaintext, authenticates the resulting bytes and restores the decrypted payload into an isolated PostgreSQL schema and disposable Redis key. It checks user state, the checkpoint, committed trades, files, US book and any supplied alert definitions. The drill rolls back.
3. Record run URL, UTC timestamp, source revision, artifact name, digest if available, size and expiry. Treat an absent or expired artifact as unavailable even if its run was green. When a run fails, keep the last known good copy, inspect failing step names without logging private payloads, correct the cause and rerun. Treat a gap over 36 hours as an incident.
4. After changing backup code or rotating keys, download one accepted artifact through authenticated GitHub Actions and repeat the local drill below. Retain the prior key until every snapshot it protected has expired or been safely re-encrypted and verified. GitHub secrets cannot be read back as a key escrow service.

## Rehearse on an isolated machine

Use the repository revision that wrote the artifact, Node 22, Docker, and a private directory on an encrypted disk. Ensure the shell has no live database or messaging credentials. The example runs from the repository root in Bash. Choose unused loopback ports. Both services use temporary storage. The drill refuses a non-loopback target, arbitrary PostgreSQL user or database, and URL connection overrides.

```bash
set -eu
umask 077
cd frontend
npm ci --no-audit --no-fund --legacy-peer-deps --ignore-scripts
pg="$(docker run --rm -d --tmpfs /var/lib/postgresql/data -p 127.0.0.1:15432:5432 -e POSTGRES_USER=drill -e POSTGRES_DB=restore_drill -e POSTGRES_PASSWORD=restore-drill-only postgres:16-alpine)"
trap 'unset PASS; docker stop "$pg" >/dev/null; if [ -n "${cache:-}" ]; then docker stop "$cache" >/dev/null; fi' EXIT
cache="$(docker run --rm -d --tmpfs /data -p 127.0.0.1:16379:6379 redis:7-alpine redis-server --save "" --appendonly no)"
export RESTORE_DATABASE_URL=postgres://drill:restore-drill-only@127.0.0.1:15432/restore_drill
export RESTORE_REDIS_URL=redis://127.0.0.1:16379
for i in {1..30}; do
  if docker exec "$pg" pg_isready -U drill -d restore_drill -h 127.0.0.1 && docker exec "$cache" redis-cli ping; then break; fi
  sleep 1
done
node ../.github/scripts/backup-drill-fixture.mjs
read -rsp 'Backup passphrase ' PASS
export PASS
node --import tsx ../.github/scripts/user-data-backup.mjs restore-artifact /private/path/user-data.json.enc
unset PASS
docker exec "$pg" psql -U drill -d restore_drill -Atc "SELECT count(*) FROM pg_namespace WHERE nspname LIKE 'backup_drill_%'"
docker exec "$cache" redis-cli dbsize
```

Both final counts should be zero. The CLI accepts MCBK2 and compressed MCBK3. The `--nightly` flag is for new exports only. For earlier formats, consult the producing revision in a quarantined environment. An authentication failure, incomplete counts or an unknown format fails the drill. Try the prior verified artifact. Never paste a passphrase into a shell command or chat.

## Recover service after a real incident

1. Disable writes, background work and notification delivery. Preserve the affected database and any unsynced device exports. Identify the last known correct state and the time of corruption.
2. Restore the provider snapshot to a **separate database** when available. Run schema and data checks before switching any traffic. Never test a destructive recovery against the only surviving copy.
3. For personal records, run the isolated drill on the selected encrypted artifact first. To obtain JSON on encrypted storage, use the same protected passphrase prompt and run `node ../.github/scripts/user-data-backup.mjs decrypt /private/path/user-data.json.enc /private/path/recovered.json` from frontend. The tool creates a new file with mode 0600 and refuses overwrites.
4. Reconcile recovered records against the replacement database by state key, version, trade identity and import hash. Use the explicit column lists in `tradebook/backup.ts` and `alerts/backup.ts`, and the tested staging logic in `restoreCheck`. Import into empty staging tables in an isolated transaction. Compare all hashes, timestamps and counts before promoting reviewed records. Preserve newer legitimate edits and isolate conflicting rows for owner review. Never copy a stored null US book over a populated account.
5. Keep original IDs. Restore alert definitions **paused** and separately confirm expiry, targets and channels. Leave delivery queues empty. Check for duplicate trade identities and alert IDs. Reconcile holdings, cash, a sample of notes and trade totals against source documents. Test owner login and a private read-only session.
6. Obtain owner approval before any live data replacement. Switch traffic only after reconciliation. Retain the prior database for rollback, enable writes and jobs in stages, and verify another encrypted backup. Keep alerts paused until reviewed. Securely dispose of plaintext and temporary services.

There is deliberately no command that silently overwrites the live database. The nightly drill verifies the recoverability of the exported records. It does not certify full service failover.
