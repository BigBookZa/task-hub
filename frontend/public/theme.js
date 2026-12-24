// Тема до отрисовки (без мигания). Отдельным файлом: политика безопасности страницы запрещает встроенные скрипты.
document.documentElement.dataset.theme = localStorage.getItem('th-theme') || 'light';
