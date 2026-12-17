// ============ ПАНЕЛЬ НАСТРОЕК ЦВЕТОВ ============
import { state } from '../state.js';
import { el } from '../dom.js';
import { THEMES, PAD_COLORS } from '../config.js';
import { applyCurrentTheme, resetCustom, saveThemeToStorage, getEffectiveTheme } from './theme.js';
import { setStatus } from './transport.js';

// Яркость цвета (0..255)
function luminance(hex) {
    const c = hex.replace('#', '');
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

function renderSettingsPanel() {
    const panel = el.settingsPanel;
    if (!panel) return;

    const t = getEffectiveTheme();
    const bg = toHex(t.bg);
    const plate = toHex(t.plate);

    let html = '';

    // Тема (только dark / mpc / custom)
    html += '<div class="settings-section"><div class="settings-title">Тема</div><div class="theme-chips">';
    Object.keys(THEMES).forEach(name => {
        const active = state.theme === name ? ' active' : '';
        html += '<button class="theme-chip' + active + '" data-theme="' + name + '">' + THEMES[name].name + '</button>';
    });
    const customActive = state.theme === 'custom' ? ' active' : '';
    html += '<button class="theme-chip' + customActive + '" data-theme="custom">Custom</button>';
    html += '</div></div>';

    // Фон приложения
    html += '<div class="settings-section"><div class="settings-title">Фон приложения</div>';
    html += '<label class="color-row"><span>Задник</span><input type="color" id="setBg" value="' + bg + '"></label>';
    html += '</div>';

    // Фон под пэдами
    html += '<div class="settings-section"><div class="settings-title">Фон под пэдами</div>';
    html += '<label class="color-row"><span>Плита</span><input type="color" id="setPlate" value="' + plate + '"></label>';
    html += '</div>';

    // Пэды
    html += '<div class="settings-section"><div class="settings-title">Цвета пэдов</div><div class="pad-color-grid">';
    for (let i = 0; i < 16; i++) {
        const pair = (t.pads && t.pads[i]) || PAD_COLORS[i] || ['#3a3a3a', '#555555'];
        const col = (state.customPads && state.customPads[i]) || pair[0];
        html += '<input type="color" class="pad-color-input" data-pad="' + i + '" value="' + toHex(col) + '" aria-label="Pad ' + (i + 1) + '">';
    }
    html += '</div></div>';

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

    panel.querySelectorAll('input[data-pad]').forEach(inp => {
        inp.addEventListener('input', () => {
            const idx = parseInt(inp.dataset.pad, 10);
            const val = inp.value;
            document.documentElement.style.setProperty('--pad-' + idx + '-a', val);
            document.documentElement.style.setProperty('--pad-' + idx + '-b',
                'color-mix(in srgb, ' + val + ' 60%, white)');
        });
    });

    panel.querySelector('#settingsApplyBtn').addEventListener('click', () => {
        // Собираем
        const bg = panel.querySelector('#setBg').value;
        const plate = panel.querySelector('#setPlate').value;
        const pads = [];
        for (let i = 0; i < 16; i++) {
            const inp = panel.querySelector('input[data-pad="' + i + '"]');
            pads.push(inp ? inp.value : '#3a3a3a');
        }
        const tc = contrastText(bg);
        state.customTheme = {
            name: 'Custom',
            bg: bg,
            plate: plate,
            panel: bg,
            controlBg: bg,
            controlText: tc,
            hint: tc === '#000000' ? '#444444' : '#888888',
            accent: '#ff4757',
            accentText: '#ffffff',
            padBorder: 'transparent',
            padText: '#ffffff',
            padNumber: 'rgba(255,255,255,0.7)',
            pads: pads.map(c => [c, 'color-mix(in srgb, ' + c + ' 60%, white)'])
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

    // Клик по чипу темы
    panel.querySelectorAll('.theme-chip').forEach(btn => {
        btn.addEventListener('click', () => {
            const name = btn.dataset.theme;
            if (name === 'custom') {
                // Переключаем на custom: если нет — снимок текущей темы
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
            }
            renderSettingsPanel();
            setStatus('ready', 'THEME: ' + name.toUpperCase());
        });
    });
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
