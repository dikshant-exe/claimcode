# Backup and recovery

## Decide first
Shares are meant to disappear. A backup keeps content after it should be gone. The default recommendation is **no scheduled backups**: losing the database loses at most 7 days of temporary shares. If you do take them, say so in the privacy notice and keep them for as short a time as possible.

## What a restore does
The server keeps a ledger (`<DB_PATH>.ledger`, or `LEDGER_PATH`) of revoked, removed and used-up shares and applies it at every start. **Keep the ledger in place. Never restore it from a backup.**

| Situation | Result |
|---|---|
| Database restored, ledger in place | revoked and used-up shares stay gone; the rest open; open limits keep their lower count |
| Ledger missing, damaged, older than the database, or from another server | all shares are held |
| Backup from before the ledger existed, ledger with history present | all shares are held |

Held shares are not lost: they answer as not found, their senders can still revoke them, and they expire as usual. The server log shows `restore_hold`, and its five-minute `stats` line raises `shares_held`. With the service's environment:

    node scripts/admin.js held       # how many
    node scripts/admin.js release    # serve them, including any revoked or opened since the backup
    node scripts/admin.js discard    # delete them

`release` cannot know which of them were revoked. Use it only if serving those again is acceptable.

### What this cannot detect
- A snapshot of the whole disk or machine takes the database and ledger back together. Keep the ledger on a volume that is not rolled back with the data (below). After such a rollback without one, run `node scripts/admin.js hold` before starting.
- A sender who tries to revoke while an older database is in place, one that does not have the share yet, is told "not found" and nothing is recorded. `admin.js remove` does record it.
- Versions from before the ledger do not write to it.
- A pre-ledger backup restored onto a server whose ledger has no history is served as it is.
- Rate-limit counters go back with the database.

## Ledger on its own volume
The service runs under a user that systemd picks, so the folder must be one systemd manages. Mount the volume at `/var/lib/private/claimcode-ledger` (add it to `/etc/fstab`), then create `/etc/systemd/system/claimcode.service.d/ledger.conf`:

    [Unit]
    RequiresMountsFor=/var/lib/private/claimcode-ledger
    AssertPathIsMountPoint=/var/lib/private/claimcode-ledger
    [Service]
    StateDirectory=claimcode-ledger
    Environment=LEDGER_PATH=/var/lib/claimcode-ledger/shares.ledger

Stop the service, **move** (do not copy) `clipboard.db.ledger` to `shares.ledger` on the volume, then `systemctl daemon-reload && systemctl start claimcode`. Put the volume in `/etc/fstab` so it is mounted at boot. `AssertPathIsMountPoint` is what keeps the service from starting without it: `RequiresMountsFor` alone does not when the volume has no fstab entry (found in the rehearsal).

## What to do when something is lost
| Lost or damaged | Do | Result |
|---|---|---|
| Database, ledger fine | `admin.js restore <backup>`, or start empty | nothing revoked returns |
| Ledger or its disk, database fine | replace the disk, start | all shares held |
| Both | `admin.js restore <backup>`, then `admin.js hold`, then start | all shares held; revocations since the backup are unknown |
| Whole machine rolled back | `admin.js hold` before starting | all shares held |
| Data key | nothing can open the sealed shares | start empty with a new key |

## The running-server guard
While it is open, every server holds a shared lock on `<DB_PATH>.running`, an empty file. `restore` needs that lock to itself and refuses otherwise, changing nothing: stop the service and run it again. The operating system drops the lock when a process dies, so there is never a stale one to delete. **Do not delete the file** while a server runs; that would blind the guard.

It does not detect: a server from before this change, a server on another machine or in a container sharing the folder over a network file system (locks there are unreliable), or a server given a different database path.

## Checks on the ledger
The database remembers where its ledger is. The server refuses to start if it is given another path while that file still exists, or if the path is a link to nothing. Before every change it checks that the file is still that ledger and no older than the database; if not, revoking and single opens answer 500 and `/readyz` 503.

One case loses a share that was never delivered: a crash after a single-open share was written to the ledger but before the database saved. It is then gone at the next start. The alternative order could open it twice.

## Back up
    DB_PATH=/var/lib/claimcode/clipboard.db node scripts/admin.js backup /secure/place/claimcode-$(date +%F).db

It can run while the app is running and writes one consistent snapshot (`VACUUM INTO`), but new shares wait for it, and fail if it takes more than 2 seconds. Run it at a quiet time, and `verify` the copy rather than the live file. The file is owner-only and is never overwritten. Do not copy the live file with `cp`. Keep `DATA_KEY` (and any previous keys) somewhere else: without them the sealed shares cannot be opened.

## Check
    node scripts/admin.js verify /secure/place/claimcode-2026-12-27.db

## Restore
1. `systemctl stop claimcode`
2. With the service's environment: `node scripts/admin.js restore /secure/place/claimcode-2026-12-27.db`. It checks the backup, moves the current database **and its journal** aside, puts the copy in place with the right owner and mode, and leaves the ledger alone.
3. `systemctl start claimcode`. Check `/readyz` and open a test share.
4. Delete the `.before-restore-*` files once you no longer need them: they hold share content.

Do not copy a backup into place by hand. A `-journal` file left beside it is written into the copy, which either damages it or silently turns it back into the newer database. The server checks the database at every start and refuses a damaged one; it cannot notice the second case.

The app uses SQLite's rollback journal, not WAL, so that deleted content is not left behind in a log. A `-journal` file after a crash is normal: leave it, SQLite uses it to recover.

## Verified
`npm test` covers backup, verify, a damaged file and every row of the table above. `scripts/rehearse.sh` follows the steps under real systemd on a throwaway machine. Recovery on your host has **not** been rehearsed.
