// ============ ПЕРСИСТЕНТНОСТЬ ПРЕСЕТОВ ============
// Вынесено из presets.js, чтобы разорвать цикл pads ↔ presets.
import { state } from '../state.js';
import { saveLayoutToDB } from '../db.js';

export async function saveCurrentPreset() {
    state.presets[state.currentPreset] = {
        layout: [...state.currentLayout],
        pitches: [...state.currentPitches]
    };
    localStorage.setItem('drummachine_presets', JSON.stringify(state.presets));
    await saveLayoutToDB(state.currentPreset, state.currentLayout, state.currentPitches);
}
