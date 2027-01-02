# Threat model

Claimcode has no accounts, sessions, cookies or web administration. A share code is the permission to read; a revoke key (held by the sender's browser) is the permission to delete.

**Protected:** share content, share codes, revoke keys, passwords, availability.

| Threat | Defence | What remains |
|---|---|---|
| Unauthorised access | code (about 49 bits), optional password | anyone who has the code can read; codes travel however the sender sends them |
| Code guessing, enumeration | 10 failed opens per network per minute; same 404 for unknown, expired and revoked | a puzzle is asked for after many failures from one /24 or /48, or from everyone together; it slows scripts but a well-equipped attacker can solve it; many networks can guess in parallel; with 1,000 live shares one guess hits about 1 in 800 billion |
| Password guessing | 6 characters with letters and digits for new shares, salted scrypt, per-share and per-network limits | chosen passwords can be easy to guess; a stolen database can be searched offline; someone with the code can lock that share's password for 15 minutes |
| Replay of a code | expiry, revoke, one-time and open limits, checked atomically | an unlimited share can be reopened until it expires |
| Revoking or checking another person's share | needs the 192-bit revoke key; same 404 for wrong code or key | |
| Privilege escalation | no roles; the only operator tool needs shell access | shell access is total control |
| Cross-site scripting | content set as text, strict CSP without inline script, downloads as generic binary, previews limited by type | a downloaded file may be malware; nothing is scanned |
| SQL injection | every value is a bound parameter | |
| Cross-site request forgery | no cookies; POST needs a JSON content type and no CORS is granted | |
| Server-side request forgery | the server makes no outgoing requests | any future URL fetching needs its own design first |
| Path traversal, symlinks | uploads are stored in the database, never as files; only a fixed list of files is served | |
| Flooding, resource exhaustion | size, shape (parts per body), time, concurrency, rate and storage limits; a download allowance per network; separate places for small uploads; total time limit on downloads | ten networks, or three IPv6 /48 blocks, can still fill storage, and fewer can occupy every transfer slot; needs an edge service |
| Hashing as a denial of service | 30 password attempts and 20 creates per network; each hash takes about 40 ms and blocks the process | about 50 networks working together could keep the process busy |
| Corruption, data loss | SQLite transactions, a check at every start, backup and restore commands | one disk, one instance; no replication |
| Races | single writes or immediate transactions; tested across two processes | |
| Information leaks | plain error messages, logs without content, codes or addresses | the operator and a compromised host can read content |
| Stolen database, `DATA_KEY` set | AES-256-GCM, keyed code and address hashes | an attacker with the key too has everything they can guess codes for |
| Stolen database, no `DATA_KEY` | codes, revoke keys and addresses hashed | **content is readable**; codes and addresses can be brute-forced |
| Stolen `DATA_KEY` | rotate it (see security architecture) | it cannot re-protect copies already taken |
| Restored backup | invalidation ledger applied at start; shares held when it cannot cover the database | a rollback of the whole disk reverts both; `release` is the operator's choice |
| Supply chain | no runtime packages; test tools and actions pinned; vendored QR library checked by hash | CI trusts GitHub, npm, PyPI and browser downloads |
| Another site holding a window it opened | `Cross-Origin-Opener-Policy: same-origin` | a rare blank page in Linux WebKit |
| Shared device | one-time and password shares stay out of the library; clear actions | history, library and draft are readable in that browser |
| Operator | none | not end-to-end encrypted |

One-time shares are deleted before the reply is sent, so a dropped connection loses them.
