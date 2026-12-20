// ============ ТРАНСПОРТ ============
import { state } from '../state.js';
import { el } from '../dom.js';
import { BPM_MIN, BPM_MAX, BPM_HOLD_INTERVAL } from '../config.js';
import { initAudio, playPad, stopAllSources, playMetronomeClick } from '../audio/engine.js';
import { registerStopPlayback } from './presets.js';
import { saveCurrentPreset } from './persist.js';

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

export function stopPlayback() {
    state.isPlaying = false;
    el.playBtn.disabled = false;
    el.stopBtn.disabled = false;
    el.recordBtn.disabled = false;
    el.clearBtn.disabled = false;
    setStatus('ready');

    if (state.playbackTimeout) {
        clearTimeout(state.playbackTimeout);
        state.playbackTimeout = null;
    }
    stopAllSources();

    if (state.isRecording) {
        state.isRecording = false;
        el.recordBtn.classList.remove('recording');
        el.recordBtn.textContent = '⏺ REC';
    }
}

registerStopPlayback(stopPlayback);

export function startPlayback() {
    if (state.recordedEvents.length === 0) return;
    if (!state.audioCtx) initAudio();
    if (!state.audioCtx) return;

    stopAllSources();

    state.isPlaying = true;
    el.playBtn.disabled = true;
    el.stopBtn.disabled = false;
    el.recordBtn.disabled = true;
    el.clearBtn.disabled = true;
    setStatus('playing');

    const now = state.audioCtx.currentTime;

    const events = state.recordedEvents
        .filter(e => typeof e.time === 'number' && e.time >= 0)
        .slice()
        .sort((a, b) => a.time - b.time);

    events.forEach(function(e) {
        if (e.padIndex !== undefined) {
            playPad(e.padIndex, now + e.time, {
                padPitch: e.padPitch || 0,
                globalPitch: e.globalPitchShift || 0,
                gain: e.gain !== undefined ? e.gain : undefined,
                reverse: e.reverse !== undefined ? e.reverse : undefined,
                isPlayback: true
            });
        }
    });

    const lastEventTime = events.length
        ? Math.max(0, ...events.map(e => e.time))
        : 0;
    state.playbackTimeout = setTimeout(stopPlayback, (lastEventTime + 0.5) * 1000);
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

        if (!state.isRecording) {
            state.isRecording = true;
            state.recordedEvents = [];
            state.recordingStartTime = state.audioCtx.currentTime;
            el.recordBtn.classList.add('recording');
            el.recordBtn.textContent = '⏺ REC ●';
            el.playBtn.disabled = false;
            el.stopBtn.disabled = false;
            setStatus('recording');
            if (state.isPlaying) stopPlayback();
        } else {
            state.isRecording = false;
            el.recordBtn.classList.remove('recording');
            el.recordBtn.textContent = '⏺ REC';
            setStatus('ready');
            if (state.recordedEvents.length === 0) el.playBtn.disabled = true;
        }
    });

    el.playBtn.addEventListener('click', function() {
        if (!state.audioCtx) initAudio();
        if (state.audioCtx.state === 'suspended') state.audioCtx.resume();
        startPlayback();
    });

    el.stopBtn.addEventListener('click', () => {
        stopPlayback();
        stopAllSources();
        stopMetronome();
        if (state.isRecording) {
            state.isRecording = false;
            el.recordBtn.classList.remove('recording');
            el.recordBtn.textContent = '⏺ REC';
        }
        el.stopBtn.disabled = false;
    });

    el.clearBtn.addEventListener('click', function() {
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
