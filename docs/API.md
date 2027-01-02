# API

All calls are `POST` with `Content-Type: application/json`. Errors are `{"error": "..."}`.

## /api/shares
Body: `{items, minutes, password?, once?, maxViews?}`. `items` holds 1 to 30 of `{kind:"text", text, as?}` (`as`: text, number, phone, email, url, code) or `{kind:"file", name, type, data}` (base64). `minutes`: 10, 60, 1440 (default) or 10080. `maxViews`: 1 to 100, ignored with `once`. `Content-Length` is required.

201: `{code, owner, expires}`. Keep `owner` to revoke. Errors: 400, 411, 413, 429, 503, 507.

## /api/retrieve
Body: `{code, password?}`. 200: `{items, expires, once, remaining?}`. Errors: 401 with `password:true` (and `sixCharacters:true` when the share's password follows the six-character rule), 404, 429, 503.

After many wrong codes (see [operations](OPERATIONS.md)) the answer is 429 with `challenge: {token, bits}`, given before the code is looked at. Find a string `s` of at most 20 characters for which SHA-256 of `token + ":" + s` starts with `bits` zero bits, and send the same body again with `proof: {token, solution: s}`. A puzzle is for that code, lasts two minutes and works once. Other 429s carry no `challenge`.

## /api/revoke
Body: `{code, owner}`. 200 `{ok:true}`, or 404.

## /api/status
Body: `{shares:[{code, owner}]}` (30 at most). 200: `{active:[true|false|null], state:['active'|'held'|'gone']}`. `held` (kept back after a restore, may be served again) has `active: null`. `gone` covers revoked, used up and expired; they are not told apart.

## Other
`GET /healthz` and `GET /readyz` return `{"ok":true}` or 503. Every reply has `X-Request-ID`. A network that opens more than its ten-minute allowance gets 429; a single-open share refused this way is not used up. A full or nearly full disk, or full storage, answers 507; opening and revoking still work while new shares are refused.

## Limits
14 MB request body (4 KB for calls other than create), 200,000 characters per text item, 10 MB of files per share, 50 MB stored per network, 500 MB and 1,000 shares in total. Per network: 20 creates per 10 minutes, 10 failed opens per minute, 30 status calls per minute. Per share: 20 wrong passwords per 15 minutes. A network is one IPv4 address or one IPv6 /64.

`password` must be a string and `once` a boolean, or the share is refused with 400. A password, if given and not empty, must be exactly 6 characters, letters (A–Z, either case) and digits (0–9) with at least one of each; it is held as upper case. Shares made before this rule open with their password exactly as typed. 429 is also returned after 30 password attempts or 60 revoke requests in a minute from one network. A busy server answers 503 after reading the whole upload.

A network may hold 50 MB and 100 live shares, and an IPv6 /48 200 MB and 400; beyond that a new share gets 429 until one expires or is revoked.
