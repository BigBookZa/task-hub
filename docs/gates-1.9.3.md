# Task Hub 1.9.3 — «Справочник» на телефоне — гейты

Часть 2 мобильной версии, шаг 2 из 4. Согласие на все четыре шага и их установку — слова пользователя 26.12.2026
«Погнал всё едлать»; перед каждой установкой — копия базы. Макеты приняты 26.12.2026 (`mockups/phone`: kb, article,
article-edit, compare).

- **Чтение:** список по разделам, экспресс-справка с началом ответа, комментарии, поиск, который помнит «Назад»; статья крупным
  текстом, «Используется в», комментарии.
- **Правка Гермеса** — строка над статьёй, в шторке «было и стало», причина, «Принять», «Изменить», «Отклонить».
- **Правка с телефона:** разметка кнопками, фото с камеры (уменьшается до отправки), просмотр, вид, раздел, привязки, ссылка
  на другую статью. Несохранённое лежит в памяти телефона и возвращается; статью сменили с компьютера — предупреждает.
- **Версии:** отличия в одну колонку, «Вернуть».
- **Чат, телефон и компьютер:** если открыть разговор посреди ответа Гермеса, просьба больше не видна дважды.

Прежние реестры: docs/gates-1.9.2.md (открыт G10 — приёмка «Оплат» и «Целей» на телефоне), docs/gates-1.9.1.md (открыт G12 — поле
ввода поднимается вместе с клавиатурой), docs/gates-1.9.0.md (открыт G8 — приёмка первой части на телефоне), docs/gates-1.8.6.md,
docs/gates-1.8.5.md, docs/gates-1.8.4.md (у каждого открыт G9 — пользователь принял).

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, DESIGN.md, VERSION, GATES.md

- [x] G1: клавиатура iPhone и палец: всё прежнее, а теперь и правка статьи — поле над клавиатурой, кнопки разметки и «Отправить» её не закрывают, страница не прыгает
  CHECK: node build/run.mjs phone-keys
  EXPECT: PHONE KEYS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=90c3ba2e1ee17b17ee5b5661c3560a381eac5ef8ae30257a74f0c0c2ac2c760a; exit=0; EXPECT=matched; output-sha256=5c553dbe648204a10fd2e0468243d6161ce0cfbf5c3e25ecd5b44371757d1081; output-bytes=763; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: тесты бэкенда проходят целиком, среди них начало ответа экспресс-справки в списке
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=42a378a64564fe1b334feacde73939f6203c260fb31289f59b1abef79ee8f92a; output-bytes=201; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: фронтенд собирается без ошибок TypeScript, детектор дизайна без замечаний
  CHECK: node build/run.mjs frontend-build && node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b2034ffc85cf331ed70e5d6e6bc8b4992371456d926b675f6cde25c973131db2; exit=0; EXPECT=matched; output-sha256=4c1dd0974279928639dedca4e4b52d0edd5a77c810ff84e38adabeb9ea931999; output-bytes=709; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: все сценарии в браузере: статья на телефоне от списка до удаления, правка Гермеса, новая статья с фото и черновиком, справочник на компьютере как был
  CHECK: node build/run.mjs e2e-all
  EXPECT: E2E ALL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=d33aea7aecc096bd47297d3fb6421246bed6014e5c21cf91dbd171cf9f3380a5; exit=0; EXPECT=matched; output-sha256=83700fa470f51665284e94358b9549a94ce5188220786098e1bb94242c80943f; output-bytes=1259; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: экраны телефона, в том числе 33 новых состояния «Справочника», на 360, 390 и 430 в обеих темах: нет прокрутки вбок, касание от 44px, ничего не обрезано, контраст от 4,5
  CHECK: node build/run.mjs phone-fit
  EXPECT: PHONE FIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=37288f91e8bc4cbc69991b681ac9bbca03b6860d534995cced34152b399d0f95; exit=0; EXPECT=matched; output-sha256=dfd9b62334a1e3ccccd1d402e384fe7e5bb8528790dc9ac1ad7cb13158233b35; output-bytes=735; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: компьютерная версия не изменилась: снимки 1440×900, среди них справочник, правка и сравнение, совпадают с прежней сборкой
  CHECK: node build/desktop-same.mjs
  EXPECT: DESKTOP SAME OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=9675ad00a2ed4f19cb0e8ae69031143a9f3618818ab83d35c5d96171ed15f8af; exit=0; EXPECT=matched; output-sha256=242cd9d3b968c40330b7c5ba931f3f0447398a8eabb5ff7f9e28866dc63740f1; output-bytes=169; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: безопасность не просела: вход и защита, ограничения Гермеса через MCP, статические проверки
  CHECK: node build/security-check.mjs && node build/run.mjs guards && node build/static-checks.mjs
  EXPECT: STATIC OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7225ee67644f3f74bb22eef169c40d55f5bdfd4b0cc7ad66f5369b50e0543653; exit=0; EXPECT=matched; output-sha256=ad69fa88543f017fd71bd5c5cc12d39dea8e3634e2d0430a9e9e4583c95a3b8a; output-bytes=4599; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: комплект для сервера 1.9.3: пакеты под Linux, сценарии с LF, нет .env и базы; код и сайт в нём — те же байты, что в исходниках
  CHECK: node build/make-server-kit.mjs --verify
  EXPECT: KIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7317f5802696f8d794c6e1e6dc959cc795f5d2448750756ff58b39c117926cf1; exit=0; EXPECT=matched; output-sha256=6f87e8256254541e72afb4d93d18565de57bf3726150de20bae7071f9ca97697; output-bytes=146; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: на сервере работает 1.9.3: служба активна, вход обязателен, данных не меньше, чем до обновления, https на 4443, Гермес по MCP видит «Оплаты», ночная копия целая и в ней всё, что было к её времени; страница не берётся из старого кэша
  CHECK: node build/server-check.mjs
  EXPECT: SERVER OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=fbc054d7bd011c409bfa37f0733e3b9d739f42930eaf65ff6fa9a76bf86a1dd0; exit=0; EXPECT=matched; output-sha256=7745745b1e63a1053c64a3dae0c562ef2fefc0f18106e7848405233beba68a93; output-bytes=2406; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G10: пользователь принял «Справочник» на своём телефоне (его слова и дата)
  EVIDENCE: «Отлично все принимаю» (27.12.2026) — ответ на итог по телефону, где сказано: одного «принимаю» хватит на версии 1.9.0–1.9.5
