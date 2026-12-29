# Real-host rehearsal

Two levels. Do not mistake the first for the second.

| Level | What it is | State |
| --- | --- | --- |
| A. Disposable machine | `scripts/rehearse.sh` follows `deploy/README.md` on a throwaway GitHub virtual machine with real systemd and nginx (workflow "Install rehearsal"). Self-signed certificate, made-up name, no public traffic. | Automated. See the latest workflow run. |
| B. The real host | Your server, domain, certificate, DNS, firewall and monitor. | **Not done.** No host or account is available. |

## Run level A
    gh workflow run rehearsal.yml --ref beta
Or, on a machine you will throw away: `sudo env "PATH=$PATH" REHEARSAL_ON_DISPOSABLE_MACHINE=yes scripts/rehearse.sh` from the repository root. It changes `/etc`, `/opt` and `/var/lib`.

It checks: non-root service, file permissions, loopback-only port, HTTPS redirect and HSTS, forged `X-Forwarded-For`, blocked outgoing traffic, restart, crash recovery, graceful stop, backup, `admin.js restore`, a lost ledger, the ledger on its own volume, a missing volume, the health timer, a bad key and log privacy. The same workflow first runs `scripts/reliability.mjs` (kill -9, locked database, slow clients, full storage, concurrency, backup, full disk).

## Level B checklist
Record the date, the commit and the result of each line. Anything not done stays unchecked.

### Before
- [ ] Server has Node 22.24.0 or a later security release at `/usr/bin/node`, nginx 1.18+, systemd 250+, a persistent disk and a clock kept by NTP.
- [ ] DNS points at the server. Firewall admits 80 and 443 (and your SSH), nothing else.
- [ ] Data key created in `/etc/claimcode.env`, mode 600, and a copy stored away from the server and its backups.
- [ ] Decided whether to take backups at all (`docs/BACKUP_AND_RECOVERY.md`).

### Install
- [ ] Follow `deploy/README.md` exactly, noting anything that had to be changed.
- [ ] `systemctl show claimcode -p Environment` lists `PUBLIC_URL=https://your-domain`.
- [ ] `stat -c '%a %U' /var/lib/claimcode/clipboard.db*` shows 600, not root.

### From another computer
- [ ] `curl -I http://your-domain/` gives 301; `curl -I https://your-domain/` gives 200 with `Strict-Transport-Security`.
- [ ] The certificate is trusted by a browser, and `certbot renew --dry-run` passes.
- [ ] Port 3000 on the public address does not answer. `https://your-domain/readyz` gives 403.
- [ ] Wrong codes from one network are limited (429) even with a forged `X-Forwarded-For`; a second network is not limited.
- [ ] If anything sits in front of nginx (CDN, load balancer), set nginx's real-IP module for it. Otherwise every visitor shares one limit.
- [ ] Share and open text and a file from a phone, scanning the QR code with its camera.

### Failure and recovery, before real users
- [ ] Reboot. The service returns by itself and an earlier share opens.
- [ ] `systemctl kill -s KILL claimcode`. It returns by itself.
- [ ] Back up, revoke a share, restore with `admin.js restore`. The revoked share stays revoked.
- [ ] With the health timer enabled, stop the service: your notifier reaches you.
- [ ] Load test against a throwaway database: `node scripts/load.mjs http://127.0.0.1:3000`.
- [ ] The uptime monitor on `/healthz` alerts when the service is stopped, and a disk-space alert exists.
- [ ] `journalctl -u claimcode` and nginx logs contain no codes or content.
