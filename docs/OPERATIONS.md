# Operations

## Checks
| Address | Means | Use for |
|---|---|---|
| `/healthz` | process answers and can read the database | restart decisions, uptime monitor |
| `/readyz` | database accepts a write and at least 100 MB of disk is free | taking it in or out of service; alert. nginx allows it from the machine only |

The only dependency is the database file. A start with an invalid setting stops with a message.

## Logs
One JSON object per line in `journalctl -u claimcode` (startup warnings are plain text).

| `event` | Meaning |
|---|---|
| `stats` | every 5 minutes: requests, ok, refused, limited (429), busy (503), full (507), failed (5xx), aborted, cleanup_failures, slowest_ms, shares, stored_bytes, free_disk_bytes, alerts. `level` is `warn` when `alerts` is not empty |
| `request_failed`, `request_error` | a 5xx, with the id the client got in `X-Request-ID` |
| `cleanup_failed` | expired data could not be deleted; retried every minute and on each request |
| `disk_full` | a write failed for lack of space |

Alerts: `storage_above_80_percent`, `disk_low`, `request_failures`, `cleanup_failures`. **Nothing sends them anywhere**: point a log alert at `"level":"warn"` or `"level":"error"`, and an uptime monitor at `/healthz`. `aborted` counts uploads and downloads that did not finish.

## Jobs and retention
One background task: every minute (and before each POST) delete expired shares and counters. Deleting twice is harmless, and it only touches rows past their expiry. Expired shares are never served, even if deletion fails. Shares live 10 minutes to 7 days; counters at most 15 minutes. Deleted content is overwritten (`secure_delete`) and space returned. No archive is kept.

## Incidents
- **Abusive share:** `node scripts/admin.js remove <code or link>` with the service's `DB_PATH` and keys.
- **Flood:** block at the edge or nginx; watch `limited` and `busy`.
- **Leaked `DATA_KEY`:** rotate (security architecture). If the database may be copied too, assume its content is read.
- **Compromised host:** take it offline, rebuild from the repository, new key, empty database, tell users.
- **Damaged database:** `node scripts/admin.js verify`; see [recovery](BACKUP_AND_RECOVERY.md).

## Updates
Replace the files and restart; requests in flight get 10 seconds. The schema only ever gained tables, indexes or a defaulted column, and this version changes none of it. Rolling back past open limits (`aafae36`) leaves limited shares unlimited until they expire.

## Growing
One process and one SQLite file is deliberate. More than one server would need a shared database (and object storage for larger files), rate counters that all servers see, and a way to route and fail over. Several regions add replication lag that could let a one-time share open twice, so writes would need one home region. None of this is built.
