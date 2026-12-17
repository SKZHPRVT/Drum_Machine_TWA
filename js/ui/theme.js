// ============ ТЕМЫ / ПРИМЕНЕНИЕ ЦВЕТОВ ============
import { state } from '../state.js';
import { DEFAULT_THEME, DEFAULT_PAD_GRADIENTS } from '../config.js';

const CUSTOM_KEY = 'drummachine_custom_theme';
const CUSTOM_PADS_KEY = 'drummachine_custom_pads';

function setVar(name, value) {
    if (value == null) return;
    document.documentElement.style.setProperty(name, value);
}

// Осветлённый цвет через color-mix (Chrome 111+). Fallback — белый.
function lighten(hex, pct) {
    return 'color-mix(in srgb, ' + hex + ' ' + pct + '%, white)';
}

export function applyThemeObject(t) {
    if (!t) return;
    setVar('--app-bg', t.bg);
    setVar('--plate-bg', t.plate);
    setVar('--panel-bg', t.panel);
    setVar('--control-bg', t.controlBg);
    setVar('--control-text', t.controlText);
    setVar('--hint', t.hint);
    setVar('--accent', t.accent);
    setVar('--accent-text', t.accentText);
    setVar('--pad-border', t.padBorder);
    setVar('--pad-text', t.padText);
    setVar('--pad-number', t.padNumber);
    setVar('--app-header-color', t.bg);

    // Пэды: если customPads задан — градиент из custom-цвета (осветляем),
    // иначе — из дефолтной пары.
    for (let i = 0; i < 16; i++) {
        const defPair = DEFAULT_PAD_GRADIENTS[i] || ['#3a3a3a', '#555555'];
        if (state.customPads && state.customPads[i]) {
            setVar('--pad-' + i + '-a', state.customPads[i]);
            setVar('--pad-' + i + '-b', lighten(state.customPads[i], 60));
        } else {
            setVar('--pad-' + i + '-a', defPair[0]);
            setVar('--pad-' + i + '-b', defPair[1]);
        }
    }

    try {
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute('content', t.bg);
        const w = (window.Telegram && window.Telegram.WebApp) || null;
        if (w) {
            if (w.setHeaderColor) w.setHeaderColor(t.bg);
            if (w.setBackgroundColor) w.setBackgroundColor(t.bg);
        }
    } catch(e) {}
}

export function getEffectiveTheme() {
    if (state.theme === 'custom' && state.customTheme) return state.customTheme;
    return DEFAULT_THEME;
}

export function applyCurrentTheme() {
    applyThemeObject(getEffectiveTheme());
}

export function loadThemeFromStorage() {
    try {
        const c = localStorage.getItem(CUSTOM_KEY);
        if (c) state.customTheme = JSON.parse(c);
        const cp = localStorage.getItem(CUSTOM_PADS_KEY);
        if (cp) {
            const arr = JSON.parse(cp);
            if (Array.isArray(arr) && arr.length === 16) state.customPads = arr;
        }
        // Если есть кастом — включаем его, иначе дефолт
        state.theme = (state.customTheme || state.customPads) ? 'custom' : 'default';
    } catch(e) {}
}

export function saveThemeToStorage() {
    try {
        if (state.customTheme) localStorage.setItem(CUSTOM_KEY, JSON.stringify(state.customTheme));
        else localStorage.removeItem(CUSTOM_KEY);
        if (state.customPads) localStorage.setItem(CUSTOM_PADS_KEY, JSON.stringify(state.customPads));
        else localStorage.removeItem(CUSTOM_PADS_KEY);
    } catch(e) {}
}

export function resetCustom() {
    state.customTheme = null;
    state.customPads = null;
    state.theme = 'default';
    try {
        localStorage.removeItem(CUSTOM_KEY);
        localStorage.removeItem(CUSTOM_PADS_KEY);
    } catch(e) {}
    applyCurrentTheme();
}
