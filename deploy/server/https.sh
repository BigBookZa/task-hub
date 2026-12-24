#!/usr/bin/env bash
# https://task.example.com:<порт> для Task Hub (по умолчанию 4443). 443, xray, Marzban и marzban-proxy НЕ трогаются.
#   bash server/https.sh [--port 4443]   установка и проверка → HTTPS OK
#   bash server/https.sh --check         только проверка
#   bash server/https.sh --undo          убрать сайт nginx и правило ufw (сертификат и Task Hub остаются)
# Как устроено:
#   сертификат Let's Encrypt — certbot этого сервера, HTTP-01 через уже работающий nginx marzban-proxy на 80
#   (он отдаёт /.well-known/acme-challenge/ из /opt/marzban-proxy/certbot/www для любого имени);
#   продление — certbot.timer, после продления nginx перечитывает сертификат (хук deploy);
#   отдельный nginx этого сервера слушает только порт Task Hub (на 80 и 443 не встаёт), чужие имена — обрыв;
#   Task Hub — как и был, 127.0.0.1:8781, адрес клиента и https — из заголовков nginx.
set -euo pipefail

NAME=task.example.com
PORT=4443
MODE=install
while [ $# -gt 0 ]; do
  case "$1" in
    --port) PORT="$2"; shift 2 ;;
    --check) MODE=check; shift ;;
    --undo) MODE=undo; shift ;;
    *) echo "непонятный параметр: $1"; exit 2 ;;
  esac
done

ENVF=/etc/taskhub/taskhub.env
WEBROOT=/opt/marzban-proxy/certbot/www
LIVE=/etc/letsencrypt/live/$NAME
SITE=/etc/nginx/sites-available/taskhub
XRAY_CFG=/var/lib/marzban/xray_config.json
STATE=/var/lib/taskhub-https
HOOK=/etc/letsencrypt/renewal-hooks/deploy/taskhub-nginx.sh

say() { echo "== $*"; }
die() { echo "ОШИБКА: $*" >&2; echo "HTTPS FAIL"; exit 1; }
[ "$(id -u)" = 0 ] || die "запускать от root"
[ -f "$ENVF" ] || die "Task Hub не установлен (нет $ENVF) — сначала server/install.sh"
TH_PORT="$(sed -n 's/^TASKHUB_PORT=//p' "$ENVF")"
IP="$(getent ahostsv4 "$NAME" | awk 'NR==1{print $1}')"
[ -n "$IP" ] || die "имя $NAME не находится"

# ---------- проверка ----------
FAILS=0
ok() { echo "ok   $*"; }
bad() { echo "FAIL $*"; FAILS=$((FAILS + 1)); }
code() { curl -s -o /dev/null -w '%{http_code}' --max-time 10 --resolve "$NAME:$PORT:$IP" "$@" || true; }

check() {
  set +e  # проверка идёт до конца, итог — по числу FAIL
  local url="https://$NAME:$PORT" c h
  c="$(code "$url/api/health")"
  [ "$c" = 200 ] && ok "$url/api/health — 200, сертификат принят curl" || bad "$url/api/health — $c"
  c="$(code "$url/api/day")"
  [ "$c" = 401 ] && ok "без входа /api/day — 401" || bad "без входа /api/day — $c (ждали 401)"
  c="$(code -H 'Host: evil.example' "$url/api/health")"
  [ "$c" != 200 ] && ok "чужое имя в Host — отказ ($c)" || bad "чужое имя в Host — 200"
  if curl -sk -o /dev/null --max-time 10 --resolve "other.example:$PORT:$IP" "https://other.example:$PORT/" 2>/dev/null; then
    bad "чужое имя в TLS (SNI) — соединение принято"
  else
    ok "чужое имя в TLS (SNI) — обрыв рукопожатия"
  fi
  h="$(curl -s -D - -o /dev/null --max-time 10 --resolve "$NAME:$PORT:$IP" "$url/" | tr -d '\r')"
  echo "$h" | grep -qi '^strict-transport-security: max-age=31536000' && ok "HSTS" || bad "нет HSTS"
  echo "$h" | grep -qi "^content-security-policy: .*frame-ancestors 'none'" && ok "CSP из Task Hub" || bad "нет CSP"
  echo "$h" | grep -qi '^server: nginx$' && ok "версия nginx скрыта" || bad "nginx показывает версию"
  local end
  end="$(openssl x509 -enddate -noout -in "$LIVE/cert.pem" 2>/dev/null | cut -d= -f2)"
  [ -n "$end" ] && ok "сертификат Let's Encrypt до $end" || bad "нет сертификата $LIVE"
  systemctl is-enabled --quiet certbot.timer && systemctl is-active --quiet certbot.timer \
    && ok "certbot.timer включён: $(systemctl show certbot.timer -p NextElapseUSecRealtime --value)" || bad "certbot.timer не активен"
  [ -x "$HOOK" ] && ok "после продления nginx перечитывает сертификат" || bad "нет хука $HOOK"
  if certbot renew --dry-run --cert-name "$NAME" --no-random-sleep-on-renew >/tmp/th-dry.log 2>&1; then
    ok "пробное продление прошло"
  else
    bad "пробное продление: $(tail -3 /tmp/th-dry.log | tr '\n' ' ')"
  fi
  rm -f /tmp/th-dry.log
  local pid u
  pid="$(systemctl show taskhub -p MainPID --value)"
  u="$(ps -o user= -p "$pid" 2>/dev/null | tr -d ' ')"
  [ "$u" = taskhub ] && ok "Task Hub работает от пользователя taskhub" || bad "Task Hub работает от «$u»"
  local where
  where="$(ss -Hltn "sport = :$TH_PORT" | awk '{print $4}' | sort -u | tr '\n' ' ')"
  [ "$where" = "127.0.0.1:$TH_PORT " ] && ok "Task Hub слушает только 127.0.0.1:$TH_PORT" || bad "Task Hub слушает: $where"
  if nginx -T 2>/dev/null | grep -E '^\s*listen' | grep -qvE "^\s*listen $PORT "; then
    bad "у nginx есть listen не на $PORT"
  else
    ok "nginx этого сервера слушает только $PORT"
  fi
  systemctl is-active --quiet nginx && ok "nginx работает, перезапуск при сбое: $(systemctl show nginx -p Restart --value)" || bad "nginx не работает"
  # VPN и соседи — как были
  if [ -f "$STATE/xray.sha256" ]; then
    sha256sum -c --quiet "$STATE/xray.sha256" >/dev/null 2>&1 && ok "конфиг xray Marzban не менялся" || bad "конфиг xray Marzban изменился"
  fi
  for p in 443 8443 9443; do
    ss -Hltnp "sport = :$p" | grep -q '"xray"' && ok "порт $p — xray" || bad "порт $p — не xray"
  done
  c="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 -H 'Host: matrix.example.com' http://127.0.0.1/ || true)"
  [ "$c" = 301 ] && ok "marzban-proxy на 80 отвечает как раньше (matrix → 301)" || bad "marzban-proxy на 80: $c"
  echo "Гермес работает от: $(ps -eo user,args | grep -i '[h]ermes' | awk '{print $1}' | sort -u | tr '\n' ' ')"
  c="$(code 'https://task.example.com:'"$PORT"'/mcp')"
  [ "$c" = 404 ] && ok "MCP снаружи закрыт (404)" || bad "MCP снаружи: $c"
  if [ "$FAILS" = 0 ]; then echo "HTTPS OK"; else echo "HTTPS FAIL ($FAILS)"; return 1; fi
}

if [ "$MODE" = check ]; then
  [ -f "$SITE" ] && PORT="$(sed -n 's/^\s*listen \([0-9]*\) ssl http2 default_server;/\1/p' "$SITE" | head -1)"
  check
  exit $?
fi

if [ "$MODE" = undo ]; then
  rm -f /etc/nginx/sites-enabled/taskhub "$SITE" "$HOOK"
  systemctl disable --now nginx || true
  command -v ufw >/dev/null && ufw status | grep -q 'Status: active' && ufw delete allow "$PORT/tcp" || true
  sed -i "s|^TASKHUB_PUBLIC_URL=.*|TASKHUB_PUBLIC_URL=https://$NAME|" "$ENVF"
  systemctl restart taskhub
  echo "сайт убран; сертификат в $LIVE и Task Hub на 127.0.0.1:$TH_PORT остались"
  echo "UNDO OK"
  exit 0
fi

# ---------- установка ----------
say "Task Hub на https://$NAME:$PORT ($IP), 443 и xray не трогаются"
if ss -Hltn "sport = :$PORT" | grep -q . && ! ss -Hltnp "sport = :$PORT" | grep -q '"nginx"'; then
  die "порт $PORT занят: $(ss -Hltnp "sport = :$PORT" | awk '{print $6}' | head -1)"
fi
[ -d "$WEBROOT" ] || die "нет $WEBROOT — откуда certbot будет отдавать проверку"
install -d -m 700 "$STATE"
[ -f "$STATE/xray.sha256" ] || { [ -f "$XRAY_CFG" ] && sha256sum "$XRAY_CFG" > "$STATE/xray.sha256"; }

# 1. nginx: ставится без запуска (иначе пакетный сайт default полезет на занятый 80)
if ! command -v nginx >/dev/null 2>&1; then
  [ -e /usr/sbin/policy-rc.d ] && die "/usr/sbin/policy-rc.d уже есть — ставлю nginx только без него"
  printf '#!/bin/sh\nexit 101\n' > /usr/sbin/policy-rc.d
  chmod 755 /usr/sbin/policy-rc.d
  trap 'rm -f /usr/sbin/policy-rc.d' EXIT
  DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends nginx >/dev/null \
    || { apt-get update >/dev/null && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends nginx >/dev/null; }
  rm -f /usr/sbin/policy-rc.d
  trap - EXIT
  say "nginx $(nginx -v 2>&1 | cut -d/ -f2) поставлен"
fi
rm -f /etc/nginx/sites-enabled/default
install -d /etc/systemd/system/nginx.service.d
cat > /etc/systemd/system/nginx.service.d/restart.conf <<'EOF'
[Service]
Restart=on-failure
RestartSec=3
EOF
systemctl daemon-reload

# 2. сертификат
if [ ! -f "$LIVE/fullchain.pem" ]; then
  ACC=()
  n="$(find /etc/letsencrypt/accounts -name regr.json 2>/dev/null | wc -l)"
  if [ "$n" = 0 ]; then
    ACC=(--register-unsafely-without-email)
  elif [ "$n" -gt 1 ]; then
    ACC=(--account "$(basename "$(dirname "$(find /etc/letsencrypt/accounts -name regr.json | head -1)")")")
  fi
  certbot certonly --webroot -w "$WEBROOT" -d "$NAME" --non-interactive --agree-tos --no-eff-email "${ACC[@]}" \
    || die "certbot не выпустил сертификат"
  say "сертификат выпущен"
fi
install -d "$(dirname "$HOOK")"
printf '#!/bin/sh\nsystemctl reload nginx 2>/dev/null || true\n' > "$HOOK"
chmod 755 "$HOOK"
systemctl enable --now --quiet certbot.timer

# 3. сайт
cat > /etc/nginx/snippets/taskhub-proxy.conf <<EOF
proxy_pass http://127.0.0.1:$TH_PORT;
proxy_http_version 1.1;
proxy_set_header Host \$http_host;
proxy_set_header X-Forwarded-For \$remote_addr;
proxy_set_header X-Forwarded-Proto https;
proxy_set_header Connection "";
EOF
cat > "$SITE" <<EOF
# Task Hub: https://$NAME:$PORT → 127.0.0.1:$TH_PORT. Сделано server/https.sh; 80 и 443 здесь не слушаются.
limit_req_zone \$binary_remote_addr zone=th_auth:1m rate=10r/m;

server {
    listen $PORT ssl http2 default_server;
    server_name _;
    ssl_reject_handshake on;
    return 444;
}

server {
    listen $PORT ssl http2;
    server_name $NAME;

    ssl_certificate $LIVE/fullchain.pem;
    ssl_certificate_key $LIVE/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers off;
    ssl_session_cache shared:th_ssl:5m;
    ssl_session_timeout 1d;
    ssl_session_tickets off;

    server_tokens off;
    client_max_body_size 11m;
    add_header Strict-Transport-Security "max-age=31536000" always;
    access_log off;

    location = /api/auth/login {
        limit_req zone=th_auth burst=10 nodelay;
        limit_req_status 429;
        include snippets/taskhub-proxy.conf;
    }
    location ~ ^/api/(hermes|chat)/stream {
        proxy_buffering off;
        proxy_read_timeout 3700s;
        include snippets/taskhub-proxy.conf;
    }
    # MCP — только для Гермеса на этом же сервере (127.0.0.1:$TH_PORT), снаружи закрыт
    location /mcp {
        return 404;
    }
    location / {
        proxy_read_timeout 120s;
        include snippets/taskhub-proxy.conf;
    }
}
EOF
ln -sf "$SITE" /etc/nginx/sites-enabled/taskhub
sed -i 's/^\s*#\?\s*server_tokens .*/\tserver_tokens off;/' /etc/nginx/nginx.conf
nginx -t 2>&1 | tail -2
systemctl enable --quiet nginx
systemctl restart nginx
say "nginx слушает $PORT"

# 4. брандмауэр
if command -v ufw >/dev/null && ufw status | grep -q 'Status: active'; then
  ufw allow "$PORT/tcp" comment 'Task Hub' >/dev/null
  say "ufw: открыт $PORT/tcp"
else
  say "ufw выключен; цепочка INPUT: $(iptables -S INPUT 2>/dev/null | head -1)"
fi

# 5. адрес Task Hub для ссылок и cookie Secure
sed -i "s|^TASKHUB_PUBLIC_URL=.*|TASKHUB_PUBLIC_URL=https://$NAME:$PORT|" "$ENVF"
systemctl restart taskhub
for _ in $(seq 1 30); do
  sleep 1
  [ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$TH_PORT/api/health" || true)" = 200 ] && break
done
say "Task Hub перезапущен с адресом https://$NAME:$PORT"

check
