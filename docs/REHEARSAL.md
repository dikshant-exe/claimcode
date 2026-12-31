# Real-host rehearsal

Two levels. Do not mistake the first for the second.

| Level | What it is | State |
| --- | --- | --- |
| A. Disposable machine | `scripts/rehearse.sh` follows `deploy/README.md` on a throwaway GitHub virtual machine with real systemd and nginx (workflow "Install rehearsal"). Self-signed certificate, made-up name, no public traffic. | Automated. See the latest workflow run. |
| B. The real host | Your server, domain, certificate, DNS, firewall and monitor. | **Not done.** No host or account is available. |

## Run level A
    gh workflow run rehearsal.yml --ref beta
Or, on a machine you will throw away: `sudo env "PATH=$PATH" REHEARSAL_ON_DISPOSABLE_MACHINE=yes scripts/rehearse.sh` from the repository root. It changes `/etc`, `/opt` and `/var/lib`.

It checks: non-root service, file permissions, loopback-only port, HTTPS redirect and HSTS, forged `X-Forwarded-For`, blocked outgoing traffic, restart, crash recovery, graceful stop, backup, `admin.js restore`, a lost ledger, the ledger on its own volume, a missing volume, `restore` refusing while the service runs, the health timer, alert delivery to a local receiver, a bad key and log privacy. The same workflow first runs `scripts/reliability.mjs` (kill -9, locked database, slow clients, full storage, concurrency, backup, full disk).

## The nginx start failure of 30 December (run 52706671661), explained
Some GitHub runner machines have a process, `outbound-proxy`, listening on `127.0.0.2:443`. nginx then cannot bind `0.0.0.0:443`. Repeating the install on 30 fresh machines (run 52710188810): the 2 that had the process failed with that error, the 28 without it passed. The rehearsal now binds `127.0.0.1` only, and its workflow plants such a listener every time so the case stays covered. `deploy/nginx.conf` is unchanged: on a real host it must listen on all addresses.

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
- [ ] A process in the service's control group cannot reach the internet (the commands under "outgoing network" in `scripts/rehearse.sh`).
- [ ] Wrong codes from one network are limited (429) even with a forged `X-Forwarded-For`; a second network is not limited.
- [ ] If anything sits in front of nginx (CDN, load balancer), set nginx's real-IP module for it. Otherwise every visitor shares one limit.
- [ ] Share and open text and a file from a phone, scanning the QR code with its camera.

### Failure and recovery, before real users
- [ ] Reboot. The service returns by itself and an earlier share opens.
- [ ] `systemctl kill -s KILL claimcode`. It returns by itself.
- [ ] With the service running, `adm restore` a backup: it refuses and says to stop the service.
- [ ] Back up, revoke a share, restore with `admin.js restore`. The revoked share stays revoked.
- [ ] With the health timer and `claimcode-alert.service` set up, `systemctl stop claimcode`: the message reaches your phone within two minutes.
- [ ] Load test against a throwaway database: `node scripts/load.mjs http://127.0.0.1:3000`.
- [ ] The uptime monitor on `/healthz` alerts when the service is stopped, and a disk-space alert exists.
- [ ] `journalctl -u claimcode` and nginx logs contain no codes or content.

## Level B commands
Run as root on the real host, from `/opt/claimcode`. Use test shares only. `adm` reads the service's settings:

    adm() { (set -a; . /etc/claimcode.env; DB_PATH=/var/lib/claimcode/clipboard.db node scripts/admin.js "$@"); }

**Configuration check.** `echo DATA_KEY=wrong > /tmp/bad.env; (set -a; . /tmp/bad.env; PORT=0 node server.js)` must print `Configuration: DATA_KEY ...` and exit, without repeating the value.

**Certificate.** `certbot certonly --webroot` or `--nginx` for your domain, then from another computer `openssl s_client -connect your-domain:443 -servername your-domain </dev/null | grep 'Verify return code'` must show `0 (ok)`.

**Separate ledger disk.** Format it, add it to `/etc/fstab`, mount it at `/var/lib/private/claimcode-ledger`, then follow "Ledger on its own volume" in BACKUP_AND_RECOVERY.md.

**Missing disk.** `systemctl stop claimcode && umount /var/lib/private/claimcode-ledger && systemctl start claimcode` must fail. `mount -a && systemctl start claimcode` must work. Then detach the disk in the provider's console and reboot: the service must stay down and the alert arrive.

**Interrupted operations.** Make a share, revoke it, and in the same second `systemctl kill -s KILL claimcode`. It restarts; the code stays gone.

**Power loss.** Make a share and revoke another, then use the provider's hard reset (not reboot). After boot: the first opens, the second does not, `adm verify /var/lib/claimcode/clipboard.db` says intact.

**Backup and restore.** `adm backup /root/b.db`; revoke a share; `systemctl stop claimcode; adm restore /root/b.db; systemctl start claimcode`; the share stays revoked. Delete `/root/b.db` and the `.before-restore-*` files.

**Rollback of code.** Note the commit (`git rev-parse HEAD`). Deploy the previous one over it, restart, open an existing share, then return. Never restore a backup across a version without the ledger (deploy/README.md).

**Rollback of the whole disk** (a provider snapshot). After restoring it, run `adm hold` before the service takes traffic: the ledger went back too.

Record for each: date, commit, what you saw. A line without that stays unchecked.
