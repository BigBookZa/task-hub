#!/usr/bin/env bash
# Установка и обновление Task Hub на сервере (Ubuntu 24.04). Запуск от root из распакованного комплекта:
#   bash server/install.sh [--data taskhub-data-*.zip] [--port 8781]
# Что делает (повторный запуск — обновление кода, данные и ключи не трогаются):
#   пользователь taskhub без входа; код и пакеты → /opt/taskhub (root, только чтение); данные → /var/lib/taskhub (700);
#   ключи → /etc/taskhub/taskhub.env (root:taskhub 640, создаются один раз); служба taskhub.service на 127.0.0.1:<порт>;
#   перенос данных из файла — только если базы ещё нет. Неудачный запуск новой версии — возврат прежней.
# nginx, сертификат и xray здесь не трогаются — это server/https.sh.
set -euo pipefail

KIT="$(cd "$(dirname "$0")/.." && pwd)"
DATA_ZIP=""
PORT=""
while [ $# -gt 0 ]; do
  case "$1" in
    --data) DATA_ZIP="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    *) echo "непонятный параметр: $1"; exit 2 ;;
  esac
done

APP=/opt/taskhub
VAR=/var/lib/taskhub
ETC=/etc/taskhub
ENVF=$ETC/taskhub.env
UNIT=/etc/systemd/system/taskhub.service
PUBLIC_URL=https://task.example.com
HOST_NAME=task.example.com

say() { echo "== $*"; }
die() { echo "ОШИБКА: $*" >&2; echo "INSTALL FAIL"; exit 1; }

[ "$(id -u)" = 0 ] || die "запускать от root"
[ -f "$KIT/VERSION" ] && [ -d "$KIT/app/taskhub" ] && [ -d "$KIT/site" ] || die "это не комплект Task Hub: $KIT"
[ "$(uname -m)" = x86_64 ] || die "пакеты собраны под x86_64, а здесь $(uname -m)"
VER="$(cat "$KIT/VERSION")"
PYV="$(/usr/bin/python3 -c 'import sys; print("%d.%d" % sys.version_info[:2])')" || die "нет /usr/bin/python3"
[ "$PYV" = "3.12" ] || die "нужен Python 3.12 (пакеты собраны под него), а здесь $PYV"
say "Task Hub $VER, Python $PYV"

# 1. пользователь
if ! id taskhub >/dev/null 2>&1; then
  useradd --system --home-dir "$VAR" --no-create-home --shell /usr/sbin/nologin --user-group taskhub
  say "создан пользователь taskhub"
fi

# 2. папки данных и ключей
install -d -o taskhub -g taskhub -m 700 "$VAR"
install -d -o root -g taskhub -m 750 "$ETC"

# 3. ключи — один раз; порт — из ключей, параметра или 8781
if [ ! -f "$ENVF" ]; then
  PORT="${PORT:-8781}"
  if ss -Hltn "sport = :$PORT" | grep -q .; then die "порт $PORT уже занят — укажите другой: --port N"; fi
  tok() { /usr/bin/python3 -c 'import secrets; print(secrets.token_urlsafe(32))'; }
  umask 027
  cat > "$ENVF" <<EOF
# Task Hub на сервере. Ключи созданы установкой $(date -I); никому не передавать.
TASKHUB_PORT=$PORT
TASKHUB_DB=$VAR/taskhub.sqlite3
TASKHUB_STATIC=$APP/app/static
TASKHUB_TZ=Asia/Yekaterinburg
TASKHUB_AUTH=required
TASKHUB_PUBLIC_URL=$PUBLIC_URL
TASKHUB_ALLOWED_HOSTS=$HOST_NAME
TASKHUB_MCP_TOKEN=$(tok)
TASKHUB_EXT_TOKEN=$(tok)
TASKHUB_ADMIN_TOKEN=$(tok)
# ключ шифрования ключей сервисов («Настройки → Ключи сервисов»); смена — ключи вводить заново
TASKHUB_SECRET_KEY=$(tok)
EOF
  umask 022
  say "ключи записаны в $ENVF"
else
  for k in TASKHUB_EXT_TOKEN TASKHUB_ADMIN_TOKEN TASKHUB_SECRET_KEY; do
    grep -q "^$k=" "$ENVF" || echo "$k=$(/usr/bin/python3 -c 'import secrets; print(secrets.token_urlsafe(32))')" >> "$ENVF"
  done
  [ -z "$PORT" ] || grep -q "^TASKHUB_PORT=$PORT$" "$ENVF" || die "порт уже задан в $ENVF — меняйте там"
fi
chown root:taskhub "$ENVF"; chmod 640 "$ENVF"
PORT="$(sed -n 's/^TASKHUB_PORT=//p' "$ENVF")"
ADMIN="$(sed -n 's/^TASKHUB_ADMIN_TOKEN=//p' "$ENVF")"

# 4. код: сначала рядом, потом подмена; прежняя версия — в $APP.prev
NEW="$APP.new"
rm -rf "$NEW"
install -d -m 755 "$NEW"
cp -a "$KIT/app" "$KIT/site" "$KIT/server" "$KIT/VERSION" "$NEW/"
chown -R root:root "$NEW"
chmod -R u=rwX,go=rX "$NEW"
install -m 644 "$KIT/server/taskhub.service" "$UNIT"
install -m 755 "$KIT/server/taskhub-ctl" /usr/local/bin/taskhub-ctl
systemctl daemon-reload

WAS_ACTIVE=0
systemctl is-active --quiet taskhub && WAS_ACTIVE=1
[ "$WAS_ACTIVE" = 1 ] && systemctl stop taskhub
if [ -d "$APP" ]; then rm -rf "$APP.prev"; mv "$APP" "$APP.prev"; fi
mv "$NEW" "$APP"
say "код $VER на месте"

# 5. данные — только в пустую папку
if [ -n "$DATA_ZIP" ]; then
  [ -f "$DATA_ZIP" ] || die "нет файла $DATA_ZIP"
  TMPZ="$VAR/import.zip"
  install -o taskhub -g taskhub -m 600 "$DATA_ZIP" "$TMPZ"
  out="$(runuser -u taskhub -- /usr/bin/python3 -I "$APP/server/import_data.py" "$TMPZ" "$VAR" 2>&1)" || true
  rm -f "$TMPZ"
  echo "$out"
  echo "$out" | grep -q '^IMPORT OK$' || die "перенос данных не удался"
fi

# 6. запуск и проверка; не поднялась — прежняя версия обратно
systemctl enable --quiet taskhub
systemctl start taskhub
ok=0
for _ in $(seq 1 30); do
  sleep 1
  code="$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $ADMIN" "http://127.0.0.1:$PORT/api/meta" || true)"
  [ "$code" = 200 ] && { ok=1; break; }
done
if [ "$ok" != 1 ]; then
  journalctl -u taskhub -n 30 --no-pager || true
  if [ -d "$APP.prev" ]; then
    systemctl stop taskhub || true
    rm -rf "$APP.failed"; mv "$APP" "$APP.failed"; mv "$APP.prev" "$APP"
    systemctl start taskhub || true
    die "новая версия не запустилась (код ответа $code) — возвращена прежняя, неудачная в $APP.failed"
  fi
  die "служба не отвечает на 127.0.0.1:$PORT (код $code)"
fi
say "служба отвечает на 127.0.0.1:$PORT"
echo "INSTALL OK"
