// ============ ЕДИНЫЙ МАСТЕР-КЛОК (БЕЗ ДРЕЙФА И СЪЕЗЖАНИЯ РИТМА) ============
import { state } from '../state.js?v=149';
import { playPad } from './engine.js?v=149';

const LOOKAHEAD_MS = 12;
const SCHEDULE_AHEAD_SEC = 0.035;

const MULT_MAP = {
    '1/1': 8,
    '1/2': 4,
    '1/4': 2,
    '1/8': 1,
    '1/16': 0.5,
    '1/32': 0.25
};

let clockTimer = null;
let anchorTime = 0;

// Map<key, { padIndex: number, isHold: boolean, nextTime: number }>
const activeRetrigEntries = new Map();

export function stopMasterClock() {
    if (clockTimer) {
        clearTimeout(clockTimer);
        clockTimer = null;
    }
    anchorTime = 0;
}

function getSampleDurationSec(padIndex) {
    const sampleIndex = state.currentLayout ? state.currentLayout[padIndex] : padIndex;
    const padPitch = (state.currentPitches && state.currentPitches[padIndex]) || 0;
    const globalPitch = state.globalPitchShift || 0;
    const rate = Math.pow(2, (padPitch + globalPitch) / 12);
    let buf = null;
    if (sampleIndex >= 16) {
        const cs = state.customSamples && state.customSamples[sampleIndex - 16];
        if (cs) buf = cs.buffer;
    } else {
        buf = state.sampleBuffers && state.sampleBuffers[sampleIndex];
    }
    if (!buf || !buf.duration) return 0;
    return buf.duration / Math.max(0.05, rate);
}

function getQuantizedSampleCycleSec(padIndex) {
    const beatSec = 60 / (state.bpm || 90);
    const barSec = beatSec * 4;
    const dur = getSampleDurationSec(padIndex);
    if (dur <= 0) return barSec;

    // Если сэмпл короткий (<= 1 доли), повторяем его раз в долю (1/4 такта) или полтакта (2 доли)
    if (dur <= beatSec * 1.15) return beatSec;
    if (dur <= beatSec * 2.25) return beatSec * 2;

    // Иначе выравниваем длину цикла по целому числу тактов (1, 2, 4, 8 тактов) в такт BPM
    const effectiveDur = Math.max(0, dur - beatSec * 0.65);
    let bars = Math.max(1, Math.floor(effectiveDur / barSec) + 1);
    if (bars === 3) bars = 4;
    else if (bars >= 5 && bars <= 7) bars = 8;
    return bars * barSec;
}

function getStepSec(padIndex, allowSampleCycle = false) {
    if (allowSampleCycle && state._seqHooks && state._seqHooks.hasPadPattern(padIndex)) {
        return state._seqHooks.getPadPatternDurationSec(padIndex);
    }
    const mode = (state.retrigPads && state.retrigPads[padIndex]) || 'off';
    const mult = MULT_MAP[mode] || 0;
    if (mult > 0) {
        return (60 / (state.bpm || 90)) / mult;
    }
    if (allowSampleCycle) {
        return getQuantizedSampleCycleSec(padIndex);
    }
    return 0;
}

function ensureClockStarted(ctx) {
    if (clockTimer) return;
    anchorTime = ctx.currentTime;

    const tick = () => {
        if (activeRetrigEntries.size === 0) {
            stopMasterClock();
            return;
        }
        const now = ctx.currentTime;

        activeRetrigEntries.forEach((entry, key) => {
            const padIdx = entry.padIndex;
            if (entry.isHold && !(state.holdPads && state.holdPads[padIdx])) {
                activeRetrigEntries.delete(key);
                return;
            }
            const stepSec = getStepSec(padIdx, entry.isHold);
            if (stepSec <= 0) {
                activeRetrigEntries.delete(key);
                return;
            }

            // Если поток браузера сильно тормознул и nextTime ушёл далеко в прошлое, подтягиваем к ближайшему узлу сетки
            if (entry.nextTime < now - stepSec) {
                const missed = Math.ceil((now - entry.nextTime) / stepSec);
                entry.nextTime += missed * stepSec;
            }

            while (entry.nextTime < now + SCHEDULE_AHEAD_SEC) {
                const playAt = Math.max(now, entry.nextTime);
                playPad(padIdx, playAt, { _fromHoldRetrig: true });
                entry.nextTime += stepSec;
            }
        });

        if (activeRetrigEntries.size === 0) {
            stopMasterClock();
            return;
        }
        clockTimer = setTimeout(tick, LOOKAHEAD_MS);
    };

    tick();
}

export function registerSyncedRetrig(key, padIndex, opts = {}) {
    const ctx = state.audioCtx;
    if (!ctx) return 0;
    const stepSec = getStepSec(padIndex, !!opts.isHold);
    if (stepSec <= 0) return 0;

    const hasRunningLoop = !!(state.isPlaying && state.playbackStartTime > 0);
    const hasExistingClock = activeRetrigEntries.size > 0;
    const now = ctx.currentTime;
    let firstNextTime;

    if (!hasExistingClock && !hasRunningLoop) {
        // Первый активный пэд задаёт опорную фазу и стартует мгновенно
        anchorTime = now;
        firstNextTime = anchorTime + stepSec;
    } else {
        // Опорная фаза берётся от играющего LOOP или первого HOLD-пэда
        const refOrigin = hasRunningLoop ? state.playbackStartTime : anchorTime;
        if (!hasExistingClock) anchorTime = refOrigin;

        const beatSec = 60 / (state.bpm || 90);
        // Округляем момент тапа к ближайшему узлу сетки (1/16 для ритма/ретрига или 1/8 для длинных циклов),
        // но первый удар звучит СРАЗУ без паузы, а следующий повтор встаёт железно в сетку!
        const snapGrid = (opts && opts.isPadSeq) ? (beatSec / 2) : Math.min(stepSec, beatSec / 4);
        const elapsed = Math.max(0, now - refOrigin);
        const nearestGridIndex = Math.round(elapsed / snapGrid);
        const snappedNow = refOrigin + nearestGridIndex * snapGrid;

        firstNextTime = snappedNow + stepSec;
        while (firstNextTime < now + stepSec * 0.5) {
            firstNextTime += stepSec;
        }
    }

    activeRetrigEntries.set(key, {
        padIndex,
        isHold: !!opts.isHold,
        nextTime: firstNextTime
    });
    ensureClockStarted(ctx);
    return 0; // Первый удар всегда без паузы!
}

export function unregisterSyncedRetrig(key) {
    activeRetrigEntries.delete(key);
    if (activeRetrigEntries.size === 0) {
        stopMasterClock();
    }
}

export function clearAllSyncedRetrigs() {
    activeRetrigEntries.clear();
    stopMasterClock();
}

export function hasSyncedHoldRetrig(padIndex) {
    return activeRetrigEntries.has('hold-' + padIndex);
}
