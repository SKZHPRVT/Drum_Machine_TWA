// ============ РЕЖИМЫ ПЭДОВ: HOLD / BRIDGE (CHOKE) / FX ============
import { state } from '../state.js?v=52';
import { el } from '../dom.js?v=52';
import { saveCurrentPreset } from './persist.js?v=52';
import { setPadPitch, setPadGain, togglePadReverse, setRetrig, getPadLabel } from './pads.js?v=52';
import { setStatus } from './transport.js?v=52';
import { stopHoldPad } from '../audio/engine.js?v=52';
import { hasSyncedHoldRetrig } from '../audio/clock.js?v=52';

export function defaultPadFx() {
    return {
        filterType: 'lowpass',
        filterFreq: 20000,
        drive: 0,
        delayDiv: 'off',
        delayMix: 0,
        reverbMix: 0
    };
}

export function ensurePadModeArrays() {
    if (!Array.isArray(state.holdPads) || state.holdPads.length !== 16) {
        state.holdPads = Array(16).fill(false);
    }
    if (!Array.isArray(state.bridgePads) || state.bridgePads.length !== 16) {
        state.bridgePads = Array(16).fill(false);
    }
    if (!Array.isArray(state.fxPads) || state.fxPads.length !== 16) {
        state.fxPads = Array.from({ length: 16 }, () => defaultPadFx());
    } else {
        for (let i = 0; i < 16; i++) {
            state.fxPads[i] = { ...defaultPadFx(), ...(state.fxPads[i] || {}) };
        }
    }
}

function makeDistortionCurve(amount) {
    const k = amount * 2.5;
    const n = 44100;
    const curve = new Float32Array(n);
    const deg = Math.PI / 180;
    for (let i = 0; i < n; i++) {
        const x = (i * 2) / n - 1;
        curve[i] = k <= 0 ? x : ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
    }
    return curve;
}

let sharedReverbBuffer = null;
function getReverbBuffer(ctx) {
    if (sharedReverbBuffer && sharedReverbBuffer.sampleRate === ctx.sampleRate) {
        return sharedReverbBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 1.35);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
        const data = buf.getChannelData(ch);
        for (let i = 0; i < len; i++) {
            data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
        }
    }
    sharedReverbBuffer = buf;
    return buf;
}

function delayDivSeconds(div) {
    const beat = 60 / (state.bpm || 90);
    const map = { '1/4': beat, '1/8': beat / 2, '1/16': beat / 4 };
    return map[div] || 0;
}

export function hasActiveFx(fx) {
    if (!fx) return false;
    const filterActive = (fx.filterType === 'lowpass' && fx.filterFreq < 19500) ||
                         (fx.filterType === 'highpass' && fx.filterFreq > 30);
    const driveActive = (fx.drive || 0) > 0;
    const delayActive = fx.delayDiv && fx.delayDiv !== 'off' && (fx.delayMix || 0) > 0;
    const reverbActive = (fx.reverbMix || 0) > 0;
    return !!(filterActive || driveActive || delayActive || reverbActive);
}

/**
 * Подключает source -> [Filter -> Drive -> Dry + Delay + Reverb] -> destination
 * Возвращает функцию cleanup для отключения узлов по завершении.
 */
export function connectPadWithFx(ctx, sourceNode, destinationNode, padIndex, fxOverride) {
    ensurePadModeArrays();
    const fx = fxOverride || state.fxPads[padIndex];
    if (!hasActiveFx(fx)) {
        sourceNode.connect(destinationNode);
        return () => {};
    }

    const nodes = [];
    let current = sourceNode;

    // 1. Filter
    const filterActive = (fx.filterType === 'lowpass' && fx.filterFreq < 19500) ||
                         (fx.filterType === 'highpass' && fx.filterFreq > 30);
    if (filterActive) {
        const filter = ctx.createBiquadFilter();
        filter.type = fx.filterType || 'lowpass';
        filter.frequency.value = Math.max(30, Math.min(20000, fx.filterFreq));
        filter.Q.value = 1.4;
        current.connect(filter);
        current = filter;
        nodes.push(filter);
    }

    // 2. Drive
    if ((fx.drive || 0) > 0) {
        const shaper = ctx.createWaveShaper();
        shaper.curve = makeDistortionCurve(fx.drive);
        shaper.oversample = '2x';
        current.connect(shaper);
        current = shaper;
        nodes.push(shaper);
    }

    // Dry сигнал
    current.connect(destinationNode);

    // 3. Delay (BPM synced)
    const dTime = delayDivSeconds(fx.delayDiv);
    const dMix = (fx.delayMix || 0) / 100;
    if (dTime > 0 && dMix > 0) {
        const delay = ctx.createDelay(2.0);
        delay.delayTime.value = Math.min(1.9, dTime);
        const fb = ctx.createGain();
        fb.gain.value = 0.35;
        const wet = ctx.createGain();
        wet.gain.value = dMix * 0.75;

        current.connect(delay);
        delay.connect(fb);
        fb.connect(delay);
        delay.connect(wet);
        wet.connect(destinationNode);
        nodes.push(delay, fb, wet);
    }

    // 4. Reverb
    const rMix = (fx.reverbMix || 0) / 100;
    if (rMix > 0) {
        const conv = ctx.createConvolver();
        conv.buffer = getReverbBuffer(ctx);
        const wet = ctx.createGain();
        wet.gain.value = rMix * 0.85;

        current.connect(conv);
        conv.connect(wet);
        wet.connect(destinationNode);
        nodes.push(conv, wet);
    }

    return () => {
        setTimeout(() => {
            for (const n of nodes) {
                try { n.disconnect(); } catch (e) {}
            }
        }, 1600);
    };
}

export function updateModeBadges() {
    ensurePadModeArrays();
    const isHoldConfigMode = state.padMode === 'hold';
    document.querySelectorAll('.pad').forEach(padEl => {
        const idx = parseInt(padEl.dataset.pad, 10);
        if (isNaN(idx)) return;
        const isHoldAssigned = !!state.holdPads[idx];
        const isHoldPlaying = isHoldAssigned && !!(
            (state.activeSources && state.activeSources[idx]) ||
            hasSyncedHoldRetrig(idx)
        );
        padEl.classList.toggle('pad-hold-config', isHoldConfigMode && isHoldAssigned);
        padEl.classList.toggle('pad-hold-playing', !isHoldConfigMode && isHoldPlaying);
        padEl.classList.toggle('pad-bridge-on', !!state.bridgePads[idx]);
        padEl.classList.toggle('pad-fx-on', hasActiveFx(state.fxPads[idx]));
        padEl.classList.toggle('fx-selected-pad', (state.padMode === 'fx' || state.padMode === 'pad') && state.fxSelectedPad === idx);
    });
}

function renderFxPanel() {
    const panel = document.getElementById('fxPanel');
    if (!panel) return;
    if (state.padMode !== 'fx' || state.fxSelectedPad == null) {
        panel.classList.remove('visible');
        return;
    }
    ensurePadModeArrays();
    const idx = state.fxSelectedPad;
    const fx = state.fxPads[idx];
    const padLabelEl = document.querySelector('.pad[data-pad="' + idx + '"] .pad-label');
    const padName = padLabelEl ? padLabelEl.textContent : ('PAD ' + (idx + 1));

    const freqDisplay = fx.filterFreq >= 1000
        ? (fx.filterFreq / 1000).toFixed(1) + ' kHz'
        : Math.round(fx.filterFreq) + ' Hz';

    panel.innerHTML = `
        <div class="fx-header">
            <span class="fx-title">FX · PAD ${idx + 1} (${padName})</span>
            <div class="fx-header-actions">
                <button class="fx-reset-btn" id="fxResetBtn">Сброс</button>
                <button class="fx-close-btn" id="fxCloseBtn">✕</button>
            </div>
        </div>
        <div class="fx-grid">
            <div class="fx-cell">
                <div class="fx-cell-top">
                    <span>FILTER</span>
                    <button class="fx-type-btn" id="fxFilterTypeBtn">${fx.filterType === 'highpass' ? 'HP' : 'LP'}</button>
                    <span class="fx-val" id="fxFilterVal">${freqDisplay}</span>
                </div>
                <input type="range" class="fx-slider" id="fxFilterSlider" min="0" max="100" value="${freqToSlider(fx.filterFreq)}">
            </div>
            <div class="fx-cell">
                <div class="fx-cell-top">
                    <span>DRIVE</span>
                    <span class="fx-val" id="fxDriveVal">${fx.drive}%</span>
                </div>
                <input type="range" class="fx-slider" id="fxDriveSlider" min="0" max="100" value="${fx.drive}">
            </div>
            <div class="fx-cell">
                <div class="fx-cell-top">
                    <span>DELAY</span>
                    <div class="fx-chips">
                        ${['off', '1/4', '1/8', '1/16'].map(d => `<button class="fx-chip ${fx.delayDiv === d ? 'active' : ''}" data-div="${d}">${d === 'off' ? 'Off' : d}</button>`).join('')}
                    </div>
                    <span class="fx-val" id="fxDelayVal">${fx.delayMix}%</span>
                </div>
                <input type="range" class="fx-slider" id="fxDelaySlider" min="0" max="100" value="${fx.delayMix}">
            </div>
            <div class="fx-cell">
                <div class="fx-cell-top">
                    <span>REVERB</span>
                    <span class="fx-val" id="fxReverbVal">${fx.reverbMix}%</span>
                </div>
                <input type="range" class="fx-slider" id="fxReverbSlider" min="0" max="100" value="${fx.reverbMix}">
            </div>
        </div>
    `;
    panel.classList.add('visible');

    panel.querySelector('#fxCloseBtn').addEventListener('click', () => setPadMode(null));
    panel.querySelector('#fxResetBtn').addEventListener('click', () => {
        state.fxPads[idx] = defaultPadFx();
        renderFxPanel();
        updateModeBadges();
        saveCurrentPreset();
    });
    panel.querySelector('#fxFilterTypeBtn').addEventListener('click', () => {
        fx.filterType = fx.filterType === 'highpass' ? 'lowpass' : 'highpass';
        renderFxPanel();
        updateModeBadges();
        saveCurrentPreset();
    });
    panel.querySelector('#fxFilterSlider').addEventListener('input', (e) => {
        fx.filterFreq = sliderToFreq(parseFloat(e.target.value));
        const lbl = panel.querySelector('#fxFilterVal');
        if (lbl) lbl.textContent = fx.filterFreq >= 1000 ? (fx.filterFreq / 1000).toFixed(1) + ' kHz' : Math.round(fx.filterFreq) + ' Hz';
        updateModeBadges();
    });
    panel.querySelector('#fxFilterSlider').addEventListener('change', saveCurrentPreset);

    panel.querySelector('#fxDriveSlider').addEventListener('input', (e) => {
        fx.drive = parseInt(e.target.value, 10) || 0;
        const lbl = panel.querySelector('#fxDriveVal');
        if (lbl) lbl.textContent = fx.drive + '%';
        updateModeBadges();
    });
    panel.querySelector('#fxDriveSlider').addEventListener('change', saveCurrentPreset);

    panel.querySelectorAll('.fx-chip').forEach(btn => {
        btn.addEventListener('click', () => {
            fx.delayDiv = btn.dataset.div;
            if (fx.delayDiv !== 'off' && fx.delayMix === 0) fx.delayMix = 35;
            renderFxPanel();
            updateModeBadges();
            saveCurrentPreset();
        });
    });
    panel.querySelector('#fxDelaySlider').addEventListener('input', (e) => {
        fx.delayMix = parseInt(e.target.value, 10) || 0;
        if (fx.delayMix > 0 && fx.delayDiv === 'off') fx.delayDiv = '1/8';
        const lbl = panel.querySelector('#fxDelayVal');
        if (lbl) lbl.textContent = fx.delayMix + '%';
        updateModeBadges();
    });
    panel.querySelector('#fxDelaySlider').addEventListener('change', saveCurrentPreset);

    panel.querySelector('#fxReverbSlider').addEventListener('input', (e) => {
        fx.reverbMix = parseInt(e.target.value, 10) || 0;
        const lbl = panel.querySelector('#fxReverbVal');
        if (lbl) lbl.textContent = fx.reverbMix + '%';
        updateModeBadges();
    });
    panel.querySelector('#fxReverbSlider').addEventListener('change', saveCurrentPreset);
}

function freqToSlider(freq) {
    const min = Math.log(40);
    const max = Math.log(20000);
    return Math.round(((Math.log(Math.max(40, Math.min(20000, freq))) - min) / (max - min)) * 100);
}

function sliderToFreq(val) {
    const min = Math.log(40);
    const max = Math.log(20000);
    return Math.round(Math.exp(min + (val / 100) * (max - min)));
}

function renderPadParamsPanel() {
    const panel = document.getElementById('padParamsPanel');
    if (!panel) return;
    if (state.padMode !== 'pad' || state.fxSelectedPad == null) {
        panel.classList.remove('visible');
        return;
    }
    const idx = state.fxSelectedPad;
    const si = state.currentLayout ? state.currentLayout[idx] : idx;
    const padName = getPadLabel(si);
    const vol = (state.currentGains && state.currentGains[idx] !== undefined) ? state.currentGains[idx] : 100;
    const pitch = (state.currentPitches && state.currentPitches[idx] !== undefined) ? state.currentPitches[idx] : 0;
    const rev = !!(state.reversePads && state.reversePads[idx]);
    const retrig = (state.retrigPads && state.retrigPads[idx]) || 'off';

    panel.innerHTML = `
        <div class="fx-header">
            <span class="fx-title">PAD ${idx + 1} · ${padName}</span>
            <div class="fx-header-actions">
                <button class="fx-reset-btn" id="padParamsResetBtn">Сброс</button>
                <button class="fx-close-btn" id="padParamsCloseBtn">✕</button>
            </div>
        </div>
        <div class="pad-params-grid">
            <div class="fx-cell">
                <div class="fx-cell-top"><span>🔊 VOLUME</span></div>
                <div class="pad-param-row">
                    <button class="pad-param-step-btn" id="ppVolDown">−</button>
                    <span class="fx-val" id="ppVolVal">${vol}%</span>
                    <button class="pad-param-step-btn" id="ppVolUp">+</button>
                </div>
            </div>
            <div class="fx-cell">
                <div class="fx-cell-top"><span>🎵 PITCH</span></div>
                <div class="pad-param-row">
                    <button class="pad-param-step-btn" id="ppPitchDown">−</button>
                    <span class="fx-val" id="ppPitchVal">${(pitch >= 0 ? '+' : '') + pitch}</span>
                    <button class="pad-param-step-btn" id="ppPitchUp">+</button>
                </div>
            </div>
            <div class="fx-cell pad-params-full">
                <div class="fx-cell-top">
                    <span>⇄ REVERSE</span>
                    <button class="fx-type-btn ${rev ? 'active' : ''}" id="ppRevBtn">${rev ? 'ON' : 'OFF'}</button>
                </div>
            </div>
            <div class="fx-cell pad-params-full">
                <div class="fx-cell-top"><span>↻ RETRIG</span></div>
                <div class="pad-retrig-row">
                    ${['off', '1/1', '1/2', '1/4', '1/8', '1/16', '1/32'].map(r =>
                        `<button class="fx-chip ${retrig === r ? 'active' : ''}" data-pp-retrig="${r}">${r === 'off' ? 'Off' : r}</button>`
                    ).join('')}
                </div>
            </div>
        </div>
    `;
    panel.classList.add('visible');

    panel.querySelector('#padParamsCloseBtn').addEventListener('click', () => setPadMode(null));
    panel.querySelector('#padParamsResetBtn').addEventListener('click', () => {
        setPadGain(idx, 100);
        setPadPitch(idx, 0);
        if (state.reversePads && state.reversePads[idx]) togglePadReverse(idx);
        setRetrig(idx, 'off');
        renderPadParamsPanel();
    });
    panel.querySelector('#ppVolDown').addEventListener('click', () => {
        const cur = (state.currentGains && state.currentGains[idx] !== undefined) ? state.currentGains[idx] : 100;
        setPadGain(idx, cur - 5);
        renderPadParamsPanel();
    });
    panel.querySelector('#ppVolUp').addEventListener('click', () => {
        const cur = (state.currentGains && state.currentGains[idx] !== undefined) ? state.currentGains[idx] : 100;
        setPadGain(idx, cur + 5);
        renderPadParamsPanel();
    });
    panel.querySelector('#ppPitchDown').addEventListener('click', () => {
        const cur = (state.currentPitches && state.currentPitches[idx] !== undefined) ? state.currentPitches[idx] : 0;
        setPadPitch(idx, cur - 1);
        renderPadParamsPanel();
    });
    panel.querySelector('#ppPitchUp').addEventListener('click', () => {
        const cur = (state.currentPitches && state.currentPitches[idx] !== undefined) ? state.currentPitches[idx] : 0;
        setPadPitch(idx, cur + 1);
        renderPadParamsPanel();
    });
    panel.querySelector('#ppRevBtn').addEventListener('click', () => {
        togglePadReverse(idx);
        renderPadParamsPanel();
    });
    panel.querySelectorAll('[data-pp-retrig]').forEach(btn => {
        btn.addEventListener('click', () => {
            setRetrig(idx, btn.dataset.ppRetrig);
            renderPadParamsPanel();
        });
    });
}

export function setPadMode(mode) {
    state.padMode = (state.padMode === mode) ? null : mode;
    const holdBtn = document.getElementById('modeHoldBtn');
    const bridgeBtn = document.getElementById('modeBridgeBtn');
    const padBtn = document.getElementById('modePadBtn');
    const fxBtn = document.getElementById('modeFxBtn');

    if (holdBtn) holdBtn.classList.toggle('active-hold', state.padMode === 'hold');
    if (bridgeBtn) bridgeBtn.classList.toggle('active-bridge', state.padMode === 'bridge');
    if (padBtn) padBtn.classList.toggle('active-pad', state.padMode === 'pad');
    if (fxBtn) fxBtn.classList.toggle('active-fx', state.padMode === 'fx');

    if (state.padMode === 'hold') {
        setStatus('selecting', 'HOLD: TAP PADS');
    } else if (state.padMode === 'bridge') {
        setStatus('selecting', 'BRIDGE: LINK PADS');
    } else if (state.padMode === 'pad') {
        if (state.fxSelectedPad == null) state.fxSelectedPad = 0;
        setStatus('selecting', 'PAD ' + (state.fxSelectedPad + 1) + ' SETTINGS');
    } else if (state.padMode === 'fx') {
        if (state.fxSelectedPad == null) state.fxSelectedPad = 0;
        setStatus('selecting', 'FX · PAD ' + (state.fxSelectedPad + 1) + ' (TAP PAD)');
    } else {
        state.fxSelectedPad = null;
        setStatus(state.isRecording ? 'recording' : (state.isPlaying ? 'playing' : 'ready'));
    }

    renderFxPanel();
    renderPadParamsPanel();
    updateModeBadges();
}

export function handlePadModeTap(padIndex) {
    ensurePadModeArrays();
    if (state.padMode === 'hold') {
        const nextState = !Boolean(state.holdPads[padIndex]);
        state.holdPads[padIndex] = nextState;
        const padEl = document.querySelector('.pad[data-pad="' + padIndex + '"]');
        if (!nextState) {
            stopHoldPad(padIndex);
            if (padEl) {
                padEl.classList.remove('pad-hold-config', 'pad-hold-playing', 'active');
            }
        } else if (padEl) {
            padEl.classList.remove('active');
            padEl.classList.add('pad-hold-config');
        }
        updateModeBadges();
        saveCurrentPreset();
        return true;
    }
    if (state.padMode === 'bridge') {
        state.bridgePads[padIndex] = !state.bridgePads[padIndex];
        updateModeBadges();
        saveCurrentPreset();
        return true;
    }
    if (state.padMode === 'pad') {
        state.fxSelectedPad = padIndex;
        renderPadParamsPanel();
        updateModeBadges();
        setStatus('selecting', 'PAD ' + (padIndex + 1) + ' SETTINGS');
        return false; // сразу проигрываем пэд для предпрослушивания настроек
    }
    if (state.padMode === 'fx') {
        state.fxSelectedPad = padIndex;
        renderFxPanel();
        updateModeBadges();
        setStatus('selecting', 'FX · PAD ' + (padIndex + 1));
        return false; // проигрываем пэд с текущими эффектами
    }
    return false;
}

export function setupPadModesUI() {
    ensurePadModeArrays();
    const holdBtn = document.getElementById('modeHoldBtn');
    const bridgeBtn = document.getElementById('modeBridgeBtn');
    const padBtn = document.getElementById('modePadBtn');
    const fxBtn = document.getElementById('modeFxBtn');

    if (holdBtn) holdBtn.addEventListener('click', () => setPadMode('hold'));
    if (bridgeBtn) bridgeBtn.addEventListener('click', () => setPadMode('bridge'));
    if (padBtn) padBtn.addEventListener('click', () => setPadMode('pad'));
    if (fxBtn) fxBtn.addEventListener('click', () => setPadMode('fx'));
    updateModeBadges();
}
