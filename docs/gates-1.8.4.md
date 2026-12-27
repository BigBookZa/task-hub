# Task Hub 1.8.4 — дата и время прямо в названии, вставка списка, время и оценка в карточке — гейты

Решения пользователя 25.12.2026 («Давай 1», затем «Да отлично» на Q1, Q2 и порядок работ):

- Идея 1: «Созвон завтра в 15:30, 20 мин» → задача «Созвон» на завтра, 15:30, 20 минут. Понятое показано метками под
  названием, крестик возвращает слова. Сомнительное («отчёт за 24.12», «в 3 магазинах») остаётся в названии.
- Вставленные строки — список с метками и флажками, добавляются одной кнопкой и отменяются разом.
- Q1: время и оценка меняются и в карточке задачи, в окошке «Перенести».
- Q2: после проверки — копия базы на сервере и установка туда. Заодно исправление поля даты в «Шаблонах» (введённая
  дата запуска на медленной связи молча заменялась на завтрашнюю).
- Большой выпуск с дайджестами, копиями и ускорением отложен («Нет, давай идеи только пока продолжим»): черновики — в
  `git stash`, в этот выпуск не входят. Из них взят только прогон проверок в несколько потоков (не ставится).

Прежний реестр (1.8.2–1.8.3) — docs/gates-1.8.3.md. Копия Task Hub на этом ПК (E:\TaskHub) не обновляется: про неё
договорённости не было.

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, VERSION, GATES.md, .gitignore

- [x] G1: тесты бэкенда проходят целиком
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=da8a485fe16472f006dbe243b7523917a7f18c486c41408a513015535b668f06; output-bytes=201; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: список задач на сервере (не меньше 12 тестов): все задачи — одно действие журнала и один откат; ошибка в одной строке, прошлый день, пустой и слишком длинный список — не создаётся ни одной; подсказка и чек-лист типа у каждой, своя оценка важнее оценки типа
  CHECK: node build/run.mjs bulk-tests
  EXPECT: BULK TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b021e75f5ac7210e4c599fc8a0405dac167ac0d0bd73aa7bedb6eb8ecce36b76; exit=0; EXPECT=matched; output-sha256=a18101ffd178869e678c6e62c2593a6e75558ebcf536c0c2dc4958cfbdd48d9f; output-bytes=61; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: фронтенд собирается без ошибок TypeScript, детектор дизайна без замечаний
  CHECK: node build/run.mjs frontend-build && node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b2034ffc85cf331ed70e5d6e6bc8b4992371456d926b675f6cde25c973131db2; exit=0; EXPECT=matched; output-sha256=46d26e19bdd3b072e602876a54999a8f76f46d8dff36496cba1dc9cdd5f269fe; output-bytes=709; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: в браузере: разбор названия по таблице (понятое и сомнительное); окно не меняет размер, пока появляются метки; крестик возвращает слова; кнопка дня важнее слов; вставка 8 строк → 7 задач с верными днём, временем и оценкой → «Отменить» убирает все; длинный список листается внутри окна на 1366×768 и 1920×1080 (с контролем); в карточке время и оценка сохраняются по Enter, по щелчку мимо и вместе с выбором дня, Escape не меняет
  CHECK: node build/run.mjs when-e2e
  EXPECT: WHEN E2E OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=e884f45a2054988331faae96b06a1816bf21150d44bb5406dc5e64b04876a249; exit=0; EXPECT=matched; output-sha256=5050eb9a9f19d27d8362c2ba53bdab55ab0da35d57aba86ec755b62ef8f56104; output-bytes=2047; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: прежние сценарии в браузере не сломаны (все проекты, включая поле даты в «Шаблонах» на медленном ответе)
  CHECK: node build/run.mjs e2e-all
  EXPECT: E2E ALL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=d33aea7aecc096bd47297d3fb6421246bed6014e5c21cf91dbd171cf9f3380a5; exit=0; EXPECT=matched; output-sha256=4a6de5fafa18201926baffe2673d136398c79e25d95d09b81acc40bdf904a396; output-bytes=1095; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: безопасность не просела: живая проверка входа и защиты, ограничения Гермеса через MCP, статические проверки
  CHECK: node build/security-check.mjs && node build/run.mjs guards && node build/static-checks.mjs
  EXPECT: STATIC OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7225ee67644f3f74bb22eef169c40d55f5bdfd4b0cc7ad66f5369b50e0543653; exit=0; EXPECT=matched; output-sha256=56755b16ee439af20d34793b6c091e4f2a7680cba4dbe8d208aff1639e44c786; output-bytes=4599; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: комплект для сервера 1.8.4: пакеты под Linux, сценарии с LF, нет .env и базы; код и сайт в нём — те же байты, что в исходниках
  CHECK: node build/make-server-kit.mjs --verify
  EXPECT: KIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7317f5802696f8d794c6e1e6dc959cc795f5d2448750756ff58b39c117926cf1; exit=0; EXPECT=matched; output-sha256=31265d9a0c788d314d81ade97b3622a42027604d82e0e77c7b05112898371bbe; output-bytes=146; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: на сервере работает 1.8.4: служба активна, вход обязателен, данных не меньше, чем до обновления, https на 4443, Гермес по MCP видит «Оплаты»
  CHECK: node build/server-check.mjs
  EXPECT: SERVER OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=fbc054d7bd011c409bfa37f0733e3b9d739f42930eaf65ff6fa9a76bf86a1dd0; exit=0; EXPECT=matched; output-sha256=0d321a64a55e064710f256e1cbc110e01a7cb4e2fdfbd7bc89235c0a1ac59a68; output-bytes=1417; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: пользователь попробовал на https://task.example.com:4443 и принял (слова пользователя и дата)
  EVIDENCE: «Примаю все» — пользователь, 27.12.2026, в ответ на перечень непринятых версий 1.8.4–1.8.6, 1.9.6–1.9.8, 1.9.10 и 1.9.11
