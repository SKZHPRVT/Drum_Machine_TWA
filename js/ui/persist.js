// ============ ПЕРСИСТЕНТНОСТЬ ПРЕСЕТОВ ============
import { state } from '../state.js?v=153';
import { saveLayoutToDB } from '../db.js?v=153';

const GLOBAL_PITCH_KEY = 'drummachine_global_pitch';

export async function saveCurrentPreset() {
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
    try { localStorage.setItem('drummachine_presets', JSON.stringify(state.presets)); } catch(e) {}
    try { localStorage.setItem(GLOBAL_PITCH_KEY, String(state.globalPitchShift)); } catch(e) {}
    try {
        await saveLayoutToDB(state.currentPreset, state.currentLayout, state.currentPitches, state.currentGains, state.reversePads, state.retrigPads, state.bpm, state.holdPads, state.bridgePads, state.fxPads, state._seqHooks ? state._seqHooks.getBankSeqSnapshot() : null);
    } catch(e) { console.warn('saveLayoutToDB failed', e); }
}

export function loadGlobalPitchFromStorage() {
    try {
        const v = localStorage.getItem(GLOBAL_PITCH_KEY);
        if (v === null) return;
        const n = parseInt(v, 10);
        if (Number.isFinite(n)) state.globalPitchShift = n;
    } catch(e) {}
}
