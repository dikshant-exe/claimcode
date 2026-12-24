# Security design and threat model

## What is protected
Share content, share codes, revoke keys, passwords and service availability.

| Threat | Defence | What remains |
|---|---|---|
| Guessing codes | about 49 bits, failed-open limit per network | many networks can guess in parallel; odds stay very low at 1,000 live shares |
| Guessing passwords | salted scrypt, per-share and per-network limits | someone with the code can lock a share's password for 15 minutes |
| Stolen database | codes, revoke keys and addresses hashed | **content is readable**; address hashes are unsalted and could be reversed by brute force |
| Hostile content in the page | text set with `textContent`, strict CSP, downloads served as generic binary, previews limited to raster images, audio, video, text and PDF | a downloaded file may be malware; nothing is scanned |
| Network eavesdropping | HTTPS at the proxy | the app itself speaks plain HTTP |
| Flooding | size, time, concurrency and storage limits | a few networks can occupy all slots or fill storage |
| Shared or stolen device | one-time and password shares are not added to the library; clear actions | history, library and draft are readable by anyone using that browser |
| Operator or host | none | the operator can read all content; this is not end-to-end encrypted |

One-time shares are deleted before the response is sent, so a dropped connection loses them.

## Reporting a problem
There is no published security contact yet. The operator must add one before launch.
