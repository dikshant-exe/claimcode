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

Held shares are not lost: they answer as not found, their senders can still revoke them, and they expire as usual. The log shows `restore_hold` and `stats` raises `shares_held`. With the service's environment:

    node scripts/admin.js held       # how many
    node scripts/admin.js release    # serve them, including any revoked or opened since the backup
    node scripts/admin.js discard    # delete them

`release` cannot know which of them were revoked. Use it only if serving those again is acceptable.

### What this cannot detect
- A snapshot of the whole disk or machine takes the database and ledger back together. Put `LEDGER_PATH` on a volume that is not rolled back with the data (and add it to `ReadWritePaths` in the service file). After such a rollback, delete the ledger before starting, so everything is held.
- Versions from before the ledger do not write to it.
- A pre-ledger backup restored onto a server whose ledger has no history is served as it is.
- Rate-limit counters go back with the database.

## Back up
    DB_PATH=/var/lib/claimcode/clipboard.db node scripts/admin.js backup /secure/place/claimcode-$(date +%F).db

It can run while the app is running and writes one consistent snapshot (`VACUUM INTO`), but new shares wait for it, and fail if it takes more than 2 seconds. Run it at a quiet time, and `verify` the copy rather than the live file. The file is owner-only and is never overwritten. Do not copy the live file with `cp`. Keep `DATA_KEY` (and any previous keys) somewhere else: without them the sealed shares cannot be opened.

## Check
    node scripts/admin.js verify /secure/place/claimcode-2026-12-27.db

## Restore
1. `systemctl stop claimcode`
2. Move the damaged database aside, including any `-journal` file next to it. Leave the `.ledger` file.
3. `verify` the backup, copy it to `DB_PATH`, then give it the owner of its folder (the service has no fixed user name):
   `chown --reference=/var/lib/claimcode /var/lib/claimcode/clipboard.db && chmod 600 /var/lib/claimcode/clipboard.db`
4. Start with the same keys. Check `/readyz` and open a test share.

The app uses SQLite's rollback journal, not WAL, so that deleted content is not left behind in a log. A `-journal` file after a crash is normal: leave it, SQLite uses it to recover.

## Verified
`npm test` covers backup, verify, a damaged file and every row of the table above. `scripts/rehearse.sh` follows the steps under real systemd on a throwaway machine. Recovery on your host has **not** been rehearsed.
