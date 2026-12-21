// ============ ПАНЕЛЬ "КАК ПОЛЬЗОВАТЬСЯ" ============
import { state } from '../state.js?v=102';
import { el } from '../dom.js?v=102';
import { AUTHOR, APP_VERSION } from '../config.js?v=102';
import { setStatus } from './transport.js?v=102';

const ROWS = [
    ['♫', 'Мелодия', 'Выбор сэмпла и питч пэда. Нажми ♫ → выбери пэд → выбери сэмпл → ✓ НАЗНАЧИТЬ.'],
    ['✎', 'Карандаш', 'Редактирование раскладки. Удерживай пэд 400 мс → перетащи на другой, чтобы поменять местами.'],
    ['⚙', 'Настройки', 'Визуал: тема (Outline / Dark Neon / MPC / Custom), форма и размер пэдов, пропорции, цвета, рамка плиты.'],
    ['🍩', 'Пончик', 'Поддержать проект (донат).'],
    ['↑ / ↓', 'Питч', 'Глобальный питч: повышение / понижение тона всех пэдов.'],
    ['BPM', 'Метроном', 'Кнопками − / + выбери комфортный BPM. Нажми на число — вкл/выкл метроном (4 доли, акцент на 1-й).'],
    ['⏺ ▶ ■', 'Запись', 'REC — запись, PLAY — воспроизведение, STOP — стоп, CLR — очистка.'],
    ['A B C D', 'Банки', '4 независимых банка. ◀ / ▶ или кнопки пресетов. + — сохранить текущий банк.'],
    ['📁', 'Свои сэмплы', '♫ → 📁 ЗАГРУЗИТЬ (WAV / MP3 / OGG…). Хранятся в IndexedDB, переживают перезагрузку.']
];

function renderInfoPanel() {
    const panel = el.infoPanel;
    if (!panel) return;

    let html = '<div class="info-panel-header">';
    html += '<span class="info-panel-title">Как пользоваться</span>';
    html += '<button class="info-panel-close" id="infoPanelClose" aria-label="Close">✕</button>';
    html += '</div>';
    html += '<div class="info-list">';
    ROWS.forEach(([icon, title, desc]) => {
        html += '<div class="info-row">';
        html += '<span class="info-icon">' + icon + '</span>';
        html += '<div class="info-text"><div class="info-row-title">' + title + '</div>';
        html += '<div class="info-row-desc">' + desc + '</div></div>';
        html += '</div>';
    });
    html += '</div>';
    html += '<div class="info-footer">Разработчик: <strong>' + AUTHOR + '</strong></div>';

    panel.innerHTML = html;

    const close = panel.querySelector('#infoPanelClose');
    if (close) {
        close.addEventListener('click', () => { if (state.infoOpen) toggleInfo(); });
    }
}

export function toggleInfo() {
    state.infoOpen = !state.infoOpen;
    if (state.infoOpen) {
        el.infoPanel.classList.add('visible');
        el.infoBtn.classList.add('active');
        renderInfoPanel();
        setStatus('ready', 'INFO');
    } else {
        el.infoPanel.classList.remove('visible');
        el.infoBtn.classList.remove('active');
        setStatus('ready');
    }
}

export function setupInfoUI() {
    if (!el.infoBtn) return;
    el.infoBtn.addEventListener('click', toggleInfo);
}
