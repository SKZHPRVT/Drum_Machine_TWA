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

function padRadius(shape) {
    if (shape === 'sharp' || shape === 'square') return '0px';
    if (shape === 'soft' || shape === 'rounded') return '4px';
    return '12px';
}

export function applyThemeObject(t) {
    if (!t) return;
    const isOutline = (t.name === 'Outline' || state.theme === 'outline');
    const isMpc = (t.name === 'MPC 2000XL');
    const isDark = (t.name === 'Dark Neon');

    document.documentElement.classList.toggle('theme-outline', isOutline);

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
    setVar('--plate-border', t.plateBorder || t.padBorder || 'transparent');
    setVar('--app-header-color', t.bg);

    if (isOutline) {
        setVar('--pad-border-w', '4px');
        setVar('--plate-border-w', '3px');
        setVar('--control-border', '#000000');
        setVar('--control-border-w', '2px');
        setVar('--btn-bg', '#ffffff');
        setVar('--btn-text', '#000000');
    } else if (isMpc) {
        setVar('--pad-border-w', '2px');
        setVar('--plate-border-w', '2px');
        setVar('--control-border', '#1a1a1a');
        setVar('--control-border-w', '2px');
        setVar('--btn-bg', t.controlBg);
        setVar('--btn-text', t.controlText);
    } else if (isDark) {
        setVar('--pad-border-w', '2px');
        setVar('--plate-border-w', '2px');
        setVar('--control-border', 'transparent');
        setVar('--control-border-w', '1px');
        setVar('--btn-bg', t.controlBg);
        setVar('--btn-text', t.controlText);
    } else {
        const autoBorder = luminance(t.bg) > 135 ? '#1a1a1a' : '#ffffff';
        setVar('--pad-border-w', '2px');
        setVar('--plate-border-w', '2px');
        setVar('--control-border', t.controlBorder || autoBorder);
        setVar('--control-border-w', '2px');
        setVar('--btn-bg', t.controlBg || t.bg);
        setVar('--btn-text', t.controlText || contrastText(t.bg));
    }

    // ---- Пэды ----
    const padMode = t.padMode || 'multi';
    const themePads = t.pads || PAD_COLORS;
    const isCustom = (state.theme === 'custom' || t.name === 'Custom');

    if (isOutline) {
        for (let i = 0; i < 16; i++) {
            setVar('--pad-' + i + '-a', '#ffffff');
            setVar('--pad-' + i + '-b', '#ffffff');
        }
    } else if (isCustom && padMode === 'multi') {
        for (let i = 0; i < 16; i++) {
            const pair = PAD_COLORS[i] || ['#3a3a3a', '#555555'];
            setVar('--pad-' + i + '-a', pair[0]);
            setVar('--pad-' + i + '-b', pair[1]);
        }
    } else if (isCustom && padMode === 'mono') {
        const mono = t.padMonoColor || (state.customPads && state.customPads[0]) || '#3a3a3a';
        for (let i = 0; i < 16; i++) {
            setVar('--pad-' + i + '-a', mono);
            setVar('--pad-' + i + '-b', mono);
        }
    } else {
        for (let i = 0; i < 16; i++) {
            const pair = themePads[i] || PAD_COLORS[i] || ['#3a3a3a', '#555555'];
            const a = Array.isArray(pair) ? pair[0] : pair;
            const b = Array.isArray(pair) ? pair[1] : pair;
            setVar('--pad-' + i + '-a', a);
            setVar('--pad-' + i + '-b', b);
        }
    }


    if (isOutline) {
        document