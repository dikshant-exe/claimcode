# Security design and threat model

## What is protected
Share content, share codes, revoke keys, passwords and service availability.

| Threat | Defence | What remains |
|---|---|---|
| Guessing codes | about 49 bits, failed-open limit per network | many networks can guess in parallel; odds stay very low at 1,000 live shares |
| Guessing passwords | salted scrypt, per-share and per-network limits | someone with the code can lock a share's password for 15 minutes |
| Stolen database, `DATA_KEY` set | content is AES-256-GCM, key derived from the server key and the share code; lookups are keyed hashes | useless without the server key; an attacker with the whole host has both |
| Stolen database, no `DATA_KEY` | codes, revoke keys and addresses hashed | **content is readable**, and about 49-bit codes can be brute-forced from their hashes. Set the key in production |
| Address privacy | addresses stored only as hashes | unsalted, so could be reversed by brute force |
| Hostile content in the page | text set with `textContent`, strict CSP, downloads served as generic binary, previews limited to raster images, audio, video, text and PDF | a downloaded file may be malware; nothing is scanned |
| Network eavesdropping | HTTPS at the proxy | the app itself speaks plain HTTP |
| Keeping the server hashing | password attempts, right or wrong, limited to 30 a minute per network; revoke requests to 60 | many networks together can still load it |
| Flooding | size, time, concurrency and storage limits | a few networks can occupy all slots or fill storage |
| Shared or stolen device | one-time and password shares are not added to the library; clear actions | history, library and draft are readable by anyone using that browser |
| Operator or host | none | the operator can read all content; this is not end-to-end encrypted |

With `publicUrl` set to an https address the server also sends `Strict-Transport-Security`.

## Encryption at rest
Set `DATA_KEY` to turn it on. Shares made before it was set stay as they were until they expire, and still open. Rolling back to a version without it, or removing the key, leaves sealed shares unopenable; they expire within 7 days. The server sees content while creating and opening a share, so this is not end-to-end encryption.

A retried upload is matched by a random key held in memory for up to 10 minutes, together with that share's code and revoke key.

## Abuse reports
`node scripts/admin.js remove <code or link>` deletes a share. `stats` shows how much is stored. Run it on the server with the same `DB_PATH` and `DATA_KEY`.

One-time shares are deleted before the response is sent, so a dropped connection loses them.

## Reporting a problem
There is no published security contact yet. The operator must add one before launch.
