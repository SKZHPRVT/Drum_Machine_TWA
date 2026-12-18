// ============ АУДИО-ДВИЖОК ============
import { state } from '../state.js';
import {
    generateKick, generateSnare, generateHH, generateTom,
    generateClap, generateRim, generateShaker, generateCrash,
    generateRide, generatePerc
} from './generators.js';

export function initAudio() {
    if (state.audioCtx) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    state.audioCtx = new Ctx({ latencyHint: 'interactive' });
    state.masterGain = state.audioCtx.createGain();
    state.masterGain.gain.value = state.volume;
    state.masterGain.connect(state.audioCtx.destination);

    state.sampleBuffers = [];
    state.sampleBuffers[0] = generateKick(0.4, 150, 30, 15);
    state.sampleBuffers[1] = generateKick(0.35, 120, 25, 12);
    state.sampleBuffers[2] = generateSnare(0.3, 180, 20, 0.5, 0.5);
    state.sampleBuffers[3] = generateSnare(0.25, 200, 25, 0.4, 0.6);
    state.sampleBuffers[4] = generateHH(0.08, 60, 0.5);
    state.sampleBuffers[5] = generateHH(0.25, 10, 0.3);
    state.sampleBuffers[6] = generateTom(300, 0.35, 12);
    state.sampleBuffers[7] = generateTom(200, 0.35, 12);
    state.sampleBuffers[8] = generateTom(120, 0.4, 10);
    state.sampleBuffers[9] = generateClap(0.25);
    state.sampleBuffers[10] = generateRim(0.15);
    state.sampleBuffers[11] = generateShaker(0.2);
    state.sampleBuffers[12] = generateCrash(0.8);
    state.sampleBuffers[13] = generateRide(0.6);
    state.sampleBuffers[14] = generatePerc(0.15, 800, 400);
    state.sampleBuffers[15] = generatePerc(0.1, 1200, 600);
}

export function resumeAudio() {
    if (!state.audioCtx) initAudio();
    if (state.audioCtx.state === 'suspended') {
        return state.audioCtx.resume();
    }
    return Promise.resolve();
}

/**
 * @param {number} padIndex
 * @param {number} [time] — если передан, планируем на это время; иначе currentTime
 * @param {{padPitch?: number, globalPitch?: number}} [opts] — явные питчи (для playback)
 */
export function playPad(padIndex, time, opts) {
    if (!state.audioCtx) initAudio();
    if (state.audioCtx.state === 'suspended') {
        state.audioCtx.resume();
    }

    if (state.activeSources[padIndex]) {
        try { state.activeSources[padIndex].stop(); } catch(e) {}
        state.activeSources[padIndex] = null;
    }

    const sampleIndex = state.currentLayout[padIndex];
    const padPitch = (opts && opts.padPitch !== undefined)
        ? opts.padPitch
        : (state.currentPitches[padIndex] || 0);
    const globalPitch = (opts && opts.globalPitch !== undefined)
        ? opts.globalPitch
        : state.globalPitchShift;
    const totalPitch = padPitch + globalPitch;

    let buffer;
    if (sampleIndex >= 16) {
        const customIndex = sampleIndex - 16;
        if (state.customSamples[customIndex]) {
            buffer = state.customSamples[customIndex].buffer;
        }
    } else {
        buffer = state.sampleBuffers[sampleIndex];
    }
    if (!buffer) return;

    const source = state.audioCtx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = Math.pow(2, totalPitch / 12);
    source.connect(state.masterGain);

    const when = (typeof time === 'number' && time > 0)
        ? time
        : state.audioCtx.currentTime;
    source.start(when);

    state.activeSources[padIndex] = source;
    source.onended = function() {
        if (state.activeSources[padIndex] === source) {
            state.activeSources[padIndex] = null;
        }
    };

    // Запись только для «живых» нажатий, не для playback (playback не пишет в recordedEvents,
    // т.к. isRecording в этот момент false — но guard не помешает).
    if (state.isRecording && !(opts && opts.isPlayback)) {
        state.recordedEvents.push({
            padIndex: padIndex,
            sampleIndex: sampleIndex,
            padPitch: padPitch,
            globalPitchShift: globalPitch,
            time: when - state.recordingStartTime
        });
    }
}

export function stopAllSources() {
    for (const key in state.activeSources) {
        if (state.activeSources[key]) {
            try { state.activeSources[key].stop(); } catch(e) {}
            state.activeSources[key] = null;
        }
    }
}

// ============ МЕТРОНОМ ============
// Короткий щелчок: accent=true — выше (1500 Гц), иначе 1000 Гц.
export function playMetronomeClick(accent, when) {
    if (!state.audioCtx) initAudio();
    const ctx = state.audioCtx;
    const t = (typeof when === 'number' && when > 0) ? when : ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = accent ? 1500 : 1000;

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(accent ? 0.35 : 0.2, t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);

    osc.connect(gain);
    gain.connect(state.masterGain);
    osc.start(t);
    osc.stop(t + 0.07);
    osc.onended = () => {
        try { osc.disconnect(); gain.disconnect(); } catch(e) {}
    };
}
