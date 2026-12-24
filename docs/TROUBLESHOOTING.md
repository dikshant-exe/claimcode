# Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `node:sqlite` not found | Node is older than 22.13. |
| Everyone shares one rate limit | A proxy is in front and `TRUST_PROXY=1` is not set. |
| 411 on create | A proxy removed `Content-Length`; keep request buffering on. |
| 413 or 408 on upload | Over 10 MB of files, or the upload took more than 30 seconds. |
| "Server is full" (507) | 500 MB or 1,000 shares reached; wait for expiry. |
| Not installable, no offline page | Browsers require HTTPS (localhost is exempt). |
| Old page after an update | Reload once; the offline copy is used only when the server is unreachable. |
| Library empty | Site data was cleared, or a private window is in use. |
