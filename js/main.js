// ============ ТОЧКА ВХОДА ============
import { state } from './state.js';
import { el } from './dom.js';
import { BUILTIN_NAMES, DEFAULT_LAYOUT, DEFAULT_PITCHES, PRESET_COUNT } from './config.js';
import { openDB, loadAllSamplesFromDB, loadAllLayoutsFromDB, clearLayoutsDB } from './db.js';
import { initAudio, resumeAudio } from './audio/engine.js';
import { buildSampleList, updatePadsDisplay } from './ui/pads.js';
import { updatePresetButtons } from './ui/presets.js';
import { setupSamplesUI, toggleSampleList } from './ui/samples.js';
import { setupTransportUI, setStatus } from './ui/transport.js';
import { setupHeaderUI } from './ui/header.js';
import { setupTouchHandlers } from './input/touch.js';
import { loadGlobalPitchFromStorage } from './ui/persist.js';

const LAYOUT_MIGRATION_FLAG = '_layout_v3_migrated';

function tg() {
    return (window.Telegram && window.Telegram.WebApp) || null;
}

function applyTheme() {
    const t = tg();
    if (!t || !t.themeParams) return;
    const root = document.documentElement;
    const p = t.themeParams;
    if (p.bg_color) root.style.setProperty('--tg-bg', p.bg_color);
    if (p.secondary_bg_color) root.style.setProperty('--tg-secondary-bg', p.secondary_bg_color);
    if (p.text_color) root.style.setProperty('--tg-text', p.text_color);
    if (p.hint_color) root.style.setProperty('--tg-hint', p.hint_color);
    if (p.button_color) root.style.setProperty('--tg-button', p.button_color);
    if (p.button_text_color) root.style.setProperty('--tg-button-text', p.button_text_color);
    try {
        if (t.setHeaderColor && p.bg_color) t.setHeaderColor(p.bg_color);
        if (t.setBackgroundColor && p.bg_color) t.setBackgroundColor(p.bg_color);
    } catch(e) {}
}

function setupTWA() {
    const t = tg();
    if (!t) return;
    t.ready();
    t.expand();

    // Полный экран (Bot API 8.0+): разворачивает на весь экран, если клиент поддерживает
    try {
        if (t.requestFullscreen) t.requestFullscreen();
    } catch(e) {}

    // Отключаем вертикальные свайпы, которые закрывают Mini App.
    // Критично для драм-машины: нижние пэды + свайп вниз = случайное закрытие.
    try {
        if (t.disableVerticalSwipes) t.disableVerticalSwipes();
    } catch(e) {}

    // Сообщаем Telegram, что вертикальные свайпы не нужны (Bot API 7.7+)
    try {
        if (t.isVerticalSwipesEnabled === true && t.disableVerticalSwipes) {
            t.disableVerticalSwipes();
        }
    } catch(e) {}

    applyTheme();

    if (t.onEvent) {
        t.onEvent('themeChanged', applyTheme);
        // Пересчёт safe-area при изменении viewport (поворот, клавиатура и т.п.)
        t.onEvent('viewportChanged', () => {
            applySafeArea(t);
            applyTheme();
        });
        t.onEvent('safeAreaChanged', () => applySafeArea(t));
        t.onEvent('contentSafeAreaChanged', () => applySafeArea(t));
    }

    applySafeArea(t);

    if (t.BackButton) {
        t.BackButton.onClick(() => {
            if (state.sampleSelectMode) {
                toggleSampleList();
            } else if (state.editMode) {
                el.editBtn.click();
            } else {
                t.close();
            }
        });
        t.BackButton.show();
    }
}

function applySafeArea(t) {
    const root = document.documentElement;
    try {
        const sa = t.safeAreaInset;
        const csa = t.contentSafeAreaInset;
        if (sa) {
            root.style.setProperty('--tg-safe-area-inset-top', (sa.top || 0) + 'px');
            root.style.setProperty('--tg-safe-area-inset-bottom', (sa.bottom || 0) + 'px');
            root.style.setProperty('--tg-safe-area-inset-left', (sa.left || 0) + 'px');
            root.style.setProperty('--tg-safe-area-inset-right', (sa.right || 0) + 'px');
        }
        if (csa) {
            root.style.setProperty('--tg-content-safe-area-inset-top', (csa.top || 0) + 'px');
            root.style.setProperty('--tg-content-safe-area-inset-bottom', (csa.bottom || 0) + 'px');
            root.style.setProperty('--tg-content-safe-area-inset-left', (csa.left || 0) + 'px');
            root.style.setProperty('--tg-content-safe-area-inset-right', (csa.right || 0) + 'px');
        }
    } catch(e) {}
}

async function runLayoutMigration() {
    if (localStorage.getItem(LAYOUT_MIGRATION_FLAG)) return;
    localStorage.removeItem('drummachine_presets');
    try {
        await clearLayoutsDB();
    } catch (e) {
        console.warn('layout migration: clear failed', e);
    }
    localStorage.setItem(LAYOUT_MIGRATION_FLAG, '1');
    console.log('layout migration: cleared saved layouts, new DEFAULT_LAYOUT applied');
}

async function init() {
    setupTWA();

    await openDB();
    await runLayoutMigration();

    initAudio();
    resumeAudio();

    state.customSamples = await loadAllSamplesFromDB();

    try {
        const saved = localStorage.getItem('drummachine_presets');
        if (saved) {
            const parsed = JSON.parse(saved);
            for (let i = 0; i < PRESET_COUNT; i++) {
                if (parsed[i]) state.presets[i] = parsed[i];
            }
        }
    } catch(e) {}

    const dbLayouts = await loadAllLayoutsFromDB();
    for (const key in dbLayouts) {
        const idx = parseInt(key, 10);
        if (dbLayouts[idx] && idx >= 0 && idx < PRESET_COUNT) {
            state.presets[idx] = {
                layout: dbLayouts[idx].layout || [...DEFAULT_LAYOUT],
                pitches: dbLayouts[idx].pitches || [...DEFAULT_PITCHES]
            };
        }
    }

    state.currentPreset = 0;
    state.currentLayout = [...state.presets[0].layout];
    state.currentPitches = [...state.presets[0].pitches];

    loadGlobalPitchFromStorage();

    buildSampleList();
    updatePadsDisplay();
    el.bpmValue.textContent = state.bpm;
    el.volNum.textContent = Math.round(state.volume * 100);
    el.volumeSlider.value = Math.round(state.volume * 100);
    updatePresetButtons();
    setStatus('ready');

    // Визуально отразить сохранённый global pitch
    if (state.globalPitchShift !== 0) {
        el.globalPitchUpBtn.style.color = state.globalPitchShift > 0 ? '#f1c40f' : '#aaa';
        el.globalPitchDownBtn.style.color = state.globalPitchShift < 0 ? '#f1c40f' : '#aaa';
    }

    setupSamplesUI();
    setupTransportUI();
    setupHeaderUI();
    setupTouchHandlers();

    console.log('🥁 Drum Machine ready! ' + state.customSamples.length + ' custom samples loaded.');
}

init().catch(err => {
    console.error('Init failed:', err);
    try { setStatus('error', 'INIT ERROR'); } catch(e) {}
    const label = document.getElementById('statusLabel');
    if (label) label.textContent = 'INIT ERROR: ' + (err && err.message ? err.message : err);
});
