#!/usr/bin/env bash
# Осмотр сервера перед настройкой https для Task Hub. Только чтение, ничего не меняет.
# Ключи, пароли, UUID клиентов и закрытые ключи xray НЕ печатаются — только порты, протоколы, имена и fallbacks.
#   bash server/inventory.sh > inventory.txt   и прислать inventory.txt
set -uo pipefail

h() { echo; echo "### $*"; }

h "система"
uname -m
. /etc/os-release 2>/dev/null && echo "$PRETTY_NAME"
/usr/bin/python3 --version 2>&1
free -m | sed -n '1,2p'
df -h / | tail -1

h "кто слушает TCP"
ss -Hltnp 2>/dev/null | awk '{print $4, $6}' | sed -E 's/pid=[0-9]+,fd=[0-9]+//g' | sort -u

h "кто слушает UDP"
ss -Hlunp 2>/dev/null | awk '{print $4, $6}' | sed -E 's/pid=[0-9]+,fd=[0-9]+//g' | sort -u

h "службы"
systemctl list-units --type=service --state=running --no-legend 2>/dev/null \
  | grep -Ei 'xray|v2ray|sing-box|nginx|caddy|haproxy|marzban|docker|hermes|certbot|apache|angie|amnezia|wg' \
  | awk '{print $1}'
systemctl list-timers --all --no-legend 2>/dev/null | grep -Ei 'certbot|acme' | awk '{print $(NF-1), $NF}'

h "docker"
if command -v docker >/dev/null 2>&1; then
  docker ps --format '{{.Names}} | {{.Image}} | {{.Ports}}' 2>&1
  for c in $(docker ps --format '{{.Names}}' 2>/dev/null); do
    echo "$c: network=$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$c" 2>/dev/null)" \
         "mounts=$(docker inspect -f '{{range .Mounts}}{{.Source}}->{{.Destination}} {{end}}' "$c" 2>/dev/null)"
  done
else
  echo "docker нет"
fi

h "nginx"
if command -v nginx >/dev/null 2>&1; then
  nginx -v 2>&1
  ls -l /etc/nginx/sites-enabled /etc/nginx/conf.d 2>&1
  nginx -T 2>/dev/null | grep -nE '^# configuration file|^\s*(listen|server_name|stream|ssl_preread|proxy_pass|proxy_protocol|map)\b' | head -80
else
  echo "nginx нет"
fi

h "сертификаты"
command -v certbot >/dev/null 2>&1 && certbot --version 2>&1 && certbot certificates 2>/dev/null | grep -E 'Certificate Name|Domains|Expiry'
ls /etc/letsencrypt/live 2>/dev/null
command -v acme.sh >/dev/null 2>&1 && echo "acme.sh есть"
ls -d /root/.acme.sh 2>/dev/null

h "xray: конфиги (без ключей)"
for f in /usr/local/etc/xray/config.json /etc/xray/config.json /usr/local/etc/xray/*.json /var/lib/marzban/xray_config.json /opt/marzban/xray_config.json /etc/sing-box/config.json; do
  [ -f "$f" ] || continue
  echo "--- $f ($(stat -c '%U %a %y' "$f"))"
  /usr/bin/python3 - "$f" <<'PY'
import json, sys
try:
    c = json.load(open(sys.argv[1], encoding="utf-8"))
except Exception as e:
    print("  не JSON:", type(e).__name__); sys.exit()
for ib in c.get("inbounds", []):
    st = ib.get("streamSettings") or {}
    sec = st.get("security", "none")
    row = {"tag": ib.get("tag"), "listen": ib.get("listen"), "port": ib.get("port"), "protocol": ib.get("protocol"),
           "network": st.get("network"), "security": sec}
    if sec == "reality":
        r = st.get("realitySettings") or {}
        row["reality"] = {"dest": r.get("dest") or r.get("target"), "serverNames": r.get("serverNames"), "xver": r.get("xver")}
    if sec == "tls":
        t = st.get("tlsSettings") or {}
        row["tls"] = {"serverName": t.get("serverName"), "alpn": t.get("alpn"),
                      "certs": [x.get("certificateFile") for x in t.get("certificates", [])]}
    fb = (ib.get("settings") or {}).get("fallbacks")
    if fb:
        row["fallbacks"] = [{k: f.get(k) for k in ("name", "alpn", "path", "dest", "xver") if k in f} for f in fb]
    sp = (ib.get("sniffing") or {}).get("enabled")
    row["sniffing"] = sp
    print(" ", json.dumps(row, ensure_ascii=False))
print("  outbounds:", [o.get("protocol") for o in c.get("outbounds", [])])
PY
done
pgrep -a xray 2>/dev/null | cut -c1-160

h "Гермес: от чьего имени"
ps -eo user,pid,etime,args 2>/dev/null | grep -i '[h]ermes' | cut -c1-160

h "имя task.example.com"
getent ahosts task.example.com | head -3
hostname -I 2>/dev/null

h "Task Hub"
id taskhub 2>&1
ls -ld /opt/taskhub /var/lib/taskhub /etc/taskhub 2>&1
systemctl is-active taskhub 2>&1

echo
echo "INVENTORY DONE"
