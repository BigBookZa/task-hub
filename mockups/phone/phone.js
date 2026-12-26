// Оболочка телефонных макетов: тема, «пусто», нижнее меню, значки, шторки, «Готово» с отменой.
// Адрес: ?theme=dark · ?state=empty · ?sheet=<имя> (сразу открыть шторку) · ?tab=<имя> (сразу открыть вкладку).
(function () {
  const q = new URLSearchParams(location.search);
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* файл с диска */ } } };
  const theme = q.get('theme') || store.get('th-ph-theme') || 'light';
  if (q.get('theme')) store.set('th-ph-theme', theme);
  document.documentElement.dataset.theme = theme;
  const state = q.get('state') || 'data';
  const shown = state === 'offline' ? ['data', 'offline'] : [state]; // без связи видно то, что загрузилось раньше

  const I = {
    day: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    planned: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    carry: '<path d="M3 12h13M12 6l6 6-6 6M21 5v14"/>',
    backlog: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18"/>',
    goals: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    chains: '<rect x="3" y="9" width="6" height="6" rx="1.5"/><rect x="15" y="9" width="6" height="6" rx="1.5"/><path d="M9 12h6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    templates: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9h6M9 13h6"/>',
    kb: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/>',
    journal: '<path d="M12 8v4l3 2"/><circle cx="12" cy="12" r="9"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    bulb: '<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M17 11a3 3 0 1 0 0-6M21.5 20a5 5 0 0 0-4-4.9"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    card: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    chev: '<path d="M6 9l6 6 6-6"/>',
    left: '<path d="M15 5l-7 7 7 7"/>',
    right: '<path d="M9 5l7 7-7 7"/>',
    dots: '<circle cx="5" cy="12" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="19" cy="12" r="1.2" fill="currentColor"/>',
    filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    send: '<path d="M12 19V5M5.5 11.5L12 5l6.5 6.5"/>',
    pencil: '<path d="M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 3L8 18.5z"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    box: '<path d="M4 8h16v12H4zM3 4h18v4H3zM10 12h4"/>',
    board: '<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="11" rx="1.5"/><rect x="17" y="4" width="4" height="7" rx="1.5"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    link: '<path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7L12 7M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7L12 17"/>',
    out: '<path d="M14 4h6v6M20 4l-9 9M18 14v5H5V6h5"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>',
    copy: '<path d="M12 3v11M7.5 10L12 14.5 16.5 10M4 17v3h16v-3"/>',
    grip: '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"/>',
  };
  const svg = (k, c) => '<svg class="i' + (c ? ' ' + c : '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (I[k] || '') + '</svg>';

  const TABS = [
    ['day', 'day.html', 'Мой день', () => svg('day')],
    ['planned', 'planned.html', 'Календарь', () => svg('planned')],
    ['plus', 'new.html', 'Новая задача', null],
    ['chat', 'chat.html', 'Гермес', () => '<i class="av">Г</i>'],
    ['more', 'more.html', 'Ещё', () => svg('menu')],
  ];

  function build() {
    const body = document.body;
    document.querySelectorAll('[data-show]').forEach((e) => { e.hidden = !shown.includes(e.dataset.show); });
    if (body.dataset.tab) {
      body.insertAdjacentHTML('beforeend', '<nav class="tabbar" aria-label="Главное меню">' + TABS.map(([k, href, label, ic]) => k === 'plus'
        ? '<a class="plus" href="' + href + '" aria-label="' + label + '"><i>' + svg('plus') + '</i></a>'
        : '<a href="' + href + '"' + (k === body.dataset.tab ? ' class="on" aria-current="page"' : '') + '><span class="p">' + ic() + '</span>' + label +
          (k === 'chat' && shown.includes('data') ? '<span class="n" aria-label="ждёт подтверждения: 1">1</span>' : '') + '</a>').join('') + '</nav>');
    }
    document.querySelectorAll('i[data-i]').forEach((e) => { e.outerHTML = svg(e.dataset.i, e.className); });
    document.querySelectorAll('.st i,.cb i,.bx').forEach((e) => { e.innerHTML = svg('check'); });

    // шторки
    body.insertAdjacentHTML('beforeend', '<button class="scrim" aria-label="Закрыть" data-close tabindex="-1"></button><div class="toast" role="status"><span></span><button>Отменить</button></div>');
    const scrim = document.querySelector('.scrim');
    const close = () => { document.querySelectorAll('.sheet.open').forEach((s) => s.classList.remove('open')); scrim.classList.remove('open'); };
    const open = (n) => { close(); const s = document.getElementById('sh-' + n); if (s) { s.classList.add('open'); scrim.classList.add('open'); } };
    document.querySelectorAll('.sheet').forEach((s) => { s.setAttribute('role', 'dialog'); s.insertAdjacentHTML('afterbegin', '<span class="gr"></span>'); });

    // подсказка внизу с «Отменить»
    const toast = document.querySelector('.toast');
    let timer;
    const say = (text, undo) => {
      if (state === 'offline') { undo && undo(); undo = null; text = 'Нет связи, не сохранилось. Повторите позже'; }
      toast.querySelector('span').textContent = text;
      const b = toast.querySelector('button');
      b.hidden = !undo;
      b.onclick = () => { undo && undo(); toast.classList.remove('open'); };
      toast.classList.add('open');
      clearTimeout(timer);
      timer = setTimeout(() => toast.classList.remove('open'), 4000);
    };

    // вкладки: data-tabs="имя" у кнопки, data-pane="имя" у содержимого
    const pick = (n) => {
      const b = document.querySelector('.lt [data-tabs="' + n + '"]');
      if (!b) return;
      b.parentElement.querySelectorAll('.on').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      const box = b.parentElement;
      if (b.offsetLeft + b.offsetWidth > box.scrollLeft + box.clientWidth - 16 || b.offsetLeft < box.scrollLeft + 16) box.scrollLeft = b.offsetLeft - 60;
      document.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = !p.dataset.pane.split(' ').includes(n); });
    };
    const first = document.querySelector('.lt .on[data-tabs]');
    if (first) pick(q.get('tab') && document.querySelector('[data-tabs="' + q.get('tab') + '"]') ? q.get('tab') : first.dataset.tabs);

    body.addEventListener('click', (e) => {
      const t = e.target.closest('button,a');
      if (!t) return;
      if (t.dataset.close !== undefined) close();
      if (t.dataset.open) { e.preventDefault(); open(t.dataset.open); return; }
      if (t.dataset.tabs) { pick(t.dataset.tabs); return; }
      if (t.dataset.toast) { close(); say(t.dataset.toast, () => {}); }
      if (t.matches('.st')) {
        const r = t.closest('.row');
        const was = t.className;
        const on = !t.classList.contains('done');
        t.className = on ? 'st done' : 'st';
        r && r.classList.toggle('dn', on);
        say(on ? 'Готово: «' + r.querySelector('.x b').textContent.trim() + '»' : 'Задача снова в работе', () => { t.className = was; r && r.classList.toggle('dn', !on); });
      }
      if (t.matches('.cb')) { t.classList.remove('part'); t.classList.toggle('on'); }
      if (t.matches('.tog')) t.setAttribute('aria-checked', String(t.classList.toggle('on')));
      if (t.matches('.seg button,.opt')) { [...t.parentElement.children].forEach((x) => x.classList.toggle('on', x === t)); }
      if (t.matches('.pick') || t.dataset.all !== undefined) {
        const all = [...document.querySelectorAll('.pick')];
        const every = all.every((x) => x.classList.contains('on'));
        (t.matches('.pick') ? [t] : all).forEach((x) => x.setAttribute('aria-checked', String(x.classList.toggle('on', t.matches('.pick') ? undefined : !every))));
        document.querySelectorAll('[data-count]').forEach((x) => { x.textContent = all.filter((y) => y.classList.contains('on')).length; });
      }
      if (t.dataset.near !== undefined) { [...t.parentElement.children].forEach((x) => x.classList.toggle('plain', x !== t)); }
      if (t.dataset.fold) { const p = document.getElementById(t.dataset.fold); p.hidden = !p.hidden; t.setAttribute('aria-expanded', String(!p.hidden)); }
      if (t.dataset.mini !== undefined) document.querySelector('.mon').classList.toggle('mini');
      if (t.dataset.theme !== undefined) { store.set('th-ph-theme', theme === 'dark' ? 'light' : 'dark'); const u = new URL(location.href); u.searchParams.delete('theme'); location.replace(u); }
      if (t.matches('button.chip .x,button.chip[data-drop]')) t.remove();
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    addEventListener('scroll', () => body.classList.toggle('scrolled', scrollY > 4), { passive: true });

    const auto = q.get('sheet') || body.dataset.sheet;
    if (auto) { body.classList.add('still'); open(auto); }
    document.querySelectorAll('textarea.grow').forEach((x) => { const fit = () => { x.style.height = 'auto'; x.style.height = x.scrollHeight + 2 + 'px'; }; fit(); document.fonts.ready.then(fit); x.oninput = fit; });
    document.querySelectorAll('.chainbar .c').forEach((c) => { c.parentElement.scrollLeft = c.offsetLeft - 60; });
  }
  addEventListener('DOMContentLoaded', build);
})();
