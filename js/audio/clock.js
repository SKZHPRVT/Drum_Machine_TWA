// ============ ЕДИНЫЙ МАСТЕР-КЛОК (BPM SYNC ДЛЯ RETRIG / HOLD / МЕТРОНОМА) ============
import { state } from '../state.js?v=27';
import { playPad } from './engine.js?v=27';

const LOOKAHEAD_MS = 20;
const SCHEDULE_AHEAD_SEC = 0.08;

// Количество 1/32 шагов на один удар для каждого режима retrig
const STEP_32_MAP = {
    '1/1': 32,
    '1/2': 16,
    '1/4': 8,
    '1/8': 4,
    '1/16': 2,
    '1/32': 1
};

let clockTimer = null;
let originTime = 0;
let lastScheduledTick = -1;

// Активные ретриги: Map<key, { padIndex: number, isHold: boolean, startTick: number }>
const activeRetrigEntries = new Map();

export function getClockOrigin() {
    return originTime;
}

export function resetClockIfIdle() {
    if (activeRetrigEntries.size === 0 && !state.metronomeOn && !state.isPlaying) {
        stopMasterClock();
    }
}

export function stopMasterClock() {
    if (clockTimer) {
        clearTimeout(clockTimer);
        clockTimer = null;
    }
    originTime = 0;
    lastScheduledTick = -1;
}

function ensureClockStarted(ctx) {
    if (clockTimer) return;
    originTime = ctx.currentTime + 0.01;
    lastScheduledTick = -1;

    const tick = () => {
        if (activeRetrigEntries.size === 0) {
            stopMasterClock();
            return;
        }
        const now = ctx.currentTime;
        const step32Sec = (60 / (state.bpm || 90)) / 8;
        const targetTick = Math.floor(((now + SCHEDULE_AHEAD_SEC) - originTime) / step32Sec);

        while (lastScheduledTick < targetTick) {
            lastScheduledTick += 1;
            const tickTime = originTime + lastScheduledTick * step32Sec;
            if (tickTime < now - 0.02) continue;

            activeRetrigEntries.forEach((entry) => {
                const padIdx = entry.padIndex;
                if (entry.isHold && !(state.holdPads && state.holdPads[padIdx])) return;
                const mode = (state.retrigPads && state.retrigPads[padIdx]) || 'off';
                const period = STEP_32_MAP[mode] || 0;
                if (period <= 0) return;

                // Проверяем попадание в глобальную сетку BPM (с выравниванием по первой доле)
                if (lastScheduledTick >= entry.startTick && (lastScheduledTick % period === 0)) {
                    // Пропускаем самый первый удар, если он уже прозвучал мгновенно при тапе
                    if (lastScheduledTick === entry.startTick && entry.skipFirst) {
                        entry.skipFirst = false;
                        return;
                    }
                    playPad(padIdx, tickTime, { _fromHoldRetrig: true });
                }
            });
        }

        clockTimer = setTimeout(tick, LOOKAHEAD_MS);
    };

    tick();
}

export function registerSyncedRetrig(key, padIndex, opts = {}) {
    const ctx = state.audioCtx;
    if (!ctx) return;
    const mode = (state.retrigPads && state.retrigPads[padIndex]) || 'off';
    const period = STEP_32_MAP[mode] || 0;
    if (period <= 0) return;

    ensureClockStarted(ctx);
    const step32Sec = (60 / (state.bpm || 90)) / 8;
    const currentTick = Math.max(0, Math.floor((ctx.currentTime - originTime) / step32Sec));

    // Если тап попал прямо в узел сетки (или рядом с ним), первый удар уже сыгран при нажатии — следующий строго по сетке
    const distToGrid = Math.abs((ctx.currentTime - originTime) - currentTick * step32Sec);
    const skipFirst = (currentTick % period === 0) && (distToGrid < step32Sec * 0.45);

    activeRetrigEntries.set(key, {
        padIndex,
        isHold: !!opts.isHold,
        startTick: currentTick,
        skipFirst
    });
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
