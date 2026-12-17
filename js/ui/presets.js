// ============ ПРЕСЕТЫ / БАНКИ ============
import { state } from '../state.js';
import { el } from '../dom.js';
import { BANK_NAMES, DEFAULT_PITCHES } from '../config.js';
import { loadLayoutFromDB } from '../db.js';
import { updatePadsDisplay } from './pads.js';
import { saveCurrentPreset } from './persist.js';
export { saveCurrentPreset };

export function updatePresetButtons() {
    document.querySelectorAll('.preset-btn:not(.preset-save)').forEach(btn => {
        const presetIndex = parseInt(btn.dataset.preset);
        if (presetIndex === state.currentPreset) btn.classList.add('active-preset');
        else btn.classList.remove('active-preset');
    });
    el.bankIndicator.textContent = BANK_NAMES[state.currentPreset];
}

export async function loadPreset(index) {
    if (index === state.currentPreset && state.presets[index]) {
        // Уже на этом банке — просто обновим UI (на случай если поменяли извне)
        state.currentLayout = [...state.presets[index].layout];
        state.currentPitches = [...state.presets[index].pitches];
        updatePadsDisplay();
        updatePresetButtons();
        return;
    }
    if (state.loadingPreset) return;
    state.loadingPreset = true;
    try {
        // Сначала зафиксируем текущий банк, чтобы не потерять изменения
        state.presets[state.currentPreset] = {
            layout: [...state.currentLayout],
            pitches: [...state.currentPitches]
        };
        state.currentPreset = index;
        const dbData = await loadLayoutFromDB(index);
        if (dbData && dbData.layout) {
            state.currentLayout = [...dbData.layout];
            state.currentPitches = dbData.pitches ? [...dbData.pitches] : [...DEFAULT_PITCHES];
            state.presets[index] = {
                layout: [...state.currentLayout],
                pitches: [...state.currentPitches]
            };
        } else {
            state.currentLayout = [...state.presets[index].layout];
            state.currentPitches = [...state.presets[index].pitches];
        }
        state.selectedPadIndex = null;
        state.selectedSampleIndex = null;
        document.querySelectorAll('.pad.selected-pad').forEach(p => p.classList.remove('selected-pad'));
        updatePadsDisplay();
        updatePresetButtons();
    } finally {
        state.loadingPreset = false;
    }
}

export function resetRecordingOnBankSwitch() {
    state.recordedEvents = [];
    el.playBtn.disabled = true;
    el.stopBtn.disabled = true;
    if (state.isPlaying) stopPlaybackExternal();
    if (state.isRecording) {
        state.isRecording = false;
        el.recordBtn.classList.remove('recording');
        el.recordBtn.textContent = '⏺ REC';
    }
}

let stopPlaybackExternal = () => {};
export function registerStopPlayback(fn) {
    stopPlaybackExternal = fn;
}
