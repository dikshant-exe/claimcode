# Operations

## Checks
| Address | Means | Use for |
|---|---|---|
| `/healthz` | process answers and can read the database | restart decisions, uptime monitor |
| `/readyz` | database accepts a write, the ledger is the right one and writable, and at least 100 MB is free on both their disks | taking it in or out of service; alert. nginx allows it from the machine only |

The only dependency is the database file. A start with an invalid setting stops with a message.

## Logs
One JSON object per line in `journalctl -u claimcode` (startup warnings are plain text).

| `event` | Meaning |
|---|---|
| `stats` | every 5 minutes: requests, ok, refused, limited (429), busy (503), full (507), failed (5xx), aborted, cleanup_failures, slowest_ms, shares, stored_bytes, free_disk_bytes, alerts. `level` is `warn` when `alerts` is not empty |
| `request_failed`, `request_error` | a 5xx, with the id the client got in `X-Request-ID` |
| `cleanup_failed` | expired data could not be deleted; retried every minute and on each request |
| `disk_full` | a write failed for lack of space |
| `restore_hold` | shares were held at start because the ledger could not cover the database |

Alerts: `storage_above_80_percent`, `disk_low`, `shares_held`, `request_failures`, `cleanup_failures`. **Nothing sends them anywhere**: point a log alert at `"level":"warn"` or `"level":"error"`, and an uptime monitor at `/healthz`. `aborted` counts uploads and downloads that did not finish.

## Disk space
New shares are refused (507) when less than `MIN_FREE_MB` (default 100) would be left, so that opening and revoking keep working. Free space or grow the disk.

## Jobs and retention
One background task: every minute (and before each POST) delete expired shares and counters. Deleting twice is harmless, and it only touches rows past their expiry. Expired shares are never served, even if deletion fails. Shares live 10 minutes to 7 days; counters at most 15 minutes. Deleted content is overwritten (`secure_delete`) and space returned. No archive is kept.

## Incidents
- **Abusive share:** `node scripts/admin.js remove <code or link>` with the service's `DB_PATH` and keys. It is recorded even if the database does not have the share.
- **Revoking answers 500, `/readyz` 503:** the journal says why. If the ledger was replaced, put the right one back; if it is lost, restart, and shares are held.
- **Flood:** block at the edge or nginx; watch `limited` and `busy`.
- **Leaked `DATA_KEY`:** rotate (security architecture). If the database may be copied too, assume its content is read.
- **Compromised host:** take it offline, rebuild from the repository, new key, empty database, tell users.
- **Shares held after a restore:** see [recovery](BACKUP_AND_RECOVERY.md).
- **`start-limit-hit`:** fix the cause in the journal, then `systemctl reset-failed claimcode && systemctl start claimcode`.
- **Damaged database** (the service will not start and says so): `node scripts/admin.js restore <backup>` or move it aside; see [recovery](BACKUP_AND_RECOVERY.md).

## Updates
Replace the files and restart; requests in flight get 10 seconds. The schema only ever gains tables, indexes or a defaulted column; this version adds `meta` and `held`, which earlier versions ignore. Rolling back past open limits (`aafae36`) leaves limited shares unlimited until they expire.

## Growing
One process and one SQLite file is deliberate. More than one server would need a shared database (and object storage for larger files), rate counters that all servers see, and a way to route and fail over. Several regions add replication lag that could let a one-time share open twice, so writes would need one home region. None of this is built.
