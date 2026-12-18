// ============ ПАНЕЛЬ НАСТРОЕК ============
import { state } from '../state.js';
import { el } from '../dom.js';
import { THEMES, PAD_COLORS } from '../config.js';
import { applyCurrentTheme, resetCustom, saveThemeToStorage, getEffectiveTheme } from './theme.js';
import { setStatus } from './transport.js';

const PAD_SHAPE_KEY = 'drummachine_pad_shape';
const PADS_SIZE_KEY = 'drummachine_pads_size';
const PADS_RATIO_KEY = 'drummachine_pads_ratio';
const PLATE_BORDER_KEY = 'drummachine_plate_border';

const PAD_SHAPES = [
    { key: 'round',  label: 'Закруглённые', radius: '12px' },
    { key: 'soft',   label: 'Скруглённые',  radius: '4px' },
    { key: 'sharp',  label: 'Квадратные',   radius: '0px' }
];

const PAD_SIZES = {
    s:  { label: 'S',  value: 'min(100%, 78vw, 360px)' },
    m:  { label: 'M',  value: 'min(100%, 90vw, 460px)' },
    l:  { label: 'L',  value: 'min(100%, 94vw, 540px)' },
    xl: { label: 'XL', value: 'min(96vw, 640px)' }
};

const PAD_RATIOS = {
    square: { label: 'Квадрат',       value: '1 / 1' },
    rect:   { label: 'Прямоугольник', value: '4 / 5' }
};

function luminance(hex) {
    if (!hex || typeof hex !== 'string') return 128;
    let c = hex.replace('#', '');
    if (c.length === 3) c = c[0]+c[0]+c[1]+c[1]+c[2]+c[2];
    if (c.length < 6) return 128;
    const r = parseInt(c.substring(0, 2), 16);
    const g = parseInt(c.substring(2, 4), 16);
    const b = parseInt(c.substring(4, 6), 16);
    return 0.299 * r + 0.587 * g + 0.114 * b;
}
function contrastText(hex) { return luminance(hex) > 135 ? '#000000' : '#ffffff'; }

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

function applyPadShape(shapeKey) {
    const sh = PAD_SHAPES.find(x => x.key === shapeKey) || PAD_SHAPES[0];
    document.documentElement.style.setProperty('--pad-radius', sh.radius);
}
function loadPadShape() { try { return localStorage.getItem(PAD_SHAPE_KEY) || 'sharp'; } catch(e) { return 'sharp'; } }
function savePadShape(k) { try { localStorage.setItem(PAD_SHAPE_KEY, k); } catch(e) {} }

function applyPadsSize(key) {
    const sz = PAD_SIZES[key] || PAD_SIZES.m;
    document.documentElement.style.setProperty('--pads-size', sz.value);
}
function loadPadsSize() { try { return localStorage.getItem(PADS_SIZE_KEY) || 'm'; } catch(e) { return 'm'; } }
function savePadsSize(k) { try { localStorage.setItem(PADS_SIZE_KEY, k); } catch(e) {} }

function applyPadsRatio(key) {
    const r = PAD_RATIOS[key] || PAD_RATIOS.square;
    document.documentElement.style.setProperty('--pads-ratio', r.value);
}
function loadPadsRatio() { try { return localStorage.getItem(PADS_RATIO_KEY) || 'square'; } catch(e) { return 'square'; } }
function savePadsRatio(k) { try { localStorage.setItem(PADS_RATIO_KEY, k); } catch(e) {} }

function applyPlateBorder(mode) {
    if (mode === 'off') {
        document.documentElement.style.setProperty('--plate-border-w', '0px');
        document.documentElement.style.setProperty('--plate-border', 'transparent');
    } else {
        const t = getEffectiveTheme();
        const isOutline = (t.name === 'Outline' || state.theme === 'outline');
        document.documentElement.style.setProperty('--plate-border-w', isOutline ? '3px' : '2px');
        document.documentElement.style.setProperty('--plate-border', t.plateBorder || t.padBorder || 'transparent');
    }
}
function loadPlateBorder() { try { return localStorage.getItem(PLATE_BORDER_KEY) || 'on'; } catch(e) { return 'on'; } }
function savePlateBorder(k) { try { localStorage.setItem(PLATE_BORDER_KEY, k); } catch(e) {} }

function renderSettingsPanel() {
    const panel = el.settingsPanel;
    if (!panel) return;

    const t = getEffectiveTheme();
    const isCustom = state.theme === 'custom';
    const bg = toHex(t.bg);
    const plate = toHex(t.plate);
    const plateBorder = toHex(t.plateBorder || t.padBorder || '#000000');
    const padBorder = toHex(t.padBorder || '#000000');
    const padCol = toHex((state.customPads && state.customPads[0]) || defaultPadColor(t));
    const padShape = loadPadShape();
    const padsSize = loadPadsSize();
    const padsRatio = loadPadsRatio();
    const plateBorderMode = loadPlateBorder();
    const padMode = t.padMode || 'multi';

    let html = '';

    // Тема
    html += '<div class="settings-section"><div class="settings-title">Тема</div><div class="theme-chips">';
    Object.keys(THEMES).forEach(name => {
        const active = state.theme === name ? ' active' : '';
        html += '<button class="theme-chip' + active + '" data-theme="' + name + '">' + THEMES[name].name + '</button>';
    });
    const customActive = isCustom ? ' active' : '';
    html += '<button class="theme-chip' + customActive + '" data-theme="custom">Custom</button>';
    html += '</div></div>';

    // Форма пэдов
    html += '<div class="settings-section"><div class="settings-title">Форма пэдов</div><div class="theme-chips">';
    PAD_SHAPES.forEach(sh => {
        const active = padShape === sh.key ? ' active' : '';
        html += '<button class="theme-chip' + active + '" data-padshape="' + sh.key + '">' + sh.label + '</button>';
    });
    html += '</div></div>';

    // Пропорции
    html += '<div class="settings-section"><div class="settings-title">Пропорции пэдов</div><div class="theme-chips">';
    Object.keys(PAD_RATIOS).forEach(key => {
        const active = padsRatio === key ? ' active' : '';
        html += '<button class="theme-chip' + active + '" data-padsratio="' + key + '">' + PAD_RATIOS[key].label + '</button>';
    });
    html += '</div></div>';

    // Размер
    html += '<div class="settings-section"><div class="settings-title">Размер пэдов</div><div class="theme-chips">';
    Object.keys(PAD_SIZES).forEach(key => {
        const active = padsSize === key ? ' active' : '';
        html += '<button class="theme-chip' + active + '" data-padssize="' + key + '">' + PAD_SIZES[key].label + '</button>';
    });
    html += '</div></div>';

    // Фон приложения
    html += '<div class="settings-section"><div class="settings-title">Фон приложения</div>';
    html += '<label class="color-row"><span>Задник</span><span class="color-ring"><input type="color" id="setBg" value="' + bg + '"></span></label>';
    html += '</div>';

    // Плита
    html += '<div class="settings-section"><div class="settings-title">Фон под пэдами</div>';
    html += '<label class="color-row"><span>Плита</span><span class="color-ring"><input type="color" id="setPlate" value="' + plate + '"></span></label>';
    html += '<div class="theme-chips" style="margin-top:6px">';
    html += '<button class="theme-chip' + (plateBorderMode === 'on' ? ' active' : '') + '" data-plateborder="on">Рамка: Да</button>';
    html += '<button class="theme-chip' + (plateBorderMode === 'off' ? ' active' : '') + '" data-plateborder="off">Рамка: Нет</button>';
    html += '</div>';
    if (plateBorderMode !== 'off') {
        html += '<label class="color-row"><span>Контур плиты</span><span class="color-ring"><input type="color" id="setPlateBorder" value="' + plateBorder + '"></span></label>';
    }
    html += '</div>';

    // Контур пэдов
    html += '<div class="settings-section"><div class="settings-title">Контур пэдов</div>';
    html += '<label class="color-row"><span>Цвет контура</span><span class="color-ring"><input type="color" id="setPadBorder" value="' + padBorder + '"></span></label>';
    html += '</div>';

    // Цвет пэдов (только в Custom)
    if (isCustom) {
        html += '<div class="settings-section"><div class="settings-title">Цвет пэдов</div>';
        html += '<div class="theme-chips" style="margin-bottom:6px">';
        html += '<button class="theme-chip' + (padMode === 'mono' ? ' active' : '') + '" data-padmode="mono">Монотонная</button>';
        html += '<button class="theme-chip' + (padMode === 'multi' ? ' active' : '') + '" data-padmode="multi">Dark Neon</button>';
        html += '</div>';
        if (padMode === 'mono') {
            html += '<label class="color-row"><span>Цвет заливки</span><span class="color-ring"><input type="color" id="setPadColor" value="' + padCol + '"></span></label>';
        }
        html += '</div>';
    }

    // Кнопки
    if (isCustom) {
        html += '<div class="settings-actions">';
        html += '<button class="sample-action-btn" id="settingsApplyBtn">✓ Применить</button>';
        html += '<button class="sample-action-btn delete-btn" id="settingsResetBtn">↺ Сброс</button>';
        html += '</div>';
    } else {
        html += '<div class="settings-actions">';
        html += '<button class="sample-action-btn" id="settingsToCustomBtn">✎ Настроить Custom</button>';
        html += '</div>';
    }

    panel.innerHTML = html;

    // Live-превью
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
    const setPlateBorder = panel.querySelector('#setPlateBorder');
    if (setPlateBorder) {
        setPlateBorder.addEventListener('input', (e) => {
            document.documentElement.style.setProperty('--plate-border', e.target.value);
        });
    }
    panel.querySelector('#setPadBorder').addEventListener('input', (e) => {
        document.documentElement.style.setProperty('--pad-border', e.target.value);
    });
    const setPadColor = panel.querySelector('#setPadColor');
    if (setPadColor) {
        setPadColor.addEventListener('input', (e) => {
            const val = e.target.value;
            for (let i = 0; i < 16; i++) {
                document.documentElement.style.setProperty('--pad-' + i + '-a', val);
                document.documentElement.style.setProperty('--pad-' + i + '-b', val);
            }
        });
    }

    // Применить
    const applyBtn = panel.querySelector('#settingsApplyBtn');
    if (applyBtn) {
        applyBtn.addEventListener('click', () => {
            const bgVal = panel.querySelector('#setBg').value;
            const plateVal = panel.querySelector('#setPlate').value;
            const padBorderVal = panel.querySelector('#setPadBorder').value;
            const tc = contrastText(bgVal);
            const plateBorderEl = panel.querySelector('#setPlateBorder');
            const plateBorderVal = plateBorderEl ? plateBorderEl.value : (t.plateBorder || 'transparent');
            const modeEl = panel.querySelector('.theme-chip[data-padmode].active');
            const padModeVal = modeEl ? modeEl.dataset.padmode : 'mono';
            const padColorEl = panel.querySelector('#setPadColor');
            const monoColor = padColorEl ? padColorEl.value : (t.padMonoColor || '#ffffff');
            const pads = [];
            for (let i = 0; i < 16; i++) pads.push(monoColor);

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
                padBorder: padBorderVal,
                plateBorder: plateBorderVal,
                padText: contrastText(monoColor),
                padNumber: 'rgba(255,255,255,0.7)',
                padMode: padModeVal,
                padMonoColor: monoColor,
                controlBorder: tc,
                pads: pads.map(c => [c, c])
            };
            state.customPads = pads;
            state.theme = 'custom';
            saveThemeToStorage();
            applyCurrentTheme();
            setStatus('ready', 'APPLIED');
        });
    }

    const resetBtn = panel.querySelector('#settingsResetBtn');
    if (resetBtn) {
        resetBtn.addEventListener('click', () => {
            resetCustom();
            renderSettingsPanel();
            setStatus('ready', 'RESET');
        });
    }

    const toCustomBtn = panel.querySelector('#settingsToCustomBtn');
    if (toCustomBtn) {
        toCustomBtn.addEventListener('click', () => {
            const base = getEffectiveTheme();
            state.customTheme = JSON.parse(JSON.stringify(base));
            state.customTheme.name = 'Custom';
            state.customTheme.padMode = 'mono';
            state.customTheme.padMonoColor = defaultPadColor(base);
            state.customTheme.pads = (base.pads || PAD_COLORS).map(p => Array.isArray(p) ? p : [p, p]);
            state.customTheme.controlBorder = luminance(base.bg) > 135 ? '#1a1a1a' : '#ffffff';
            state.customTheme.plateBorder = base.plateBorder || base.padBorder || 'transparent';
            state.customPads = (base.pads || PAD_COLORS).map(p => Array.isArray(p) ? p[0] : p);
            state.theme = 'custom';
            saveThemeToStorage();
            applyCurrentTheme();
            renderSettingsPanel();
            setStatus('ready', 'CUSTOM');
        });
    }

    // Темы
    panel.querySelectorAll('.theme-chip[data-theme]').forEach(btn => {
        btn.addEventListener('click', () => {
            const name = btn.dataset.theme;
            if (name === 'custom') {
                if (!state.customTheme) {
                    const base = getEffectiveTheme();
                    state.customTheme = JSON.parse(JSON.stringify(base));
                    state.customTheme.name = 'Custom';
                    state.customTheme.padMode = 'mono';
                    state.customTheme.padMonoColor = defaultPadColor(base);
                    state.customTheme.pads = (base.pads || PAD_COLORS).map(p => Array.isArray(p) ? p : [p, p]);
                    state.customTheme.controlBorder = luminance(base.bg) > 135 ? '#1a1a1a' : '#ffffff';
                    state.customTheme.plateBorder = base.plateBorder || base.padBorder || 'transparent';
                    state.customPads = (base.pads || PAD_COLORS).map(p => Array.isArray(p) ? p[0] : p);
                }
                state.theme = 'custom';
                saveThemeToStorage();
                applyCurrentTheme();
            } else {
                state.theme = name;
                saveThemeToStorage();
                applyCurrentTheme();
                const th = THEMES[name];
                if (name === 'outline') { savePadShape('sharp'); applyPadShape('sharp'); }
                else if (th && th.padShape) { savePadShape(th.padShape); applyPadShape(th.padShape); }
            }
            renderSettingsPanel();
            setStatus('ready', 'THEME: ' + name.toUpperCase());
        });
    });

    // Форма
    panel.querySelectorAll('.theme-chip[data-padshape]').forEach(btn => {
        btn.addEventListener('click', () => {
            const shape = btn.dataset.padshape;
            savePadShape(shape);
            renderSettingsPanel();
            requestAnimationFrame(() => applyPadShape(shape));
            setStatus('ready', 'PADS: ' + shape.toUpperCase());
        });
    });

    // Пропорции
    panel.querySelectorAll('.theme-chip[data-padsratio]').forEach(btn => {
        btn.addEventListener('click', () => {
            const key = btn.dataset.padsratio;
            savePadsRatio(key);
            renderSettingsPanel();
            requestAnimationFrame(() => applyPadsRatio(key));
            setStatus('ready', 'RATIO: ' + key.toUpperCase());
        });
    });

    // Размер
    panel.querySelectorAll('.theme-chip[data-padssize]').forEach(btn => {
        btn.addEventListener('click', () => {
            const key = btn.dataset.padssize;
            savePadsSize(key);
            renderSettingsPanel();
            requestAnimationFrame(() => applyPadsSize(key));
            setStatus('ready', 'SIZE: ' + key.toUpperCase());
        });
    });

    // Рамка плиты
    panel.querySelectorAll('.theme-chip[data-plateborder]').forEach(btn => {
        btn.addEventListener('click', () => {
            const mode = btn.dataset.plateborder;
            savePlateBorder(mode);
            renderSettingsPanel();
            requestAnimationFrame(() => applyPlateBorder(mode));
            setStatus('ready', 'PLATE BORDER: ' + mode.toUpperCase());
        });
    });

    // Режим пэдов (моно / Dark Neon)
    panel.querySelectorAll('.theme-chip[data-padmode]').forEach(btn => {
        btn.addEventListener('click', () => {
            const mode = btn.dataset.padmode;
            const tcur = getEffectiveTheme();
            if (state.theme === 'custom' && state.customTheme) {
                state.customTheme.padMode = mode;
                if (mode === 'mono') {
                    const elc = panel.querySelector('#setPadColor');
                    state.customTheme.padMonoColor = elc ? elc.value : (state.customTheme.padMonoColor || defaultPadColor(tcur));
                }
                saveThemeToStorage();
                applyCurrentTheme();
            } else {
                state.theme = 'custom';
                if (!state.customTheme) state.customTheme = JSON.parse(JSON.stringify(tcur));
                state.customTheme.padMode = mode;
                if (mode === 'mono') {
                    const elc = panel.querySelector('#setPadColor');
                    state.customTheme.padMonoColor = elc ? elc.value : defaultPadColor(tcur);
                }
                saveThemeToStorage();
                applyCurrentTheme();
            }
            renderSettingsPanel();
            setStatus('ready', 'PAD MODE: ' + mode.toUpperCase());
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
        applyPadsRatio(loadPadsRatio());
        applyPlateBorder(loadPlateBorder());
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
    applyPadsRatio(loadPadsRatio());
    applyPlateBorder(loadPlateBorder());
}
