# Task Hub 1.8.2 — балансы сервисов в «Оплатах» — гейты

Решения пользователя 24.12.2026 (grilling Q1–Q8: «Да отлично»; макет mockups/payments-bal.html: «отлично. Принимаю»):

- Q1: сервис с балансом — строка в «Оплатах» с колонкой «Баланс» (баланс, порог, состояние); отдельного реестра
  «Балансы» нет.
- Q2: ключ и подключение — в карточке записи, блок «Баланс»; раздела «Настройки → Ключи сервисов» больше нет.
  Ключ по-прежнему только вводится, хранится зашифрованным, не виден интерфейсу, MCP и Гермесу.
- Q3: в карточке любой записи «Оплат» — «Следить за балансом» (подключение, ключ, порог суммой и днями, где пополнить).
- Q4: «Оплаты» помечены служебной отметкой (переименование не ломает), нет реестра — создаётся.
- Q5: пополнения (баланс заметно вырос) — строкой в «Истории оплат»: «пополнено: было → стало».
- Q6: платёж 20.01.2027 — «за 3 дня», не трогаем.
- Q7: у сервиса только с балансом «Сумма» и «Следующий платёж» пустые, «Оплатить» не ставится; есть и то и другое —
  работают оба.
- Q8: вид «Балансы» в «Оплатах» и плитка «Ниже порога: N».
- Записи прежнего реестра «Балансы» переезжают в «Оплаты» с ключами, показаниями и задачей «Пополнить»; пустой реестр
  «Балансы» удаляется. Проверка раз в час, пороги, сообщения — как в 1.8.0. Затем — установка на сервер.

Прежний реестр (1.8.1) — docs/gates-1.8.1.md; ручной G10 1.8.0 (ключи на сервере) переходит сюда как G10.

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, installer/**, deploy/**, hermes-profile/**, mockups/**, VERSION, GATES.md

- [x] G1: тесты бэкенда проходят целиком
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=489eb5d8a637dd682ceac693306fcb8c328155532ce2ff17f2daee273a6933b0; output-bytes=307; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: балансы в «Оплатах» (не меньше 36 тестов): прежние проверки 1.8.0 (разбор ответов, ошибки без ключа и тела, шифрование, «свой сервис» только https и не внутрь, пороги, одна задача и сообщение, автозакрытие, 3 неудачи, «вручную», «Хватит на», платёж за N дней, файл переноса без ключей); перенос записей прежнего реестра «Балансы» в «Оплаты» — ключ расшифровывается, показания и задача «Пополнить» на месте, прежний реестр удалён, повторный запуск ничего не дублирует; «Оплаты» с отметкой, переименование не мешает, нет реестра — создаётся; «Следить за балансом» на записи «Оплат» добавляет поля один раз, «Не следить» убирает слежение; пополнение — строка в «Истории оплат»; плитка «Ниже порога» и баланс у строк списка; у сервиса без даты задача «Оплатить» не ставится; ключ не виден в записи, в API и в MCP
  CHECK: node build/run.mjs balances
  EXPECT: BALANCES TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=4ce3a9a23f1068c5cbb95fd1243ddb8a796ace9f455a896694b7019b32fd2db7; exit=0; EXPECT=matched; output-sha256=42321c1903c90c16117e210339fb7ef01d0f5d864977e5137a978f4b9118268a; output-bytes=144; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: фронтенд собирается без ошибок TypeScript, детектор дизайна без замечаний
  CHECK: node build/run.mjs frontend-build && node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b2034ffc85cf331ed70e5d6e6bc8b4992371456d926b675f6cde25c973131db2; exit=0; EXPECT=matched; output-sha256=c90df36f7d44b048a0c3e49e30fa22330313e4181b38dae0b1e85ae4ebdf01e8; output-bytes=709; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: в браузере: в «Оплатах» у записи «Следить за балансом» → «свой сервис» на пробном сервере → ключ после сохранения нигде на странице не виден (только 4 последних знака) → баланс ниже порога: строка с балансом красным, плитка «Ниже порога: 1», вид «Балансы», задача «Пополнить» в «Моём дне» → пополнение закрывает задачу и пишет «пополнено» в «Историю оплат»; «Не следить» убирает баланс; в «Настройках» раздела «Ключи сервисов» нет; «Оплаты» с балансами (оба вида, карточка, форма) без прокрутки на 1366×768 и 1920×1080
  CHECK: node build/run.mjs balances-e2e
  EXPECT: BALANCES E2E OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=6257b33bae8e2ac99290365ea13ad73bd6b1860fc6dfea7fd48c81a28e535dd4; exit=0; EXPECT=matched; output-sha256=f38abe749aaae7d6ec6a5c97ea3df4378bf13e3c1865df8b29283eed781fec59; output-bytes=1275; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: прежние сценарии в браузере не сломаны: этап 1, строка Гермеса, реестры, цели, справочник, «Запланированные», чат, вход, прокрутка всех экранов
  CHECK: node build/run.mjs e2e && node build/run.mjs hbar && node build/run.mjs registries && node build/run.mjs goals && node build/run.mjs kb && node build/run.mjs planned-e2e && node build/run.mjs chat && node build/run.mjs auth && node build/run.mjs no-scroll
  EXPECT: NO-SCROLL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=de4d739cf69ce0ede33290812a0f25b8160cf3e4da14e620553814cd2c699bc1; exit=0; EXPECT=matched; output-sha256=ff22a7e0839ae33782c76ddd73c44d3232c03c09540ad5c32bb79e379e59625f; output-bytes=8427; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: безопасность не просела: живая проверка входа и защиты, ограничения Гермеса через MCP, статические проверки (маршруты ключей не в MCP, ключ не пишется в журнал)
  CHECK: node build/security-check.mjs && node build/run.mjs guards && node build/static-checks.mjs
  EXPECT: STATIC OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7225ee67644f3f74bb22eef169c40d55f5bdfd4b0cc7ad66f5369b50e0543653; exit=0; EXPECT=matched; output-sha256=7a22781e4243a7bcb63f8674b83e24196a56a51a5cce05e0a338667528011b94; output-bytes=4599; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: песочница E:\TaskHub на этом ПК обновлена до 1.8.2, закрыта снаружи, данные на месте
  CHECK: node build/check-local.mjs
  EXPECT: LOCAL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7aa79872853ce392ab91db27dd5f825eeb66005e8df554a6be7d8d167457d8d7; exit=0; EXPECT=matched; output-sha256=a96151def6f067f3c113da5bb3f6723d950b837d4683cfc8ca12f7c8e5e0a5cd; output-bytes=1063; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: комплект для сервера 1.8.2 собран из текущих исходников: пакеты под Linux, сценарии с LF, нет .env и базы
  CHECK: node build/make-server-kit.mjs --verify
  EXPECT: KIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7317f5802696f8d794c6e1e6dc959cc795f5d2448750756ff58b39c117926cf1; exit=0; EXPECT=matched; output-sha256=497ef36ac1c922873fce881d79fefa465280d15ca50b0a85ebd99d62cceaf723; output-bytes=146; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: на сервере работает 1.8.2: служба активна, вход обязателен, данных не меньше, чем до обновления, ключ шифрования задан, связь с aitunnel, kie и elysiumai, https на 4443, Гермес по MCP видит «Оплаты» с отметкой, реестра «Балансы» нет
  CHECK: node build/server-check.mjs
  EXPECT: SERVER OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=fbc054d7bd011c409bfa37f0733e3b9d739f42930eaf65ff6fa9a76bf86a1dd0; exit=0; EXPECT=matched; output-sha256=f142948f91099139b35ae38e6c861ffbe6df82eda9228711d475948cfb38aeec; output-bytes=1417; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [ ] G10: пользователь ввёл ключи сервисов в «Оплатах» на https://task.example.com:4443 и видит балансы (слова пользователя и дата)
