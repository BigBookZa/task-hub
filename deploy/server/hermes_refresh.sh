#!/usr/bin/env bash
# Гермес перечитывает описания инструментов Task Hub. Шлюз не перезапускается, бот в Telegram работает.
# Запуск от root:  bash hermes_refresh.sh [слово, которое должно появиться в описаниях]...
#
# Зачем: описания шлюз берёт один раз, при первом подключении; после перезапуска Task Hub он подключается заново, но
# описания оставляет прежними. Нужно после обновления, где менялись тексты в mcp_server.py.
# Как: в профиле taskhub выключает подключение (enabled: false) и ждёт, пока шлюз его снимет — он сверяет подключения с
# настройками раз в минуту; потом возвращает файл как был и ждёт новой регистрации. Две-три минуты Гермес в чатах
# Task Hub без инструментов. Чем бы ни кончилось, файл настроек возвращается.
set -uo pipefail
H=${HERMES_HOME:-/root/.hermes}
P=$H/profiles/taskhub
CFG=$P/config.yaml
WAIT=${WAIT:-240}
OFF="MCP server(s) taskhub no longer in config (or disabled)"
ON="MCP server 'taskhub' (HTTP): registered"
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}

say() { echo "$(date +%H:%M:%S) $*"; }
fail() { say "$*"; echo "REFRESH FAIL"; exit 1; }
gateway() { systemctl --user show hermes-gateway -p MainPID --value 2>/dev/null; }
seen() { cat "$H"/logs/agent.log "$H"/logs/gateway.log "$P"/logs/agent.log "$P"/logs/gateway.log 2>/dev/null | grep -cF "$1"; }
wait_more() { # строка, сколько их было, что ждём
  local i
  for ((i = 0; i < WAIT; i += 2)); do
    [ "$(seen "$1")" -gt "$2" ] && return 0
    sleep 2
  done
  say "не дождались за $WAIT с: $3"
  return 1
}
put() { # файл встаёт на место целиком, с прежними правами
  cp "$1" "$CFG.new" && chown --reference="$BAK" "$CFG.new" && chmod --reference="$BAK" "$CFG.new" && mv -f "$CFG.new" "$CFG"
}

[ -f "$CFG" ] || fail "нет профиля: $CFG"
PID=$(gateway)
[ -n "$PID" ] && [ "$PID" != 0 ] || fail "шлюз Гермеса не запущен: при запуске он прочитает описания сам"

WORK=$(mktemp -d) || fail "нет временной папки"
BAK=$WORK/config.yaml
cp -p "$CFG" "$BAK" || fail "не снялась копия настроек"
back() {
  if ! cmp -s "$BAK" "$CFG"; then put "$BAK" && say "настройки возвращены"; fi
  cmp -s "$BAK" "$CFG" && rm -rf "$WORK" || say "НАСТРОЙКИ НЕ ВЕРНУЛИСЬ, копия: $BAK"
}
trap back EXIT
trap 'exit 1' HUP INT TERM

awk '{ print }
  /^mcp_servers:[ \t]*$/ { m = 1; next }
  /^[^ #]/ { m = 0 }
  m && /^  taskhub:[ \t]*$/ { print "    enabled: false"; m = 0 }' "$BAK" > "$WORK/off.yaml"
[ "$(diff "$BAK" "$WORK/off.yaml" | grep '^[<>]')" = ">     enabled: false" ] || fail "в настройках нет раздела mcp_servers → taskhub в знакомом виде"

off=$(seen "$OFF")
put "$WORK/off.yaml" || fail "настройки не записались"
say "подключение выключено, жду, пока шлюз его снимет"
wait_more "$OFF" "$off" "шлюз не снял подключение" || fail "описания прежние"
say "снято"

on=$(seen "$ON")
put "$BAK" || fail "настройки не записались"
cmp -s "$BAK" "$CFG" || fail "настройки вернулись не такими, как были"
say "подключение включено, настройки как были, жду регистрации"
wait_more "$ON" "$on" "шлюз не подключился" || fail "Гермес в чатах Task Hub без инструментов: hermes gateway restart"
say "$(grep -hF "$ON" "$P"/logs/agent.log "$H"/logs/agent.log 2>/dev/null | sort | tail -n 1 | cut -c1-110)"

bad=0
for w in "$@"; do
  n=$(grep -cF -- "$w" "$P/cache/mcp_schema_cache.json" 2>/dev/null)
  say "в описаниях «$w»: ${n:-0}"
  [ "${n:-0}" -gt 0 ] || bad=1
done
[ "$(gateway)" = "$PID" ] || { say "шлюз перезапускался: был $PID, стал $(gateway)"; bad=1; }
[ "$bad" = 0 ] && echo "REFRESH OK" || { echo "REFRESH FAIL"; exit 1; }
