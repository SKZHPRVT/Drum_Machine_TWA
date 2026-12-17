// ============ ПАНЕЛЬ НАСТРОЕК ТЕМЫ ============
import { state } from '../state.js';
import { el } from '../dom.js';
import { THEMES } from '../config.js';
import { setTheme, applyCurrentTheme, snapshotToCustom, resetCustom, saveThemeToStorage, getEffectiveTheme } from './theme.js';
import { setStatus } from './transport.js';

const ZONES = [
    { key: 'bg',          label: 'Задник' },
    { key: 'plate',       label: 'Плита' },
    { key: 'panel',       label: 'Панели' },
    { key: 'controlBg',   label: 'Кнопки' },
    { key: 'controlText', label: 'Текст кнопок' },
    { key: 'hint',        label: 'Подсказки' },
    { key: 'accent',      label: 'Акцент' },
    { key: 'padBorder',   label: 'Рамка пэдов' },
    { key: 'padText',     label: 'Текст пэдов' }
];

function renderSettingsPanel() {
    const panel = el.settingsPanel;
    if (!panel) return;

    // Список тем
    const themeNames = Object.keys(THEMES);
    let html = '<div class="settings-section"><div class="settings-title">Тема</div><div class="theme-chips">';
    themeNames.forEach(name => {
        const active = state.theme === name ? ' active' : '';
        html += '<button class="theme-chip' + active + '" data-theme="' + name + '">' + THEMES[name].name + '</button>';
    });
    const customActive = state.theme === 'custom' ? ' active' : '';
    html += '<button class="theme-chip' + customActive + '" data-theme="custom">Custom</button>';
    html += '</div></div>';

    // Цвета зон
    html += '<div class="settings-section"><div class="settings-title">Цвета интерфейса</div><div class="color-grid">';
    ZONES.forEach(z => {
        html += '<label class="color-row"><span>' + z.label + '</span><input type="color" data-zone="' + z.key + '"></label>';
    });
    html += '</div></div>';

    // Пэды 4x4
    html += '<div class="settings-section"><div class="settings-title">Пэды</div><div class="pad-color-grid">';
    for (let i = 0; i < 16; i++) {
        html += '<input type="color" class="pad-color-input" data-pad="' + i + '" aria-label="Pad ' + (i + 1) + '">';
    }
    html += '</div></div>';

    // Кнопки
    html += '<div class="settings-actions">';
    html += '<button class="sample-action-btn" id="settingsApplyBtn">✓ Применить</button>';
    html += '<button class="sample-action-btn" id="settingsSaveBtn" style="background:var(--tg-button,#3498db)">💾 Сохранить как Custom</button>';
    html += '<button class="sample-action-btn delete-btn" id="settingsResetBtn">↺ Сбросить</button>';
    html += '</div>';

    panel.innerHTML = html;

    // Заполнить текущие цвета
    const t = getEffectiveTheme();
    ZONES.forEach(z => {
        const input = panel.querySelector('input[data-zone="' + z.key + '"]');
        if (input && t[z.key]) input.value = toHex(t[z.key]);
    });
    for (let i = 0; i < 16; i++) {
        const input = panel.querySelector('input[data-pad="' + i + '"]');
        const col = (state.customPads && state.customPads[i]) || (t.pads && t.pads[i]) || '#3a3a3a';
        if (input) input.value = toHex(col);
    }

    // Обработчики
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
            // Живое превью: применяем к CSS сразу
            const zone = inp.dataset.zone;
            const pad = inp.dataset.pad;
            const val = inp.value;
            if (zone) {
                document.documentElement.style.setProperty('--' + cssVarForZone(zone), val);
            } else if (pad !== undefined) {
                document.documentElement.style.setProperty('--pad-' + pad, val);
            }
        });
    });

    panel.querySelector('#settingsApplyBtn').addEventListener('click', () => {
        collectAndApply(panel);
        setStatus('ready', 'APPLIED');
    });

    panel.querySelector('#settingsSaveBtn').addEventListener('click', () => {
        collectAndApply(panel);
        snapshotToCustom();
        renderSettingsPanel();
        setStatus('ready', 'SAVED CUSTOM');
    });

    panel.querySelector('#settingsResetBtn').addEventListener('click', () => {
        resetCustom();
        renderSettingsPanel();
        setStatus('ready', 'RESET');
    });
}

function cssVarForZone(zone) {
    switch(zone) {
        case 'bg': return 'app-bg';
        case 'plate': return 'plate-bg';
        case 'panel': return 'panel-bg';
        case 'controlBg': return 'control-bg';
        case 'controlText': return 'control-text';
        case 'hint': return 'hint';
        case 'accent': return 'accent';
        case 'padBorder': return 'pad-border';
        case 'padText': return 'pad-text';
        default: return zone;
    }
}

function toHex(c) {
    if (!c) return '#000000';
    if (c.startsWith('#')) return c.length === 4
        ? '#' + c[1]+c[1]+c[2]+c[2]+c[3]+c[3]
        : c;
    return '#000000';
}

function collectAndApply(panel) {
    const t = getEffectiveTheme();
    const next = { ...t };
    ZONES.forEach(z => {
        const input = panel.querySelector('input[data-zone="' + z.key + '"]');
        if (input) next[z.key] = input.value;
    });
    const pads = [];
    for (let i = 0; i < 16; i++) {
        const input = panel.querySelector('input[data-pad="' + i + '"]');
        pads.push(input ? input.value : '#3a3a3a');
    }
    next.pads = pads;
    state.customPads = pads;
    if (state.theme === 'custom') state.customTheme = next;
    else state.customTheme = next; // всё равно сохраняем как custom-снимок
    state.theme = 'custom';
    saveThemeToStorage();
    applyCurrentTheme();
}

export function toggleSettings() {
    state.settingsOpen = !state.settingsOpen;
    if (state.settingsOpen) {
        el.settingsPanel.classList.add('visible');
        el.settingsBtn.classList.add('active');
        // Закрыть панель сэмплов, если открыта
        if (state.sampleSelectMode) {
            const { toggleSampleList } = requireSamplesToggle();
            if (toggleSampleList) toggleSampleList();
        }
        renderSettingsPanel();
    } else {
        el.settingsPanel.classList.remove('visible');
        el.settingsBtn.classList.remove('active');
    }
}

function requireSamplesToggle() {
    return {};
}

export function setupSettingsUI() {
    if (!el.settingsBtn) return;
    el.settingsBtn.addEventListener('click', toggleSettings);
}
