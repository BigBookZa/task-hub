# Gates: этап 2, часть 1 — строка состояния Гермеса

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, hermes-plugin/**, mockups/**, GATES.md

Scope: строка состояния Гермеса по решениям docs/architecture.md («Строка состояния Гермеса», раунды Q1–Q15 от
21.12.2026) и принятому макету mockups/assets/hstatus.js: события от плагина Hermes, сводка дел с человеческими
словами, полоса 38 px на каждом экране (одно дело, два рядом, «ещё N» с разворотом), «Открыть», «Остановить»,
«Закрыть», «Готово · Откатить», метка во вкладке, шапка панели «в сети / не подключён». Этап 1 — docs/gates-stage1.md.

- [x] G1: тесты бэкенда проходят, включая сводку дел (слова без имён инструментов, важность, «Готово» 15 с, ошибка до «Закрыть», связь 90 с, «Остановить» через Hermes API) и плагин (хуки Hermes → события → сводка)
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=9768d065005f8990af005b04ec07fafd30c2f55f4d779cb99e8f27ae403984d3; output-bytes=142; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: плагин проходит проверку самого Hermes 1.0.8: манифест, импорт, регистрация 8 хуков
  CHECK: node build/run.mjs plugin-doctor
  EXPECT: PLUGIN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=50bae95bee1421bf1fd97a8694824bc735c5e36b07b3c80aa469c045e55d649d; exit=0; EXPECT=matched; output-sha256=871e5ca2ea25f06659689410e729ab5e49010099fd5276dc4ef9bb0d38a2bffd; output-bytes=494; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: фронтенд собирается без ошибок TypeScript
  CHECK: node build/run.mjs frontend-build
  EXPECT: FRONTEND BUILD OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=02f613bc6975869bd40d1712bc62abb7f4752ae70b74dacd8a5578dd9b6ca068; exit=0; EXPECT=matched; output-sha256=27226c001ec17bbd95403a94d9afa7e6e1080d565250fe5dfcd2d123170332c4; output-bytes=699; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: строка состояния в браузере: не подключён → свободен → думает → выполняет (слова и задача) → «Открыть» → два дела рядом → «ещё 1», разворот и сворачивание само → ошибка и «Закрыть» → «Готово» и «Откатить» настоящего действия по MCP → метка во вкладке и на значке → полоса на каждом экране
  CHECK: node build/run.mjs hbar
  EXPECT: HBAR OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=0268af510dc4624929cd9f6d8539e16f46ebd5df55991e4028cb15be0cee00ad; exit=0; EXPECT=matched; output-sha256=913a474d1157db6387e22a82bdd7dbc09968653847e7ed106fcac65c87f8cd88; output-bytes=428; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: сценарий этапа 1 не сломан полосой и потоком событий
  CHECK: node build/run.mjs e2e
  EXPECT: E2E OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=991780c5b5b4b8d6e1f212766ad9328732a4d0b646a3031724de087a03680d0e; exit=0; EXPECT=matched; output-sha256=fb576598c4c11c1524803eff9209003cb3e9f1bfa6cd4d97c75799d1c633ded2; output-bytes=632; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: ни один экран не прокручивается на 1366×768 и 1920×1080 с полосой сверху, с данными и пустой; положительный контроль 1000×500 ловит переполнение
  CHECK: node build/run.mjs no-scroll
  EXPECT: NO-SCROLL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=0f648faf0ae3cde7d1d7e7b6a946049ea07ed1eab1100d674d43282a7c5b728a; exit=0; EXPECT=matched; output-sha256=e079918a25c63d2241c8df073bec84a824ec648619b51717f0e68f222dcf9ef1; output-bytes=659; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: детектор дизайна не находит нарушений, положительный контроль срабатывает
  CHECK: node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=c178dd2a5f23db99a80993b38c1545213e4395a189c3f2f061e5d358e37a2b4c; exit=0; EXPECT=matched; output-sha256=a866617e9d0d52b9bc070474ac11314b82562180810d4b6661f3e27a4c3407fe; output-bytes=10; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: MCP Task Hub работает как раньше: 401 без токена, вызов пишет в журнал от Гермеса
  CHECK: node build/run.mjs mcp-smoke
  EXPECT: MCP OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b17ab4216ca8ebbc4995014145d983d04220e06eec3f3b2277da4becd9864387; exit=0; EXPECT=matched; output-sha256=29c538d5f71b3801b92d2b7b5456d54f9dae348a83f53f502d20e8285cdf8988; output-bytes=144; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: вид строки состояния совпадает с принятым макетом — подтверждает пользователь по склейкам build/compare/hbar/index.html
  MANUAL: склейки «макет | приложение» для 11 состояний и тёмной темы; закрывает только пользователь, в EVIDENCE — его слова и дата
  EVIDENCE: Пользователь 21.12.2026: «Все отлично. Все принимаю делаем дальше» — ответ на отчёт со ссылкой на склейки и напоминание об открытых ручных гейтах этапа 2 (build/compare/hbar/index.html).

- [x] G10: плагин в живом Hermes этого ПК шлёт события, и строка показывает дела из командной строки и по расписанию
  MANUAL: живая проба на Hermes 1.0.8 пользователя (разрешение — «Делаем пока все на этом ПК, разворачивай на диске E», 21.12.2026); запись строки — build/watch-hbar.mjs
  EVIDENCE: 21.12.2026. Task Hub выложен в E:/TaskHub (порт 8780), Hermes подключён по MCP (hermes mcp test taskhub — 25 инструментов), плагин taskhub-status включён, шлюз перезапущен; после перезапуска Task Hub плагин сам вернулся «в сети». Командная строка (hermes chat --oneshot, создать задачу с пунктами): cli/think «Разбирает сообщение …» → work «Создаёт задачу «Проверить строку состояния»» → «Добавляет пункты чек-листа в …» → write «ответ» → done. Расписание (одноразовое задание Hermes cron «Проба строки состояния», доставка local, удалилось само): schedule/think «Готовит «Проба строки состояния»» → write → done «Посмотрел план дня» → через 15 с «дел нет». Первая проба cron показала «Поработал над делом» из-за служебного tool_describe — исправлено и покрыто тестом test_done_prefers_last_change, повтор прошёл.

- [ ] G11: сообщение боту в Telegram видно в строке: «Разбирает сообщение «…» из Telegram» → дело → «Готово»
  MANUAL: пользователь пишет боту, пока открыт http://127.0.0.1:8780; строку записывает build/watch-hbar.mjs; в EVIDENCE — запись и дата

## Часть 2 — чат, «Подтвердить», уведомления и дайджесты (решения: docs/architecture.md «Гермес (этап 2, решения)», макеты task.html, day.html, telegram.html, settings.html)

- [x] G12: «Подтвердить»: propose_changes по MCP хранит предложение; «Подтвердить» применяет его одной группой журнала (одно «Откатить»), «Изменить» снимает и правит пункты, «Не надо» отклоняет, ошибка не применяет ничего; ссылки $N на созданное в том же предложении работают
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=741d7d764138e0b45759883faf927def8e8bb2943c5f4074e421b4c2dba3cbd3; output-bytes=132; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries
- [x] G13: чат с Гермесом в панели работает против поддельного Hermes в браузере: сообщение → поток ответа → строки действий словами → карточка предложения → «Подтвердить» меняет чек-лист → «Откатить»; «Остановить» обрывает ход; просьба разрешения → «Разрешить»; кнопка «Гермесу» у пункта после «Подтвердить» отдаёт пункт и пишет в чат задачи; счётчик «ждут подтверждения» на свёрнутой панели
  CHECK: node build/run.mjs chat
  EXPECT: CHAT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=ea00741199ae96849526629fe35ddbe099d77f2385293d84015bf7dd77457b29; exit=0; EXPECT=matched; output-sha256=945c38cb84f078090f9cb61bb4b20e4d395a3c5979869a4197b498d0260665d7; output-bytes=1180; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries
- [x] G14: уведомления: шаг выполнен → «можно начинать» уходит в webhook Hermes с подписью V2 и появляется в чате освобождённой задачи; в тихие часы ждёт их конца; «Отправить пробное» в настройках
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=88a54638664c082818c903876a6eaeadf1537ee000628ee999df7bb8c6758f05; output-bytes=132; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries
- [x] G15: дайджесты: Task Hub сам заводит, меняет и убирает задания Hermes по настройкам (время, вкл/выкл, часовой пояс); инструмент digest отдаёт текст утреннего и вечернего дайджеста из данных
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=4bface68a9f624eaf3b2ab8fc6cad2c6c36577cc24ddc6b6bd886a77f3f5c264; output-bytes=132; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries
- [x] G16: экраны части 2 — чат на «Моём дне» и в задаче, «Гермес в Telegram», настройки — не прокручиваются на 1366×768 и 1920×1080, с данными и пустые (длинный чат в задаче — отдельный случай «без прокрутки» в chat.spec.ts, гейт G13)
  CHECK: node build/run.mjs no-scroll
  EXPECT: NO-SCROLL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=0f648faf0ae3cde7d1d7e7b6a946049ea07ed1eab1100d674d43282a7c5b728a; exit=0; EXPECT=matched; output-sha256=61c1049c94d6d03cd91682bbcff4ee2cbedc1b987901c48b592f45d144da7538; output-bytes=660; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries
- [ ] G17: живой Hermes этого ПК: сообщение в чате задачи Task Hub → ответ потоком, Гермес меняет задачу по MCP, строка состояния «в чате задачи «…»», «Остановить» обрывает ход; пробное уведомление дошло в Telegram (подтверждает пользователь); задания дайджестов видны в hermes cron list
  MANUAL: проба на E:/TaskHub с живым Hermes; в EVIDENCE — запись строки, ответы, список заданий; доставку в Telegram подтверждает пользователь
- [x] G18: вид чата, карточек предложений и страницы «Гермес в Telegram» совпадает с принятыми макетами — подтверждает пользователь по склейкам build/compare/chat/index.html
  MANUAL: закрывает только пользователь, в EVIDENCE — его слова и дата
  EVIDENCE: Пользователь 21.12.2026: «Все отлично. Все принимаю делаем дальше» — ответ на отчёт со ссылкой на склейки и напоминание об открытых ручных гейтах этапа 2 (build/compare/chat/index.html).
