# Deployment security

Steps to install are in [deploy/README.md](../deploy/README.md). Nothing here has run on a real host; [the rehearsal](REHEARSAL.md) runs it on a throwaway machine.

## In the repository
- `deploy/nginx.conf`: TLS 1.2+, request and connection limits, body limit, GET/HEAD/POST only, `/readyz` local only, JSON refusals. Checked with a real nginx in a sandbox.
- `deploy/claimcode.service`: unprivileged user, read-only system, no capabilities, restricted system calls, memory limit, and `IPAddressDeny=any` except localhost, so the app cannot reach the internet, the private network or a cloud metadata address. Started under systemd by the rehearsal, which checks that outgoing traffic is blocked.

## You must configure
1. **WAF and DDoS protection.** nginx and app limits cannot absorb a distributed flood. Put an edge service (your host's, or a CDN with WAF) in front, then:
   - allow only that service to reach ports 80 and 443;
   - make nginx take the visitor's address from it (`set_real_ip_from` its ranges, `real_ip_header`), or every visitor shares one limit;
   - rate limit `POST /api/*`; allow bodies up to 14 MB on `/api/shares`;
   - do not cache `/api/`, and do not log request bodies.
2. **Firewall:** inbound 22 (from your address), 80, 443 only.
3. **Secrets:** `/etc/claimcode.env`, mode 0600, with `DATA_KEY`; a copy stored away from the server. Never in the repository, the unit file or a ticket.
4. **Monitoring and log shipping** (see [operations](OPERATIONS.md)).
5. **Operating system and Node security updates.**
6. A security contact in `SECURITY.md`.

No mutual TLS: there is one service, reached from nginx over localhost. If the proxy moves to another machine, protect that link (private network or mTLS) and widen `IPAddressAllow` to that address only.

## Limits against abuse, and what they do not stop
| In the app | Value |
|---|---|
| New shares per network (IPv4 address or IPv6 /64) | 20 per 10 minutes; 100 per IPv6 /48 |
| Opened data per network | `DOWNLOAD_MB_PER_10MIN`, default 2000 |
| Stored per network | 50 MB and 100 shares; per IPv6 /48 200 MB and 400 shares |
| Stored in all | 500 MB, 1000 shares |
| Uploads at once | 4 large and 16 small (up to 64 KB), 2 per network |
| Downloads at once | 8, 4 per network |
| Wrong codes, passwords, status, revoke | see `server.js` |

Still possible, and needing an edge service or firewall:
- A flood of traffic. No application limit saves the network link.
- Many addresses at once: ten IPv4 addresses, or three IPv6 /48 blocks, can fill the store for up to seven days; a few can occupy every upload or download place with slow transfers.
- People behind one shared address (a school, a mobile carrier) share its limits.
