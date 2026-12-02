// ============ ТОЧКА ВХОДА ============
import { state } from './state.js';
import { el } from './dom.js';
import { BUILTIN_NAMES, DEFAULT_LAYOUT, DEFAULT_PITCHES } from './config.js';
import { openDB, loadAllSamplesFromDB, loadAllLayoutsFromDB } from './db.js';
import { initAudio, resumeAudio } from './audio/engine.js';
import { buildSampleList, updatePadsDisplay } from './ui/pads.js';
import { loadPreset, updatePresetButtons } from './ui/presets.js';
import { setupSamplesUI } from './ui/samples.js';
import { setupTransportUI, setStatus } from './ui/transport.js';
import { setupHeaderUI } from './ui/header.js';
import { setupTouchHandlers } from './input/touch.js';

const LAYOUT_MIGRATION_FLAG = '_layout_v3_migrated';

async function runLayoutMigration() {
    if (localStorage.getItem(LAYOUT_MIGRATION_FLAG)) return;
    // Сбрасываем сохранённые раскладки, чтобы подхватился новый DEFAULT_LAYOUT.
    // Сэмплы (store 'samples') НЕ трогаем.
    localStorage.removeItem('drummachine_presets');
    try {
        const database = await openDB();
        const tx = database.transaction('layouts', 'readwrite');
        tx.objectStore('layouts').clear();
        await new Promise(resolve => { tx.oncomplete = resolve; tx.onerror = resolve; });
    } catch (e) {
        console.warn('layout migration: clear failed', e);
    }
    localStorage.setItem(LAYOUT_MIGRATION_FLAG, '1');
    console.log('layout migration: cleared saved layouts, new DEFAULT_LAYOUT applied');
}

async function init() {
    const tg = window.Telegram && window.Telegram.WebApp;
    if (tg) { tg.ready(); tg.expand(); }

    await openDB();
    await runLayoutMigration();

    initAudio();
    resumeAudio();

    state.customSamples = await loadAllSamplesFromDB();

    try {
        const saved = localStorage.getItem('drummachine_presets');
        if (saved) {
            const parsed = JSON.parse(saved);
            for (let i = 0; i < 4; i++) {
                if (parsed[i]) state.presets[i] = parsed[i];
            }
        }
    } catch(e) {}

    const dbLayouts = await loadAllLayoutsFromDB();
    for (const key in dbLayouts) {
        const idx = parseInt(key);
        if (dbLayouts[idx]) {
            state.presets[idx] = {
                layout: dbLayouts[idx].layout || [...DEFAULT_LAYOUT],
                pitches: dbLayouts[idx].pitches || [...DEFAULT_PITCHES]
            };
        }
    }

    state.currentLayout = [...state.presets[0].layout];
    state.currentPitches = [...state.presets[0].pitches];

    buildSampleList();
    updatePadsDisplay();
    el.bpmValue.textContent = state.bpm;
    el.volNum.textContent = Math.round(state.volume * 100);
    el.volumeSlider.value = Math.round(state.volume * 100);
    updatePresetButtons();
    setStatus('ready');

    setupSamplesUI();
    setupTransportUI();
    setupHeaderUI();
    setupTouchHandlers();

    console.log('🥁 Drum Machine ready! ' + state.customSamples.length + ' custom samples loaded.');
}

init();
