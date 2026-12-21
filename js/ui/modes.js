// ============ РЕЖИМЫ ПЭДОВ: HOLD / BRIDGE (CHOKE) / FX ============
import { state } from '../state.js?v=58';
import { el } from '../dom.js?v=58';
import { saveCurrentPreset } from './persist.js?v=58';
import { setPadPitch, setPadGain, togglePadReverse, setRetrig, getPadLabel } from './pads.js?v=58';
import { setStatus } from './transport.js?v=58';
import { stopHoldPad } from '../audio/engine.js?v=58';
import { hasSyncedHoldRetrig } from '../audio/clock.js?v=58';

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
            if (!state.fxPads[i] || typeof state.fxPads[i] !== 'object') {
                state.fxPads[i] = defaultPadFx();
            } else {
                const cur = state.fxPads[i];
                const def = defaultPadFx();
                for (const k in def) {
                    if (cur[k] === undefined) cur[k] = def[k];
                }
            }
        }
    }
}

const BYPASS_SHAPER_CURVE = new Float32Array([-1, 0, 1]);

function makeDistortionCurve(amount) {
    const k = amount * 4.5;
    const n = 44100;
    const curve = new Float32Array(n);
    const deg = Math.PI / 180;
    for (let i = 0; i < n; i++) {
        const x = (i * 2) / n - 1;
        curve[i] = k <= 0 ? x : ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
    }
    return curve;
}

function delayDivSeconds(div) {
    const beat = 60 / (state.bpm || 90);
    const map = { '1/4': beat, '1/8': beat / 2, '1/16': beat / 4 };
    return map[div] || 0;
}

export function hasActiveFx(fx) {
    if (!fx) return false;
    const filterActive = (fx.filterType === 'lowpass' && fx.filterFreq < 19500) ||
                         (fx.filterType === 'highpass' && fx.filterFreq > 35);
    const driveActive = (fx.drive || 0) > 0;
    const delayActive = fx.delayDiv && fx.delayDiv !== 'off' && (fx.delayMix || 0) > 0;
    const reverbActive = (fx.reverbMix || 0) > 0;
    return !!(filterActive || driveActive || delayActive || reverbActive);
}

/**
 * Надёжная iOS-совместимая цепочка эффектов:
 * source -> [Filter -> Drive -> Dry + BPM Delay + Schroeder Reverb] -> destination
 */
export function applyLiveFxToPad(padIndex) {
    if (!state.audioCtx || !state.livePadFxNodes || !state.livePadFxNodes[padIndex]) return;
    ensurePadModeArrays();
    const fx = state.fxPads[padIndex];
    const now = state.audioCtx.currentTime;
    state.livePadFxNodes[padIndex].forEach(entry => {
        try {
            if (entry.filter) {
                entry.filter.type = fx.filterType || 'lowpass';
                const isBypass = (fx.filterType === 'lowpass' && fx.filterFreq >= 19500) ||
                                 (fx.filterType === 'highpass' && fx.filterFreq <= 35);
                entry.filter.Q.setValueAtTime(isBypass ? 0.7 : 3.5, now);
                entry.filter.frequency.setValueAtTime(Math.max(35, Math.min(20000, fx.filterFreq)), now);
            }
            if (entry.shaper && entry.postDriveGain) {
                entry.shaper.curve = (fx.drive || 0) > 0 ? makeDistortionCurve(fx.drive) : BYPASS_SHAPER_CURVE;
                entry.postDriveGain.gain.setValueAtTime(1.0 / (1 + ((fx.drive || 0) / 100) * 0.35), now);
            }
            if (entry.delay && entry.delayWet) {
                const dTime = delayDivSeconds(fx.delayDiv);
                const dMix = (dTime > 0) ? ((fx.delayMix || 0) / 100) : 0;
                if (dTime > 0) entry.delay.delayTime.setValueAtTime(Math.min(1.9, dTime), now);
                entry.delayWet.gain.setValueAtTime(dMix * 0.85, now);
            }
            if (entry.reverbWet) {
                entry.reverbWet.gain.setValueAtTime(((fx.reverbMix || 0) / 100) * 0.75, now);
            }
        } catch (e) {}
    });
}

export function connectPadWithFx(ctx, sourceNode, destinationNode, padIndex, fxOverride) {
    ensurePadModeArrays();
    const fx = fxOverride || state.fxPads[padIndex];
    // Создаём полную живую цепочку для этого пэда (если он выбран в FX или имеет активные эффекты),
    // чтобы изменение крутилок сразу меняло звук в реальном времени!
    const isPadSelectedInFx = (state.padMode === 'fx' && state.fxSelectedPad === padIndex);
    if (!hasActiveFx(fx) && !isPadSelectedInFx) {
        sourceNode.connect(destinationNode);
        return () => {};
    }

    const nodes = [];
    let current = sourceNode;

    // 1. Filter
    const filter = ctx.createBiquadFilter();
    filter.type = fx.filterType || 'lowpass';
    const isBypass = (fx.filterType === 'lowpass' && fx.filterFreq >= 19500) ||
                     (fx.filterType === 'highpass' && fx.filterFreq <= 35);
    filter.Q.setValueAtTime(isBypass ? 0.7 : 3.5, ctx.currentTime);
    filter.frequency.setValueAtTime(Math.max(35, Math.min(20000, fx.filterFreq)), ctx.currentTime);
    current.connect(filter);
    current = filter;
    nodes.push(filter);

    // 2. Drive
    const shaper = ctx.createWaveShaper();
    shaper.curve = (fx.drive || 0) > 0 ? makeDistortionCurve(fx.drive) : BYPASS_SHAPER_CURVE;
    const postDriveGain = ctx.createGain();
    postDriveGain.gain.setValueAtTime(1.0 / (1 + ((fx.drive || 0) / 100) * 0.35), ctx.currentTime);
    current.connect(shaper);
    shaper.connect(postDriveGain);
    current = postDriveGain;
    nodes.push(shaper, postDriveGain);

    // Dry выход
    current.connect(destinationNode);

    // 3. Delay (BPM synced)
    const delay = ctx.createDelay(2.0);
    const dTime = delayDivSeconds(fx.delayDiv);
    delay.delayTime.setValueAtTime(dTime > 0 ? Math.min(1.9, dTime) : (60 / (state.bpm || 90)) / 2, ctx.currentTime);
    const fb = ctx.createGain();
    fb.gain.setValueAtTime(0.42, ctx.currentTime);
    const delayWet = ctx.createGain();
    const dMix = (dTime > 0) ? ((fx.delayMix || 0) / 100) : 0;
    delayWet.gain.setValueAtTime(dMix * 0.85, ctx.currentTime);

    current.connect(delay);
    delay.connect(fb);
    fb.connect(delay);
    delay.connect(delayWet);
    delayWet.connect(destinationNode);
    nodes.push(delay, fb, delayWet);

    // 4. Reverb (нативный мульти-дилэй реверб)
    const reverbWet = ctx.createGain();
    reverbWet.gain.setValueAtTime(((fx.reverbMix || 0) / 100) * 0.75, ctx.currentTime);
    const lpDamp = ctx.createBiquadFilter();
    lpDamp.type = 'lowpass';
    lpDamp.frequency.setValueAtTime(4200, ctx.currentTime);

    const tapTimes = [0.029, 0.043, 0.061, 0.083];
    tapTimes.forEach((dt, i) => {
        const d = ctx.createDelay(0.5);
        d.delayTime.setValueAtTime(dt, ctx.currentTime);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.45 - i * 0.07, ctx.currentTime);
        current.connect(d);
        d.connect(g);
        g.connect(lpDamp);
        nodes.push(d, g);
    });
    lpDamp.connect(reverbWet);
    reverbWet.connect(destinationNode);
    nodes.push(lpDamp, reverbWet);

    const liveEntry = { filter, shaper, postDriveGain, delay, delayWet, reverbWet };
    if (!state.livePadFxNodes) state.livePadFxNodes = {};
    if (!state.livePadFxNodes[padIndex]) state.livePadFxNodes[padIndex] = [];
    state.livePadFxNodes[padIndex].push(liveEntry);

    return () => {
        setTimeout(() => {
            if (state.livePadFxNodes && state.livePadFxNodes[padIndex]) {
                const i = state.livePadFxNodes[padIndex].indexOf(liveEntry);
                if (i !== -1) state.livePadFxNodes[padIndex].splice(i, 1);
            }
            for (const n of nodes) {
                try { n.disconnect(); } catch (e) {}
            }
        }, 2200);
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

function bindFxBarControl(barEl, onChangePercent) {
    if (!barEl) return;
    let dragging = false;
    const updateFromClientX = (clientX) => {
        const rect = barEl.getBoundingClientRect();
        if (!rect.width) return;
        const pct = Math.max(0, Math.min(100, Math.round(((clientX - rect.left) / rect.width) * 100)));
        onChangePercent(pct);
    };
    barEl.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        dragging = true;
        try { barEl.setPointerCapture(e.pointerId); } catch(err) {}
        updateFromClientX(e.clientX);
    });
    barEl.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        e.preventDefault();
        updateFromClientX(e.clientX);
    });
    const endDrag = () => {
        if (!dragging) return;
        dragging = false;
        saveCurrentPreset();
    };
    barEl.addEventListener('pointerup', endDrag);
    barEl.addEventListener('pointercancel', endDrag);
}

function renderFxPanel() {
    const panel = document.getElementById('fxPanel');
    if (!panel) return;
    if (state.padMode !== 'fx' || state.fxSelectedPad == null) {
        panel.innerHTML = '';
        panel.classList.remove('visible');
        return;
    }
    ensurePadModeArrays();
    const idx = state.fxSelectedPad;
    const padLabelEl = document.querySelector('.pad[data-pad="' + idx + '"] .pad-label');
    const padName = padLabelEl ? padLabelEl.textContent : ('PAD ' + (idx + 1));

    const getFx = () => state.fxPads[idx];
    const fx = getFx();

    const filterPct = freqToSlider(fx.filterFreq);
    const freqDisplay = fx.filterFreq >= 1000
        ? (fx.filterFreq / 1000).toFixed(1) + 'k'
        : Math.round(fx.filterFreq) + 'Hz';

    panel.innerHTML = `
        <div class="fx-header">
            <span class="fx-title">FX · PAD ${idx + 1} (${padName})</span>
            <div class="fx-header-actions">
                <button class="fx-reset-btn" id="fxResetBtn" type="button">Сброс</button>
                <button class="fx-close-btn" id="fxCloseBtn" type="button">✕</button>
            </div>
        </div>
        <div class="fx-grid">
            <div class="fx-cell">
                <div class="fx-cell-top">
                    <span>FILTER</span>
                    <button class="fx-type-btn" id="fxFilterTypeBtn" type="button">${fx.filterType === 'highpass' ? 'HP' : 'LP'}</button>
                    <span class="fx-val" id="fxFilterVal">${freqDisplay}</span>
                </div>
                <div class="fx-step-row">
                    <button class="fx-mini-btn" id="fxFilterDown" type="button">−</button>
                    <div class="fx-bar-wrap" id="fxFilterBar"><div class="fx-bar-fill" style="width:${filterPct}%"></div></div>
                    <button class="fx-mini-btn" id="fxFilterUp" type="button">+</button>
                </div>
            </div>
            <div class="fx-cell">
                <div class="fx-cell-top">
                    <span>DRIVE</span>
                    <span class="fx-val" id="fxDriveVal">${fx.drive}%</span>
                </div>
                <div class="fx-step-row">
                    <button class="fx-mini-btn" id="fxDriveDown" type="button">−</button>
                    <div class="fx-bar-wrap" id="fxDriveBar"><div class="fx-bar-fill" style="width:${fx.drive}%"></div></div>
                    <button class="fx-mini-btn" id="fxDriveUp" type="button">+</button>
                </div>
            </div>
            <div class="fx-cell">
                <div class="fx-cell-top">
                    <span>DELAY</span>
                    <div class="fx-chips">
                        ${['off', '1/4', '1/8', '1/16'].map(d => `<button class="fx-chip ${fx.delayDiv === d ? 'active' : ''}" data-div="${d}" type="button">${d === 'off' ? 'Off' : d}</button>`).join('')}
                    </div>
                    <span class="fx-val" id="fxDelayVal">${fx.delayMix}%</span>
                </div>
                <div class="fx-step-row">
                    <button class="fx-mini-btn" id="fxDelayDown" type="button">−</button>
                    <div class="fx-bar-wrap" id="fxDelayBar"><div class="fx-bar-fill" style="width:${fx.delayMix}%"></div></div>
                    <button class="fx-mini-btn" id="fxDelayUp" type="button">+</button>
                </div>
            </div>
            <div class="fx-cell">
                <div class="fx-cell-top">
                    <span>REVERB</span>
                    <span class="fx-val" id="fxReverbVal">${fx.reverbMix}%</span>
                </div>
                <div class="fx-step-row">
                    <button class="fx-mini-btn" id="fxReverbDown" type="button">−</button>
                    <div class="fx-bar-wrap" id="fxReverbBar"><div class="fx-bar-fill" style="width:${fx.reverbMix}%"></div></div>
                    <button class="fx-mini-btn" id="fxReverbUp" type="button">+</button>
                </div>
            </div>
        </div>
    `;
    panel.classList.add('visible');

    const updateFxVisualsOnly = () => {
        if (state.fxSelectedPad !== idx) return;
        const curFx = getFx();
        const fDisp = curFx.filterFreq >= 1000
            ? (curFx.filterFreq / 1000).toFixed(1) + 'k'
            : Math.round(curFx.filterFreq) + 'Hz';
        const fTypeBtn = panel.querySelector('#fxFilterTypeBtn');
        const fVal = panel.querySelector('#fxFilterVal');
        const fBar = panel.querySelector('#fxFilterBar .fx-bar-fill');
        if (fTypeBtn) fTypeBtn.textContent = curFx.filterType === 'highpass' ? 'HP' : 'LP';
        if (fVal) fVal.textContent = fDisp;
        if (fBar) fBar.style.width = freqToSlider(curFx.filterFreq) + '%';

        const dVal = panel.querySelector('#fxDriveVal');
        const dBar = panel.querySelector('#fxDriveBar .fx-bar-fill');
        if (dVal) dVal.textContent = (curFx.drive || 0) + '%';
        if (dBar) dBar.style.width = (curFx.drive || 0) + '%';

        const dlVal = panel.querySelector('#fxDelayVal');
        const dlBar = panel.querySelector('#fxDelayBar .fx-bar-fill');
        if (dlVal) dlVal.textContent = (curFx.delayMix || 0) + '%';
        if (dlBar) dlBar.style.width = (curFx.delayMix || 0) + '%';
        panel.querySelectorAll('.fx-chip').forEach(ch => {
            ch.classList.toggle('active', ch.dataset.div === curFx.delayDiv);
        });

        const rVal = panel.querySelector('#fxReverbVal');
        const rBar = panel.querySelector('#fxReverbBar .fx-bar-fill');
        if (rVal) rVal.textContent = (curFx.reverbMix || 0) + '%';
        if (rBar) rBar.style.width = (curFx.reverbMix || 0) + '%';

        applyLiveFxToPad(idx);
        updateModeBadges();
    };

    panel.querySelector('#fxCloseBtn').addEventListener('click', () => setPadMode(null));
    panel.querySelector('#fxResetBtn').addEventListener('click', () => {
        state.fxPads[idx] = defaultPadFx();
        applyLiveFxToPad(idx);
        renderFxPanel();
        updateModeBadges();
        saveCurrentPreset();
    });

    // FILTER
    panel.querySelector('#fxFilterTypeBtn').addEventListener('click', () => {
        const curFx = getFx();
        curFx.filterType = curFx.filterType === 'highpass' ? 'lowpass' : 'highpass';
        if (curFx.filterType === 'lowpass' && curFx.filterFreq > 15000) curFx.filterFreq = 1200;
        if (curFx.filterType === 'highpass' && curFx.filterFreq < 100) curFx.filterFreq = 600;
        updateFxVisualsOnly();
        saveCurrentPreset();
    });
    panel.querySelector('#fxFilterDown').addEventListener('click', () => {
        const curFx = getFx();
        curFx.filterFreq = sliderToFreq(Math.max(0, freqToSlider(curFx.filterFreq) - 10));
        updateFxVisualsOnly();
        saveCurrentPreset();
    });
    panel.querySelector('#fxFilterUp').addEventListener('click', () => {
        const curFx = getFx();
        curFx.filterFreq = sliderToFreq(Math.min(100, freqToSlider(curFx.filterFreq) + 10));
        updateFxVisualsOnly();
        saveCurrentPreset();
    });
    bindFxBarControl(panel.querySelector('#fxFilterBar'), (pct) => {
        if (state.fxSelectedPad !== idx) return;
        getFx().filterFreq = sliderToFreq(pct);
        updateFxVisualsOnly();
    });

    // DRIVE
    panel.querySelector('#fxDriveDown').addEventListener('click', () => {
        const curFx = getFx();
        curFx.drive = Math.max(0, (curFx.drive || 0) - 10);
        updateFxVisualsOnly();
        saveCurrentPreset();
    });
    panel.querySelector('#fxDriveUp').addEventListener('click', () => {
        const curFx = getFx();
        curFx.drive = Math.min(100, (curFx.drive || 0) + 10);
        updateFxVisualsOnly();
        saveCurrentPreset();
    });
    bindFxBarControl(panel.querySelector('#fxDriveBar'), (pct) => {
        if (state.fxSelectedPad !== idx) return;
        getFx().drive = pct;
        updateFxVisualsOnly();
    });

    // DELAY
    panel.querySelectorAll('.fx-chip').forEach(btn => {
        btn.addEventListener('click', () => {
            const curFx = getFx();
            curFx.delayDiv = btn.dataset.div;
            if (curFx.delayDiv !== 'off' && curFx.delayMix === 0) curFx.delayMix = 40;
            updateFxVisualsOnly();
            saveCurrentPreset();
        });
    });
    panel.querySelector('#fxDelayDown').addEventListener('click', () => {
        const curFx = getFx();
        curFx.delayMix = Math.max(0, (curFx.delayMix || 0) - 10);
        updateFxVisualsOnly();
        saveCurrentPreset();
    });
    panel.querySelector('#fxDelayUp').addEventListener('click', () => {
        const curFx = getFx();
        curFx.delayMix = Math.min(100, (curFx.delayMix || 0) + 10);
        if (curFx.delayMix > 0 && curFx.delayDiv === 'off') curFx.delayDiv = '1/8';
        updateFxVisualsOnly();
        saveCurrentPreset();
    });
    bindFxBarControl(panel.querySelector('#fxDelayBar'), (pct) => {
        if (state.fxSelectedPad !== idx) return;
        const curFx = getFx();
        curFx.delayMix = pct;
        if (curFx.delayMix > 0 && curFx.delayDiv === 'off') curFx.delayDiv = '1/8';
        updateFxVisualsOnly();
    });

    // REVERB
    panel.querySelector('#fxReverbDown').addEventListener('click', () => {
        const curFx = getFx();
        curFx.reverbMix = Math.max(0, (curFx.reverbMix || 0) - 10);
        updateFxVisualsOnly();
        saveCurrentPreset();
    });
    panel.querySelector('#fxReverbUp').addEventListener('click', () => {
        const curFx = getFx();
        curFx.reverbMix = Math.min(100, (curFx.reverbMix || 0) + 10);
        updateFxVisualsOnly();
        saveCurrentPreset();
    });
    bindFxBarControl(panel.querySelector('#fxReverbBar'), (pct) => {
        if (state.fxSelectedPad !== idx) return;
        getFx().reverbMix = pct;
        updateFxVisualsOnly();
    });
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
        panel.innerHTML = '';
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
                <button class="fx-reset-btn" id="padParamsResetBtn" type="button">Сброс</button>
                <button class="fx-close-btn" id="padParamsCloseBtn" type="button">✕</button>
            </div>
        </div>
        <div class="pad-params-grid">
            <div class="fx-cell">
                <div class="fx-cell-top"><span>🔊 VOLUME</span></div>
                <div class="pad-param-row">
                    <button class="pad-param-step-btn" id="ppVolDown" type="button">−</button>
                    <span class="fx-val" id="ppVolVal">${vol}%</span>
                    <button class="pad-param-step-btn" id="ppVolUp" type="button">+</button>
                </div>
            </div>
            <div class="fx-cell">
                <div class="fx-cell-top"><span>🎵 PITCH</span></div>
                <div class="pad-param-row">
                    <button class="pad-param-step-btn" id="ppPitchDown" type="button">−</button>
                    <span class="fx-val" id="ppPitchVal">${(pitch >= 0 ? '+' : '') + pitch}</span>
                    <button class="pad-param-step-btn" id="ppPitchUp" type="button">+</button>
                </div>
            </div>
            <div class="fx-cell pad-params-full">
                <div class="fx-cell-top">
                    <span>⇄ REVERSE</span>
                    <button class="fx-type-btn ${rev ? 'active' : ''}" id="ppRevBtn" type="button">${rev ? 'ON' : 'OFF'}</button>
                </div>
            </div>
            <div class="fx-cell pad-params-full">
                <div class="fx-cell-top"><span>↻ RETRIG</span></div>
                <div class="pad-retrig-row">
                    ${['off', '1/1', '1/2', '1/4', '1/8', '1/16', '1/32'].map(r =>
                        `<button class="fx-chip ${retrig === r ? 'active' : ''}" data-pp-retrig="${r}" type="button">${r === 'off' ? 'Off' : r}</button>`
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
        state.fxSelectedPad = null;
        setStatus('selecting', 'HOLD: TAP PADS');
    } else if (state.padMode === 'bridge') {
        state.fxSelectedPad = null;
        setStatus('selecting', 'BRIDGE: LINK PADS');
    } else if (state.padMode === 'pad') {
        state.fxSelectedPad = null;
        setStatus('selecting', 'PAD: TAP PAD');
    } else if (state.padMode === 'fx') {
        state.fxSelectedPad = null;
        setStatus('selecting', 'FX: TAP PAD');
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
        const isHoldRunning = !!(state.holdPads && state.holdPads[padIndex] && (
            (state.activeSources && state.activeSources[padIndex]) ||
            hasSyncedHoldRetrig(padIndex)
        ));
        return isHoldRunning;
    }
    if (state.padMode === 'fx') {
        state.fxSelectedPad = padIndex;
        renderFxPanel();
        updateModeBadges();
        setStatus('selecting', 'FX · PAD ' + (padIndex + 1));
        const isHoldRunning = !!(state.holdPads && state.holdPads[padIndex] && (
            (state.activeSources && state.activeSources[padIndex]) ||
            hasSyncedHoldRetrig(padIndex)
        ));
        return isHoldRunning;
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
