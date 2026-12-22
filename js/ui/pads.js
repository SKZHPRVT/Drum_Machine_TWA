// ============ РЕНДЕР ПЭДОВ ============
import { state } from '../state.js?v=111';
import { el } from '../dom.js?v=111';
import { BUILTIN_NAMES, PITCH_MIN, PITCH_MAX, PAD_COUNT } from '../config.js?v=111';
import { saveCurrentPreset } from './persist.js?v=111';
import { updateModeBadges } from './modes.js?v=111';

const RETRIG_KEY = 'drummachine_retrig_pads';
const REVERSE_KEY = 'drummachine_reverse_pads';

export function getPadClass(sampleIndex, pos) {
    if (sampleIndex >= 16) return 'pad-' + (pos !== undefined ? pos : 0);
    return 'pad-' + sampleIndex;
}

export function getPadLabel(sampleIndex) {
    if (sampleIndex >= 16) {
        const ci = sampleIndex - 16;
        if (state.customSamples[ci]) return state.customSamples[ci].name;
        return 'CUSTOM';
    }
    if (state.sampleList[sampleIndex]) return state.sampleList[sampleIndex].name;
    if (BUILTIN_NAMES[sampleIndex]) return BUILTIN_NAMES[sampleIndex];
    return '???';
}

export function updateSinglePad(pad) {
    const pos = parseInt(pad.dataset.pad);
    const si = state.currentLayout[pos];
    const pitch = state.currentPitches[pos];
    const wasActive = pad.classList.contains('active');

    pad.className = 'pad';
    pad.classList.add(getPadClass(si, pos));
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

    // retrig badge (per-pad)
    let retrigEl = pad.querySelector('.pad-retrig');
    if (!retrigEl) { retrigEl = document.createElement('span'); retrigEl.className = 'pad-retrig'; pad.appendChild(retrigEl); }
    const r = (state.retrigPads && state.retrigPads[pos]) || 'off';
    retrigEl.textContent = r !== 'off' ? '↻' : '';
    retrigEl.classList.toggle('has-retrig', r !== 'off');

    // reverse badge (per-pad)
    let revEl = pad.querySelector('.pad-reverse');
    if (!revEl) { revEl = document.createElement('span'); revEl.className = 'pad-reverse'; pad.appendChild(revEl); }
    const rv = !!(state.reversePads && state.reversePads[pos]);
    revEl.textContent = rv ? '⇄' : '';
    revEl.classList.toggle('has-reverse', rv);

    updateModeBadges();
}

export function updatePadsDisplay() {
    buildSampleList();
    const pads = document.querySelectorAll('.pad');
    pads.forEach(pad => updateSinglePad(pad));
    updatePadPitchUI();
    updatePadVolumeUI();
    updatePadRetrigUI();
    updateModeBadges();
}

export function updatePadPitchUI() {
    if (state.selectedPadIndex != null && state.currentPitches[state.selectedPadIndex] !== undefined) {
        const p = state.currentPitches[state.selectedPadIndex];
        if (el.padPitchValue) el.padPitchValue.textContent = (p >= 0 ? '+' : '') + p;
    } else {
        if (el.padPitchValue) el.padPitchValue.textContent = '—';
    }
}

export function updatePadVolumeUI() {
    if (el.padVolumeValue) {
        if (state.selectedPadIndex != null && state.currentGains && state.currentGains[state.selectedPadIndex] !== undefined) {
            el.padVolumeValue.textContent = String(state.currentGains[state.selectedPadIndex]);
        } else {
            el.padVolumeValue.textContent = '—';
        }
    }
    if (el.padReverseBtn) {
        const rev = state.selectedPadIndex != null && state.reversePads && state.reversePads[state.selectedPadIndex];
        el.padReverseBtn.classList.toggle('active', !!rev);
    }
}

export function updatePadRetrigUI() {
    if (!el.retrigChips) return;
    const cur = (state.selectedPadIndex != null && state.retrigPads && state.retrigPads[state.selectedPadIndex]) || 'off';
    el.retrigChips.querySelectorAll('.retrig-chip').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.retrig === cur);
    });
}

export function swapPads(posA, posB) {
    if (!Number.isInteger(posA) || !Number.isInteger(posB)) return;
    if (posA < 0 || posA >= PAD_COUNT || posB < 0 || posB >= PAD_COUNT) return;
    if (posA === posB) return;

    const tempLayout = state.currentLayout[posA];
    state.currentLayout[posA] = state.currentLayout[posB];
    state.currentLayout[posB] = tempLayout;

    const tempPitch = state.currentPitches[posA];
    state.currentPitches[posA] = state.currentPitches[posB];
    state.currentPitches[posB] = tempPitch;

    const tempGain = state.currentGains[posA];
    state.currentGains[posA] = state.currentGains[posB];
    state.currentGains[posB] = tempGain;

    const tempRev = state.reversePads[posA];
    state.reversePads[posA] = state.reversePads[posB];
    state.reversePads[posB] = tempRev;

    const tempRetrig = state.retrigPads[posA];
    state.retrigPads[posA] = state.retrigPads[posB];
    state.retrigPads[posB] = tempRetrig;

    if (Array.isArray(state.holdPads)) {
        const tempHold = state.holdPads[posA];
        state.holdPads[posA] = state.holdPads[posB];
        state.holdPads[posB] = tempHold;
    }
    if (Array.isArray(state.bridgePads)) {
        const tempBridge = state.bridgePads[posA];
        state.bridgePads[posA] = state.bridgePads[posB];
        state.bridgePads[posB] = tempBridge;
    }
    if (Array.isArray(state.fxPads)) {
        const tempFx = state.fxPads[posA];
        state.fxPads[posA] = state.fxPads[posB];
        state.fxPads[posB] = tempFx;
    }
    if (state.seqData) {
        if (Array.isArray(state.seqData.stepsPerPad)) {
            const tmpS = state.seqData.stepsPerPad[posA];
            state.seqData.stepsPerPad[posA] = state.seqData.stepsPerPad[posB];
            state.seqData.stepsPerPad[posB] = tmpS;
        }
        if (Array.isArray(state.seqData.grid)) {
            const tmpG = state.seqData.grid[posA];
            state.seqData.grid[posA] = state.seqData.grid[posB];
            state.seqData.grid[posB] = tmpG;
        }
        if (Array.isArray(state.seqData.piano)) {
            const tmpP = state.seqData.piano[posA];
            state.seqData.piano[posA] = state.seqData.piano[posB];
            state.seqData.piano[posB] = tmpP;
        }
    }

    updatePadsDisplay();
    saveCurrentPreset();
}

export function setPadPitch(padIndex, semitones) {
    if (padIndex == null) return;
    state.currentPitches[padIndex] = Math.max(PITCH_MIN, Math.min(PITCH_MAX, semitones));
    const pad = document.querySelector('.pad[data-pad="' + padIndex + '"]');
    if (pad) updateSinglePad(pad);
    updatePadPitchUI();
    saveCurrentPreset();
}

export function changeSelectedPadPitch(delta) {
    if (state.selectedPadIndex == null) return;
    const newPitch = state.currentPitches[state.selectedPadIndex] + delta;
    setPadPitch(state.selectedPadIndex, newPitch);
}

export function setPadGain(padIndex, value) {
    if (padIndex == null) return;
    const v = Math.max(0, Math.min(100, value));
    if (!state.currentGains) state.currentGains = Array(16).fill(100);
    state.currentGains[padIndex] = v;
    updatePadVolumeUI();
    saveCurrentPreset();
}

export function changeSelectedPadGain(delta) {
    if (state.selectedPadIndex == null) return;
    const cur = (state.currentGains && state.currentGains[state.selectedPadIndex] !== undefined)
        ? state.currentGains[state.selectedPadIndex] : 100;
    setPadGain(state.selectedPadIndex, cur + delta);
}

export function togglePadReverse(padIndex) {
    if (padIndex == null) return;
    if (!state.reversePads) state.reversePads = Array(16).fill(false);
    state.reversePads[padIndex] = !state.reversePads[padIndex];
    try { localStorage.setItem(REVERSE_KEY, JSON.stringify(state.reversePads)); } catch(e) {}
    const pad = document.querySelector('.pad[data-pad="' + padIndex + '"]');
    if (pad) updateSinglePad(pad);
    updatePadVolumeUI();
    saveCurrentPreset();
}

export function setRetrig(padIndex, mode) {
    if (padIndex == null) return;
    if (!state.retrigPads) state.retrigPads = Array(16).fill('off');
    state.retrigPads[padIndex] = mode || 'off';
    try { localStorage.setItem(RETRIG_KEY, JSON.stringify(state.retrigPads)); } catch(e) {}
    const pad = document.querySelector('.pad[data-pad="' + padIndex + '"]');
    if (pad) updateSinglePad(pad);
    updatePadRetrigUI();
    saveCurrentPreset();
    // Если пэд прямо сейчас играет фразу — перезапускаем её с новой скоростью (или сбрасываем при Off)
    if (state._seqHooks && state._seqHooks.hasPadPattern(padIndex) && state.activePadSeqSources && state.activePadSeqSources[padIndex] && state.activePadSeqSources[padIndex].length > 0) {
        state._seqHooks.triggerPadSequence(padIndex);
    }
}

export function loadRetrigFromStorage() {
    try {
        const v = localStorage.getItem(RETRIG_KEY);
        if (v) {
            try {
                const parsed = JSON.parse(v);
                if (Array.isArray(parsed) && parsed.length === 16) {
                    const allSame = parsed.every(x => x === parsed[0]);
                    if (allSame && parsed[0] !== 'off') {
                        state.retrigPads = Array(16).fill('off');
                    } else {
                        state.retrigPads = parsed;
                    }
                }
            } catch(e) {}
        }
        const rev = localStorage.getItem(REVERSE_KEY);
        if (rev) {
            const arr = JSON.parse(rev);
            if (Array.isArray(arr) && arr.length === 16) {
                const allTrue = arr.every(x => x === true);
                state.reversePads = allTrue ? Array(16).fill(false) : arr;
            }
        }
    } catch(e) {}
}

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
