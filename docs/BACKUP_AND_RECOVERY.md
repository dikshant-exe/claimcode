# Backup and recovery

## Decide first
Shares are meant to disappear. A backup keeps content after it should be gone, and **restoring one brings back shares that were revoked or already opened**. The default recommendation is **no scheduled backups**: losing the database loses at most 7 days of temporary shares. If you do take them, say so in the privacy notice and keep them for as short a time as possible.

## Back up
    DB_PATH=/var/lib/claimcode/clipboard.db node scripts/admin.js backup /secure/place/claimcode-$(date +%F).db

Safe while the app runs (`VACUUM INTO` writes one consistent snapshot). The file is owner-only and is never overwritten. Do not copy the live file with `cp`. Keep `DATA_KEY` (and any previous keys) somewhere else: without them the sealed shares cannot be opened.

## Check
    node scripts/admin.js verify /secure/place/claimcode-2026-12-27.db

## Restore
1. `systemctl stop claimcode`
2. Move the damaged database aside, including any `-journal` file next to it.
3. `verify` the backup, then copy it to `DB_PATH`, owned by the service user.
4. Start with the same keys. Check `/readyz` and open a test share.

The app uses SQLite's rollback journal, not WAL, so that deleted content is not left behind in a log. A `-journal` file after a crash is normal: leave it, SQLite uses it to recover.

## Verified
`npm test` backs up a running server's database, verifies it, starts a server on the copy and opens a share; it also checks that a damaged file is rejected. Recovery on a real host has **not** been rehearsed.
