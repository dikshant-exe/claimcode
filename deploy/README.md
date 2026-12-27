# Deploying Claimcode

Needs a Linux server with Node 22.24.0 or a later security release, nginx, a domain and a persistent disk.
These steps have **not** yet been run on a real host.

1. Copy the whole repository to `/opt/claimcode` (the server needs `ledger.js` beside `server.js`). Check that `/usr/bin/node` exists.
2. In `deploy/claimcode.service`, add `PUBLIC_URL=https://your-domain` to the `Environment=` line (it turns HSTS on) and create the data key (below). Then
   `cp deploy/claimcode.service /etc/systemd/system/ && systemctl enable --now claimcode`
3. Get a certificate (for example with certbot), put your domain and certificate paths in
   `deploy/nginx.conf`, include it from nginx's `http` block and reload.
4. Check: `curl -I https://your-domain/` returns 200 with `Strict-Transport-Security`, and port 3000 is not reachable from outside.

## Before opening it to people
- Load test on the server, against a throwaway database: `node scripts/load.mjs http://127.0.0.1:3000`
- Share and open a file from a real phone, scanning the QR code with its camera.
- Point an uptime monitor at `HEAD /`.
- Logs: `journalctl -u claimcode`. They contain error messages, not shared content.

## Data and updates
- Shares are temporary. Read `docs/BACKUP_AND_RECOVERY.md` before backing anything up.
- Perimeter, secrets and firewall: `docs/DEPLOYMENT_SECURITY.md`.
- Update: replace the files and `systemctl restart claimcode`. Requests in flight get 10 seconds to finish.
- If it restarted too often to start again (`start-limit-hit`), fix the cause, then `systemctl reset-failed claimcode && systemctl start claimcode`.
- Roll back: put the previous files back. Earlier versions do not record revocations in the ledger, so after going back to one, do not restore any backup made before or during that time. The database stays readable by earlier versions since `aafae36`, but versions without open limits treat limited shares as unlimited until they expire.
- Set `PUBLIC_URL=https://your-domain` in the service file for the canonical link, social image and sitemap.

## Before real users
- Create the data key: `printf 'DATA_KEY=%s\n' "$(openssl rand -hex 32)" | sudo tee /etc/claimcode.env >/dev/null && sudo chmod 600 /etc/claimcode.env`. Back it up separately from the database.
- Set `PUBLIC_URL=https://your.domain` so canonical links, the sitemap and HSTS are on.
- Point the uptime check at `/healthz`.
- Remove a reported share with `scripts/admin.js` (see `docs/OPERATIONS.md`).
