# Deployment readiness
**Claimcode is NOT production-ready.** Nothing has been deployed, and nothing below has been checked on a real host. Install steps are in [deploy/README.md](../deploy/README.md), the checklist in [REHEARSAL.md](REHEARSAL.md).

Written 1 January 2027. `your-domain` and other placeholders are for the owner to fill in; no server, provider or domain has been chosen here.

## Gaps found in the repository
Read from the files, not tried on a host.

| Gap | Effect | Do |
|---|---|---|
| `deploy/nginx.conf` listens on IPv4 only (`listen 80;`, `listen 443 ssl;`) | with an `AAAA` record, visitors using IPv6 cannot connect | publish no `AAAA` record, or add `listen [::]:80;` and `listen [::]:443 ssl;` and test the limits over IPv6 |
| The port 80 block redirects every path | a webroot certificate challenge would be redirected to the app and answered 404 | use certbot's nginx plugin or a DNS challenge, or add a `/.well-known/acme-challenge/` location |
| `PUBLIC_URL` is not in `claimcode.service` | no HSTS, canonical links or sitemap until added | step 3 of `deploy/README.md` |
| No security or abuse contact | nobody outside can report a problem or an abusive share | fill in `SECURITY.md`, the terms and privacy pages |
| Without `DATA_KEY` the service still starts | content stored readable, with only a warning | check the journal after the first start |

## By area
| Area | In the repository | You provide or decide | Check on the real host |
|---|---|---|---|
| Domain and DNS | `server_name example.com` to replace | domain, registrar access with two-factor, DNS records, whether to use CAA | `dig +short A your-domain`, `dig +short AAAA your-domain` |
| TLS and renewal | TLS 1.2 and 1.3 | certificate, automatic renewal, reload after renewal, an expiry alert | `certbot renew --dry-run`; `openssl s_client -connect your-domain:443 -servername your-domain` |
| Firewall | app listens on 127.0.0.1; unit blocks all traffic but localhost | host and provider firewall: 80, 443, and SSH from your address | port scan from another machine; 3000 must not answer |
| Reverse proxy | `deploy/nginx.conf`: rate, connection, size and time limits | certificate paths; real-IP settings if anything sits in front | `nginx -t`; 429 after a burst; a forged `X-Forwarded-For` changes nothing |
| Settings and secrets | every setting in `.env.example`; bad values stop the start | `DATA_KEY` in `/etc/claimcode.env` (root, 600) and a copy kept elsewhere; `ALERT_URL` | `stat -c '%a %U' /etc/claimcode.env`; no "DATA_KEY is not set" in the journal |
| Persistent storage | `StateDirectory=claimcode`; optional separate volume for the ledger | a local disk with working `fsync` and file locks; ideally the ledger on a volume not rolled back with the data | reboot and open an earlier share |
| Disk space | 500 MB store ceiling, `MIN_FREE_MB`, 507 when full, `disk_low` alert | disk size with room for the system, journal and any backups; journal size limit | `df -h`; `journalctl --disk-usage`; fill a test volume and see new shares refused while revoke works |
| Backup | `admin.js backup` and `verify`; no schedule, on purpose | whether to back up at all, where, for how long, and saying so in the privacy notice | [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) |
| Restore | `admin.js restore`, ledger, `hold` | who may run it | restore a real backup, then confirm a share revoked after it is still gone |
| Monitoring and alerts | `/healthz`, `/readyz`, JSON logs with alerts, health timer | outside uptime monitor; shipping of `warn` and `error` lines; a person who receives them | stop the service and block the disk; confirm each message arrives |
| Abuse and incidents | `admin.js remove`; incident notes in [OPERATIONS.md](OPERATIONS.md) | contact address, who answers and how fast, what is recorded, legal duties where you and your users are | send a test report and remove the share |
| Recovery and rollback | files replaced and restarted; schema changes only add | keep the previous release on the machine; a way to rebuild the host from nothing | roll back once and forward again; read the rollback warning in `deploy/README.md` first |
| Flood protection | app and nginx limits only | an edge service or provider protection | [DEPLOYMENT_SECURITY.md](DEPLOYMENT_SECURITY.md) |
| Updates | `npm audit`, pinned test tools | operating system and Node security updates | `node -v` against the latest security release |

## Ready to open to people only when
1. Every line of [level B of the rehearsal](REHEARSAL.md#level-b-checklist) is checked, with date and commit.
2. The gaps above are closed or accepted in writing.
3. Safari, real phones and a screen reader have been tried.
4. An independent reviewer has reported, and their findings are dealt with.
