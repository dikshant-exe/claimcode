# Deploying Claimcode

Needs a Linux server with Node 22.24.0 or a later security release, nginx, a domain and a persistent disk.
These steps have **not** yet been run on a real host.

1. Copy the whole repository to `/opt/claimcode` (the server needs `ledger.js` and `guard.js` beside `server.js`). Check that `/usr/bin/node` exists. `GUESS_CHALLENGE=0` switches off the [guessing puzzle](../docs/OPERATIONS.md#guessing-alerts); leave it unset to keep it.
2. Create the data key, and keep a copy away from this server and its backups. Without the file the service starts anyway and stores content unencrypted, with a warning in the journal.
   `printf 'DATA_KEY=%s\n' "$(openssl rand -hex 32)" | sudo tee /etc/claimcode.env >/dev/null && sudo chmod 600 /etc/claimcode.env`
3. In `deploy/claimcode.service`, add `PUBLIC_URL=https://your-domain` to the `Environment=` line (HSTS, canonical link, sitemap). Then
   `cp deploy/claimcode.service /etc/systemd/system/ && systemctl enable --now claimcode`
4. Get a certificate (for example with certbot), put your domain and certificate paths in `deploy/nginx.conf`, include it from nginx's `http` block and reload.
5. Check: `curl -I https://your-domain/` returns 200 with `Strict-Transport-Security`, and port 3000 does not answer from outside.

## Before opening it to people
- Work through [the rehearsal checklist](../docs/REHEARSAL.md).
- Point an uptime monitor at `/healthz` from outside.
- On the server, put your webhook in `/etc/claimcode-alert.env` (`ALERT_URL=https://...`, mode 600), then `cp deploy/claimcode-health.* deploy/claimcode-alert.service /etc/systemd/system/ && systemctl daemon-reload && systemctl enable --now claimcode-health.timer`. While the service cannot take shares you get a message every minute. Test it by stopping the service.
- Read `docs/BACKUP_AND_RECOVERY.md` before backing anything up, and `docs/DEPLOYMENT_SECURITY.md` for the firewall and edge service.

## Running it
- If nginx will not start with `bind() ... Address already in use`, something else holds port 80 or 443, possibly on one address only: `ss -ltnp 'sport = :80 or sport = :443'`.
- Logs: `journalctl -u claimcode`. They contain error messages, not shared content.
- Remove a reported share with `scripts/admin.js` (see `docs/OPERATIONS.md`).
- Update: replace the files and `systemctl restart claimcode`. Requests in flight get 10 seconds to finish.
- If it restarted too often to start again (`start-limit-hit`), fix the cause, then `systemctl reset-failed claimcode && systemctl start claimcode`.
- Roll back: put the previous files back. Earlier versions do not record revocations in the ledger, so after going back to one, do not restore any backup made before or during that time. The database stays readable by earlier versions since `aafae36`, but versions without open limits treat limited shares as unlimited until they expire.
