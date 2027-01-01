# Backup verification on 1 January 2027

## Existing scheduled workflow

GitHub Actions metadata for [run 53068456544](https://github.com/radhevrishi/market-cockpit/actions/runs/53068456544) recorded success for export, isolated read-back, authenticated encryption round-trip, plaintext cleanup and artifact upload. Artifact 18371364948 contained 18,173,305 bytes. GitHub reported creation at 01:22 UTC on 1 January and expiry at 01:21 UTC on 1 April 2027.

This check used metadata only. The existing job tested the exported JSON and authenticated its encrypted output separately. The revised workflow additionally restores the actual encrypted file before upload. A successful run of the revised scheduled workflow remains to be confirmed after rollout.

## Isolated rehearsal

The local rehearsal used two temporary PostgreSQL 16 databases and disposable Redis 7 on loopback. It used generated records and a transient random key. It contacted no production database, account or message channel.

| Check | Result |
| --- | --- |
| Source schema | All 18 application migrations applied |
| Synthetic export | One synced record, US book, 26,600 trades and one import record |
| Alert definitions | Two current definitions recovered paused. Triggered and expired examples excluded. No queued notifications. |
| Restore of compressed encrypted artifact | Passed every read-back check in approximately 24 seconds |
| Temporary data after rollback | Zero drill schemas and zero Redis keys |
| Synthetic size observation | 7,356,101 bytes JSON, 730,457 bytes encrypted envelope |

The synthetic rows were repetitive. Their compression ratio and timing are not production forecasts. The test did not recover provider snapshots, restore live data, verify point-in-time recovery or perform a production cutover.

See [the recovery guide](BACKUP_RECOVERY.md) for what is covered, how to repeat the drill and how to handle data outside the personal export.
