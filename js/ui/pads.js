// ============ РЕНДЕР ПЭДОВ ============
import { state } from '../state.js';
import { el } from '../dom.js';
import { BUILTIN_NAMES, PITCH_MIN, PITCH_MAX } from '../config.js';
import { saveCurrentPreset } from './persist.js';

export function getPadClass(sampleIndex) {
    if (sampleIndex >= 16) return 'pad-custom';
    return 'pad-' + sampleIndex;
}

export function getPadLabel(sampleIndex) {
    if (sampleIndex >= 16) {
        const ci = sampleIndex - 16;
        if (state.customSamples[ci]) return state.customSamples[ci].name;
        return 'CUSTOM';
    }
    if (state.sampleList[sampleIndex]) return state.sampleList[sampleIndex].name;
    return '???';
}

export function updateSinglePad(pad) {
    const pos = parseInt(pad.dataset.pad);
    const si = state.currentLayout[pos];
    const pitch = state.currentPitches[pos];
    const wasActive = pad.classList.contains('active');

    pad.className = 'pad';
    pad.classList.add(getPadClass(si));
    if (si >= 16) pad.classList.add('custom-sample');
    if (state.editMode) pad.classList.add('edit-mode');
    if (state.sampleSelectMode) pad.classList.add('sample-select-mode');
    if (pos === state.selectedPadIndex) pad.classList.add('selected-pad');
    if (wasActive) pad.classList.add('active');

    pad.querySelector('.pad-label').textContent = getPadLabel(si);
    pad.querySelector('.pad-number').textContent = pos + 1;

    const pitchEl = pad.querySelector('.pad-pitch');
    pitchEl.textContent = pitch !== 0 ? (pitch > 0 ? '+' : '') + pitch : '';
    if (pitch !== 0) pitchEl.classList.add('has-pitch');
    else pitchEl.classList.remove('has-pitch');
}

export function updatePadsDisplay() {
    buildSampleList();
    const pads = document.querySelectorAll('.pad');
    pads.forEach(pad => updateSinglePad(pad));
    updatePadPitchUI();
}

export function updatePadPitchUI() {
    if (state.selectedPadIndex !== null && state.currentPitches[state.selectedPadIndex] !== undefined) {
        const p = state.currentPitches[state.selectedPadIndex];
        el.padPitchValue.textContent = (p >= 0 ? '+' : '') + p;
    } else {
        el.padPitchValue.textContent = '—';
    }
}

export function swapPads(posA, posB) {
    const tempLayout = state.currentLayout[posA];
    state.currentLayout[posA] = state.currentLayout[posB];
    state.currentLayout[posB] = tempLayout;

    const tempPitch = state.currentPitches[posA];
    state.currentPitches[posA] = state.currentPitches[posB];
    state.currentPitches[posB] = tempPitch;

    updatePadsDisplay();
    saveCurrentPreset();
}

export function setPadPitch(padIndex, semitones) {
    if (padIndex === null || padIndex === undefined) return;
    state.currentPitches[padIndex] = Math.max(PITCH_MIN, Math.min(PITCH_MAX, semitones));
    const pad = document.querySelector('.pad[data-pad="' + padIndex + '"]');
    if (pad) updateSinglePad(pad);
    updatePadPitchUI();
    saveCurrentPreset();
}

export function changeSelectedPadPitch(delta) {
    if (state.selectedPadIndex === null || state.selectedPadIndex === undefined) return;
    const newPitch = state.currentPitches[state.selectedPadIndex] + delta;
    setPadPitch(state.selectedPadIndex, newPitch);
}

// buildSampleList живёт здесь, потому что зависит от customSamples и BUILTIN_NAMES
export function buildSampleList() {
    state.sampleList = [];
    for (let i = 0; i < 16; i++) {
        state.sampleList.push({ name: BUILTIN_NAMES[i], type: 'builtin', index: i });
    }
    for (let i = 0; i < state.customSamples.length; i++) {
        state.sampleList.push({
            name: state.customSamples[i].name,
            type: 'custom',
            index: 16 + i,
            dbId: state.customSamples[i].id
        });
    }
}
