#!/usr/bin/env bash
# Installs Claimcode by the steps in deploy/README.md on a DISPOSABLE Linux machine with systemd, then
# drills restart, crash, backup and restore. It changes system files. Never run it on a machine you keep.
# Needs: root, nginx, openssl, curl, jq, node 22.13+, run from the repository root.
set -euo pipefail
[ "${REHEARSAL_ON_DISPOSABLE_MACHINE:-}" = yes ] || { echo 'Set REHEARSAL_ON_DISPOSABLE_MACHINE=yes to confirm.'; exit 2; }
HOST=claimcode.test
failed=0
check() { if eval "$2" >/dev/null 2>&1; then echo "ok   $1"; else echo "FAIL $1"; failed=1; fi; }
web() { curl -sk --noproxy '*' --resolve "$HOST:443:127.0.0.1" --resolve "$HOST:80:127.0.0.1" "$@"; }
post() { sleep 0.6; web -H 'Content-Type: application/json' -d "$2" "${@:3}" "https://$HOST/api/$1"; }
status() { post "$1" "$2" -o /dev/null -w '%{http_code}'; }
make_share() { post shares "{\"items\":[{\"kind\":\"text\",\"text\":\"REHEARSAL-SECRET\"}]${1:-}}"; }
open_status() { status retrieve "{\"code\":\"$(jq -r .code <<<"$1")\"}"; }
wait_ready() { for _ in $(seq 100); do curl -sf --noproxy '*' http://127.0.0.1:3000/readyz >/dev/null && return 0; sleep 0.2; done; return 1; }
DB=/var/lib/claimcode/clipboard.db
admin() { (set -a; . /etc/claimcode.env; DB_PATH=$DB node /opt/claimcode/scripts/admin.js "$@"); }

echo '== install'
mkdir -p /opt/claimcode && cp -r . /opt/claimcode/
[ -x /usr/bin/node ] && /usr/bin/node -e 'process.exit(process.versions.node.split(".")[0]>=22?0:1)' || install -m 755 "$(command -v node)" /usr/bin/node
printf 'DATA_KEY=%s\n' "$(openssl rand -hex 32)" >/etc/claimcode.env && chmod 600 /etc/claimcode.env
sed "s#^Environment=.*#& PUBLIC_URL=https://$HOST#" deploy/claimcode.service >/etc/systemd/system/claimcode.service
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=$HOST" -keyout /etc/ssl/private/$HOST.key -out /etc/ssl/certs/$HOST.crt 2>/dev/null
# This machine is only ever reached over loopback. Binding just that also works on CI runners that have their own
# process on 127.0.0.2:443, which makes nginx's bind to every address fail with "Address already in use".
sed "s/listen 80;/listen 127.0.0.1:80;/;s/listen 443 ssl;/listen 127.0.0.1:443 ssl;/;s/example\.com/$HOST/g;s#/etc/letsencrypt/live/$HOST/fullchain.pem#/etc/ssl/certs/$HOST.crt#;s#/etc/letsencrypt/live/$HOST/privkey.pem#/etc/ssl/private/$HOST.key#" deploy/nginx.conf >/etc/nginx/conf.d/claimcode.conf
systemctl daemon-reload && systemctl enable --now claimcode
nginx -t && systemctl reload-or-restart nginx || { journalctl -u nginx --no-pager | tail -20; ss -Hltnp 'sport = :80 or sport = :443'; exit 1; }
wait_ready || { journalctl -u claimcode --no-pager | tail -30; exit 1; }
[ "${REHEARSAL_INSTALL_ONLY:-}" = yes ] && { echo 'INSTALL OK'; exit 0; }

echo '== service'
pid=$(systemctl show claimcode -p MainPID --value)
check 'service is active' 'systemctl is-active claimcode'
check 'runs without root' "[ \"\$(ps -o uid= -p $pid | tr -d ' ')\" != 0 ]"
check 'database is owner-only' "[ \"\$(stat -L -c %a $DB)\" = 600 ]"
check 'ledger exists and is owner-only' "[ \"\$(stat -L -c %a $DB.ledger)\" = 600 ]"
check 'app listens on this machine only' "[ \"\$(ss -Hltn 'sport = :3000' | awk '{print \$4}')\" = 127.0.0.1:3000 ]"

echo '== proxy and HTTPS'
check 'http redirects to https' "[ \"\$(web -o /dev/null -w '%{http_code}' http://$HOST/)\" = 301 ]"
check 'https serves the page with HSTS' "web -D- -o /dev/null https://$HOST/ | grep -qi '^strict-transport-security'"
check 'security headers reach the browser' "web -D- -o /dev/null https://$HOST/ | grep -qi \"object-src 'none'\""
check 'other methods are refused' "[ \"\$(web -o /dev/null -w '%{http_code}' -X PUT https://$HOST/)\" = 405 ]"
codes=; for i in $(seq 12); do codes="$codes $(status retrieve '{"code":"WRONG"}' -H "X-Forwarded-For: 198.51.100.$i")"; done
check 'a forged X-Forwarded-For does not escape the guess limit' "grep -q 429 <<<'$codes'"
echo '     (waiting a minute for that limit to clear)'; sleep 61

echo '== outgoing network, from inside the service'
cgroup=/sys/fs/cgroup$(systemctl show claimcode -p ControlGroup --value)
check 'control: this machine can reach the internet' 'curl -s -m 8 -o /dev/null https://1.1.1.1'
check 'a test process can be put under the service rules' "bash -c 'echo \$\$ >$cgroup/cgroup.procs'"
check 'the service cannot' "! bash -c 'echo \$\$ >$cgroup/cgroup.procs || exit 0; exec curl -s -m 8 -o /dev/null https://1.1.1.1'"
check 'nor the cloud metadata address' "! bash -c 'echo \$\$ >$cgroup/cgroup.procs || exit 0; exec curl -s -m 8 -o /dev/null http://169.254.169.254/'"

echo '== share, restart, crash'
kept=$(make_share); revoked=$(make_share); once=$(make_share ',"once":true')
check 'create and open' "[ $(open_status "$kept") = 200 ]"
systemctl restart claimcode; wait_ready
check 'shares survive a restart' "[ $(open_status "$kept") = 200 ]"
old=$(systemctl show claimcode -p MainPID --value); kill -9 "$old"; sleep 1; wait_ready
check 'systemd restarts it after a crash' "[ \"\$(systemctl show claimcode -p MainPID --value)\" != $old ]"
check 'shares survive a crash' "[ $(open_status "$kept") = 200 ]"
began=$(date +%s); systemctl stop claimcode
check 'stops cleanly within the time limit' "[ \$((\$(date +%s)-$began)) -le 12 ] && [ \"\$(systemctl show claimcode -p ExecMainStatus --value)\" = 0 ]"
systemctl start claimcode; wait_ready

echo '== backup and restore, as documented'
admin backup /root/backup.db
check 'backup verifies' 'admin verify /root/backup.db'
check 'open the one-time share after the backup' "[ $(open_status "$once") = 200 ]"
check 'revoke a share after the backup' "[ $(status revoke "$revoked") = 200 ]"
refused=$(admin restore /root/backup.db 2>&1) && refused="NOT REFUSED $refused"
check 'restore refuses while the service runs' "grep -q 'Not restored: the server is running' <<<\"\$refused\""
check 'and the service is untouched' "systemctl is-active claimcode && [ $(open_status "$kept") = 200 ] && ! ls $DB.before-restore-* && ! ls $DB.restoring"
restore() {
  systemctl stop claimcode
  admin restore /root/backup.db >/dev/null
  systemctl reset-failed claimcode; systemctl start claimcode && wait_ready
}
check 'admin.js restore, then the service starts on the restored file' restore
check 'the restored file belongs to the service user' "[ \"\$(stat -L -c %u $DB)\" = \"\$(stat -L -c %u /var/lib/claimcode)\" ]"
check 'after restore, an untouched share opens' "[ $(open_status "$kept") = 200 ]"
check 'after restore, the revoked share stays revoked' "[ $(open_status "$revoked") = 404 ]"
check 'after restore, the one-time share stays used' "[ $(open_status "$once") = 404 ]"
systemctl stop claimcode; mv $DB.ledger /root/ledger.lost; systemctl start claimcode; wait_ready
check 'with the ledger lost, shares are held' "[ $(open_status "$kept") = 404 ] && admin held | grep -q '^[1-9]'"
logs() { journalctl -u claimcode -u nginx --no-pager >/root/journal.txt; }
logs; check 'the hold is logged' 'grep -q restore_hold /root/journal.txt'
admin release
check 'the operator can release them' "[ $(open_status "$kept") = 200 ]"

echo '== ledger on its own volume, as documented'
systemctl stop claimcode
mkdir -p /var/lib/private/claimcode-ledger && mount -t tmpfs -o size=200m,mode=700 tmpfs /var/lib/private/claimcode-ledger
mkdir -p /etc/systemd/system/claimcode.service.d
cat >/etc/systemd/system/claimcode.service.d/ledger.conf <<'CONF'
[Unit]
RequiresMountsFor=/var/lib/private/claimcode-ledger
AssertPathIsMountPoint=/var/lib/private/claimcode-ledger
[Service]
StateDirectory=claimcode-ledger
Environment=LEDGER_PATH=/var/lib/claimcode-ledger/shares.ledger
CONF
mv $DB.ledger /var/lib/private/claimcode-ledger/shares.ledger
systemctl daemon-reload && systemctl reset-failed claimcode && systemctl start claimcode
check 'starts with the ledger moved' 'wait_ready'
LEDGER=/var/lib/claimcode-ledger/shares.ledger
check 'the ledger is on the other volume' "[ \"\$(stat -L -c %d $LEDGER)\" != \"\$(stat -L -c %d $DB)\" ]"
moved=$(make_share)
admin backup /root/volume.db >/dev/null
check 'revoke writes there' "[ $(status revoke "$moved") = 200 ]"
systemctl stop claimcode; admin restore /root/volume.db >/dev/null; systemctl reset-failed claimcode; systemctl start claimcode; wait_ready
check 'after restore, it stays revoked' "[ $(open_status "$moved") = 404 ]"
check 'and nothing is held' "admin held | grep -q '^0 '"
check 'the operator tool finds the ledger by itself' "{ admin remove $(jq -r .code <<<"$kept")x 2>&1 || true; } | grep -q recorded"

systemctl stop claimcode; umount /var/lib/private/claimcode-ledger
check 'without its volume the service does not start' '! timeout 60 systemctl start claimcode && ! systemctl is-active claimcode'
systemctl stop claimcode; rm -rf /etc/systemd/system/claimcode.service.d; systemctl daemon-reload; systemctl reset-failed claimcode; systemctl start claimcode
check 'with the drop-in removed and no ledger, it starts' 'wait_ready'
check 'and holds the shares' "[ \$(open_status '$kept') = 404 ]"
admin release >/dev/null

echo '== monitoring'
cp deploy/claimcode-health.service deploy/claimcode-health.timer deploy/claimcode-alert.service /etc/systemd/system/
# A receiver on this machine stands in for the operator's webhook.
cat >/root/sink.py <<'PY'
import http.server
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        open('/root/alerts.txt','a').write(self.rfile.read(int(self.headers['Content-Length'])).decode()+'\n'); self.send_response(200); self.end_headers()
    def log_message(self,*a): pass
http.server.HTTPServer(('127.0.0.1',3999),H).serve_forever()
PY
python3 -I /root/sink.py & sink=$!
echo 'ALERT_URL=http://127.0.0.1:3999/' >/etc/claimcode-alert.env && chmod 600 /etc/claimcode-alert.env && systemctl daemon-reload
check 'the health check passes while the service is well' 'systemctl start claimcode-health.service'
check 'the timer can be enabled' 'systemctl enable --now claimcode-health.timer && systemctl is-active claimcode-health.timer'
systemctl stop claimcode
check 'no alert while the service is well' '[ ! -s /root/alerts.txt ]'
check 'the health check fails when the service is down' '! systemctl start claimcode-health.service'
sleep 3
check 'and the alert arrives at the receiver' "jq -e '.text | test(\"not ready\")' /root/alerts.txt"
kill $sink
systemctl reset-failed claimcode claimcode-health.service; systemctl start claimcode; wait_ready

echo '== bad configuration and logs'
cp /etc/claimcode.env /root/env.good; echo 'DATA_KEY=NOT-A-KEY-9f3a' >/etc/claimcode.env; systemctl reset-failed claimcode; systemctl restart claimcode || true; sleep 2
check 'a bad key stops the start' '! curl -sf --noproxy "*" http://127.0.0.1:3000/healthz'
logs; check 'and says why without printing it' "grep -q 'Configuration: DATA_KEY' /root/journal.txt && ! grep -q NOT-A-KEY /root/journal.txt"
cp /root/env.good /etc/claimcode.env; systemctl reset-failed claimcode; systemctl restart claimcode; wait_ready
check 'recovers once corrected' "[ $(open_status "$kept") = 200 ]"
code=$(jq -r .code <<<"$kept")
logs; check 'the journal holds no content, codes or keys' "[ -s /root/journal.txt ] && ! grep -qE 'REHEARSAL-SECRET|$code|$(cut -d= -f2 /root/env.good)' /root/journal.txt"
check 'nginx logs hold no codes' "! grep -rq '$code' /var/log/nginx"
systemd-analyze security claimcode --no-pager | tail -1

[ $failed = 0 ] && echo 'REHEARSAL PASSED' || { echo 'REHEARSAL FAILED'; journalctl -u claimcode --no-pager | tail -40; exit 1; }
