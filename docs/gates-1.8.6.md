# Task Hub 1.8.6 — ночные копии базы на сервере и на ПК — гейты

Решение пользователя 26.12.2026 («Да, давай» — в ответ на «Делаю идею 9, ночные копии базы на сервере и на этом ПК, и
после проверки ставлю обновление на сервер с коротким перезапуском Task Hub?»; срок хранения — из PRODUCT.md, 14 дней):

- **На сервере.** Копию каждую ночь в 03:00 по часам пользователя делает сам Task Hub: база, скриншоты справочника и опись,
  формат — как у файла переноса. Сервис в этот час не работал — копия сразу после запуска. Хранятся 14 дней.
- **На ПК.** Задание Windows раз в день забирает последнюю копию по SSH, сверяет sha256 и отмечает это на сервере.
- **Отказ виден:** «Настройки → Копии базы» и строка в утреннем дайджесте. Всё в порядке — дайджест о копиях молчит.
- Не входят: команда восстановления (порядок — в docs/architecture.md, проверяется пробой G8), копия ключей сервера,
  обновление копии Task Hub на этом ПК (E:\TaskHub, 1.8.3). Отложенное в `git stash` не трогается.

Прежние реестры — docs/gates-1.8.5.md и docs/gates-1.8.4.md; их G9 (пользователь принял 1.8.4 и 1.8.5) ещё открыт:
«Приемку 1.84 18.5 позже» (26.12.2026).

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, deploy/**, installer/Установка.md, VERSION, GATES.md

- [x] G1: тесты бэкенда проходят целиком
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=f97697d81319e8ebd409f68c4efb7a527bcb7ccb8f1667f4e09eaffd33449738; output-bytes=201; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: ночная копия (не меньше 14 тестов): одна за ночь, после простоя догоняет, перезапуск не повторяет, снятая вручную ночную не отменяет; в копии — база без незаконченных записей, скриншоты и опись, данные из неё возвращаются import_data.py; хранятся 14 дней, чужие файлы целы; отказ — словами, прежние копии целы, повтор через час, строка в утреннем дайджесте; планировщик делает её сам
  CHECK: node build/run.mjs backup-tests
  EXPECT: BACKUP TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=eb0e52ca6d527bd3ceec63eb5e731a624399036581610146ffe7a3d07a0c6058; exit=0; EXPECT=matched; output-sha256=b7d13409b769228ca144fb6e58382ebf6138ad3b1c5b0e65174c0aa26a0630f6; output-bytes=59; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: фронтенд собирается без ошибок TypeScript, детектор дизайна без замечаний
  CHECK: node build/run.mjs frontend-build && node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b2034ffc85cf331ed70e5d6e6bc8b4992371456d926b675f6cde25c973131db2; exit=0; EXPECT=matched; output-sha256=6269e01da3abd2f57303db49b06bbceb0f3845eb4f89e109975f2988e1b43717; output-bytes=709; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: все сценарии в браузере, новый среди них: «Настройки → Копии базы» — «Сделать сейчас», последняя копия, отказ с причиной, копия на ПК; без прокрутки на 1366 и 1920
  CHECK: node build/run.mjs e2e-all
  EXPECT: E2E ALL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=d33aea7aecc096bd47297d3fb6421246bed6014e5c21cf91dbd171cf9f3380a5; exit=0; EXPECT=matched; output-sha256=7f622ff34e720b48f8328c23a1485ac1c899671000b8eb4190a304728b4241c2; output-bytes=1096; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: безопасность не просела: живая проверка входа и защиты, ограничения Гермеса через MCP, статические проверки
  CHECK: node build/security-check.mjs && node build/run.mjs guards && node build/static-checks.mjs
  EXPECT: STATIC OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7225ee67644f3f74bb22eef169c40d55f5bdfd4b0cc7ad66f5369b50e0543653; exit=0; EXPECT=matched; output-sha256=53fdb95f891440a6d4003abfcbc6b348e2f2f83ef74783cb9b3f52faefdbdf27; output-bytes=4599; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: комплект для сервера 1.8.6: пакеты под Linux, сценарии с LF, нет .env и базы; код и сайт в нём — те же байты, что в исходниках
  CHECK: node build/make-server-kit.mjs --verify
  EXPECT: KIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7317f5802696f8d794c6e1e6dc959cc795f5d2448750756ff58b39c117926cf1; exit=0; EXPECT=matched; output-sha256=51ad9f516774523077a9c055f1dc46f9ebcb227e5d392d78b84a4611516ee0c3; output-bytes=146; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: на сервере работает 1.8.6: служба активна, вход обязателен, данных не меньше, чем до обновления, https на 4443, Гермес по MCP видит «Оплаты»; ночная копия свежая, целая и закрыта от чужих, ошибки нет
  CHECK: node build/server-check.mjs
  EXPECT: SERVER OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=fbc054d7bd011c409bfa37f0733e3b9d739f42930eaf65ff6fa9a76bf86a1dd0; exit=0; EXPECT=matched; output-sha256=38df93a713459a0d4429e5175c662dd6ddb48d5424be63bbcafe8fb101c82e72; output-bytes=1995; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: копия на этом ПК: задание Windows включено и прошло, файл совпал с серверным по sha256, папка закрыта от других пользователей; Task Hub поднимается на данных из неё; битый файл и обрыв связи не выдаются за копию
  CHECK: node build/pc-backup-check.mjs
  EXPECT: PC BACKUP OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=c180716de59e80eec51b2c41457b6847fdcfa48e341f52ea96c5248cf7d66b9c; exit=0; EXPECT=matched; output-sha256=6f68a1ebb1e3d4580282a516c104564798cf870f7b85111df198cb9ce3e012c4; output-bytes=1511; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: пользователь принял 1.8.6 (слова пользователя и дата)
  EVIDENCE: «Примаю все» — пользователь, 27.12.2026, в ответ на перечень непринятых версий 1.8.4–1.8.6, 1.9.6–1.9.8, 1.9.10 и 1.9.11
