// ============ СТЕП-СЕКВЕНСОР (SEQ) И PIANO ROLL (🎹) ============
import { state } from '../state.js?v=64';
import { el } from '../dom.js?v=64';
import { playPad, initAudio } from '../audio/engine.js?v=64';
import { getPadLabel } from './pads.js?v=64';
import { saveClipsToStorage, renderClipsSandbox } from './transport.js?v=64';

const SEQ_STORAGE_KEY = 'drummachine_seq_v1';

// 25 нот от +12 (C5) до -12 (C3)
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
            stepsCount: 16, // 16 (1 такт) или 32 (2 такта)
            grid: Array.from({ length: 16 }, () => Array(32).fill(false)),
            piano: Array.from({ length: 16 }, () => ({})) // padIndex -> { "step_semi": true }
        };
    }
    if (state.seqData.stepsCount !== 16 && state.seqData.stepsCount !== 32) {
        state.seqData.stepsCount = 16;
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
}

export function saveSequencerToStorage() {
    try {
        ensureSequencerState();
        localStorage.setItem(SEQ_STORAGE_KEY, JSON.stringify(state.seqData));
    } catch (e) {}
}

export function loadSequencerFromStorage() {
    try {
        const raw = localStorage.getItem(SEQ_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                state.seqData = parsed;
            }
        }
    } catch (e) {}
    ensureSequencerState();
}

export function hasSequencerNotes() {
    ensureSequencerState();
    const steps = state.seqData.stepsCount || 16;
    for (let p = 0; p < 16; p++) {
        for (let s = 0; s < steps; s++) {
            if (state.seqData.grid[p][s]) return true;
        }
        const pMap = state.seqData.piano[p];
        if (pMap) {
            for (const k in pMap) {
                if (pMap[k]) {
                    const st = parseInt(k.split('_')[0], 10);
                    if (st < steps) return true;
                }
            }
        }
    }
    return false;
}

/**
 * Вызывается из транспортного планировщика для каждого 1-тактового окна (iterIndex)
 */
export function scheduleSequencerBar(iterIndex, barStartTime, barDuration) {
    if (!hasSequencerNotes()) return;
    ensureSequencerState();
    const totalSteps = state.seqData.stepsCount || 16; // 16 (1B) или 32 (2B)
    const totalBars = totalSteps / 16;
    const barInSeq = iterIndex % totalBars;
    const stepOffset = barInSeq * 16;
    const stepDur = barDuration / 16;

    for (let s = 0; s < 16; s++) {
        const globalStep = stepOffset + s;
        const playAt = barStartTime + s * stepDur;
        if (playAt < state.audioCtx.currentTime - 0.01) continue;

        // 1. Шаги из SEQ
        for (let p = 0; p < 16; p++) {
            if (state.seqData.grid[p][globalStep]) {
                playPad(p, playAt, { isPlayback: true });
                scheduleVisualFlash(p, playAt);
            }
            // 2. Ноты из Piano Roll для каждого пэда
            const pMap = state.seqData.piano[p];
            if (pMap) {
                for (let semi = -12; semi <= 12; semi++) {
                    if (pMap[globalStep + '_' + semi]) {
                        const basePitch = (state.currentPitches && state.currentPitches[p]) || 0;
                        playPad(p, playAt, {
                            padPitch: basePitch + semi,
                            isPlayback: true
                        });
                        scheduleVisualFlash(p, playAt);
                    }
                }
            }
        }

        // Подсветка бегущего плейхеда в открытой сетке SEQ / Piano Roll
        const delayMs = Math.max(0, (playAt - state.audioCtx.currentTime) * 1000);
        const tHead = setTimeout(() => {
            if (!state.isPlaying) return;
            document.querySelectorAll('.seq-step-col-active').forEach(el => el.classList.remove('seq-step-col-active'));
            document.querySelectorAll('[data-seq-step="' + globalStep + '"]').forEach(el => el.classList.add('seq-step-col-active'));
        }, delayMs);
        if (state.playbackVisualTimers) state.playbackVisualTimers.push(tHead);
    }
}

function scheduleVisualFlash(padIndex, playAt) {
    const delayMs = Math.max(0, (playAt - state.audioCtx.currentTime) * 1000);
    const tOn = setTimeout(() => {
        if (!state.isPlaying) return;
        const pad = document.querySelector('.pad[data-pad="' + padIndex + '"]');
        if (pad) {
            pad.classList.add('active');
            const tOff = setTimeout(() => pad.classList.remove('active'), 80);
            if (state.playbackVisualTimers) state.playbackVisualTimers.push(tOff);
        }
    }, delayMs);
    if (state.playbackVisualTimers) state.playbackVisualTimers.push(tOn);
}

function exportPatternToSandboxClip() {
    ensureSequencerState();
    if (!hasSequencerNotes()) return;
    const totalSteps = state.seqData.stepsCount || 16;
    const bars = totalSteps / 16;
    const barSec = (60 / (state.bpm || 90)) * 4;
    const stepDur = barSec / 16;
    const events = [];

    for (let s = 0; s < totalSteps; s++) {
        const t = s * stepDur;
        for (let p = 0; p < 16; p++) {
            const sampleIndex = state.currentLayout[p];
            const basePitch = (state.currentPitches && state.currentPitches[p]) || 0;
            const gain = ((state.currentGains && state.currentGains[p] !== undefined) ? state.currentGains[p] : 100) / 100;
            const reverse = !!(state.reversePads && state.reversePads[p]);
            const fx = state.fxPads && state.fxPads[p] ? { ...state.fxPads[p] } : null;

            if (state.seqData.grid[p][s]) {
                events.push({
                    padIndex: p,
                    sampleIndex,
                    padPitch: basePitch,
                    globalPitchShift: state.globalPitchShift || 0,
                    gain,
                    reverse,
                    fx,
                    time: t
                });
            }
            const pMap = state.seqData.piano[p];
            if (pMap) {
                for (let semi = -12; semi <= 12; semi++) {
                    if (pMap[s + '_' + semi]) {
                        events.push({
                            padIndex: p,
                            sampleIndex,
                            padPitch: basePitch + semi,
                            globalPitchShift: state.globalPitchShift || 0,
                            gain,
                            reverse,
                            fx,
                            time: t
                        });
                    }
                }
            }
        }
    }

    if (events.length === 0) return;
    if (!Array.isArray(state.clips)) state.clips = [];
    state.clipCounter = (state.clipCounter || 0) + 1;
    state.clips.push({
        id: state.clipCounter,
        name: (state.padMode === 'piano' ? 'MELODY ' : 'SEQ ') + state.clipCounter,
        bars,
        cycleMult: 1,
        duration: bars * barSec,
        enabled: true,
        events: events.sort((a, b) => a.time - b.time)
    });
    saveClipsToStorage();
    renderClipsSandbox();
    if (el.playBtn) el.playBtn.disabled = false;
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
    const stepsCount = state.seqData.stepsCount || 16;
    const isPiano = state.padMode === 'piano';
    const targetPad = state.fxSelectedPad != null ? state.fxSelectedPad : 0;
    if (state.fxSelectedPad == null) state.fxSelectedPad = 0;

    const padSi = state.currentLayout ? state.currentLayout[targetPad] : targetPad;
    const padTitle = 'PAD ' + (targetPad + 1) + ' (' + getPadLabel(padSi) + ')';

    // Шапка панели (общая для SEQ и Piano Roll)
    let html = `
        <div class="fx-header">
            <div class="fx-header-actions">
                <span class="fx-title">${isPiano ? '🎹 ' + padTitle : 'SEQ · ' + stepsCount + ' STEPS'}</span>
            </div>
            <div class="fx-header-actions">
                <button class="fx-reset-btn" id="seqStepsToggleBtn" type="button">${stepsCount === 16 ? '16 ШАГОВ' : '32 ШАГА'}</button>
                <button class="fx-reset-btn" id="seqToClipBtn" type="button">+ В клип</button>
                <button class="fx-reset-btn" id="seqClearBtn" type="button">Очистить</button>
                <button class="fx-close-btn" id="seqCloseBtn" type="button">✕</button>
            </div>
        </div>
    `;

    if (!isPiano) {
        // ============ СТЕП-СЕКВЕНСОР (16 ПЭДОВ × 16/32 ШАГА) ============
        html += `<div class="seq-scroll-wrap"><div class="seq-table" style="--seq-cols:${stepsCount}">`;
        for (let p = 0; p < 16; p++) {
            const si = state.currentLayout ? state.currentLayout[p] : p;
            const lbl = getPadLabel(si);
            html += `<div class="seq-row">
                <button class="seq-row-label" data-seq-audition="${p}" type="button">${p + 1}. ${lbl}</button>
                <div class="seq-cells">`;
            for (let s = 0; s < stepsCount; s++) {
                const on = !!state.seqData.grid[p][s];
                const beatAlt = Math.floor(s / 4) % 2 === 1 ? 'beat-alt' : '';
                html += `<button class="seq-cell ${on ? 'on' : ''} ${beatAlt}" data-seq-pad="${p}" data-seq-step="${s}" type="button"></button>`;
            }
            html += `</div></div>`;
        }
        html += `</div></div>`;
    } else {
        // ============ PIANO ROLL (25 НОТ +12..-12 × 16/32 ШАГА ДЛЯ ВЫБРАННОГО ПЭДА) ============
        const pMap = state.seqData.piano[targetPad] || {};
        html += `<div class="seq-scroll-wrap"><div class="seq-table" style="--seq-cols:${stepsCount}">`;
        for (let semi = 12; semi >= -12; semi--) {
            const noteName = semitoneToNoteLabel(semi);
            const isSharp = noteName.includes('#');
            const isRoot = semi === 0;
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

    // Автопрокрутка Piano Roll к центральной ноте C4 (0 полутонов) при открытии
    if (isPiano) {
        const scrollWrap = panel.querySelector('.seq-scroll-wrap');
        const rootKey = panel.querySelector('.root-key');
        if (scrollWrap && rootKey) {
            scrollWrap.scrollTop = Math.max(0, rootKey.offsetTop - scrollWrap.clientHeight / 2 + 12);
        }
    }

    const syncPlayBtnState = () => {
        if (!state.isPlaying && el.playBtn) {
            const hasClips = Array.isArray(state.clips) && state.clips.some(c => c.enabled);
            el.playBtn.disabled = !(hasClips || hasSequencerNotes());
        }
    };
    syncPlayBtnState();

    panel.querySelector('#seqCloseBtn').addEventListener('click', () => {
        if (window.__setPadModeFn) window.__setPadModeFn(null);
    });
    panel.querySelector('#seqStepsToggleBtn').addEventListener('click', () => {
        state.seqData.stepsCount = (state.seqData.stepsCount === 16) ? 32 : 16;
        saveSequencerToStorage();
        renderSequencerPanel();
        syncPlayBtnState();
    });
    panel.querySelector('#seqToClipBtn').addEventListener('click', () => {
        exportPatternToSandboxClip();
    });
    panel.querySelector('#seqClearBtn').addEventListener('click', () => {
        if (!isPiano) {
            state.seqData.grid = Array.from({ length: 16 }, () => Array(32).fill(false));
        } else {
            state.seqData.piano[targetPad] = {};
        }
        saveSequencerToStorage();
        renderSequencerPanel();
        syncPlayBtnState();
    });

    if (!isPiano) {
        panel.querySelectorAll('[data-seq-audition]').forEach(btn => {
            btn.addEventListener('click', () => {
                if (!state.audioCtx) initAudio();
                const p = parseInt(btn.dataset.seqAudition, 10);
                playPad(p);
            });
        });
        panel.querySelectorAll('.seq-cell[data-seq-pad]').forEach(cell => {
            cell.addEventListener('click', () => {
                if (!state.audioCtx) initAudio();
                const p = parseInt(cell.dataset.seqPad, 10);
                const s = parseInt(cell.dataset.seqStep, 10);
                const next = !state.seqData.grid[p][s];
                state.seqData.grid[p][s] = next;
                cell.classList.toggle('on', next);
                if (next) playPad(p);
                saveSequencerToStorage();
                syncPlayBtnState();
            });
        });
    } else {
        panel.querySelectorAll('[data-piano-audition]').forEach(btn => {
            btn.addEventListener('click', () => {
                if (!state.audioCtx) initAudio();
                const semi = parseInt(btn.dataset.pianoAudition, 10);
                const basePitch = (state.currentPitches && state.currentPitches[targetPad]) || 0;
                playPad(targetPad, undefined, { padPitch: basePitch + semi });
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
                    playPad(targetPad, undefined, { padPitch: basePitch + semi });
                } else {
                    delete pMap[key];
                }
                cell.classList.toggle('on', next);
                saveSequencerToStorage();
                syncPlayBtnState();
            });
        });
    }
}
