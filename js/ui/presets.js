// ============ ПРЕСЕТЫ / БАНКИ ============
import { state } from '../state.js?v=145';
import { el } from '../dom.js?v=145';
import { BANK_NAMES, DEFAULT_PITCHES } from '../config.js?v=145';
import { loadLayoutFromDB } from '../db.js?v=145';
import { updatePadsDisplay } from './pads.js?v=145';
import { ensurePadModeArrays, updateModeBadges } from './modes.js?v=145';
import { saveCurrentPreset } from './persist.js?v=145';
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
        state.currentLayout = [...state.presets[index].layout];
        state.currentPitches = [...(state.presets[index].pitches || DEFAULT_PITCHES)];
        state.currentGains = [...(state.presets[index].gains || Array(16).fill(100))];
        state.reversePads = [...(state.presets[index].reverse || Array(16).fill(false))];
        state.retrigPads = [...(state.presets[index].retrig || Array(16).fill('off'))];
        state.holdPads = [...(state.presets[index].hold || Array(16).fill(false))];
        state.bridgePads = [...(state.presets[index].bridge || Array(16).fill(false))];
        state.fxPads = JSON.parse(JSON.stringify(state.presets[index].fx || []));
        if (state._seqHooks) state._seqHooks.applyBankSeqSnapshot(state.presets[index].seq || null);
        ensurePadModeArrays();
        updateModeBadges();
        if (!state.isPlaying && !state.isRecording) {
            const bpmVal = (state.presets[index].bpm != null) ? state.presets[index].bpm : (state.presets[0].bpm != null ? state.presets[0].bpm : state.bpm);
            state.bpm = bpmVal;
            if (el.bpmValue) el.bpmValue.textContent = state.bpm;
        }
        updatePadsDisplay();
        updateModeBadges();
        updatePresetButtons();
        return;
    }
    if (state.loadingPreset) return;
    state.loadingPreset = true;
    try {
        state.presets[state.currentPreset] = {
            layout: [...state.currentLayout],
            pitches: [...state.currentPitches],
            gains: [...(state.currentGains || Array(16).fill(100))],
            reverse: [...(state.reversePads || Array(16).fill(false))],
            retrig: [...(state.retrigPads || Array(16).fill('off'))],
            hold: [...(state.holdPads || Array(16).fill(false))],
            bridge: [...(state.bridgePads || Array(16).fill(false))],
            fx: JSON.parse(JSON.stringify(state.fxPads || [])),
            seq: state._seqHooks ? state._seqHooks.getBankSeqSnapshot() : null,
            bpm: state.bpm
        };
        state.currentPreset = index;
        const hasMemPreset = !!(state.presets[index] && Array.isArray(state.presets[index].layout));
        const dbData = hasMemPreset ? null : await loadLayoutFromDB(index);
        if (dbData && dbData.layout) {
            state.currentLayout = [...dbData.layout];
            state.currentPitches = dbData.pitches ? [...dbData.pitches] : [...DEFAULT_PITCHES];
            state.currentGains = dbData.gains ? [...dbData.gains] : Array(16).fill(100);
            state.reversePads = dbData.reverse ? [...dbData.reverse] : Array(16).fill(false);
            state.retrigPads = dbData.retrig ? [...dbData.retrig] : Array(16).fill('off');
            state.holdPads = dbData.hold ? [...dbData.hold] : Array(16).fill(false);
            state.bridgePads = dbData.bridge ? [...dbData.bridge] : Array(16).fill(false);
            state.fxPads = dbData.fx ? JSON.parse(JSON.stringify(dbData.fx)) : [];
            let bankSeq = dbData.seq || null;
            if (!bankSeq) {
                try {
                    const rawB = localStorage.getItem('drummachine_seq_bank_' + index);
                    if (rawB) bankSeq = JSON.parse(rawB);
                } catch (e) {}
            }
            if (state._seqHooks) state._seqHooks.applyBankSeqSnapshot(bankSeq);
            ensurePadModeArrays();
            if (!state.isPlaying && !state.isRecording) {
                const bpmVal = (dbData.bpm != null) ? dbData.bpm : (state.presets[0].bpm != null ? state.presets[0].bpm : state.bpm);
                state.bpm = bpmVal;
                if (el.bpmValue) el.bpmValue.textContent = state.bpm;
            }
            state.presets[index] = {
                layout: [...state.currentLayout],
                pitches: [...state.currentPitches],
                gains: [...state.currentGains],
                reverse: [...state.reversePads],
                retrig: [...state.retrigPads],
                hold: [...state.holdPads],
                bridge: [...state.bridgePads],
                fx: JSON.parse(JSON.stringify(state.fxPads || [])),
                seq: state._seqHooks ? state._seqHooks.getBankSeqSnapshot() : null,
                bpm: state.bpm
            };
        } else {
            state.currentLayout = [...state.presets[index].layout];
            state.currentPitches = [...(state.presets[index].pitches || DEFAULT_PITCHES)];
            state.currentGains = [...(state.presets[index].gains || Array(16).fill(100))];
            state.reversePads = [...(state.presets[index].reverse || Array(16).fill(false))];
            state.retrigPads = [...(state.presets[index].retrig || Array(16).fill('off'))];
            state.holdPads = [...(state.presets[index].hold || Array(16).fill(false))];
            state.bridgePads = [...(state.presets[index].bridge || Array(16).fill(false))];
            state.fxPads = JSON.parse(JSON.stringify(state.presets[index].fx || []));
            let bankSeqFallback = state.presets[index].seq || null;
            if (!bankSeqFallback) {
                try {
                    const rawB = localStorage.getItem('drummachine_seq_bank_' + index);
                    if (rawB) bankSeqFallback = JSON.parse(rawB);
                } catch (e) {}
            }
            if (state._seqHooks) state._seqHooks.applyBankSeqSnapshot(bankSeqFallback);
            ensurePadModeArrays();
        if (!state.isPlaying && !state.isRecording) {
            const bpmVal = (state.presets[index].bpm != null) ? state.presets[index].bpm : (state.presets[0].bpm != null ? state.presets[0].bpm : state.bpm);
            state.bpm = bpmVal;
            if (el.bpmValue) el.bpmValue.textContent = state.bpm;
        }
        }
        state.selectedPadIndex = null;
        state.selectedSampleIndex = null;
        document.querySelectorAll('.pad.selected-pad').forEach(p => p.classList.remove('selected-pad'));
        updatePadsDisplay();
        updateModeBadges();
        updatePresetButtons();
    } finally {
        state.loadingPreset = false;
    }
}

export function resetRecordingOnBankSwitch() {
    el.playBtn.disabled = state.isPlaying ? false : !(Array.isArray(state.clips) && state.clips.some(c => c.enabled));
    el.stopBtn.disabled = false;
}

let stopPlaybackExternal = () => {};
export function registerStopPlayback(fn) { stopPlaybackExternal = fn; }
