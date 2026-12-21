# Gates: этап 4 — цели

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, mockups/**, GATES.md

Scope: цели по решениям docs/architecture.md («Цели (этап 4, решения)», раунды Q1–Q18 и вопрос о видах целей от
21.12.2026) и макетам goals, goal-new, goal-milestone, goal-rate, полосе на day и настойчивости в settings.
Пользователь 21.12.2026: «Реализуй все полностью, хочу увидеть уже рабочий вариант». В объёме:
- три вида целей: накопить к сроку (с начальным значением), держать темп (день/неделя/месяц, «с даты», серия),
  держать уровень;
- значение: вручную или словами Гермесу, число или сумма по реестру и вкладке, доля двух счётчиков с минимумом;
- вехи с мерой, датой, «Откуда даты», привязанными цепочками, задачами и шаблонами («не запущена»);
- «успеваем / отстаём» по прямой, худший сигнал, «срок прошёл», достигнута → архив;
- полоса главной цели на «Моём дне», значок цели у задач;
- строка в дайджесте и поздравление, настойчивость (мягко / раз в день / жёстко) — задание Hermes «Task Hub · Цели»;
- MCP: list_goals, get_goal, set_goal_value и действия целей в propose_changes, «Пересчитать вехи» → Гермес
  приносит «Подтвердить».

Этапы 1–3 — docs/gates-stage1.md … docs/gates-stage3.md (в этапе 2 открыты ручные G11, G17).

- [x] G1: тесты бэкенда проходят (номер удалённой задачи не достаётся новой, старая база пересобирается с AUTOINCREMENT без потерь, лишнее поле запроса — 400), включая цели: отставание в днях для накопления (и снижение от начального значения), темп за период с ожидаемым к сегодня, столбики 6 периодов, «выполнено K из M» и серия, уровень «ниже порога N дней», доля с «мало данных», значение по реестру (число записей по вкладке, сумма поля, деление на периоды по полю-дате), вехи (мера, цепочки, просрочена, вручную), худший сигнал и красный цвет, достигнута → архив и поздравление, срок прошёл, главная цель единственная, значения вручную с «Откатить», строка дайджеста, полоса дня, значок цели у задач, MCP-инструменты целей и действия целей в «Подтвердить», задание Hermes по настойчивости
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=2193e2880721daa0f0c2e3e9efd22628b7c5d528b1f7d1d2426b626506cac3c0; output-bytes=226; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: MCP Task Hub работает: 401 без токена, вызов пишет в журнал от Гермеса, инструменты целей в списке
  CHECK: node build/run.mjs mcp-smoke
  EXPECT: MCP OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b17ab4216ca8ebbc4995014145d983d04220e06eec3f3b2277da4becd9864387; exit=0; EXPECT=matched; output-sha256=7c596e0450b58b0310bb8d846e46a98e7b0975cf303c560d735cc656ca8f0f82; output-bytes=177; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: фронтенд собирается без ошибок TypeScript
  CHECK: node build/run.mjs frontend-build
  EXPECT: FRONTEND BUILD OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=02f613bc6975869bd40d1712bc62abb7f4752ae70b74dacd8a5578dd9b6ca068; exit=0; EXPECT=matched; output-sha256=a80d0914d492093b8fb0510e081e270621bfcc20de931922cbb9ff1027e84160; output-bytes=699; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: сценарий целей в браузере: пусто → «+ Цель» (темп по реестру с предпросмотром) → страница цели со столбиками → цель «накопить» вручную, значение и «Откатить» → веха с мерой и привязанной задачей → отстаёт → полоса на «Моём дне» и значок у задачи → «Сделать главной» → уровень → достигнута уходит в архив; карточка Гермеса на странице цели показывает дату и «Откуда даты», «Подтвердить» сдвигает веху; «Удалить» с подтверждением убирает цель, «Отменить» возвращает её с вехами
  CHECK: node build/run.mjs goals
  EXPECT: GOALS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=79fdf7f66f2015e88ef24e460c8dc911101d6b8539489efef219147c1f84937a; exit=0; EXPECT=matched; output-sha256=aaa0cd59376566d90c4c2f0d37c7c7cb7c1279a2c09839f0c3bc5aef31241ed1; output-bytes=766; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: ни один экран не прокручивается на 1366×768 и 1920×1080, с данными и пустой базой — включая цели (страница цели всех видов, правка вехи, форма новой цели)
  CHECK: node build/run.mjs no-scroll
  EXPECT: NO-SCROLL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=0f648faf0ae3cde7d1d7e7b6a946049ea07ed1eab1100d674d43282a7c5b728a; exit=0; EXPECT=matched; output-sha256=06b9142ef0844d1bf8d0511262cdfb6bea13df4ea4c62e3427d1fa3cc703416e; output-bytes=779; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: сценарий этапа 1 не сломан
  CHECK: node build/run.mjs e2e
  EXPECT: E2E OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=991780c5b5b4b8d6e1f212766ad9328732a4d0b646a3031724de087a03680d0e; exit=0; EXPECT=matched; output-sha256=83a1c6b92ba1f6a1adfd8ef77cb94e6fc0e8546cb537e6c80c91c0d3d5300020; output-bytes=631; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: строка состояния Гермеса не сломана
  CHECK: node build/run.mjs hbar
  EXPECT: HBAR OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=0268af510dc4624929cd9f6d8539e16f46ebd5df55991e4028cb15be0cee00ad; exit=0; EXPECT=matched; output-sha256=caf112b8093f498ed64573cff52bcc2e29809bd755cfa694f9438ee6295727ec; output-bytes=428; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: сценарий реестров не сломан
  CHECK: node build/run.mjs registries
  EXPECT: REGISTRIES OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=600eecaadf4b91548714bd95f347273859852daf1b28feb94235e98e05161060; exit=0; EXPECT=matched; output-sha256=f8e833ce79249a681e4fb60f566e9d04bdda06562d26544f051c50e3961beeda; output-bytes=910; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: чат с Гермесом не сломан (поддельный Hermes в браузере)
  CHECK: node build/run.mjs chat
  EXPECT: CHAT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=ea00741199ae96849526629fe35ddbe099d77f2385293d84015bf7dd77457b29; exit=0; EXPECT=matched; output-sha256=c1d4c31b9b0b29b2cb3f6f1e1632274b5658df6a03ed5044834ede47474dd6e0; output-bytes=1181; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G10: детектор дизайна не находит нарушений, положительный контроль срабатывает
  CHECK: node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=c178dd2a5f23db99a80993b38c1545213e4395a189c3f2f061e5d358e37a2b4c; exit=0; EXPECT=matched; output-sha256=a866617e9d0d52b9bc070474ac11314b82562180810d4b6661f3e27a4c3407fe; output-bytes=10; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G11: рабочий Task Hub на E:/TaskHub (порт 8780) отдаёт цели, страницу /goals и MCP с инструментами целей
  CHECK: node build/run.mjs deployed-goals
  EXPECT: DEPLOYED GOALS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=af17035fc13c872d809c745e6bebba98fc69859d9009adcf35296c53c0aec30c; exit=0; EXPECT=matched; output-sha256=f224f3d453296e0607cfcfe048a60696d2be8003c67469f07914cf0097345463; output-bytes=89; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G12: живой Hermes этого ПК на рабочем Task Hub: «за декабрь 12 постов» в общем чате → значение цели и запись Гермеса в журнале, «Откатить» возвращает; «Пересчитать вехи» → карточка «Подтвердить» с датами вех и «Откуда дата» у каждой, без «Подтвердить» вехи не созданы; задание «Task Hub · Цели» есть в Hermes, пока есть цели, и убирается без них. Тестовая цель «Проба цели Гермеса (удалить)» удаляется в конце; ваши цели после пробы те же, и Гермес не трогал их даже с откатом
  CHECK: node build/live-goals.mjs
  EXPECT: LIVE GOALS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=fc1b58d87d583cac1e1fb97e2ae43a232a6eb2fa4f19454b4cd17545e82cc5ac; exit=0; EXPECT=matched; output-sha256=c4f77d34a969bc524da31ab9a9f275361e1e1595a04839d00d70815318aa1959; output-bytes=2009; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [ ] G13: рабочий вариант целей принят пользователем — его слова и дата
