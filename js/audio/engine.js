// ============ АУДИО-ДВИЖОК ============
import { state } from '../state.js?v=17';
import {
    generateKick, generateSnare, generateHH, generateTom,
    generateClap, generateRim, generateShaker, generateCrash,
    generateRide, generatePerc
} from './generators.js?v=17';

export function initAudio() {
    if (state.audioCtx) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    state.audioCtx = new Ctx({ latencyHint: 0.005 });
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch(e) {}
    // Тихий осциллятор keep-alive, чтобы Android/браузер не усыплял аудио-поток между ударами
    try {
        const keepOsc = state.audioCtx.createOscillator();
        const keepGain = state.audioCtx.createGain();
        keepGain.gain.value = 0.00001;
        keepOsc.connect(keepGain);
        keepGain.connect(state.audioCtx.destination);
        keepOsc.start();
    } catch(e) {}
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

function reverseBuffer(buffer) {
    if (!buffer) return null;
    if (!state.reversedBuffers) state.reversedBuffers = new Map();
    if (state.reversedBuffers.has(buffer)) return state.reversedBuffers.get(buffer);
    const ctx = state.audioCtx;
    const rev = ctx.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
        const src = buffer.getChannelData(ch);
        const dst = rev.getChannelData(ch);
        for (let i = 0, j = src.length - 1; i < src.length; i++, j--) {
            dst[i] = src[j];
        }
    }
    state.reversedBuffers.set(buffer, rev);
    return rev;
}

/**
 * @param {number} padIndex
 * @param {number} [time]
 * @param {{padPitch?: number, globalPitch?: number, isPlayback?: boolean, gain?: number, reverse?: boolean}} [opts]
 */
export function playPad(padIndex, time, opts) {
    if (!state.audioCtx) initAudio();
    if (state.audioCtx.state === 'suspended') {
        state.audioCtx.resume();
    }

    const isPb = !!(opts && opts.isPlayback);
    if (!isPb && state.activeSources[padIndex]) {
        try { state.activeSources[padIndex].stop(); } catch(e) {}
        state.activeSources[padIndex] = null;
    }

    const sampleIndex = (opts && opts.sampleIndex !== undefined)
        ? opts.sampleIndex
        : state.currentLayout[padIndex];
    const padPitch = (opts && opts.padPitch !== undefined)
        ? opts.padPitch
        : (state.currentPitches[padIndex] || 0);
    const globalPitch = (opts && opts.globalPitch !== undefined)
        ? opts.globalPitch
        : state.globalPitchShift;
    const totalPitch = padPitch + globalPitch;
    const padGain = (opts && opts.gain !== undefined)
        ? opts.gain
        : ((state.currentGains && state.currentGains[padIndex] !== undefined ? state.currentGains[padIndex] : 100) / 100);
    const useReverse = (opts && opts.reverse !== undefined)
        ? opts.reverse
        : !!(state.reversePads && state.reversePads[padIndex]);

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

    if (useReverse) {
        const rev = reverseBuffer(buffer);
        if (rev) buffer = rev;
    }

    const source = state.audioCtx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = Math.pow(2, totalPitch / 12);

    const clampedGain = Math.max(0, Math.min(1, padGain));
    let gainNode = null;
    if (clampedGain < 0.999) {
        gainNode = state.audioCtx.createGain();
        gainNode.gain.value = clampedGain;
        source.connect(gainNode);
        gainNode.connect(state.masterGain);
    } else {
        source.connect(state.masterGain);
    }

    const isImmediate = !(typeof time === 'number' && time > 0);
    const when = isImmediate ? state.audioCtx.currentTime : time;

    if (isPb) {
        if (!state.playbackPadSources) state.playbackPadSources = {};
        if (state.playbackPadSources[padIndex]) {
            try { state.playbackPadSources[padIndex].stop(when); } catch(e) {}
        }
        state.playbackPadSources[padIndex] = source;
        if (!state.playbackSources) state.playbackSources = [];
        state.playbackSources.push(source);
    } else {
        state.activeSources[padIndex] = source;
    }

    source.start(isImmediate ? 0 : when);

    source.onended = function() {
        if (isPb) {
            if (state.playbackPadSources && state.playbackPadSources[padIndex] === source) {
                state.playbackPadSources[padIndex] = null;
            }
            if (state.playbackSources) {
                const idx = state.playbackSources.indexOf(source);
                if (idx !== -1) state.playbackSources.splice(idx, 1);
            }
        } else if (state.activeSources[padIndex] === source) {
            state.activeSources[padIndex] = null;
        }
        if (gainNode) {
            try { gainNode.disconnect(); } catch(e) {}
        }
    };

    const isEarlyPickup = state.isPrecounting && state.precountPickupTime > 0 && when >= state.precountPickupTime;
    if ((state.isRecording || isEarlyPickup) && !isPb) {
        if (state.waitingFirstHit) {
            state.recordingStartTime = when;
            state.waitingFirstHit = false;
        }
        let evTime = isEarlyPickup ? 0 : Math.max(0, when - state.recordingStartTime);
        if (state.isPlaying && state.loopDuration > 0) {
            evTime = evTime % state.loopDuration;
        }
        state.recordedEvents.push({
            padIndex: padIndex,
            sampleIndex: sampleIndex,
            padPitch: padPitch,
            globalPitchShift: globalPitch,
            gain: padGain,
            reverse: useReverse,
            time: evTime
        });
    }
    return buffer.duration / source.playbackRate.value;
}

export function stopAllSources() {
    if (state.activeSources['preview']) {
        try { state.activeSources['preview'].stop(); } catch(e) {}
        state.activeSources['preview'] = null;
    }
    for (const key in state.activeSources) {
        if (state.activeSources[key]) {
            try { state.activeSources[key].stop(); } catch(e) {}
            state.activeSources[key] = null;
        }
    }
    if (state.playbackSources) {
        for (const src of state.playbackSources) {
            try { src.stop(); } catch(e) {}
        }
        state.playbackSources = [];
    }
    state.playbackPadSources = {};
}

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
