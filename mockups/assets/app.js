// Общая оболочка макетов Task Hub: навигация, тема, режим «данные / пусто».
(function () {
  const q = new URLSearchParams(location.search);
  const theme = q.get('theme') || localStorage.getItem('th-theme') || 'light';
  const state = q.get('state') || localStorage.getItem('th-state') || 'data';
  if (q.get('theme')) localStorage.setItem('th-theme', theme);
  if (q.get('state')) localStorage.setItem('th-state', state);
  document.documentElement.dataset.theme = theme;

  const I = {
    day: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2"/>',
    planned: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    carry: '<path d="M3 12h13M12 6l6 6-6 6M21 5v14"/>',
    backlog: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18"/>',
    goals: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    chains: '<rect x="3" y="9" width="6" height="6" rx="1.5"/><rect x="15" y="9" width="6" height="6" rx="1.5"/><path d="M9 12h6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    templates: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9h6M9 13h6"/>',
    accounts: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M17 11a3 3 0 1 0 0-6M21.5 20a5 5 0 0 0-4-4.9"/>',
    proxies: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    payments: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
    kb: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/>',
    journal: '<path d="M12 8v4l3 2"/><circle cx="12" cy="12" r="9"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2"/>',
    fold: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16M8 9l3 3-3 3"/>',
    unfold: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16M11 9l-3 3 3 3"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  };
  const svg = (k) => '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + I[k] + '</svg>';
  const N = [
    ['goals', 'Цели', '2'], ['day', 'Мой день', '7'], ['planned', 'Запланированные', '12'],['carry', 'Переносы', '1'], ['backlog', 'Беклог и идеи', '19'],
    ['h', 'Конвейер'], ['chains', 'Цепочки', '4'], ['templates', 'Шаблоны', '7'],
    ['h', 'Реестры'], ['accounts', 'Аккаунты', '164', 'reg'], ['proxies', 'Прокси', '50', 'reg'], ['payments', 'Оплаты', '6', 'reg'], ['fields', '+ Реестр', '', 'new'],
    ['h', 'Знания'], ['kb', 'Справочник', '24'], ['journal', 'Журнал Гермеса', ''],
  ];

  function build() {
    const body = document.body;
    body.dataset.state = state;
    const page = body.dataset.page;
    const active = body.dataset.nav || page;
    const nav = document.getElementById('nav');
    if (!nav) return;
    const empty = state === 'empty';
    let h = '<a class="brand" href="index.html"><i></i>Task Hub</a>';
    for (const n of N) {
      if (n[0] === 'h') { h += '<div class="nh">' + n[1] + '</div>'; continue; }
      // при первом запуске своих реестров нет: видна только «+ Реестр»
      if (empty && n[3] === 'reg') continue;
      const cnt = empty ? '' : n[2];
      if (n[3] === 'new') { h += '<a class="it add" href="fields.html?new=1">' + svg('plus') + 'Реестр</a>'; continue; }
      h += '<a class="it' + (n[0] === active ? ' on' : '') + '" href="' + n[0] + '.html">' + svg(n[0]) + n[1] + (cnt ? '<span>' + cnt + '</span>' : '') + '</a>';
    }
    h += '<div class="foot">' +
      '<a class="it' + (active === 'settings' ? ' on' : '') + '" href="settings.html">' + svg('settings') + 'Настройки</a>' +
      '<button class="btn ghost sm" id="themeBtn" style="justify-content:flex-start;padding:7px 8px">' + svg(theme === 'dark' ? 'sun' : 'moon') + (theme === 'dark' ? 'Светлая тема' : 'Тёмная тема') + '</button>' +
      '<div class="mock-l">Макет: показать</div><div class="mock"><button data-st="data"' + (empty ? '' : ' class="on"') + '>С данными</button><button data-st="empty"' + (empty ? ' class="on"' : '') + '>Пусто</button></div>' +
      '</div>';
    nav.innerHTML = h;
    document.getElementById('themeBtn').onclick = () => { localStorage.setItem('th-theme', theme === 'dark' ? 'light' : 'dark'); reload(); };
    hermes(empty);
    nav.querySelectorAll('.mock button').forEach((b) => { b.onclick = () => { localStorage.setItem('th-state', b.dataset.st); reload(); }; });
  }
  // Панель Гермеса сворачивается в узкую полосу: кнопка в шапке панели, клавиша H, ?herm=off
  function hermes(empty) {
    const aside = document.querySelector('.aside');
    const app = document.querySelector('.app');
    if (!aside || !app || !aside.querySelector('.ah .av')) return;
    const herm = q.get('herm') || localStorage.getItem('th-herm') || 'on';
    if (q.get('herm')) localStorage.setItem('th-herm', herm);
    const n = empty ? '' : (aside.dataset.pending || '');
    aside.querySelector('.ah').insertAdjacentHTML('beforeend', '<button class="btn sm ghost hcol" title="Свернуть панель (H)" aria-label="Свернуть панель Гермеса">' + svg('fold') + '</button>');
    aside.insertAdjacentHTML('afterbegin', '<button class="hstrip" title="Развернуть Гермеса (H)" aria-label="Развернуть панель Гермеса"><i class="av sm">Г</i>' + (n ? '<b title="ждут подтверждения">' + n + '</b>' : '') + svg('unfold') + '</button>');
    if (herm === 'off') app.classList.add('herm-off');
    const toggle = () => { const off = !app.classList.contains('herm-off'); app.classList.toggle('herm-off', off); localStorage.setItem('th-herm', off ? 'off' : 'on'); };
    aside.querySelector('.hcol').onclick = toggle;
    aside.querySelector('.hstrip').onclick = toggle;
    document.addEventListener('keydown', (e) => {
      if ((e.key === 'h' || e.key === 'р') && !e.ctrlKey && !e.metaKey && !e.altKey && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) toggle();
    });
  }
  function reload() { location.href = location.pathname; }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
