// ============ ТОЧКА ВХОДА ============
import { state } from './state.js';
import { el } from './dom.js';
import { DEFAULT_LAYOUT, DEFAULT_PITCHES, PRESET_COUNT, THEMES } from './config.js';
import { openDB, loadAllSamplesFromDB, loadAllLayoutsFromDB, clearLayoutsDB } from './db.js';
import { initAudio, resumeAudio } from './audio/engine.js';
import { buildSampleList, updatePadsDisplay } from './ui/pads.js';
import { updatePresetButtons } from './ui/presets.js';
import { setupSamplesUI, toggleSampleList } from './ui/samples.js';
import { setupTransportUI, setStatus } from './ui/transport.js';
import { setupHeaderUI } from './ui/header.js';
import { setupTouchHandlers } from './input/touch.js';
import { loadGlobalPitchFromStorage } from './ui/persist.js';
import { loadThemeFromStorage, applyCurrentTheme } from './ui/theme.js';
import { setupSettingsUI, toggleSettings } from './ui/settings.js';

const LAYOUT_MIGRATION_FLAG = '_layout_v3_migrated';

function tg() {
    return (window.Telegram && window.Telegram.WebApp) || null;
}

function setupTWA() {
    const t = tg();
    if (!t) return;
    t.ready();
    t.expand();
    try { if (t.requestFullscreen) t.requestFullscreen(); } catch(e) {}
    try { if (t.disableVerticalSwipes) t.disableVerticalSwipes(); } catch(e) {}

    if (t.onEvent) {
        t.onEvent('viewportChanged', () => applySafeArea(t));
        t.onEvent('safeAreaChanged', () => applySafeArea(t));
        t.onEvent('contentSafeAreaChanged', () => applySafeArea(t));
    }
    applySafeArea(t);

    if (t.BackButton) {
        t.BackButton.onClick(() => {
            if (state.settingsOpen) toggleSettings();
            else if (state.sampleSelectMode) toggleSampleList();
            else if (state.editMode) el.editBtn.click();
            else t.close();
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
        } else {
            // Fallback: Bot API < 8.0 не отдаёт contentSafeAreaInset.
            // Шапка Telegram (Назад / ...) занимает ~56px.
            root.style.setProperty('--tg-content-safe-area-inset-top', '56px');
        }
    } catch(e) {}
}

async function runLayoutMigration() {
    if (localStorage.getItem(LAYOUT_MIGRATION_FLAG)) return;
    localStorage.removeItem('drummachine_presets');
    try { await clearLayoutsDB(); } catch(e) { console.warn('migration clear failed', e); }
    localStorage.setItem(LAYOUT_MIGRATION_FLAG, '1');
}

async function init() {
    setupTWA();

    loadThemeFromStorage();
    applyCurrentTheme();
    // Если тема задаёт форму пэдов — применить
    try {
        const th = THEMES[state.theme];
        if (th && th.padShape) {
            document.documentElement.style.setProperty('--pad-radius', th.padShape === 'square' ? '4px' : '12px');
        }
    } catch(e) {}

    // Применить сохранённые размер/форму пэдов (на случай, если настройки ещё не открывались)
    try {
        const SIZES = {
            s:  'min(100%, 80vw, 380px)',
            m:  'min(100%, 92vw, 460px)',
            l:  'min(100%, 96vw, 540px)',
            xl: 'min(100%, 100vw, 640px)'
        };
        const sz = localStorage.getItem('drummachine_pads_size') || 'm';
        document.documentElement.style.setProperty('--pads-size', SIZES[sz] || SIZES.m);
        const sh = localStorage.getItem('drummachine_pad_shape') || 'round';
        document.documentElement.style.setProperty('--pad-radius', sh === 'square' ? '4px' : '12px');
    } catch(e) {}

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

    if (state.globalPitchShift !== 0) {
        el.globalPitchUpBtn.style.color = state.globalPitchShift > 0 ? 'var(--accent)' : 'var(--hint)';
        el.globalPitchDownBtn.style.color = state.globalPitchShift < 0 ? 'var(--accent)' : 'var(--hint)';
    }

    setupSamplesUI();
    setupTransportUI();
    setupHeaderUI();
    setupSettingsUI();
    setupTouchHandlers();

    console.log('🥁 Drum Machine ready! ' + state.customSamples.length + ' custom samples loaded.');
}

init().catch(err => {
    console.error('Init failed:', err);
    const label = document.getElementById('statusLabel');
    if (label) label.textContent = 'INIT ERROR: ' + (err && err.message ? err.message : err);
});
