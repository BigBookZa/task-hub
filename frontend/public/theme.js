// Тема до отрисовки (без мигания). Отдельным файлом: политика безопасности страницы запрещает встроенные скрипты.
document.documentElement.dataset.theme = localStorage.getItem('th-theme') || 'light';
if (document.documentElement.dataset.theme === 'dark') document.querySelector('meta[name="theme-color"]').content = '#15181D';
