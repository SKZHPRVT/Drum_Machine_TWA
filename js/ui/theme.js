// ============ ТЕМЫ / ПРИМЕНЕНИЕ ЦВЕТОВ ============
import { state } from '../state.js';
import { THEMES, DEFAULT_THEME_NAME, PAD_COLORS } from '../config.js';

const THEME_KEY = 'drummachine_theme';
const CUSTOM_KEY = 'drummachine_custom_theme';
const CUSTOM_PADS_KEY = 'drummachine_custom_pads';

function setVar(name, value) {
    if (value == null) return;
    document.documentElement.style.setProperty(name, value);
}

// Осветлённый цвет (для градиента, когда пользователь задал один цвет пэда)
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

    // Пэды: если customPads задан — градиент из custom-цвета,
    // иначе — из пары темы (или исходной).
    const themePads = t.pads || PAD_COLORS;
    for (let i = 0; i < 16; i++) {
        if (state.customPads && state.customPads[i]) {
            setVar('--pad-' + i + '-a', state.customPads[i]);
            setVar('--pad-' + i + '-b', lighten(state.customPads[i], 60));
        } else {
            const pair = themePads[i] || PAD_COLORS[i] || ['#3a3a3a', '#555555'];
            setVar('--pad-' + i + '-a', pair[0]);
            setVar('--pad-' + i + '-b', pair[1]);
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
    return THEMES[state.theme] || THEMES[DEFAULT_THEME_NAME];
}

export function applyCurrentTheme() {
    applyThemeObject(getEffectiveTheme());
}

export function loadThemeFromStorage() {
    try {
        const t = localStorage.getItem(THEME_KEY);
        // Разрешены только 'dark', 'mpc', 'custom'
        if (t === 'dark' || t === 'mpc' || t === 'custom') {
            state.theme = t;
        } else {
            state.theme = DEFAULT_THEME_NAME;
        }
        const c = localStorage.getItem(CUSTOM_KEY);
        if (c) state.customTheme = JSON.parse(c);
        const cp = localStorage.getItem(CUSTOM_PADS_KEY);
        if (cp) {
            const arr = JSON.parse(cp);
            if (Array.isArray(arr) && arr.length === 16) state.customPads = arr;
        }
    } catch(e) {
        state.theme = DEFAULT_THEME_NAME;
    }
}

export function saveThemeToStorage() {
    try {
        localStorage.setItem(THEME_KEY, state.theme);
        if (state.customTheme) localStorage.setItem(CUSTOM_KEY, JSON.stringify(state.customTheme));
        else localStorage.removeItem(CUSTOM_KEY);
        if (state.customPads) localStorage.setItem(CUSTOM_PADS_KEY, JSON.stringify(state.customPads));
        else localStorage.removeItem(CUSTOM_PADS_KEY);
    } catch(e) {}
}

export function setTheme(name) {
    if (name !== 'dark' && name !== 'mpc') return;
    state.theme = name;
    saveThemeToStorage();
    applyCurrentTheme();
}

export function snapshotToCustom() {
    const t = getEffectiveTheme();
    state.customTheme = JSON.parse(JSON.stringify(t));
    state.customTheme.name = 'Custom';
    if (!state.customTheme.pads) state.customTheme.pads = PAD_COLORS;
    state.theme = 'custom';
    saveThemeToStorage();
    applyCurrentTheme();
}

export function resetCustom() {
    state.customTheme = null;
    state.customPads = null;
    state.theme = DEFAULT_THEME_NAME;
    try {
        localStorage.removeItem(CUSTOM_KEY);
        localStorage.removeItem(CUSTOM_PADS_KEY);
    } catch(e) {}
    applyCurrentTheme();
}
