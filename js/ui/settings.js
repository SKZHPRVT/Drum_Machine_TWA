// ============ ПАНЕЛЬ НАСТРОЕК ТЕМЫ ============
import { state } from '../state.js';
import { el } from '../dom.js';
import { THEMES, PAD_COLORS } from '../config.js';
import { setTheme, applyCurrentTheme, snapshotToCustom, resetCustom, saveThemeToStorage, getEffectiveTheme } from './theme.js';
import { setStatus } from './transport.js';

const ZONES = [
    { key: 'bg',          label: 'Задник',       cssVar: 'app-bg' },
    { key: 'plate',       label: 'Плита',        cssVar: 'plate-bg' },
    { key: 'panel',       label: 'Панели',       cssVar: 'panel-bg' },
    { key: 'controlBg',   label: 'Кнопки',       cssVar: 'control-bg' },
    { key: 'controlText', label: 'Текст кнопок', cssVar: 'control-text' },
    { key: 'hint',        label: 'Подсказки',    cssVar: 'hint' },
    { key: 'accent',      label: 'Акцент',       cssVar: 'accent' },
    { key: 'padBorder',   label: 'Рамка пэдов',  cssVar: 'pad-border' },
    { key: 'padText',     label: 'Текст пэдов',  cssVar: 'pad-text' }
];

function renderSettingsPanel() {
    const panel = el.settingsPanel;
    if (!panel) return;

    let html = '<div class="settings-section"><div class="settings-title">Тема</div><div class="theme-chips">';
    Object.keys(THEMES).forEach(name => {
        const active = state.theme === name ? ' active' : '';
        html += '<button class="theme-chip' + active + '" data-theme="' + name + '">' + THEMES[name].name + '</button>';
    });
    const customActive = state.theme === 'custom' ? ' active' : '';
    html += '<button class="theme-chip' + customActive + '" data-theme="custom">Custom</button>';
    html += '</div></div>';

    html += '<div class="settings-section"><div class="settings-title">Цвета интерфейса</div><div class="color-grid">';
    ZONES.forEach(z => {
        html += '<label class="color-row"><span>' + z.label + '</span><input type="color" data-zone="' + z.key + '"></label>';
    });
    html += '</div></div>';

    html += '<div class="settings-section"><div class="settings-title">Пэды (базовый цвет)</div><div class="pad-color-grid">';
    for (let i = 0; i < 16; i++) {
        html += '<input type="color" class="pad-color-input" data-pad="' + i + '" aria-label="Pad ' + (i + 1) + '">';
    }
    html += '</div></div>';

    html += '<div class="settings-actions">';
    html += '<button class="sample-action-btn" id="settingsApplyBtn">✓ Применить</button>';
    html += '<button class="sample-action-btn delete-btn" id="settingsResetBtn">↺ Сброс к дефолту</button>';
    html += '</div>';

    panel.innerHTML = html;

    const t = getEffectiveTheme();
    ZONES.forEach(z => {
        const input = panel.querySelector('input[data-zone="' + z.key + '"]');
        if (input && t[z.key]) input.value = toHex(t[z.key]);
    });
    for (let i = 0; i < 16; i++) {
        const input = panel.querySelector('input[data-pad="' + i + '"]');
        const pair = (t.pads && t.pads[i]) || PAD_COLORS[i] || ['#3a3a3a', '#555555'];
        const col = (state.customPads && state.customPads[i]) || pair[0];
        if (input) input.value = toHex(col);
    }

    panel.querySelectorAll('.theme-chip').forEach(btn => {
        btn.addEventListener('click', () => {
            const name = btn.dataset.theme;
            if (name === 'custom') {
                if (!state.customTheme) snapshotToCustom();
                else { state.theme = 'custom'; applyCurrentTheme(); saveThemeToStorage(); }
            } else {
                setTheme(name);
            }
            renderSettingsPanel();
            setStatus('ready', 'THEME: ' + name.toUpperCase());
        });
    });

    panel.querySelectorAll('input[type="color"]').forEach(inp => {
        inp.addEventListener('input', () => {
            const zone = inp.dataset.zone;
            const pad = inp.dataset.pad;
            const val = inp.value;
            if (zone) {
                const z = ZONES.find(x => x.key === zone);
                if (z) document.documentElement.style.setProperty('--' + z.cssVar, val);
            } else if (pad !== undefined) {
                const idx = parseInt(pad, 10);
                document.documentElement.style.setProperty('--pad-' + idx + '-a', val);
                document.documentElement.style.setProperty('--pad-' + idx + '-b',
                    'color-mix(in srgb, ' + val + ' 60%, white)');
            }
        });
    });

    panel.querySelector('#settingsApplyBtn').addEventListener('click', () => {
        collectAndApply(panel);
        setStatus('ready', 'APPLIED');
    });

    panel.querySelector('#settingsResetBtn').addEventListener('click', () => {
        resetCustom();
        renderSettingsPanel();
        setStatus('ready', 'RESET');
    });
}

function toHex(c) {
    if (!c) return '#000000';
    if (typeof c !== 'string') return '#000000';
    if (c.startsWith('#')) return c.length === 4
        ? '#' + c[1]+c[1]+c[2]+c[2]+c[3]+c[3]
        : c;
    return '#000000';
}

function collectAndApply(panel) {
    const t = { ...getEffectiveTheme() };
    ZONES.forEach(z => {
        const input = panel.querySelector('input[data-zone="' + z.key + '"]');
        if (input) t[z.key] = input.value;
    });
    const pads = [];
    for (let i = 0; i < 16; i++) {
        const input = panel.querySelector('input[data-pad="' + i + '"]');
        pads.push(input ? input.value : '#3a3a3a');
    }
    state.customPads = pads;
    state.customTheme = t;
    state.theme = 'custom';
    saveThemeToStorage();
    applyCurrentTheme();
}

export function toggleSettings() {
    state.settingsOpen = !state.settingsOpen;
    if (state.settingsOpen) {
        el.settingsPanel.classList.add('visible');
        el.settingsBtn.classList.add('active');
        renderSettingsPanel();
    } else {
        el.settingsPanel.classList.remove('visible');
        el.settingsBtn.classList.remove('active');
    }
}

export function setupSettingsUI() {
    if (!el.settingsBtn) return;
    el.settingsBtn.addEventListener('click', toggleSettings);
}
