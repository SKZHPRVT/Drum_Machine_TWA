import { renderMasterChannel, scheduleMasterBar, hasActiveMasterArrangement, getMasterTotalBars, saveMasterToStorage } from './master.js?v=142';
import { getPadLabel } from './pads.js?v=142';
// ============ ТРАНСПОРТ ============
import { state } from '../state.js?v=142';
import { el } from '../dom.js?v=142';
import { BPM_MIN, BPM_MAX, BPM_HOLD_INTERVAL } from '../config.js?v=142';
import { initAudio, playPad, stopAllSources, playMetronomeClick, resumeAudio } from '../audio/engine.js?v=142';
import { registerStopPlayback } from './presets.js?v=142';
import { saveCurrentPreset } from './persist.js?v=142';

export function setStatus(mode, label) {
    if (state.statusTimeout) {
        clearTimeout(state.statusTimeout);
        state.statusTimeout = null;
    }
    el.statusDot.className = 'status-dot ' + mode;
    el.statusLabel.textContent = label || mode.toUpperCase();
}

// ============ МЕТРОНОМ ============
const METRONOME_LOOKAHEAD_MS = 25;
const METRONOME_SCHEDULE_AHEAD = 0.1;

export function startMetronome() {
    if (!state.audioCtx) initAudio();
    if (state.audioCtx.state === 'suspended') state.audioCtx.resume();
    if (state.metronomeOn) return;

    state.metronomeOn = true;
    state.metronomeBeat = 0;
    state.metronomeNextTime = state.audioCtx.currentTime + 0.1;
    el.bpmValue.classList.add('metronome-on');
    setStatus('playing', 'METRONOME');

    const schedule = () => {
        if (!state.metronomeOn) return;
        const now = state.audioCtx.currentTime;
        while (state.metronomeNextTime < now + METRONOME_SCHEDULE_AHEAD) {
            const beat = state.metronomeBeat;
            const accent = (beat === 0);
            playMetronomeClick(accent, state.metronomeNextTime);
            state.metronomeBeat = (beat + 1) % 4;
            state.metronomeNextTime += 60 / state.bpm;
        }
        state.metronomeTimer = setTimeout(schedule, METRONOME_LOOKAHEAD_MS);
    };
    schedule();
}

export function stopMetronome() {
    state.metronomeOn = false;
    if (state.metronomeTimer) {
        clearTimeout(state.metronomeTimer);
        state.metronomeTimer = null;
    }
    el.bpmValue.classList.remove('metronome-on');
    setStatus('ready');
}

export function toggleMetronome() {
    if (state.metronomeOn) stopMetronome();
    else startMetronome();
}

export function restartMetronomeIfOn() {
    if (!state.metronomeOn) return;
    if (state.metronomeTimer) {
        clearTimeout(state.metronomeTimer);
        state.metronomeTimer = null;
    }
    state.metronomeBeat = 0;
    state.metronomeNextTime = state.audioCtx.currentTime + 0.05;
    const schedule = () => {
        if (!state.metronomeOn) return;
        const now = state.audioCtx.currentTime;
        while (state.metronomeNextTime < now + METRONOME_SCHEDULE_AHEAD) {
            const beat = state.metronomeBeat;
            const accent = (beat === 0);
            playMetronomeClick(accent, state.metronomeNextTime);
            state.metronomeBeat = (beat + 1) % 4;
            state.metronomeNextTime += 60 / state.bpm;
        }
        state.metronomeTimer = setTimeout(schedule, METRONOME_LOOKAHEAD_MS);
    };
    schedule();
}

function clearPlaybackVisuals() {
    if (state.playbackVisualTimers) {
        for (const t of state.playbackVisualTimers) clearTimeout(t);
        state.playbackVisualTimers = [];
    }
    document.querySelectorAll('.pad.active').forEach(p => {
        if (!state.activeTouches || state.activeTouches.size === 0) p.classList.remove('active');
    });
}

export function cancelPrecount() {
    if (state.precountTimers) {
        for (const t of state.precountTimers) clearTimeout(t);
        state.precountTimers = [];
    }
    if (state.isPrecounting) {
        state.isPrecounting = false;
        state.precountPickupTime = 0;
        el.recordBtn.classList.remove('recording');
        el.recordBtn.textContent = '⏺ REC';
        el.playBtn.disabled = state.recordedEvents.length === 0;
        if (state.metronomeAutoStarted) {
            state.metronomeAutoStarted = false;
            stopMetronome();
        } else {
            setStatus(state.isPlaying ? 'playing' : 'ready');
        }
    }
}

function calcLoopBarsAndDuration(events) {
    const beatSec = 60 / (state.bpm || 90);
    const barSec = beatSec * 4;
    if (!events || events.length === 0) return { bars: 1, duration: barSec };
    const maxEventTime = Math.max(0, ...events.map(e => e.time));
    // Допуск 0.85 доли: удар на 4-й доле (и даже чуть позже) остаётся внутри 1-го такта без пустого 2-го такта
    const effectiveTime = Math.max(0, maxEventTime - beatSec * 0.85);
    let bars = Math.max(1, Math.floor(effectiveTime / barSec) + 1);
    if (bars === 3) bars = 4;
    else if (bars >= 5 && bars <= 7) bars = 8;
    return { bars, duration: bars * barSec };
}

function prepareRawClipEvents(events, totalDuration) {
    return events.map(ev => {
        const copy = { ...ev };
        delete copy._startAudioTime;
        let t = Math.max(0, copy.time || 0);
        // Подтягиваем только микро-опережение границы цикла (< 20 мс), сохраняя 1/32, триоли и живой грув нетронутыми
        if (totalDuration > 0 && t >= totalDuration) {
            t = Math.max(0, totalDuration - 0.005);
        }
        copy.time = t;
        return copy;
    }).sort((a, b) => a.time - b.time);
}

function quantizeClipEvents(rawEvents, bpm, totalDuration) {
    const beatSec = 60 / (bpm || 90);
    const grid16 = beatSec / 4;
    return rawEvents.map(ev => {
        const copy = { ...ev };
        const rawTime = Math.max(0, copy.time || 0);
        let qTime = Math.round(rawTime / grid16) * grid16;
        if (totalDuration > 0 && qTime >= totalDuration - grid16 * 0.15) {
            qTime = Math.max(0, totalDuration - grid16);
        }
        copy.time = Math.max(0, qTime);
        return copy;
    }).sort((a, b) => a.time - b.time);
}

const CLIPS_STORAGE_KEY = 'drummachine_clips_v1';

export function saveClipsToStorage() {
    try {
        const cleanClips = (state.clips || []).map(c => ({
            id: c.id,
            name: c.name,
            bars: c.bars || 1,
            cycleMult: c.cycleMult || 1,
            recordedBpm: c.recordedBpm || state.bpm || 90,
            quantized: !!c.quantized,
            duration: c.duration || 0,
            enabled: !!c.enabled,
            rawEvents: Array.isArray(c.rawEvents) ? c.rawEvents : null,
            events: Array.isArray(c.events) ? c.events.map(ev => {
                const copy = { ...ev };
                delete copy._startAudioTime;
                return copy;
            }) : []
        }));
        localStorage.setItem(CLIPS_STORAGE_KEY, JSON.stringify({
            counter: state.clipCounter || cleanClips.length,
            clips: cleanClips
        }));
    } catch (e) {
        console.warn('saveClipsToStorage failed', e);
    }
}

export function loadClipsFromStorage() {
    try {
        const raw = localStorage.getItem(CLIPS_STORAGE_KEY);
        if (!raw) return;
        const data = JSON.parse(raw);
        if (data && Array.isArray(data.clips)) {
            state.clips = data.clips;
            state.clipCounter = Number.isFinite(data.counter) ? data.counter : data.clips.length;
        }
    } catch (e) {
        console.warn('loadClipsFromStorage failed', e);
    }
}

function getActiveClips() {
    if (!Array.isArray(state.clips)) state.clips = [];
    return state.clips.filter(c => c.enabled && Array.isArray(c.events) && c.events.length > 0);
}

function hasAnyClips() {
    return Array.isArray(state.clips) && state.clips.length > 0;
}

export function renderClipsSandbox() {
    const box = document.getElementById('clipsSandbox');
    if (!box) return;
    if (!hasAnyClips()) {
        state.editingClipId = null;
        box.innerHTML = '';
        box.classList.remove('has-clips');
        renderClipStepEditor();
        renderMasterChannel();
        if (!state.isPlaying) el.playBtn.disabled = true;
        return;
    }

    box.classList.add('has-clips');
    box.innerHTML = state.clips.map(clip => {
        const cycleMult = clip.cycleMult || 1;
        const isQ = !!clip.quantized;
        const isEditing = (state.editingClipId === clip.id);
        const cls = [
            'clip-chip',
            clip.enabled ? 'clip-enabled' : '',
            (state.isPlaying && clip.enabled) ? 'clip-playing' : ''
        ].filter(Boolean).join(' ');
        return `<div class="${cls}" data-clip-id="${clip.id}">
            <span>${clip.name}</span>
            <span class="clip-pause" data-clip-bars="${clip.id}" title="Длина клипа в тактах (1B / 2B / 4B)">${clip.bars}B</span>
            <span class="clip-pause ${isQ ? 'has-pause' : ''}" data-clip-quant="${clip.id}" title="Квантование 1/16 (Вкл/Выкл)">Q</span>
            <span class="clip-pause ${cycleMult > 1 ? 'has-pause' : ''}" data-clip-pause="${clip.id}" title="Частота повтора: 1× / 2× / 4×">${cycleMult}×</span>
            <span class="clip-pause ${isEditing ? 'has-pause' : ''}" data-clip-seq="${clip.id}" title="Сетка шагов клипа">≡</span>
            <span class="clip-del" data-clip-del="${clip.id}" title="Удалить">✕</span>
        </div>`;
    }).join('');

    const activeCount = getActiveClips().length;
    if (!state.isPlaying) {
        el.playBtn.disabled = activeCount === 0;
    }

    box.querySelectorAll('.clip-chip').forEach(chipEl => {
        chipEl.addEventListener('click', (e) => {
            const delBtn = e.target.closest('[data-clip-del]');
            const seqBtn = e.target.closest('[data-clip-seq]');
            const pauseBtn = e.target.closest('[data-clip-pause]');
            const quantBtn = e.target.closest('[data-clip-quant]');
            const barsBtn = e.target.closest('[data-clip-bars]');
            const id = parseInt(chipEl.dataset.clipId, 10);
            if (seqBtn) {
                e.stopPropagation();
                state.editingClipId = (state.editingClipId === id) ? null : id;
                renderClipsSandbox();
                renderClipStepEditor();
                return;
            }
            if (barsBtn) {
                e.stopPropagation();
                const clip = state.clips.find(c => c.id === id);
                if (clip) {
                    const barSteps = [1, 2, 4, 8];
                    const nextBars = barSteps[(barSteps.indexOf(clip.bars || 1) + 1) % barSteps.length];
                    clip.bars = nextBars;
                    const recBpm = clip.recordedBpm || state.bpm || 90;
                    clip.duration = nextBars * (60 / recBpm) * 4;
                    saveClipsToStorage();
                    renderClipsSandbox();
                }
                return;
            }
            if (quantBtn) {
                e.stopPropagation();
                const clip = state.clips.find(c => c.id === id);
                if (clip) {
                    if (!Array.isArray(clip.rawEvents)) {
                        clip.rawEvents = clip.events.map(ev => ({ ...ev }));
                    }
                    clip.quantized = !clip.quantized;
                    clip.events = clip.quantized
                        ? quantizeClipEvents(clip.rawEvents, clip.recordedBpm || state.bpm || 90, clip.duration)
                        : clip.rawEvents.map(ev => ({ ...ev }));
                    saveClipsToStorage();
                    renderClipsSandbox();
                }
                return;
            }
            if (pauseBtn) {
                e.stopPropagation();
                const clip = state.clips.find(c => c.id === id);
                if (clip) {
                    const steps = [1, 2, 4];
                    const curIdx = steps.indexOf(clip.cycleMult || 1);
                    clip.cycleMult = steps[(curIdx + 1) % steps.length];
                    saveClipsToStorage();
                    renderClipsSandbox();
                }
                return;
            }
            if (delBtn) {
                e.stopPropagation();
                if (state.editingClipId === id) state.editingClipId = null;
                state.clips = state.clips.filter(c => c.id !== id);
                saveClipsToStorage();
                renderClipsSandbox();
                if (state.isPlaying && getActiveClips().length === 0) {
                    stopPlayback(false);
                }
                return;
            }
            const clip = state.clips.find(c => c.id === id);
            if (!clip) return;
            clip.enabled = !clip.enabled;
            saveClipsToStorage();
            renderClipsSandbox();
            if (state.isPlaying) {
                if (getActiveClips().length === 0) {
                    stopPlayback(false);
                } else {
                    const maxBars = Math.max(1, ...getActiveClips().map(c => c.bars));
                    setStatus('playing', 'LOOP · ' + maxBars + (maxBars === 1 ? ' BAR' : ' BARS'));
                }
            }
        });
    });
    renderClipStepEditor();
    renderMasterChannel();
}

export function renderClipStepEditor() {
    const editor = document.getElementById('clipSeqEditor');
    if (!editor) return;
    if (!state.editingClipId || !Array.isArray(state.clips)) {
        editor.innerHTML = '';
        editor.classList.remove('visible');
        return;
    }
    const clip = state.clips.find(c => c.id === state.editingClipId);
    if (!clip) {
        state.editingClipId = null;
        editor.innerHTML = '';
        editor.classList.remove('visible');
        return;
    }

    const bars = Math.max(1, clip.bars || 1);
    const totalSteps = bars * 16;
    const recBpm = clip.recordedBpm || state.bpm || 90;
    const stepDur = ((60 / recBpm) * 4) / 16;

    // Собираем список пэдов, которые есть в этом клипе (или добавляем выбранный пользователем)
    const padSet = new Set();
    (clip.events || []).forEach(ev => {
        if (typeof ev.padIndex === 'number') padSet.add(ev.padIndex);
    });
    if (Array.isArray(clip.extraEditorPads)) {
        clip.extraEditorPads.forEach(p => padSet.add(p));
    }
    if (padSet.size === 0) padSet.add(0);
    const padRows = Array.from(padSet).sort((a, b) => a - b);

    // Матрица активных шагов: padIndex -> Set<step>
    const stepMap = new Map();
    padRows.forEach(p => stepMap.set(p, new Set()));
    (clip.events || []).forEach(ev => {
        if (typeof ev.padIndex !== 'number') return;
        const st = Math.round((ev.time || 0) / stepDur) % totalSteps;
        if (stepMap.has(ev.padIndex)) stepMap.get(ev.padIndex).add(st);
    });

    let rowsHtml = '';
    padRows.forEach(p => {
        const si = state.currentLayout ? state.currentLayout[p] : p;
        const lbl = getPadLabel(si);
        const activeSteps = stepMap.get(p);
        rowsHtml += `<div class="seq-row">
            <button class="seq-row-label" data-ce-audition="${p}" type="button">${p + 1}. ${lbl}</button>
            <div class="seq-cells">`;
        for (let s = 0; s < totalSteps; s++) {
            const on = activeSteps && activeSteps.has(s);
            const beatAlt = (s % 4 === 0) ? 'beat-downbeat' : (Math.floor(s / 4) % 2 === 1 ? 'beat-alt' : '');
            rowsHtml += `<button class="seq-cell ${on ? 'on' : ''} ${beatAlt}" data-ce-pad="${p}" data-ce-step="${s}" type="button"></button>`;
        }
        rowsHtml += `</div></div>`;
    });

    // Выпадающий список для добавления любого другого пэда в этот клип
    const availablePads = [];
    for (let p = 0; p < 16; p++) {
        if (!padSet.has(p)) {
            const si = state.currentLayout ? state.currentLayout[p] : p;
            availablePads.push(`<option value="${p}">${p + 1}. ${getPadLabel(si)}</option>`);
        }
    }

    editor.innerHTML = `
        <div class="fx-header">
            <span class="fx-title">≡ ${clip.name} · ${totalSteps} STEPS</span>
            <div class="fx-header-actions">
                ${availablePads.length > 0 ? `<select id="ceAddPadSelect" class="fx-reset-btn"><option value="">+ Пэд</option>${availablePads.join('')}</select>` : ''}
                <button class="fx-close-btn" id="ceCloseBtn" type="button">✕</button>
            </div>
        </div>
        <div class="seq-scroll-wrap">
            <div class="seq-table" style="--seq-cols:${totalSteps}">${rowsHtml}</div>
        </div>
    `;
    editor.classList.add('visible');

    editor.querySelector('#ceCloseBtn').addEventListener('click', () => {
        state.editingClipId = null;
        renderClipsSandbox();
    });

    const addSel = editor.querySelector('#ceAddPadSelect');
    if (addSel) {
        addSel.addEventListener('change', () => {
            const p = parseInt(addSel.value, 10);
            if (!isNaN(p)) {
                if (!Array.isArray(clip.extraEditorPads)) clip.extraEditorPads = [];
                if (!clip.extraEditorPads.includes(p)) clip.extraEditorPads.push(p);
                renderClipStepEditor();
            }
        });
    }

    editor.querySelectorAll('[data-ce-audition]').forEach(btn => {
        btn.addEventListener('click', () => {
            const p = parseInt(btn.dataset.ceAudition, 10);
            playPad(p);
        });
    });

    editor.querySelectorAll('.seq-cell[data-ce-pad]').forEach(cell => {
        cell.addEventListener('click', () => {
            const p = parseInt(cell.dataset.cePad, 10);
            const s = parseInt(cell.dataset.ceStep, 10);
            const targetTime = s * stepDur;
            const tol = stepDur * 0.45;

            // Ищем существующий удар на этом шаге для этого пэда
            const existingIdx = (clip.events || []).findIndex(ev =>
                ev.padIndex === p && Math.abs(((ev.time || 0) % (totalSteps * stepDur)) - targetTime) <= tol
            );

            if (existingIdx !== -1) {
                // Убираем удар
                clip.events.splice(existingIdx, 1);
                cell.classList.remove('on');
            } else {
                // Добавляем новый удар с текущими параметрами пэда
                const newEv = {
                    padIndex: p,
                    sampleIndex: state.currentLayout[p],
                    padPitch: (state.currentPitches && state.currentPitches[p]) || 0,
                    globalPitchShift: state.globalPitchShift || 0,
                    gain: ((state.currentGains && state.currentGains[p] !== undefined) ? state.currentGains[p] : 100) / 100,
                    reverse: !!(state.reversePads && state.reversePads[p]),
                    fx: state.fxPads && state.fxPads[p] ? { ...state.fxPads[p] } : null,
                    time: targetTime
                };
                clip.events.push(newEv);
                clip.events.sort((a, b) => a.time - b.time);
                cell.classList.add('on');
                playPad(p);
            }
            clip.rawEvents = clip.events.map(ev => ({ ...ev }));
            saveClipsToStorage();
        });
    });
}

function finalizeCurrentRecordingClip() {
    if (!Array.isArray(state.recordedEvents) || state.recordedEvents.length === 0) {
        state.recordedEvents = [];
        return;
    }
    if (!Array.isArray(state.clips)) state.clips = [];
    state.clipCounter = (state.clipCounter || 0) + 1;
    const { bars, duration } = calcLoopBarsAndDuration(state.recordedEvents);
    const rawValid = state.recordedEvents.filter(e => typeof e.time === 'number' && e.time >= 0);
    const rawCopy = prepareRawClipEvents(rawValid, duration);

    state.clips.push({
        id: state.clipCounter,
        name: 'CLIP ' + state.clipCounter,
        bars: bars,
        cycleMult: 1,
        recordedBpm: state.bpm || 90,
        quantized: false,
        duration: duration,
        enabled: true,
        rawEvents: rawCopy,
        events: rawCopy.map(ev => ({ ...ev }))
    });
    state.recordedEvents = [];
    saveClipsToStorage();
    renderClipsSandbox();
}

function scheduleLoopTick(iterIndex, baseStepSec) {
    if (!state.isPlaying) return;
    const isMasterPlay = hasActiveMasterArrangement();
    const activeClips = getActiveClips();
    if (!isMasterPlay && activeClips.length === 0) {
        state.playbackSource = null;
        return;
    }

    // Планируем по 1 такту (4 доли) за итерацию: сначала SEQ / Piano Roll, затем активные клипы песочницы
    const barDuration = baseStepSec;
    const barStartTime = state.playbackStartTime + iterIndex * barDuration;

    if (hasActiveMasterArrangement()) {
        scheduleMasterBar(iterIndex, barStartTime, barDuration);
        return;
    }

    activeClips.forEach(clip => {
        const playBars = Math.max(1, clip.bars || 1);
        const cycleMult = clip.cycleMult || 1; // 1 = каждый цикл, 2 = через цикл, 4 = раз в 4 цикла
        const totalCycleBars = playBars * cycleMult;
        const barInCycle = iterIndex % totalCycleBars;

        // Если текущий такт попадает в окно паузы (после отыгранной части) — пропускаем
        if (barInCycle >= playBars) return;

        const playDur = playBars * barDuration;
        const windowStart = barInCycle * barDuration;
        const windowEnd = windowStart + barDuration;
        const tempoRatio = (clip.recordedBpm || state.bpm || 90) / (state.bpm || 90);

        clip.events.forEach(e => {
            if (e.padIndex === undefined) return;
            const scaledTime = e.time * tempoRatio;
            const evPos = scaledTime % playDur;
            if (evPos >= windowStart && evPos < windowEnd) {
                const playAt = barStartTime + (evPos - windowStart);
                if (playAt < state.audioCtx.currentTime - 0.01) return;

                const evBank = (e.bankIndex !== undefined ? e.bankIndex : 0);
                const isCurrentBank = (evBank === state.currentPreset);
                const bankPreset = (!isCurrentBank && state.presets && state.presets[evBank]) ? state.presets[evBank] : null;
                const bankGainArr = isCurrentBank ? state.currentGains : (bankPreset && bankPreset.gains);
                const bankRevArr = isCurrentBank ? state.reversePads : (bankPreset && bankPreset.reverse);
                const bankFxArr = isCurrentBank ? state.fxPads : (bankPreset && bankPreset.fx);
                const bankLayoutArr = isCurrentBank ? state.currentLayout : (bankPreset && bankPreset.layout);

                const liveGain = (bankGainArr && bankGainArr[e.padIndex] !== undefined)
                    ? (bankGainArr[e.padIndex] / 100)
                    : (e.gain !== undefined ? e.gain : undefined);
                const liveRev = bankRevArr
                    ? !!bankRevArr[e.padIndex]
                    : (e.reverse !== undefined ? e.reverse : undefined);
                const liveFx = (bankFxArr && bankFxArr[e.padIndex])
                    ? bankFxArr[e.padIndex]
                    : e.fx;

                playPad(e.padIndex, playAt, {
                    sampleIndex: (bankLayoutArr && bankLayoutArr[e.padIndex] !== undefined) ? bankLayoutArr[e.padIndex] : e.sampleIndex,
                    padPitch: e.padPitch || 0,
                    globalPitch: state.globalPitchShift || 0,
                    gain: liveGain,
                    reverse: liveRev,
                    holdDuration: e.holdDuration,
                    fx: liveFx,
                    _voicePrefix: 'cl_' + clip.id + '_b' + evBank + '_',
                    _voiceKey: 'cl_' + clip.id + '_b' + evBank + '_p' + e.padIndex,
                    isPlayback: true
                });

                const delayMs = Math.max(0, (playAt - state.audioCtx.currentTime) * 1000);
                const tOn = setTimeout(() => {
                    if (!state.isPlaying) return;
                    const evBank = (e.bankIndex !== undefined) ? e.bankIndex : 0;
                    if (evBank !== state.currentPreset) return;
                    const pad = document.querySelector('.pad[data-pad="' + e.padIndex + '"]');
                    if (pad) {
                        pad.classList.add('active');
                        const tOff = setTimeout(() => pad.classList.remove('active'), 85);
                        state.playbackVisualTimers.push(tOff);
                    }
                }, delayMs);
                state.playbackVisualTimers.push(tOn);
            }
        });
    });
}

export function stopPlayback(keepRecording = false) {
    cancelPrecount();
    if (!keepRecording && state.isRecording) {
        state.isRecording = false;
        state.waitingFirstHit = false;
        el.recordBtn.classList.remove('recording');
        el.recordBtn.textContent = '⏺ REC';
        finalizeCurrentRecordingClip();
        if (state.metronomeAutoStarted) {
            state.metronomeAutoStarted = false;
            stopMetronome();
        }
    }

    state.isPlaying = false;
    state.loopScheduledIter = -1;
    el.playBtn.disabled = getActiveClips().length === 0;
    el.playBtn.classList.remove('looping');
    el.playBtn.textContent = '▶ PLAY';
    el.stopBtn.disabled = false;
    el.recordBtn.disabled = false;
    el.clearBtn.disabled = false;
    clearPlaybackVisuals();

    if (state.playbackTimeout) {
        clearTimeout(state.playbackTimeout);
        state.playbackTimeout = null;
    }
    if (state.loopSchedulerTimer) {
        clearTimeout(state.loopSchedulerTimer);
        state.loopSchedulerTimer = null;
    }
    state.playbackSource = null;
    stopAllSources();
    renderClipsSandbox();
    renderMasterChannel();
    setStatus(state.isRecording ? 'recording' : 'ready');
}

registerStopPlayback(stopPlayback);

export function startPlayback(source = 'sandbox') {
    state.playbackSource = (source === 'master') ? 'master' : 'sandbox';
    // Если вдруг осталась незавершённая запись в буфере — сохраним её как клип
    if (state.recordedEvents && state.recordedEvents.length > 0 && !state.isRecording) {
        finalizeCurrentRecordingClip();
    }
    const isMasterPlay = hasActiveMasterArrangement();
    const activeClips = getActiveClips();
    if (!isMasterPlay && activeClips.length === 0) return;
    if (!state.audioCtx) initAudio();
    if (!state.audioCtx) return;
    if (state.audioCtx.state === 'suspended') state.audioCtx.resume();

    stopAllSources();
    clearPlaybackVisuals();
    if (state.loopSchedulerTimer) {
        clearTimeout(state.loopSchedulerTimer);
        state.loopSchedulerTimer = null;
    }

    const barSec = (60 / state.bpm) * 4;
    const maxBars = isMasterPlay ? getMasterTotalBars() : Math.max(1, ...activeClips.map(c => c.bars || 1));
    state.loopBars = maxBars;
    state.loopDuration = maxBars * barSec;
    state.loopScheduledIter = -1;

    state.isPlaying = true;
    el.playBtn.disabled = false;
    if (!isMasterPlay) {
        el.playBtn.classList.add('looping');
        el.playBtn.textContent = '🔁 LOOP';
    } else {
        el.playBtn.classList.remove('looping');
        el.playBtn.textContent = '▶ PLAY';
    }
    el.stopBtn.disabled = false;
    el.recordBtn.disabled = false;
    el.clearBtn.disabled = false;
    renderClipsSandbox();
    renderMasterChannel();
    setStatus(state.isRecording ? 'recording' : 'playing', (isMasterPlay ? 'MASTER · ' : 'LOOP · ') + maxBars + (maxBars === 1 ? ' BAR' : ' BARS'));

    const startAt = state.audioCtx.currentTime + 0.03;
    state.playbackStartTime = startAt;
    state.playbackVisualTimers = [];

    const tickLoop = () => {
        if (!state.isPlaying) return;
        const curBarSec = (60 / state.bpm) * 4;
        const now = state.audioCtx.currentTime;
        const lookahead = 0.12;
        const elapsed = Math.max(0, (now + lookahead) - state.playbackStartTime);
        const targetIter = Math.floor(elapsed / curBarSec);

        while (state.loopScheduledIter < targetIter) {
            state.loopScheduledIter += 1;
            scheduleLoopTick(state.loopScheduledIter, curBarSec);
        }
        state.loopSchedulerTimer = setTimeout(tickLoop, 15);
    };
    tickLoop();
}

let bpmInterval = null;

export function loadBpmFromStorage() {
    try {
        const v = localStorage.getItem('drummachine_bpm');
        if (v !== null) {
            const n = parseInt(v, 10);
            if (Number.isFinite(n)) state.bpm = Math.max(BPM_MIN, Math.min(BPM_MAX, n));
        }
    } catch(e) {}
}

export function setupTransportUI() {
    el.recordBtn.addEventListener('click', function() {
        if (!state.audioCtx) initAudio();
        if (state.audioCtx.state === 'suspended') state.audioCtx.resume();

        // Повторный клик во время отсчёта отменяет запись
        if (state.isPrecounting) {
            cancelPrecount();
            return;
        }

        if (!state.isRecording) {
            if (state.isPlaying && state.playbackStartTime) {
                // Запись нового клипа поверх играющих клипов песочницы!
                state.recordedEvents = [];
                state.isRecording = true;
                el.recordBtn.classList.add('recording');
                el.recordBtn.textContent = '⏺ REC ●';
                el.stopBtn.disabled = false;
                setStatus('recording', 'REC NEW CLIP');
                // Привязываем старт нового клипа к ближайшему такту текущего лупа
                const barSec = (60 / state.bpm) * 4;
                const elapsed = Math.max(0, state.audioCtx.currentTime - state.playbackStartTime);
                const curBarIndex = Math.floor(elapsed / barSec);
                state.recordingStartTime = state.playbackStartTime + curBarIndex * barSec;
                state.waitingFirstHit = false;
                return;
            }

            // Новая запись с отсчётом 1 такт (4 удара: 1-2-3-4) по текущему BPM
            cancelPrecount();
            state.recordedEvents = [];
            state.isPrecounting = true;
            state.waitingFirstHit = false;
            el.playBtn.disabled = true;
            el.stopBtn.disabled = false;
            el.recordBtn.classList.add('recording');

            const beatSec = 60 / state.bpm;
            const startAudioTime = state.audioCtx.currentTime + 0.05;
            const recStartAudioTime = startAudioTime + beatSec * 4;
            state.precountPickupTime = startAudioTime + beatSec * 3;
            const wasMetronomeOn = state.metronomeOn;
            if (!wasMetronomeOn) state.metronomeAutoStarted = true;

            for (let b = 0; b < 4; b++) {
                const clickTime = startAudioTime + b * beatSec;
                playMetronomeClick(b === 0, clickTime);
                const delayMs = Math.max(0, (clickTime - state.audioCtx.currentTime) * 1000);
                const tVis = setTimeout(() => {
                    if (!state.isPrecounting) return;
                    el.recordBtn.textContent = '⏺ ' + (b + 1);
                    setStatus('recording', 'COUNT ' + (b + 1));
                }, delayMs);
                state.precountTimers.push(tVis);
            }

            const startDelayMs = Math.max(0, (recStartAudioTime - state.audioCtx.currentTime) * 1000);
            const tStart = setTimeout(() => {
                if (!state.isPrecounting) return;
                state.isPrecounting = false;
                state.precountPickupTime = 0;
                state.precountTimers = [];
                state.isRecording = true;
                state.recordingStartTime = recStartAudioTime;
                state.waitingFirstHit = false;
                el.recordBtn.textContent = '⏺ REC ●';
                setStatus('recording');

                if (state.metronomeTimer) {
                    clearTimeout(state.metronomeTimer);
                    state.metronomeTimer = null;
                }
                state.metronomeOn = true;
                state.metronomeBeat = 0;
                state.metronomeNextTime = recStartAudioTime;
                el.bpmValue.classList.add('metronome-on');
                const schedule = () => {
                    if (!state.metronomeOn) return;
                    const now = state.audioCtx.currentTime;
                    while (state.metronomeNextTime < now + METRONOME_SCHEDULE_AHEAD) {
                        const beat = state.metronomeBeat;
                        playMetronomeClick(beat === 0, state.metronomeNextTime);
                        state.metronomeBeat = (beat + 1) % 4;
                        state.metronomeNextTime += 60 / state.bpm;
                    }
                    state.metronomeTimer = setTimeout(schedule, METRONOME_LOOKAHEAD_MS);
                };
                schedule();
            }, startDelayMs);
            state.precountTimers.push(tStart);
        } else {
            // Завершаем запись и сохраняем её в отдельный клип в песочнице!
            state.isRecording = false;
            state.waitingFirstHit = false;
            el.recordBtn.classList.remove('recording');
            el.recordBtn.textContent = '⏺ REC';
            finalizeCurrentRecordingClip();
            if (state.metronomeAutoStarted) {
                state.metronomeAutoStarted = false;
                stopMetronome();
            }
            if (state.isPlaying) {
                const maxBars = Math.max(1, ...getActiveClips().map(c => c.bars || 1));
                setStatus('playing', 'LOOP · ' + maxBars + (maxBars === 1 ? ' BAR' : ' BARS'));
            } else {
                setStatus('ready');
            }
            el.playBtn.disabled = getActiveClips().length === 0;
        }
    });

    el.playBtn.addEventListener('click', function() {
        if (!state.audioCtx) initAudio();
        resumeAudio();
        if (state.audioCtx && state.audioCtx.state === 'suspended') state.audioCtx.resume();
        if (state.isPlaying && state.playbackSource !== 'master') {
            stopPlayback(false);
        } else {
            startPlayback('sandbox');
        }
    });

    el.stopBtn.disabled = false;
    el.stopBtn.addEventListener('click', () => {
        stopPlayback(false);
        stopAllSources();
        stopMetronome();
        document.querySelectorAll('.pad.active, .pad.pad-hold-playing').forEach(p => {
            p.classList.remove('active', 'pad-hold-playing');
        });
        el.stopBtn.disabled = false;
        setStatus('ready');
    });

    el.clearBtn.addEventListener('click', function() {
        cancelPrecount();
        state.recordedEvents = [];
        state.clips = [];
        state.clipCounter = 0;
        state.masterBlocks = [];
        state.masterCounter = 0;
        state.masterPlayMode = false;
        saveClipsToStorage();
        saveMasterToStorage();
        if (state.isPlaying) stopPlayback(false);
        renderClipsSandbox();
        setStatus('ready');
    });

    const startBPMChange = (delta) => {
        stopBPMChange();
        state.bpm = Math.max(BPM_MIN, Math.min(BPM_MAX, state.bpm + delta));
        el.bpmValue.textContent = state.bpm;
        if (state.presets && state.presets[state.currentPreset]) state.presets[state.currentPreset].bpm = state.bpm;
        try { localStorage.setItem('drummachine_bpm', String(state.bpm)); localStorage.setItem('drummachine_presets', JSON.stringify(state.presets)); } catch(e) {}
        restartMetronomeIfOn();
        if (window.__syncLiveFxBpmFn) window.__syncLiveFxBpmFn();
        bpmInterval = setInterval(() => {
            state.bpm = Math.max(BPM_MIN, Math.min(BPM_MAX, state.bpm + delta));
            el.bpmValue.textContent = state.bpm;
            if (state.presets && state.presets[state.currentPreset]) state.presets[state.currentPreset].bpm = state.bpm;
            try { localStorage.setItem('drummachine_bpm', String(state.bpm)); localStorage.setItem('drummachine_presets', JSON.stringify(state.presets)); } catch(e) {}
            restartMetronomeIfOn();
            if (window.__syncLiveFxBpmFn) window.__syncLiveFxBpmFn();
        }, BPM_HOLD_INTERVAL);
    };
    const stopBPMChange = () => {
        if (bpmInterval) { clearInterval(bpmInterval); bpmInterval = null; saveCurrentPreset(); }
    };

    el.bpmDown.addEventListener('pointerdown', () => startBPMChange(-1));
    el.bpmDown.addEventListener('pointerup', stopBPMChange);
    el.bpmDown.addEventListener('pointerleave', stopBPMChange);
    el.bpmDown.addEventListener('pointercancel', stopBPMChange);
    el.bpmUp.addEventListener('pointerdown', () => startBPMChange(1));
    el.bpmUp.addEventListener('pointerup', stopBPMChange);
    el.bpmUp.addEventListener('pointerleave', stopBPMChange);
    el.bpmUp.addEventListener('pointercancel', stopBPMChange);

    el.bpmValue.addEventListener('click', () => {
        toggleMetronome();
    });
}

state._transportHooks = { startPlayback, stopPlayback };
