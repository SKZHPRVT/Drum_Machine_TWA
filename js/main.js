// ============ ТОЧКА ВХОДА ============
import { state } from './state.js?v=152';
import { el } from './dom.js?v=152';
import { DEFAULT_LAYOUT, DEFAULT_PITCHES, PRESET_COUNT } from './config.js?v=152';
import { openDB, loadAllSamplesFromDB, loadAllLayoutsFromDB, clearLayoutsDB } from './db.js?v=152';
import { initAudio, resumeAudio } from './audio/engine.js?v=152';
import { buildSampleList, updatePadsDisplay, loadRetrigFromStorage } from './ui/pads.js?v=152';
import { updatePresetButtons } from './ui/presets.js?v=152';
import { setupSamplesUI, toggleSampleList } from './ui/samples.js?v=152';
import { setupTransportUI, setStatus, loadBpmFromStorage, loadClipsFromStorage, renderClipsSandbox } from './ui/transport.js?v=152';
import { loadSequencerFromStorage } from './ui/sequencer.js?v=152';
import { loadMasterFromStorage, renderMasterChannel } from './ui/master.js?v=152';
import { setupHeaderUI } from './ui/header.js?v=152';
import { setupTouchHandlers } from './input/touch.js?v=152';
import { loadGlobalPitchFromStorage } from './ui/persist.js?v=152';
import { loadThemeFromStorage, applyCurrentTheme } from './ui/theme.js?v=152';
import { setupSettingsUI, toggleSettings } from './ui/settings.js?v=152';
import { setupInfoUI, toggleInfo } from './ui/info.js?v=152';
import { setupSamplerUI, closeSampler } from './audio/sampler.js?v=152';
import { setupPadModesUI, ensurePadModeArrays, updateModeBadges } from './ui/modes.js?v=152';

const LAYOUT_MIGRATION_FLAG = '_layout_v3_migrated';
let twaInited = false;

function tg() {
    return (window.Telegram && window.Telegram.WebApp) || null;
}

function setupTWA() {
    const t = tg();
    if (!t || twaInited) return;
    twaInited = true;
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
            if (state.samplerOpen) closeSampler();
            else if (state.infoOpen) toggleInfo();
            else if (state.settingsOpen) toggleSettings();
            else if (state.sampleSelectMode) toggleSampleList();
            else if (state.editMode) { state.editMode = false; }
            else t.close();
        });
        t.BackButton.show();
    }
    applyCurrentTheme();
}
window.__onTgReady = setupTWA;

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
            root.style.setProperty('--tg-content-safe-area-inset-top', '56px');
        }
    } catch(e) {}
}

function applyPresetToActiveState(presetObj, bankIndex = 0) {
    if (!presetObj) return;
    state.currentLayout = [...(presetObj.layout || DEFAULT_LAYOUT)];
    state.currentPitches = [...(presetObj.pitches || DEFAULT_PITCHES)];
    state.currentGains = [...(presetObj.gains || Array(16).fill(100))];
    state.reversePads = [...(presetObj.reverse || Array(16).fill(false))];
    state.retrigPads = [...(presetObj.retrig || Array(16).fill('off'))];
    state.holdPads = [...(presetObj.hold || Array(16).fill(false))];
    state.bridgePads = [...(presetObj.bridge || Array(16).fill(false))];
    state.fxPads = JSON.parse(JSON.stringify(presetObj.fx || []));
    if (presetObj.seq && state._seqHooks) {
        state._seqHooks.applyBankSeqSnapshot(presetObj.seq);
    } else {
        loadSequencerFromStorage(bankIndex);
    }
    ensurePadModeArrays();
}

async function runLayoutMigration() {
    if (localStorage.getItem(LAYOUT_MIGRATION_FLAG)) return;
    localStorage.removeItem('drummachine_presets');
    try { await clearLayoutsDB(); } catch(e) { console.warn('migration clear failed', e); }
    localStorage.setItem(LAYOUT_MIGRATION_FLAG, '1');
}

async function init() {
    setupTWA();

    // 1. Мгновенно применяем тему и геометрию пэдов из localStorage (0 мс)
    try {
        const th = localStorage.getItem('drummachine_theme');
        if (th === null) localStorage.setItem('drummachine_theme', 'outline');
        const ct = localStorage.getItem('drummachine_custom_theme');
        if (ct) {
            const obj = JSON.parse(ct);
            if (obj.padMode === 'multi') obj.padMode = 'dark';
            localStorage.setItem('drummachine_custom_theme', JSON.stringify(obj));
        }
    } catch(e) {}

    loadThemeFromStorage();
    applyCurrentTheme();

    try {
        const SIZES = {
            s:  'min(100%, 78vw, 360px)',
            m:  'min(100%, 90vw, 460px)',
            l:  'min(100%, 94vw, 540px)',
            xl: 'min(96vw, 640px)'
        };
        const sz = localStorage.getItem('drummachine_pads_size') || 'm';
        document.documentElement.style.setProperty('--pads-size', SIZES[sz] || SIZES.m);
        const sh = localStorage.getItem('drummachine_pad_shape') || 'sharp';
        const radius = sh === 'sharp' ? '0px' : (sh === 'soft' ? '4px' : '12px');
        document.documentElement.style.setProperty('--pad-radius', radius);
        const rt = localStorage.getItem('drummachine_pads_ratio') || 'square';
        document.documentElement.style.setProperty('--pads-ratio', rt === 'rect' ? '4 / 5' : '1 / 1');
        if (state.theme === 'outline') {
            document.documentElement.style.setProperty('--pad-radius', '0px');
        }
        const pbw = localStorage.getItem('drummachine_pad_border_w');
        if (pbw) document.documentElement.style.setProperty('--pad-border-w', pbw + 'px');
        const plbw = localStorage.getItem('drummachine_plate_border_w');
        if (plbw) document.documentElement.style.setProperty('--plate-border-w', plbw + 'px');
        const pb = localStorage.getItem('drummachine_plate_border') || 'on';
        if (pb === 'off') {
            document.documentElement.style.setProperty('--plate-border-w', '0px');
            document.documentElement.style.setProperty('--plate-border', 'transparent');
        }
    } catch(e) {}

    // 2. Мгновенно подгружаем раскладку, настройки пэдов, клипы и мастер из localStorage без ожидания IndexedDB
    try {
        const saved = localStorage.getItem('drummachine_presets');
        if (saved) {
            const parsed = JSON.parse(saved);
            for (let i = 0; i < PRESET_COUNT; i++) {
                if (parsed[i]) state.presets[i] = parsed[i];
            }
            window.__parsedPresets = parsed;
        }
    } catch(e) {}

    state.currentPreset = 0;
    applyPresetToActiveState(state.presets[0], 0);

    loadGlobalPitchFromStorage();
    loadBpmFromStorage();
    if (state.presets[0] && state.presets[0].bpm != null) state.bpm = state.presets[0].bpm;
    loadClipsFromStorage();
    loadMasterFromStorage();

    try {
        const meta = JSON.parse(localStorage.getItem('drummachine_sample_meta') || '[]');
        if (Array.isArray(meta)) {
            state.customSamples = meta.map(m => ({ id: m.id, name: m.name, buffer: null }));
        }
    } catch(e) {}

    buildSampleList();
    updatePadsDisplay();
    updateModeBadges();
    el.bpmValue.textContent = state.bpm;
    updatePresetButtons();
    setStatus('ready');

    if (state.globalPitchShift !== 0) {
        el.globalPitchUpBtn.style.color = state.globalPitchShift > 0 ? 'var(--accent)' : '';
        el.globalPitchDownBtn.style.color = state.globalPitchShift < 0 ? 'var(--accent)' : '';
    }

    setupSamplesUI();
    setupTransportUI();
    renderClipsSandbox();
    renderMasterChannel();
    setupHeaderUI();
    setupSettingsUI();
    setupInfoUI();
    setupSamplerUI();
    setupPadModesUI();
    setupTouchHandlers();

    // 3. Показываем готовый экран СРАЗУ без задержек!
    document.documentElement.classList.add('theme-ready');

    // 4. Сначала инициализируем AudioContext (чтобы state.audioCtx.sampleRate был готов для IndexedDB), затем подтягиваем БД
    initAudio();
    resumeAudio();

    await openDB();
    await runLayoutMigration();

    const dbLayouts = await loadAllLayoutsFromDB();
    let hasDbUpdates = false;
    for (const key in dbLayouts) {
        const idx = parseInt(key, 10);
        if (dbLayouts[idx] && idx >= 0 && idx < PRESET_COUNT) {
            state.presets[idx] = {
                layout: dbLayouts[idx].layout || [...DEFAULT_LAYOUT],
                pitches: dbLayouts[idx].pitches || [...DEFAULT_PITCHES],
                gains: dbLayouts[idx].gains || Array(16).fill(100),
                reverse: dbLayouts[idx].reverse || Array(16).fill(false),
                retrig: dbLayouts[idx].retrig || Array(16).fill('off'),
                hold: dbLayouts[idx].hold || (window.__parsedPresets && window.__parsedPresets[idx] && window.__parsedPresets[idx].hold) || Array(16).fill(false),
                bridge: dbLayouts[idx].bridge || (window.__parsedPresets && window.__parsedPresets[idx] && window.__parsedPresets[idx].bridge) || Array(16).fill(false),
                fx: dbLayouts[idx].fx || (window.__parsedPresets && window.__parsedPresets[idx] && window.__parsedPresets[idx].fx) || [],
                seq: dbLayouts[idx].seq || (window.__parsedPresets && window.__parsedPresets[idx] && window.__parsedPresets[idx].seq) || null,
                bpm: dbLayouts[idx].bpm != null ? dbLayouts[idx].bpm : (window.__parsedPresets && window.__parsedPresets[idx] && window.__parsedPresets[idx].bpm != null ? window.__parsedPresets[idx].bpm : null)
            };
            if (idx === state.currentPreset) hasDbUpdates = true;
        }
    }
    if (hasDbUpdates) {
        applyPresetToActiveState(state.presets[state.currentPreset], state.currentPreset);
        if (state.presets[state.currentPreset].bpm != null) {
            state.bpm = state.presets[state.currentPreset].bpm;
            el.bpmValue.textContent = state.bpm;
        }
        updatePadsDisplay();
        updateModeBadges();
    }

    loadAllSamplesFromDB().then(list => {
        const byId = new Map(list.map(x => [x.id, x]));
        state.customSamples.forEach(cs => {
            if (byId.has(cs.id)) cs.buffer = byId.get(cs.id).buffer;
        });
        list.forEach(x => {
            if (!state.customSamples.some(cs => cs.id === x.id)) {
                state.customSamples.push(x);
            }
        });
        try {
            localStorage.setItem('drummachine_sample_meta', JSON.stringify(state.customSamples.map(cs => ({ id: cs.id, name: cs.name }))));
        } catch(e) {}
        buildSampleList();
        updatePadsDisplay();
        window.dispatchEvent(new CustomEvent('samples-changed'));
        console.log('🥁 Drum Machine ready! ' + state.customSamples.length + ' custom samples loaded.');
    }).catch(err => {
        console.error('loadAllSamplesFromDB failed', err);
    });
}

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
        resumeAudio();
        if (state.audioCtx && state.audioCtx.state === 'suspended') {
            state.audioCtx.resume();
        }
    }
});

init().catch(err => {
    console.error('Init failed:', err);
    const label = document.getElementById('statusLabel');
    if (label) label.textContent = 'INIT ERROR: ' + (err && err.message ? err.message : err);
    document.documentElement.classList.add('theme-ready');
});
