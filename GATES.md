# Task Hub 1.8.1 — «Запланированные» и другие дни в «Моём дне» — гейты

Решения пользователя 24.12.2026 (grilling: «Все так, а также сделай мне новый пункт запланированные задачи с календарем
и списком задач в день», «все принимаю»; макет: «Хочу тихий и раскалдывать по неделям. А и Б», затем «Мне нравится.
Давай делать АБ 1»):

- «Мой день»: переключатель дня ‹ дата › (по дате — календарь), кнопка «Сегодня», клавиши ← → и T; цель дня,
  «Сейчас» и переносы — только на сегодня; на другом дне «+ Задача» ставит задачу на этот день, перенос и «Готово»
  можно; прошлые дни — только просмотр; S — «на день позже» от показанного дня.
- Новый пункт «Запланированные» сразу после «Мой день», с числом задач впереди. Экран — макет АБ-1
  (mockups/planned-ab1.html): слева тихий месяц с подсвеченной неделей и блок «Впереди», справа неделя списком по
  дням; запланированные, выполненные (серые) и даты платежей «₽» из реестров с оплатами; задачу можно перетащить на
  другой день в списке и в календаре, с «Отменить»; прошлые дни — только просмотр.
- Выпуск 1.8.1 и установка на сервер task.example.com:4443. Перенос балансов в «Оплаты» — следующий выпуск.

Прежний реестр (1.8.0, балансы) — docs/gates-1.8.0.md; там остаётся ручной G10.

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, installer/**, deploy/**, hermes-profile/**, mockups/**, VERSION, GATES.md

- [x] G1: тесты бэкенда проходят целиком
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=0e941658b0635eae44601203d1188ea5626adb0894363e514eb76d9c68d2ca27; output-bytes=307; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: календарь в бэкенде (не меньше 10 тестов): задачи по дням за диапазон, многодневная задача в каждом своём дне, выполненные отдельно, переносы и беклог не попадают; платежи из всех реестров с оплатами — ближайший, повторы вперёд по месяцам, оплаченные в прошлом; «Впереди» (завтра, до конца недели, до конца месяца) и число задач впереди в счётчиках меню; план другого дня без «Сейчас», цели и переносов; перенос на прошлый день и создание задачи в прошлом отклоняются
  CHECK: node build/run.mjs planned-tests
  EXPECT: PLANNED TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=d18cea29ebe29bd24bab886143581e892f22857b10acda05f108303216fbf317; exit=0; EXPECT=matched; output-sha256=98a3980de0a561a619780622ba3968c9b3b262b4991ec9ba41506603b8aef100; output-bytes=132; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: фронтенд собирается без ошибок TypeScript, детектор дизайна без замечаний
  CHECK: node build/run.mjs frontend-build && node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b2034ffc85cf331ed70e5d6e6bc8b4992371456d926b675f6cde25c973131db2; exit=0; EXPECT=matched; output-sha256=69593bad687900ca5ccaf8d15d6a07c67646de13dfc596e5dc9ed6ae28f9f604; output-bytes=709; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: в браузере: «Запланированные» — пункт меню с числом, месяц с неделей и точками, щелчок по дню открывает его неделю, ‹ › по неделям и месяцам, «Сегодня»; задача из списка недели перетаскивается на другой день и на день в календаре, «Отменить» возвращает; «+ на этот день» ставит задачу на этот день; у прошлых дней нет добавления и перетаскивания; платёж из «Оплат» с суммой; «Мой день» — ‹ › и календарь по дате, «Сегодня», клавиши ← → T, полоса «План на …», нет «Сейчас» и переносов на другом дне, S переносит на день позже показанного, C ставит задачу на показанный день; оба экрана без прокрутки на 1366×768 и 1920×1080 с данными и пустые
  CHECK: node build/run.mjs planned-e2e
  EXPECT: PLANNED E2E OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7f7a069272ac22c87bc5ac95eccebfd6991a60898e5ba92f7a6f4076b8561807; exit=0; EXPECT=matched; output-sha256=1e565a2f8d2055bf66f9cda0c8c5a42266b11a61f8b7d0b632d5eca792496a7d; output-bytes=1527; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: прежние сценарии в браузере не сломаны: этап 1, строка Гермеса, реестры, цели, справочник, балансы, чат, вход, прокрутка всех экранов
  CHECK: node build/run.mjs e2e && node build/run.mjs hbar && node build/run.mjs registries && node build/run.mjs goals && node build/run.mjs kb && node build/run.mjs balances-e2e && node build/run.mjs chat && node build/run.mjs auth && node build/run.mjs no-scroll
  EXPECT: NO-SCROLL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=67a2b8c8e10d0a3f3ca9fd12266a77f8b88b477c4943ad002ddc59cc5cba95ae; exit=0; EXPECT=matched; output-sha256=5ac5cf6a3fe57e2b38ba5560d86feae40d4e0c39f87658fdb90859ae207e025d; output-bytes=8123; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: безопасность не просела: живая проверка входа и защиты, ограничения Гермеса через MCP, статические проверки
  CHECK: node build/security-check.mjs && node build/run.mjs guards && node build/static-checks.mjs
  EXPECT: STATIC OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7225ee67644f3f74bb22eef169c40d55f5bdfd4b0cc7ad66f5369b50e0543653; exit=0; EXPECT=matched; output-sha256=a049ec3f0129be5c3eb843e5c02700d299a7cdc8ac9782c8d898cd326c6dbe0a; output-bytes=4599; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: песочница E:\TaskHub на этом ПК обновлена до 1.8.1, закрыта снаружи, данные на месте
  CHECK: node build/check-local.mjs
  EXPECT: LOCAL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7aa79872853ce392ab91db27dd5f825eeb66005e8df554a6be7d8d167457d8d7; exit=0; EXPECT=matched; output-sha256=556f1e776757be82145a101b8af395b162ce560a3f3728318d553c1a1722fc33; output-bytes=1063; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: комплект для сервера 1.8.1 собран из текущих исходников: пакеты под Linux, сценарии с LF, нет .env и базы
  CHECK: node build/make-server-kit.mjs --verify
  EXPECT: KIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7317f5802696f8d794c6e1e6dc959cc795f5d2448750756ff58b39c117926cf1; exit=0; EXPECT=matched; output-sha256=dc346ff3510aa22d041bf4f85143e975183ac91a16aa2a517fc2d9b15c7225f5; output-bytes=146; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: на сервере работает 1.8.1: служба активна, вход обязателен, задач и статей не меньше, чем до обновления, https на 4443, Гермес по MCP отвечает
  CHECK: node build/server-check.mjs
  EXPECT: SERVER OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=fbc054d7bd011c409bfa37f0733e3b9d739f42930eaf65ff6fa9a76bf86a1dd0; exit=0; EXPECT=matched; output-sha256=ade6c000ef27b85545d0affd1b20a6c638599cac5fe6ac379b4532672ce9b445; output-bytes=1252; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G10: пользователь открыл «Запланированные» и «Мой день» на другом дне на https://task.example.com:4443 и подтвердил, что экраны как на макете (слова пользователя и дата)
  EVIDENCE: пользователь 24.12.2026 на вопрос «Совпадают ли экраны с макетом АБ-1?» ответил «Да отлично»
