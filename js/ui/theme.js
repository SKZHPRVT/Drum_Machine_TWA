// ============ ТЕМЫ / ПРИМЕНЕНИЕ ЦВЕТОВ ============
import { state } from '../state.js';
import { THEMES } from '../config.js';

const THEME_KEY = 'drummachine_theme';
const CUSTOM_KEY = 'drummachine_custom_theme';
const CUSTOM_PADS_KEY = 'drummachine_custom_pads';

function tg() {
    return (window.Telegram && window.Telegram.WebApp) || null;
}

function setVar(name, value) {
    if (value == null) return;
    document.documentElement.style.setProperty(name, value);
}

// Применяет объект темы (из THEMES[name] или custom)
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
    setVar('--pad-grad-top', t.padGradientTop || 'transparent');
    setVar('--pad-grad-bottom', t.padGradientBottom || 'transparent');

    // Цвета пэдов
    const pads = (state.customPads && state.customPads.length === 16)
        ? state.customPads
        : (t.pads || []);
    for (let i = 0; i < 16; i++) {
        setVar('--pad-' + i, pads[i] || '#3a3a3a');
    }

    // header-bg = bg, чтобы полоса сверху не отличалась
    setVar('--app-header-color', t.bg);

    // Мета-цвет для статус-бара браузера/Telegram
    try {
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute('content', t.bg);
        const w = tg();
        if (w) {
            if (w.setHeaderColor) w.setHeaderColor(t.bg);
            if (w.setBackgroundColor) w.setBackgroundColor(t.bg);
        }
    } catch(e) {}
}

// Собирает тему telegram из themeParams
function buildTelegramTheme() {
    const w = tg();
    const p = (w && w.themeParams) || {};
    const base = { ...THEMES.telegram };
    if (p.bg_color) base.bg = p.bg_color;
    if (p.secondary_bg_color) base.panel = p.secondary_bg_color;
    if (p.secondary_bg_color) base.plate = p.secondary_bg_color;
    if (p.text_color) base.controlText = p.text_color;
    if (p.hint_color) base.hint = p.hint_color;
    if (p.button_color) base.accent = p.button_color;
    if (p.button_text_color) base.accentText = p.button_text_color;
    return base;
}

export function getEffectiveTheme() {
    if (state.theme === 'custom' && state.customTheme) {
        return state.customTheme;
    }
    if (state.theme === 'telegram') {
        return buildTelegramTheme();
    }
    return THEMES[state.theme] || THEMES.mpc;
}

export function applyCurrentTheme() {
    applyThemeObject(getEffectiveTheme());
}

export function loadThemeFromStorage() {
    try {
        const t = localStorage.getItem(THEME_KEY);
        if (t && (t === 'mpc' || t === 'dark' || t === 'telegram' || t === 'custom')) {
            state.theme = t;
        }
        const c = localStorage.getItem(CUSTOM_KEY);
        if (c) state.customTheme = JSON.parse(c);
        const cp = localStorage.getItem(CUSTOM_PADS_KEY);
        if (cp) {
            const arr = JSON.parse(cp);
            if (Array.isArray(arr) && arr.length === 16) state.customPads = arr;
        }
    } catch(e) {}
}

export function saveThemeToStorage() {
    try {
        localStorage.setItem(THEME_KEY, state.theme);
        if (state.customTheme) localStorage.setItem(CUSTOM_KEY, JSON.stringify(state.customTheme));
        if (state.customPads) localStorage.setItem(CUSTOM_PADS_KEY, JSON.stringify(state.customPads));
    } catch(e) {}
}

export function setTheme(name) {
    state.theme = name;
    saveThemeToStorage();
    applyCurrentTheme();
}

// Сохранить текущую тему как custom (с текущими цветами)
export function snapshotToCustom() {
    const t = getEffectiveTheme();
    state.customTheme = JSON.parse(JSON.stringify(t));
    state.customTheme.name = 'Custom';
    if (!state.customTheme.pads) state.customTheme.pads = [];
    if (state.customPads) state.customTheme.pads = [...state.customPads];
    state.theme = 'custom';
    saveThemeToStorage();
    applyCurrentTheme();
}

export function resetCustom() {
    state.customTheme = null;
    state.customPads = null;
    try {
        localStorage.removeItem(CUSTOM_KEY);
        localStorage.removeItem(CUSTOM_PADS_KEY);
    } catch(e) {}
    state.theme = 'mpc';
    saveThemeToStorage();
    applyCurrentTheme();
}
