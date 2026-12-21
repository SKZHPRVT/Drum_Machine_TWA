// ============ АУДИО-ДВИЖОК ============
import { state } from '../state.js?v=32';
import { connectPadWithFx, updateModeBadges } from '../ui/modes.js?v=32';
import { registerSyncedRetrig, unregisterSyncedRetrig, clearAllSyncedRetrigs, hasSyncedHoldRetrig } from './clock.js?v=32';
import {
    generateKick, generateSnare, generateHH, generateTom,
    generateClap, generateRim, generateShaker, generateCrash,
    generateRide, generatePerc
} from './generators.js?v=32';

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

    // Мягкий лимитер на выходе защищает от пиков (CRASH/KICK) и не даёт iOS приглушать общую громкость
    const limiter = state.audioCtx.createDynamicsCompressor();
    limiter.threshold.value = -1.5;
    limiter.knee.value = 3.0;
    limiter.ratio.value = 12.0;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.08;

    state.masterGain.connect(limiter);
    limiter.connect(state.audioCtx.destination);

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
    if (state.masterGain && Math.abs(state.masterGain.gain.value - state.volume) > 0.001) {
        state.masterGain.gain.setValueAtTime(state.volume, state.audioCtx.currentTime);
    }

    const isPb = !!(opts && opts.isPlayback);
    const isBridgePad = !!(state.bridgePads && state.bridgePads[padIndex]);
    const isHoldTogglePad = !!(state.holdPads && state.holdPads[padIndex]);

    if (!isPb) {
        const isHoldRunning = isHoldTogglePad && (
            state.activeSources[padIndex] ||
            hasSyncedHoldRetrig(padIndex)
        );
        // Если у пэда включён режим HOLD и он уже играет/долбит ретриг — повторный тап выключает его
        if (isHoldRunning && !(opts && opts._fromHoldRetrig)) {
            stopHoldPad(padIndex);
            return 0;
        }
        if (state.activeSources[padIndex]) {
            try { state.activeSources[padIndex].stop(); } catch(e) {}
            state.activeSources[padIndex] = null;
        }
        if (isBridgePad) {
            for (let b = 0; b < 16; b++) {
                if (b !== padIndex && state.bridgePads[b] && state.activeSources[b]) {
                    try { state.activeSources[b].stop(); } catch(e) {}
                    state.activeSources[b] = null;
                }
            }
        }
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
    const isHoldMode = !!(state.holdPads && state.holdPads[padIndex]);
    const retrigMode = (state.retrigPads && state.retrigPads[padIndex]) || 'off';
    if (isHoldMode && retrigMode === 'off') {
        if (!isPb || (opts && typeof opts.holdDuration === 'number' && opts.holdDuration > 0)) {
            source.loop = true;
        }
    }
    // Если на HOLD-пэде включён Retrig — запускаем залипающий таймер ретрига до повторного нажатия
    if (!isPb && isHoldMode && retrigMode !== 'off' && !(opts && opts._fromHoldRetrig)) {
        if (!state.holdRetrigTimers) state.holdRetrigTimers = {};
        if (state.holdRetrigTimers[padIndex]) {
            clearTimeout(state.holdRetrigTimers[padIndex]);
            state.holdRetrigTimers[padIndex] = null;
        }
        const multMap = { '1/1': 8, '1/2': 4, '1/4': 2, '1/8': 1, '1/16': 0.5, '1/32': 0.25 };
        const tickHoldRetrig = () => {
            if (!state.holdRetrigTimers || !state.holdRetrigTimers[padIndex]) return;
            const curMode = (state.retrigPads && state.retrigPads[padIndex]) || 'off';
            const mult = multMap[curMode] || 0;
            if (!mult || !(state.holdPads && state.holdPads[padIndex])) {
                state.holdRetrigTimers[padIndex] = null;
                return;
            }
            playPad(padIndex, undefined, { _fromHoldRetrig: true });
            const stepMs = (60000 / (state.bpm || 90)) / mult;
            state.holdRetrigTimers[padIndex] = setTimeout(tickHoldRetrig, Math.max(15, stepMs));
        };
        const initMult = multMap[retrigMode] || 0;
        if (initMult > 0) {
            const stepMs = (60000 / (state.bpm || 90)) / initMult;
            state.holdRetrigTimers[padIndex] = setTimeout(tickHoldRetrig, Math.max(15, stepMs));
        }
    }

    const clampedGain = Math.max(0, Math.min(1, padGain));
    const gainNode = state.audioCtx.createGain();
    gainNode.gain.setValueAtTime(clampedGain, state.audioCtx.currentTime);
    source.connect(gainNode);
    const fxOverride = (opts && opts.fx) ? opts.fx : null;
    const cleanupFx = connectPadWithFx(state.audioCtx, gainNode, state.masterGain, padIndex, fxOverride);

    const isImmediate = !(typeof time === 'number' && time > 0);
    const when = isImmediate ? state.audioCtx.currentTime : time;

    if (isPb) {
        if (!state.playbackPadSources) state.playbackPadSources = {};
        if (state.playbackPadSources[padIndex]) {
            try { state.playbackPadSources[padIndex].stop(when); } catch(e) {}
        }
        if (isBridgePad) {
            for (let b = 0; b < 16; b++) {
                if (b !== padIndex && state.bridgePads[b] && state.playbackPadSources[b]) {
                    try { state.playbackPadSources[b].stop(when); } catch(e) {}
                    state.playbackPadSources[b] = null;
                }
            }
        }
        state.playbackPadSources[padIndex] = source;
        if (!state.playbackSources) state.playbackSources = [];
        state.playbackSources.push(source);
        if (opts && typeof opts.holdDuration === 'number' && opts.holdDuration > 0) {
            const stopAt = when + opts.holdDuration;
            gainNode.gain.setValueAtTime(clampedGain, Math.max(when, stopAt - 0.015));
            gainNode.gain.linearRampToValueAtTime(0.0001, stopAt);
            try { source.stop(stopAt + 0.005); } catch(e) {}
        }
    } else {
        state.activeSources[padIndex] = source;
        if (!state.activePadGains) state.activePadGains = {};
        state.activePadGains[padIndex] = gainNode;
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
            if (state.activePadGains) state.activePadGains[padIndex] = null;
        }
        try { gainNode.disconnect(); } catch(e) {}
        cleanupFx();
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
        const recEv = {
            padIndex: padIndex,
            sampleIndex: sampleIndex,
            padPitch: padPitch,
            globalPitchShift: globalPitch,
            gain: padGain,
            reverse: useReverse,
            fx: state.fxPads && state.fxPads[padIndex] ? { ...state.fxPads[padIndex] } : null,
            time: evTime,
            _startAudioTime: when
        };
        state.recordedEvents.push(recEv);
        if (!state.activeRecordEvents) state.activeRecordEvents = {};
        state.activeRecordEvents[padIndex] = recEv;
    }
    if (!isPb && isHoldMode) {
        updateModeBadges();
    }
    return buffer.duration / source.playbackRate.value;
}

export function stopAllSources() {
    document.querySelectorAll('.pad.pad-hold-playing').forEach(p => p.classList.remove('pad-hold-playing'));
    clearAllSyncedRetrigs();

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

export function stopHoldPad(padIndex) {
    unregisterSyncedRetrig('hold-' + padIndex);
    const padEl = document.querySelector('.pad[data-pad="' + padIndex + '"]');
    if (padEl) {
        padEl.classList.remove('active');
        padEl.classList.remove('pad-hold-playing');
    }
    if (!state.audioCtx) return;
    const now = state.audioCtx.currentTime;
    const src = state.activeSources && state.activeSources[padIndex];
    const g = state.activePadGains && state.activePadGains[padIndex];
    if (g) {
        try {
            g.gain.cancelScheduledValues(now);
            g.gain.setValueAtTime(g.gain.value, now);
            g.gain.linearRampToValueAtTime(0.0001, now + 0.015);
        } catch(e) {}
    }
    if (src) {
        try { src.loop = false; src.stop(now + 0.02); } catch(e) {}
        state.activeSources[padIndex] = null;
    }
    if (state.activeRecordEvents && state.activeRecordEvents[padIndex]) {
        const ev = state.activeRecordEvents[padIndex];
        if (ev._startAudioTime != null) {
            ev.holdDuration = Math.max(0.03, now - ev._startAudioTime);
        }
        state.activeRecordEvents[padIndex] = null;
    }
}

export function releasePad(padIndex) {
    // Latch HOLD: отпускание пальца не выключает зацикленный через HOLD пэд
}
