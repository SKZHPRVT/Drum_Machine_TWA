// ============ ВНУТРЕННИЙ PIANO ROLL (🎹) И STEP SEQUENCER (SEQ) ДЛЯ КАЖДОГО ПЭДА ============
import { state } from '../state.js?v=109';
import { playPad, initAudio } from '../audio/engine.js?v=109';
import { getPadLabel } from './pads.js?v=109';
import { saveCurrentPreset } from './persist.js?v=109';

const SEQ_STORAGE_KEY = 'drummachine_seq_v2';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
function semitoneToNoteLabel(semi) {
    const midi = 60 + semi; // 0 -> C4
    const name = NOTE_NAMES[((midi % 12) + 12) % 12];
    const oct = Math.floor(midi / 12) - 1;
    return name + oct;
}

export function ensureSequencerState() {
    if (!state.seqData || typeof state.seqData !== 'object') {
        state.seqData = {
            stepsPerPad: Array(16).fill(8), // 8 (полтакта), 16 (1 такт) или 32 (2 такта) для каждого пэда
            grid: Array.from({ length: 16 }, () => Array(32).fill(false)),
            piano: Array.from({ length: 16 }, () => ({}))
        };
    }
    if (!Array.isArray(state.seqData.stepsPerPad) || state.seqData.stepsPerPad.length !== 16) {
        const fallback = [8, 16, 32].includes(state.seqData.stepsCount) ? state.seqData.stepsCount : 8;
        state.seqData.stepsPerPad = Array(16).fill(fallback);
    }
    if (!Array.isArray(state.seqData.grid) || state.seqData.grid.length !== 16) {
        state.seqData.grid = Array.from({ length: 16 }, () => Array(32).fill(false));
    } else {
        for (let p = 0; p < 16; p++) {
            if (!Array.isArray(state.seqData.grid[p])) state.seqData.grid[p] = Array(32).fill(false);
            while (state.seqData.grid[p].length < 32) state.seqData.grid[p].push(false);
        }
    }
    if (!Array.isArray(state.seqData.piano) || state.seqData.piano.length !== 16) {
        state.seqData.piano = Array.from({ length: 16 }, () => ({}));
    } else {
        for (let p = 0; p < 16; p++) {
            if (!state.seqData.piano[p] || typeof state.seqData.piano[p] !== 'object') {
                state.seqData.piano[p] = {};
            }
        }
    }
    for (let p = 0; p < 16; p++) {
        const hasGrid = Array.isArray(state.seqData.grid[p]) && state.seqData.grid[p].some(Boolean);
        const hasPiano = state.seqData.piano[p] && Object.keys(state.seqData.piano[p]).some(k => state.seqData.piano[p][k]);
        if (!hasGrid && !hasPiano) {
            state.seqData.stepsPerPad[p] = 8;
        }
    }
}

export function getBankSeqSnapshot() {
    ensureSequencerState();
    return JSON.parse(JSON.stringify(state.seqData));
}

export function applyBankSeqSnapshot(snap) {
    if (snap && typeof snap === 'object') {
        state.seqData = JSON.parse(JSON.stringify(snap));
    } else {
        state.seqData = {
            stepsPerPad: Array(16).fill(8),
            grid: Array.from({ length: 16 }, () => Array(32).fill(false)),
            piano: Array.from({ length: 16 }, () => ({}))
        };
    }
    ensureSequencerState();
    if (window.__updateModeBadgesFn) window.__updateModeBadgesFn();
}

function getBankSeqStorageKey(bankIdx) {
    const idx = Number.isInteger(bankIdx) ? bankIdx : (state.currentPreset || 0);
    return 'drummachine_seq_bank_' + idx;
}

export function saveSequencerToStorage() {
    try {
        ensureSequencerState();
        const snap = JSON.stringify(state.seqData);
        localStorage.setItem(getBankSeqStorageKey(state.currentPreset), snap);
        if (state.presets && state.presets[state.currentPreset]) {
            state.presets[state.currentPreset].seq = JSON.parse(snap);
        }
        saveCurrentPreset();
    } catch (e) {}
}

export function loadSequencerFromStorage(bankIdx) {
    const idx = Number.isInteger(bankIdx) ? bankIdx : (state.currentPreset || 0);
    let loaded = null;
    try {
        const raw = localStorage.getItem(getBankSeqStorageKey(idx)) || (idx === 0 ? localStorage.getItem(SEQ_STORAGE_KEY) : null);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                loaded = parsed;
            }
        }
    } catch (e) {}
    applyBankSeqSnapshot(loaded);
}

export function getPadStepsCount(padIndex) {
    ensureSequencerState();
    const val = state.seqData.stepsPerPad[padIndex];
    return (val === 16 || val === 32) ? val : 8;
}

/**
 * Возвращает прописанные события внутри пэда:
 * приоритет у нот из Piano Roll (если на шаге есть ноты), плюс шаги из SEQ (с semi = 0).
 */
export function getPadPatternEvents(padIndex) {
    ensureSequencerState();
    const steps = getPadStepsCount(padIndex);
    const pMap = state.seqData.piano[padIndex] || {};
    const gridRow = state.seqData.grid[padIndex] || [];
    const list = [];

    for (let s = 0; s < steps; s++) {
        let hasPianoOnStep = false;
        for (let semi = -36; semi <= 36; semi++) {
            if (pMap[s + '_' + semi]) {
                list.push({ step: s, semi });
                hasPianoOnStep = true;
            }
        }
        if (!hasPianoOnStep && gridRow[s]) {
            list.push({ step: s, semi: 0 });
        }
    }
    return list;
}

export function getPadSeqBadgeLabel(padIndex) {
    ensureSequencerState();
    const steps = getPadStepsCount(padIndex);
    const pMap = state.seqData.piano[padIndex] || {};
    const gridRow = state.seqData.grid[padIndex] || [];
    let hasPiano = false;
    let hasGrid = false;

    for (let s = 0; s < steps; s++) {
        if (gridRow[s]) hasGrid = true;
        for (let semi = -36; semi <= 36; semi++) {
            if (pMap[s + '_' + semi]) {
                hasPiano = true;
                break;
            }
        }
    }
    if (hasPiano && hasGrid) return 'ROLL';
    if (hasPiano) return 'ROLL';
    if (hasGrid) return 'SEQ';
    return '';
}

export function hasPadPattern(padIndex) {
    return getPadPatternEvents(padIndex).length > 0;
}

export function getPadPatternDurationSec(padIndex) {
    const steps = getPadStepsCount(padIndex);
    const beatSec = 60 / (state.bpm || 90);
    // Базовый шаг сетки = 1/16 (beatSec / 4). При выборе RETRIG на пэде шаг ускоряется или замедляется:
    const retrig = (state.retrigPads && state.retrigPads[padIndex]) || 'off';
    const stepMultMap = {
        '1/1': 4,      // в 4 раза медленнее
        '1/2': 2,      // в 2 раза медленнее
        '1/4': 1.5,    // в 1.5 раза медленнее
        'off': 1,      // нормальная скорость (1 шаг = 1/16)
        '1/8': 0.75,   // быстрее (триольный темп)
        '1/16': 0.5,   // в 2 раза быстрее
        '1/32': 0.25   // в 4 раза быстрее
    };
    const mult = stepMultMap[retrig] || 1;
    const stepDur = (beatSec / 4) * mult;
    return steps * stepDur;
}

/**
 * Проигрывает прописанную внутри пэда мелодию или ритм-рисунок в такт BPM
 */
export function triggerPadSequence(padIndex, startTime, opts = {}) {
    if (!state.audioCtx) initAudio();
    const ctx = state.audioCtx;
    if (!ctx) return 0;

    const events = getPadPatternEvents(padIndex);
    if (events.length === 0) return 0;

    const steps = getPadStepsCount(padIndex);
    const totalDur = getPadPatternDurationSec(padIndex);
    const stepDur = totalDur / steps;
    const t0 = (typeof startTime === 'number' && startTime > 0) ? startTime : ctx.currentTime;
    const basePitch = (opts && opts.padPitch !== undefined)
        ? opts.padPitch
        : ((state.currentPitches && state.currentPitches[padIndex]) || 0);

    // Останавливаем предыдущую запущенную фразу этого же пэда, если она ещё идёт
    stopPadSequence(padIndex);
    if (!state.padSeqTimers) state.padSeqTimers = {};
    state.padSeqTimers[padIndex] = [];

    const baseStart = (typeof startTime === 'number' && startTime > ctx.currentTime) ? startTime : (ctx.currentTime + 0.004);
    const patternEndTime = baseStart + totalDur;
    const isPianoMode = !!(state.seqData && state.seqData.piano && state.seqData.piano[padIndex] && Object.keys(state.seqData.piano[padIndex]).length > 0);

    events.forEach((ev, idxInSeq) => {
        const isStepZero = (ev.step === 0 && !(typeof startTime === 'number' && startTime > ctx.currentTime + 0.01));
        const hitTime = baseStart + ev.step * stepDur;
        const nextEv = events[idxInSeq + 1];
        // Для Piano Roll (и монофонических фраз) обрезаем звук в ноль перед следующей нотой или по окончании последней ноты!
        let cutAtTime = 0;
        if (isPianoMode) {
            cutAtTime = nextEv ? (baseStart + nextEv.step * stepDur) : patternEndTime;
        }
        playPad(padIndex, isStepZero ? undefined : hitTime, {
            ...opts,
            padPitch: basePitch + ev.semi,
            _fromPadSeq: true,
            _seqIndex: idxInSeq,
            _seqCutAt: cutAtTime
        });

        // Визуальная вспышка пэда на каждом ударе фразы
        const delayMs = isStepZero ? 0 : Math.max(0, (hitTime - ctx.currentTime) * 1000);
        const tOn = setTimeout(() => {
            const padEl = document.querySelector('.pad[data-pad="' + padIndex + '"]');
            if (padEl) {
                padEl.classList.add('active');
                const tOff = setTimeout(() => padEl.classList.remove('active'), 75);
                if (state.padSeqTimers && state.padSeqTimers[padIndex]) {
                    state.padSeqTimers[padIndex].push(tOff);
                }
            }
        }, delayMs);
        state.padSeqTimers[padIndex].push(tOn);
    });

    return totalDur;
}

export function stopPadSequence(padIndex) {
    if (state.padSeqTimers && state.padSeqTimers[padIndex]) {
        state.padSeqTimers[padIndex].forEach(t => clearTimeout(t));
        state.padSeqTimers[padIndex] = [];
    }
    if (state.activePadSeqSources && state.activePadSeqSources[padIndex]) {
        const now = state.audioCtx ? state.audioCtx.currentTime : 0;
        state.activePadSeqSources[padIndex].forEach(item => {
            try {
                if (item && item.gain && state.audioCtx) {
                    item.gain.gain.cancelScheduledValues(now);
                    item.gain.gain.setValueAtTime(0.0001, now);
                }
                const src = (item && item.source) ? item.source : item;
                if (src && src.stop) src.stop(now);
            } catch (e) {}
        });
        state.activePadSeqSources[padIndex] = [];
    }
}

export function stopAllPadSequences() {
    if (state.padSeqTimers) {
        for (const k in state.padSeqTimers) {
            stopPadSequence(k);
        }
    }
}

export function renderSequencerPanel() {
    const panel = document.getElementById('seqPanel');
    if (!panel) return;
    if (state.padMode !== 'seq' && state.padMode !== 'piano') {
        panel.innerHTML = '';
        panel.classList.remove('visible');
        return;
    }

    ensureSequencerState();
    const isPiano = state.padMode === 'piano';
    if (state.fxSelectedPad == null) state.fxSelectedPad = 0;
    const targetPad = state.fxSelectedPad;
    const stepsCount = getPadStepsCount(targetPad);

    const padSi = state.currentLayout ? state.currentLayout[targetPad] : targetPad;
    const padTitle = 'PAD ' + (targetPad + 1) + ' (' + getPadLabel(padSi) + ')';

    if (typeof state.pianoOctaveShift !== 'number') state.pianoOctaveShift = 0;
    const pOct = state.pianoOctaveShift;
    const pOctLabel = (pOct > 0 ? '+' + pOct : String(pOct)) + ' OCT';

    let html = `
        <div class="fx-header">
            <div class="fx-header-actions">
                <span class="fx-title">${isPiano ? 'ROLL · ' + padTitle : 'SEQ · ' + padTitle}</span>
            </div>
            <div class="fx-header-actions">
                ${isPiano ? `<button class="fx-reset-btn" id="rollOctDownBtn" type="button">OCT −</button><span class="fx-val">${pOctLabel}</span><button class="fx-reset-btn" id="rollOctUpBtn" type="button">OCT +</button>` : ''}
                <button class="fx-reset-btn" id="seqStepsToggleBtn" type="button">${stepsCount === 8 ? '8 ШАГОВ' : (stepsCount === 16 ? '16 ШАГОВ' : '32 ШАГА')}</button>
                <button class="fx-reset-btn" id="seqPreviewBtn" type="button">▶ Тест</button>
                <button class="fx-reset-btn" id="seqClearBtn" type="button">Сброс</button>
                <button class="fx-close-btn" id="seqCloseBtn" type="button">✕</button>
            </div>
        </div>
    `;

    if (!isPiano) {
        // ============ SEQ: ГОРИЗОНТАЛЬНАЯ ДОРОЖКА РИТМИКИ ДЛЯ ВЫБРАННОГО ПЭДА ============
        html += `<div class="seq-scroll-wrap"><div class="seq-table" style="--seq-cols:${stepsCount}">
            <div class="seq-row">
                <button class="seq-row-label" data-seq-audition="${targetPad}" type="button">${targetPad + 1}. ${getPadLabel(padSi)}</button>
                <div class="seq-cells">`;
        for (let s = 0; s < stepsCount; s++) {
            const on = !!state.seqData.grid[targetPad][s];
            const beatAlt = (s % 4 === 0) ? 'beat-downbeat' : (Math.floor(s / 4) % 2 === 1 ? 'beat-alt' : '');
            html += `<button class="seq-cell seq-cell-tall ${on ? 'on' : ''} ${beatAlt}" data-seq-step="${s}" type="button">${s + 1}</button>`;
        }
        html += `</div></div></div></div>`;
    } else {
        // ============ PIANO ROLL: 24 НОТЫ (2 ОКТАВЫ) СО СДВИГОМ ОКТАВ ДЛЯ ВЫБРАННОГО ПЭДА ============
        const pMap = state.seqData.piano[targetPad] || {};
        const baseOctSemi = pOct * 12 - 12; // 24 ноты: от baseOctSemi + 23 до baseOctSemi
        html += `<div class="seq-scroll-wrap"><div class="seq-table" style="--seq-cols:${stepsCount}">`;
        for (let semi = baseOctSemi + 23; semi >= baseOctSemi; semi--) {
            const noteName = semitoneToNoteLabel(semi);
            const isSharp = noteName.includes('#');
            const isRoot = (semi % 12 === 0);
            html += `<div class="seq-row">
                <button class="seq-row-label piano-key ${isSharp ? 'black-key' : 'white-key'} ${isRoot ? 'root-key' : ''}" data-piano-audition="${semi}" type="button">${noteName}</button>
                <div class="seq-cells">`;
            for (let s = 0; s < stepsCount; s++) {
                const on = !!pMap[s + '_' + semi];
                const beatAlt = Math.floor(s / 4) % 2 === 1 ? 'beat-alt' : '';
                html += `<button class="seq-cell ${on ? 'on' : ''} ${beatAlt}" data-piano-semi="${semi}" data-seq-step="${s}" type="button"></button>`;
            }
            html += `</div></div>`;
        }
        html += `</div></div>`;
    }

    panel.innerHTML = html;
    panel.classList.add('visible');

    if (isPiano) {
        const scrollWrap = panel.querySelector('.seq-scroll-wrap');
        const rootKey = panel.querySelector('.root-key');
        if (scrollWrap && rootKey) {
            scrollWrap.scrollTop = Math.max(0, rootKey.offsetTop - scrollWrap.clientHeight / 2 + 12);
        }
    }

    panel.querySelector('#seqCloseBtn').addEventListener('click', () => {
        if (window.__setPadModeFn) window.__setPadModeFn(null);
    });
    const octDownBtn = panel.querySelector('#rollOctDownBtn');
    const octUpBtn = panel.querySelector('#rollOctUpBtn');
    if (octDownBtn) {
        octDownBtn.addEventListener('click', () => {
            state.pianoOctaveShift = Math.max(-2, (state.pianoOctaveShift || 0) - 1);
            renderSequencerPanel();
        });
    }
    if (octUpBtn) {
        octUpBtn.addEventListener('click', () => {
            state.pianoOctaveShift = Math.min(2, (state.pianoOctaveShift || 0) + 1);
            renderSequencerPanel();
        });
    }
    panel.querySelector('#seqStepsToggleBtn').addEventListener('click', () => {
        const order = [8, 16, 32]; state.seqData.stepsPerPad[targetPad] = order[(order.indexOf(stepsCount) + 1) % order.length];
        saveSequencerToStorage();
        renderSequencerPanel();
        if (window.__updateModeBadgesFn) window.__updateModeBadgesFn();
    });
    panel.querySelector('#seqPreviewBtn').addEventListener('click', () => {
        if (!state.audioCtx) initAudio();
        triggerPadSequence(targetPad);
    });
    panel.querySelector('#seqClearBtn').addEventListener('click', () => {
        if (!isPiano) {
            state.seqData.grid[targetPad] = Array(32).fill(false);
        } else {
            state.seqData.piano[targetPad] = {};
        }
        state.seqData.stepsPerPad[targetPad] = 8;
        saveSequencerToStorage();
        renderSequencerPanel();
        if (window.__updateModeBadgesFn) window.__updateModeBadgesFn();
    });

    if (!isPiano) {
        panel.querySelector('[data-seq-audition]').addEventListener('click', () => {
            if (!state.audioCtx) initAudio();
            playPad(targetPad, undefined, { _fromPadSeq: true });
        });
        panel.querySelectorAll('.seq-cell[data-seq-step]').forEach(cell => {
            cell.addEventListener('click', () => {
                if (!state.audioCtx) initAudio();
                const s = parseInt(cell.dataset.seqStep, 10);
                const next = !state.seqData.grid[targetPad][s];
                state.seqData.grid[targetPad][s] = next;
                cell.classList.toggle('on', next);
                if (next) playPad(targetPad, undefined, { _fromPadSeq: true });
                saveSequencerToStorage();
                if (window.__updateModeBadgesFn) window.__updateModeBadgesFn();
            });
        });
    } else {
        panel.querySelectorAll('[data-piano-audition]').forEach(btn => {
            btn.addEventListener('click', () => {
                if (!state.audioCtx) initAudio();
                const semi = parseInt(btn.dataset.pianoAudition, 10);
                const basePitch = (state.currentPitches && state.currentPitches[targetPad]) || 0;
                playPad(targetPad, undefined, { padPitch: basePitch + semi, _fromPadSeq: true });
            });
        });
        panel.querySelectorAll('.seq-cell[data-piano-semi]').forEach(cell => {
            cell.addEventListener('click', () => {
                if (!state.audioCtx) initAudio();
                const semi = parseInt(cell.dataset.pianoSemi, 10);
                const s = parseInt(cell.dataset.seqStep, 10);
                const key = s + '_' + semi;
                const pMap = state.seqData.piano[targetPad];
                const next = !pMap[key];
                if (next) {
                    pMap[key] = true;
                    const basePitch = (state.currentPitches && state.currentPitches[targetPad]) || 0;
                    playPad(targetPad, undefined, { padPitch: basePitch + semi, _fromPadSeq: true });
                } else {
                    delete pMap[key];
                }
                cell.classList.toggle('on', next);
                saveSequencerToStorage();
                if (window.__updateModeBadgesFn) window.__updateModeBadgesFn();
            });
        });
    }
}

state._seqHooks = {
    getPadSeqBadgeLabel,
    getBankSeqSnapshot,
    applyBankSeqSnapshot,
    hasPadPattern,
    triggerPadSequence,
    stopPadSequence,
    stopAllPadSequences,
    getPadPatternDurationSec
};
