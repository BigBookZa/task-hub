# Task Hub 1.9.6 — «Описать Гермесу» у шаблонов и типов на компьютере — гейты

Согласие на правку и установку с копией базы — «Отлично все принимаю» пользователя 27.12.2026 в ответ на вопрос «Включить её и
поставить на ваш сервер версией 1.9.6, с копией базы?». Вид — по принятым макетам `mockups/templates.html` и `mockups/types.html`
(пустые экраны и шапка).

- **«Шаблоны» и «Типы задач» на компьютере:** «Описать Гермесу» работает. Окно с полем, просьба уходит в чат «Конвейер», панель
  разворачивается сама, в карточке видно шаги, подсказку и чек-лист. Просьба и примеры — те же, что на телефоне.
- **Пустые экраны** — как на макете: «Описать Гермесу» рядом с кнопкой создания, у шаблонов — пример словами.
- **Пустой реестр на телефоне:** у кнопки «Аккаунт» вернулся плюс.
- **Комплект для сервера:** `hermes_refresh.sh` — Гермес перечитывает описания инструментов без перезапуска (проверен на сервере
  27.12.2026).

Прежние реестры: docs/gates-1.9.0.md … docs/gates-1.9.5.md закрыты («Отлично все принимаю», 27.12.2026). Открыт G9 — пользователь
принял — в docs/gates-1.8.4.md, docs/gates-1.8.5.md, docs/gates-1.8.6.md.

OWNS: frontend/**, e2e/**, docs/**, build/**, deploy/**, DESIGN.md, VERSION, GATES.md

- [x] G1: сценарии в браузере проходят целиком, среди них новый: шаблон и тип со слов на компьютере — окно, карточка с шагами, «Подтвердить» и «Откатить» сразу видны в списке
  CHECK: node build/run.mjs e2e-all
  EXPECT: E2E ALL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=d33aea7aecc096bd47297d3fb6421246bed6014e5c21cf91dbd171cf9f3380a5; exit=0; EXPECT=matched; output-sha256=5c1f5528a38e896c0b31f43d3e5ec4c95039535bb9b9ac6f3ba33778543af61e; output-bytes=1278; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: клавиатура iPhone и палец на телефоне — всё прежнее
  CHECK: node build/run.mjs phone-keys
  EXPECT: PHONE KEYS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=90c3ba2e1ee17b17ee5b5661c3560a381eac5ef8ae30257a74f0c0c2ac2c760a; exit=0; EXPECT=matched; output-sha256=33bbf174a965756816cea7e46bd30910e214eb9aec322157ac6e2042955bb60b; output-bytes=749; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: тесты бэкенда проходят целиком
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=d8ee7f02541f76d82f6dfb1749b57136deec6275f83d0e6381406e58fc10518f; output-bytes=202; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: фронтенд собирается без ошибок TypeScript, детектор дизайна без замечаний
  CHECK: node build/run.mjs frontend-build && node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b2034ffc85cf331ed70e5d6e6bc8b4992371456d926b675f6cde25c973131db2; exit=0; EXPECT=matched; output-sha256=bac924058bbdce5ac31b9cb11aca704f7d7477097439baf30d5d7626b9f1449c; output-bytes=574; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: экраны телефона помещаются на 360, 390 и 430 в обеих темах
  CHECK: node build/run.mjs phone-fit
  EXPECT: PHONE FIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=37288f91e8bc4cbc69991b681ac9bbca03b6860d534995cced34152b399d0f95; exit=0; EXPECT=matched; output-sha256=50421635998cf3cd91e30fd2a254c80e9ed56101c5b84b8341856f5731140df2; output-bytes=721; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: остальная компьютерная версия не изменилась: снимки 1440×900 совпадают с прежней сборкой, кроме включённой кнопки
  CHECK: node build/desktop-same.mjs
  EXPECT: DESKTOP SAME OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=9675ad00a2ed4f19cb0e8ae69031143a9f3618818ab83d35c5d96171ed15f8af; exit=0; EXPECT=matched; output-sha256=82a7d03ed4eb3fb8d68e92d0c10c71402a4ff05f96aa327cdac6c07e61e26c95; output-bytes=169; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: безопасность не просела: вход и защита, ограничения Гермеса через MCP, статические проверки
  CHECK: node build/security-check.mjs && node build/run.mjs guards && node build/static-checks.mjs
  EXPECT: STATIC OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7225ee67644f3f74bb22eef169c40d55f5bdfd4b0cc7ad66f5369b50e0543653; exit=0; EXPECT=matched; output-sha256=01ee262a8afb60e52f554aa5df54f5f70258ce0b71d80ba7eb59c0d22c3425cb; output-bytes=4599; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: комплект для сервера 1.9.6: пакеты под Linux, сценарии с LF, нет .env и базы; код и сайт в нём — те же байты, что в исходниках
  CHECK: node build/make-server-kit.mjs --verify
  EXPECT: KIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7317f5802696f8d794c6e1e6dc959cc795f5d2448750756ff58b39c117926cf1; exit=0; EXPECT=matched; output-sha256=6c7c0e45691b10192e19d6a7f940221778048997fc8829458e26638abc78f40f; output-bytes=146; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: на сервере работает 1.9.6: служба активна, вход обязателен, данных не меньше, чем до обновления, https на 4443, Гермес по MCP видит «Оплаты», ночная копия целая и в ней всё, что было к её времени; страница не берётся из старого кэша
  CHECK: node build/server-check.mjs
  EXPECT: SERVER OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=fbc054d7bd011c409bfa37f0733e3b9d739f42930eaf65ff6fa9a76bf86a1dd0; exit=0; EXPECT=matched; output-sha256=e72d14e4faad15172ba5e88e7f7615fdc6f62486176b5c0269e8b64119160da4; output-bytes=2406; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G10: пользователь принял «Описать Гермесу» на компьютере (его слова и дата)
  EVIDENCE: «Примаю все» — пользователь, 27.12.2026, в ответ на перечень непринятых версий 1.8.4–1.8.6, 1.9.6–1.9.8, 1.9.10 и 1.9.11
