// ============ ТРАНСПОРТ ============
import { state } from '../state.js?v=40';
import { el } from '../dom.js?v=40';
import { BPM_MIN, BPM_MAX, BPM_HOLD_INTERVAL } from '../config.js?v=40';
import { initAudio, playPad, stopAllSources, playMetronomeClick } from '../audio/engine.js?v=40';
import { registerStopPlayback } from './presets.js?v=40';
import { saveCurrentPreset } from './persist.js?v=40';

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
    const beatSec = 60 / state.bpm;
    const barSec = beatSec * 4;
    if (!events || events.length === 0) return { bars: 1, duration: barSec };
    const maxTime = Math.max(0, ...events.map(e => e.time));
    // Допуск почти в целую долю (0.85 beat), чтобы поздний удар на 4-й доле не добавлял пустой такт
    const effectiveTime = Math.max(0, maxTime - beatSec * 0.85);
    let bars = Math.max(1, Math.floor(effectiveTime / barSec) + 1);
    // Округляем 3 такта до 4, 5-7 до 8 (стандартная квадратная сетка 1 / 2 / 4 / 8 тактов)
    if (bars === 3) bars = 4;
    else if (bars >= 5 && bars <= 7) bars = 8;
    return { bars, duration: bars * barSec };
}

function scheduleLoopIteration(iterIndex, iterStartTime) {
    if (!state.isPlaying) return;
    const loopDur = state.loopDuration;
    const events = state.recordedEvents
        .filter(e => typeof e.time === 'number' && e.time >= 0)
        .slice()
        .sort((a, b) => a.time - b.time);

    events.forEach(function(e) {
        if (e.padIndex === undefined) return;
        const evOffset = e.time % loopDur;
        const playAt = iterStartTime + evOffset;
        if (playAt < state.audioCtx.currentTime - 0.01) return;

        playPad(e.padIndex, playAt, {
            sampleIndex: e.sampleIndex,
            padPitch: e.padPitch || 0,
            globalPitch: e.globalPitchShift || 0,
            gain: e.gain !== undefined ? e.gain : undefined,
            reverse: e.reverse !== undefined ? e.reverse : undefined,
            holdDuration: e.holdDuration,
            fx: e.fx,
            isPlayback: true
        });

        const delayMs = Math.max(0, (playAt - state.audioCtx.currentTime) * 1000);
        const tOn = setTimeout(() => {
            if (!state.isPlaying) return;
            const pad = document.querySelector('.pad[data-pad="' + e.padIndex + '"]');
            if (pad) {
                pad.classList.add('active');
                const tOff = setTimeout(() => pad.classList.remove('active'), 85);
                state.playbackVisualTimers.push(tOff);
            }
        }, delayMs);
        state.playbackVisualTimers.push(tOn);
    });
}

export function stopPlayback(keepRecording = false) {
    cancelPrecount();
    state.isPlaying = false;
    state.loopScheduledIter = -1;
    el.playBtn.disabled = state.recordedEvents.length === 0;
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
    stopAllSources();

    if (!keepRecording && state.isRecording) {
        state.isRecording = false;
        state.waitingFirstHit = false;
        el.recordBtn.classList.remove('recording');
        el.recordBtn.textContent = '⏺ REC';
        if (state.metronomeAutoStarted) {
            state.metronomeAutoStarted = false;
            stopMetronome();
        }
    }
    setStatus(state.isRecording ? 'recording' : 'ready');
}

registerStopPlayback(stopPlayback);

export function startPlayback() {
    if (state.recordedEvents.length === 0) return;
    if (!state.audioCtx) initAudio();
    if (!state.audioCtx) return;
    if (state.audioCtx.state === 'suspended') state.audioCtx.resume();

    stopAllSources();
    clearPlaybackVisuals();
    if (state.loopSchedulerTimer) {
        clearTimeout(state.loopSchedulerTimer);
        state.loopSchedulerTimer = null;
    }

    const { bars, duration } = calcLoopBarsAndDuration(state.recordedEvents);
    state.loopBars = bars;
    state.loopDuration = duration;
    state.loopScheduledIter = -1;

    state.isPlaying = true;
    el.playBtn.disabled = false;
    el.playBtn.classList.add('looping');
    el.playBtn.textContent = '🔁 LOOP';
    el.stopBtn.disabled = false;
    el.recordBtn.disabled = false;
    el.clearBtn.disabled = true;
    setStatus(state.isRecording ? 'recording' : 'playing', 'LOOP · ' + bars + (bars === 1 ? ' BAR' : ' BARS'));

    const startAt = state.audioCtx.currentTime + 0.03;
    state.playbackStartTime = startAt;
    state.playbackVisualTimers = [];

    const tickLoop = () => {
        if (!state.isPlaying) return;
        const now = state.audioCtx.currentTime;
        const lookahead = 0.15;
        const elapsed = Math.max(0, (now + lookahead) - state.playbackStartTime);
        const targetIter = Math.floor(elapsed / state.loopDuration);

        while (state.loopScheduledIter < targetIter) {
            state.loopScheduledIter += 1;
            const iterStart = state.playbackStartTime + state.loopScheduledIter * state.loopDuration;
            scheduleLoopIteration(state.loopScheduledIter, iterStart);
        }
        state.loopSchedulerTimer = setTimeout(tickLoop, 25);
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
                // Овердаб: пишем сразу поверх текущего воспроизведения без отсчёта
                state.isRecording = true;
                el.recordBtn.classList.add('recording');
                el.recordBtn.textContent = '⏺ REC ●';
                el.stopBtn.disabled = false;
                setStatus('recording');
                state.recordingStartTime = state.playbackStartTime;
                state.waitingFirstHit = false;
                return;
            }

            // Новая запись: отсчёт 1 такт (4 удара: 1-2-3-4) по текущему BPM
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
            // Разрешаем захват первого удара за 1 долю до старта (на счёт 4), чтобы ранний тап на РАЗ не терялся
            state.precountPickupTime = startAudioTime + beatSec * 3;
            const wasMetronomeOn = state.metronomeOn;
            if (!wasMetronomeOn) state.metronomeAutoStarted = true;

            // Планируем 4 точных аудио-клика отсчёта и визуальные цифры 1..4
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

            // Старт записи ровно на 5-й доле (начало 2-го такта)
            const startDelayMs = Math.max(0, (recStartAudioTime - state.audioCtx.currentTime) * 1000);
            const tStart = setTimeout(() => {
                if (!state.isPrecounting) return;
                state.isPrecounting = false;
                state.precountPickupTime = 0;
                state.precountTimers = [];
                state.isRecording = true;
                state.recordingStartTime = recStartAudioTime;
                el.recordBtn.textContent = '⏺ REC ●';
                setStatus('recording');

                // Продолжаем метроном в такт с записью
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
            state.isRecording = false;
            state.waitingFirstHit = false;
            el.recordBtn.classList.remove('recording');
            el.recordBtn.textContent = '⏺ REC';
            if (state.metronomeAutoStarted) {
                state.metronomeAutoStarted = false;
                stopMetronome();
            }
            if (state.isPlaying) {
                setStatus('playing', 'LOOP · ' + state.loopBars + (state.loopBars === 1 ? ' BAR' : ' BARS'));
            } else {
                setStatus('ready');
            }
            el.playBtn.disabled = state.recordedEvents.length === 0;
        }
    });

    el.playBtn.addEventListener('click', function() {
        if (!state.audioCtx) initAudio();
        if (state.audioCtx.state === 'suspended') state.audioCtx.resume();
        if (state.isPlaying) {
            stopPlayback(false);
        } else {
            startPlayback();
        }
    });

    el.stopBtn.disabled = false;
    el.stopBtn.addEventListener('click', () => {
        stopPlayback();
        stopAllSources();
        stopMetronome();
        document.querySelectorAll('.pad.active, .pad.pad-hold-playing').forEach(p => {
            p.classList.remove('active', 'pad-hold-playing');
        });
        if (state.isRecording) {
            state.isRecording = false;
            el.recordBtn.classList.remove('recording');
            el.recordBtn.textContent = '⏺ REC';
        }
        el.stopBtn.disabled = false;
        setStatus('ready');
    });

    el.clearBtn.addEventListener('click', function() {
        cancelPrecount();
        state.recordedEvents = [];
        el.playBtn.disabled = true;
        el.stopBtn.disabled = false;
        if (state.isPlaying) stopPlayback();
        setStatus('ready');
    });

    el.volumeSlider.addEventListener('input', function() {
        state.volume = parseInt(el.volumeSlider.value) / 100;
        el.volNum.textContent = el.volumeSlider.value;
        if (state.masterGain) {
            state.masterGain.gain.setValueAtTime(state.volume, state.audioCtx.currentTime);
        }
    });

    const startBPMChange = (delta) => {
        stopBPMChange();
        state.bpm = Math.max(BPM_MIN, Math.min(BPM_MAX, state.bpm + delta));
        el.bpmValue.textContent = state.bpm;
        if (state.presets && state.presets[state.currentPreset]) state.presets[state.currentPreset].bpm = state.bpm;
        try { localStorage.setItem('drummachine_bpm', String(state.bpm)); localStorage.setItem('drummachine_presets', JSON.stringify(state.presets)); } catch(e) {}
        restartMetronomeIfOn();
        bpmInterval = setInterval(() => {
            state.bpm = Math.max(BPM_MIN, Math.min(BPM_MAX, state.bpm + delta));
            el.bpmValue.textContent = state.bpm;
            if (state.presets && state.presets[state.currentPreset]) state.presets[state.currentPreset].bpm = state.bpm;
            try { localStorage.setItem('drummachine_bpm', String(state.bpm)); localStorage.setItem('drummachine_presets', JSON.stringify(state.presets)); } catch(e) {}
            restartMetronomeIfOn();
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
