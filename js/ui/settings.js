// ============ ПАНЕЛЬ НАСТРОЕК ЦВЕТОВ ============
import { state } from '../state.js';
import { el } from '../dom.js';
import { THEMES, PAD_COLORS } from '../config.js';
import { applyCurrentTheme, resetCustom, saveThemeToStorage, getEffectiveTheme } from './theme.js';
import { setStatus } from './transport.js';

const PAD_SHAPE_KEY = 'drummachine_pad_shape';
const PADS_SIZE_KEY = 'drummachine_pads_size';

const PAD_SIZES = {
    s:  { label: 'S',  value: 'min(100%, 80vw, 380px)' },
    m:  { label: 'M',  value: 'min(100%, 92vw, 460px)' },
    l:  { label: 'L',  value: 'min(100%, 96vw, 540px)' },
    xl: { label: 'XL', value: 'min(100%, 100vw, 640px)' }
};

function luminance(hex) {
    if (!hex || typeof hex !== 'string') return 0;
    const c = hex.replace('#', '');
    if (c.length < 6) return 0;
    const r = parseInt(c.substring(0, 2), 16);
    const g = parseInt(c.substring(2, 4), 16);
    const b = parseInt(c.substring(4, 6), 16);
    return 0.299 * r + 0.587 * g + 0.114 * b;
}

function contrastText(hex) {
    return luminance(hex) > 128 ? '#000000' : '#ffffff';
}

function toHex(c) {
    if (!c || typeof c !== 'string') return '#000000';
    if (c.startsWith('#')) return c.length === 4
        ? '#' + c[1]+c[1]+c[2]+c[2]+c[3]+c[3]
        : c;
    return '#000000';
}

function defaultPadColor(t) {
    const p0 = (t.pads && t.pads[0]);
    if (Array.isArray(p0)) return p0[0];
    if (typeof p0 === 'string') return p0;
    return PAD_COLORS[0][0];
}

function applyPadShape(shape) {
    document.documentElement.style.setProperty('--pad-radius', shape === 'square' ? '4px' : '12px');
}
function loadPadShape() {
    try { return localStorage.getItem(PAD_SHAPE_KEY) || 'round'; } catch(e) { return 'round'; }
}
function savePadShape(shape) {
    try { localStorage.setItem(PAD_SHAPE_KEY, shape); } catch(e) {}
}

function applyPadsSize(key) {
    const sz = PAD_SIZES[key] || PAD_SIZES.m;
    document.documentElement.style.setProperty('--pads-size', sz.value);
}
function loadPadsSize() {
    try { return localStorage.getItem(PADS_SIZE_KEY) || 'm'; } catch(e) { return 'm'; }
}
function savePadsSize(key) {
    try { localStorage.setItem(PADS_SIZE_KEY, key); } catch(e) {}
}

function renderSettingsPanel() {
    const panel = el.settingsPanel;
    if (!panel) return;

    const t = getEffectiveTheme();
    const bg = toHex(t.bg);
    const plate = toHex(t.plate);
    const padCol = toHex(
        (state.customPads && state.customPads[0]) || defaultPadColor(t)
    );
    const padShape = loadPadShape();
    const padsSize = loadPadsSize();

    let html = '';

    // Тема
    html += '<div class="settings-section"><div class="settings-title">Тема</div><div class="theme-chips">';
    Object.keys(THEMES).forEach(name => {
        const active = state.theme === name ? ' active' : '';
        html += '<button class="theme-chip' + active + '" data-theme="' + name + '">' + THEMES[name].name + '</button>';
    });
    const customActive = state.theme === 'custom' ? ' active' : '';
    html += '<button class="theme-chip' + customActive + '" data-theme="custom">Custom</button>';
    html += '</div></div>';

    // Форма пэдов
    html += '<div class="settings-section"><div class="settings-title">Форма пэдов</div><div class="theme-chips">';
    html += '<button class="theme-chip' + (padShape === 'round' ? ' active' : '') + '" data-padshape="round">Закруглённые</button>';
    html += '<button class="theme-chip' + (padShape === 'square' ? ' active' : '') + '" data-padshape="square">Квадратные</button>';
    html += '</div></div>';

    // Размер пэдов
    html += '<div class="settings-section"><div class="settings-title">Размер пэдов</div><div class="theme-chips">';
    Object.keys(PAD_SIZES).forEach(key => {
        const active = padsSize === key ? ' active' : '';
        html += '<button class="theme-chip' + active + '" data-padssize="' + key + '">' + PAD_SIZES[key].label + '</button>';
    });
    html += '</div></div>';

    // Фон приложения
    html += '<div class="settings-section"><div class="settings-title">Фон приложения</div>';
    html += '<label class="color-row"><span>Задник</span><input type="color" id="setBg" value="' + bg + '"></label>';
    html += '</div>';

    // Фон под пэдами
    html += '<div class="settings-section"><div class="settings-title">Фон под пэдами</div>';
    html += '<label class="color-row"><span>Плита</span><input type="color" id="setPlate" value="' + plate + '"></label>';
    html += '</div>';

    // Цвет пэдов
    html += '<div class="settings-section"><div class="settings-title">Цвет пэдов</div>';
    html += '<label class="color-row"><span>Все пэды</span><input type="color" id="setPadColor" value="' + padCol + '"></label>';
    html += '</div>';

    // Кнопки
    html += '<div class="settings-actions">';
    html += '<button class="sample-action-btn" id="settingsApplyBtn">✓ Применить</button>';
    html += '<button class="sample-action-btn delete-btn" id="settingsResetBtn">↺ Сброс</button>';
    html += '</div>';

    panel.innerHTML = html;

    // Живое превью
    panel.querySelector('#setBg').addEventListener('input', (e) => {
        document.documentElement.style.setProperty('--app-bg', e.target.value);
        document.documentElement.style.setProperty('--app-header-color', e.target.value);
        const tc = contrastText(e.target.value);
        document.documentElement.style.setProperty('--control-text', tc);
        document.documentElement.style.setProperty('--hint', tc === '#000000' ? '#444444' : '#888888');
    });

    panel.querySelector('#setPlate').addEventListener('input', (e) => {
        document.documentElement.style.setProperty('--plate-bg', e.target.value);
    });

    panel.querySelector('#setPadColor').addEventListener('input', (e) => {
        const val = e.target.value;
        for (let i = 0; i < 16; i++) {
            document.documentElement.style.setProperty('--pad-' + i + '-a', val);
            document.documentElement.style.setProperty('--pad-' + i + '-b', val);
        }
    });

    panel.querySelector('#settingsApplyBtn').addEventListener('click', () => {
        const bgVal = panel.querySelector('#setBg').value;
        const plateVal = panel.querySelector('#setPlate').value;
        const padVal = panel.querySelector('#setPadColor').value;
        const tc = contrastText(bgVal);
        const pads = [];
        for (let i = 0; i < 16; i++) pads.push(padVal);
        state.customTheme = {
            name: 'Custom',
            bg: bgVal,
            plate: plateVal,
            panel: bgVal,
            controlBg: bgVal,
            controlText: tc,
            hint: tc === '#000000' ? '#444444' : '#888888',
            accent: '#ff4757',
            accentText: '#ffffff',
            padBorder: 'transparent',
            padText: '#ffffff',
            padNumber: 'rgba(255,255,255,0.7)',
            pads: pads.map(c => [c, c])
        };
        state.customPads = pads;
        state.theme = 'custom';
        saveThemeToStorage();
        applyCurrentTheme();
        setStatus('ready', 'APPLIED');
    });

    panel.querySelector('#settingsResetBtn').addEventListener('click', () => {
        resetCustom();
        renderSettingsPanel();
        setStatus('ready', 'RESET');
    });

    // Чипы тем
    panel.querySelectorAll('.theme-chip[data-theme]').forEach(btn => {
        btn.addEventListener('click', () => {
            const name = btn.dataset.theme;
            if (name === 'custom') {
                if (!state.customTheme) {
                    const base = getEffectiveTheme();
                    state.customTheme = JSON.parse(JSON.stringify(base));
                    state.customTheme.name = 'Custom';
                    state.customTheme.pads = (base.pads || PAD_COLORS).map(p => Array.isArray(p) ? p[0] : p);
                }
                state.theme = 'custom';
                saveThemeToStorage();
                applyCurrentTheme();
            } else {
                state.theme = name;
                saveThemeToStorage();
                applyCurrentTheme();
                // Если тема задаёт форму пэдов (например, Outline → square)
                const th = THEMES[name];
                if (th && th.padShape) {
                    savePadShape(th.padShape);
                    applyPadShape(th.padShape);
                }
            }
            renderSettingsPanel();
            setStatus('ready', 'THEME: ' + name.toUpperCase());
        });
    });

    // Чипы формы пэдов
    panel.querySelectorAll('.theme-chip[data-padshape]').forEach(btn => {
        btn.addEventListener('click', () => {
            const shape = btn.dataset.padshape;
            savePadShape(shape);
            applyPadShape(shape);
            renderSettingsPanel();
            setStatus('ready', 'PADS: ' + shape.toUpperCase());
        });
    });

    // Чипы размера пэдов
    panel.querySelectorAll('.theme-chip[data-padssize]').forEach(btn => {
        btn.addEventListener('click', () => {
            const key = btn.dataset.padssize;
            savePadsSize(key);
            applyPadsSize(key);
            renderSettingsPanel();
            setStatus('ready', 'SIZE: ' + key.toUpperCase());
        });
    });
}

export function toggleSettings() {
    state.settingsOpen = !state.settingsOpen;
    if (state.settingsOpen) {
        el.settingsPanel.classList.add('visible');
        el.settingsBtn.classList.add('active');
        applyPadShape(loadPadShape());
        applyPadsSize(loadPadsSize());
        renderSettingsPanel();
    } else {
        el.settingsPanel.classList.remove('visible');
        el.settingsBtn.classList.remove('active');
    }
}

export function setupSettingsUI() {
    if (!el.settingsBtn) return;
    el.settingsBtn.addEventListener('click', toggleSettings);
    applyPadShape(loadPadShape());
    applyPadsSize(loadPadsSize());
}
