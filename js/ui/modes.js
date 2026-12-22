// ============ РЕЖИМЫ ПЭДОВ: HOLD / BRIDGE (CHOKE) / FX ============
import { state } from '../state.js?v=105';
import { el } from '../dom.js?v=105';
import { saveCurrentPreset } from './persist.js?v=105';
import { setPadPitch, setPadGain, togglePadReverse, setRetrig, getPadLabel } from './pads.js?v=105';
import { setStatus } from './transport.js?v=105';
import { playPad, stopHoldPad, resumeAudio } from '../audio/engine.js?v=105';
import { hasSyncedHoldRetrig } from '../audio/clock.js?v=105';
import { renderSequencerPanel } from './sequencer.js?v=105';

export function defaultPadFx() {
    return {
        filterType: 'lowpass',
        filterFreq: 20000,
        filterQ: 3.5,
        crush: 0,
        jet: 0,
        tape: 0,
        ring: 0,
        drive: 0,
        delayDiv: 'off',
        delayMix: 0,
        delayFb: 45,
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

function makeBitcrushCurve(amount) {
    if (!amount || amount <= 0) return BYPASS_SHAPER_CURVE;
    const n = 4096;
    const curve = new Float32Array(n);
    // От 32 ступеней (мягкий 12-bit лоу-фай) до 3 ступеней (жёсткий 8-bit хруст)
    const steps = Math.max(3, Math.round(32 - (amount / 100) * 29));
    for (let i = 0; i < n; i++) {
        const x = (i * 2) / (n - 1) - 1;
        curve[i] = Math.round(x * steps) / steps;
    }
    return curve;
}

function delayDivSeconds(div) {
    const beat = 60 / (state.bpm || 90);
    const map = { '1/4': beat, '1/8': beat / 2, '1/16': beat / 4 };
    return map[div] || 0;
}

export function isSingleFxActive(fx, key) {
    if (!fx) return false;
    if (key === 'filter') {
        if (fx.filterType === 'bandpass') return true;
        return (fx.filterType === 'lowpass' && fx.filterFreq < 19500) ||
               (fx.filterType === 'highpass' && fx.filterFreq > 35);
    }
    if (key === 'crush') return (fx.crush || 0) > 0;
    if (key === 'jet') return (fx.jet || 0) > 0;
    if (key === 'tape') return (fx.tape || 0) > 0;
    if (key === 'ring') return (fx.ring || 0) > 0;
    if (key === 'dub') return fx.delayDiv && fx.delayDiv !== 'off' && (fx.delayMix || 0) > 0;
    if (key === 'drive') return (fx.drive || 0) > 0;
    if (key === 'reverb') return (fx.reverbMix || 0) > 0;
    return false;
}

export function hasActiveFx(fx) {
    if (!fx) return false;
    return ['filter', 'crush', 'jet', 'tape', 'ring', 'dub', 'drive', 'reverb'].some(k => isSingleFxActive(fx, k));
}

export function applyLiveFxToPad(padIndex) {
    if (!state.audioCtx || !state.livePadFxNodes || !state.livePadFxNodes[padIndex]) return;
    ensurePadModeArrays();
    const fx = state.fxPads[padIndex];
    const now = state.audioCtx.currentTime;
    state.livePadFxNodes[padIndex].forEach(entry => {
        try {
            if (entry.filter) {
                entry.filter.type = fx.filterType || 'lowpass';
                const active = isSingleFxActive(fx, 'filter');
                entry.filter.Q.setValueAtTime(active ? (fx.filterQ || 3.5) : 0.7, now);
                entry.filter.frequency.setValueAtTime(Math.max(35, Math.min(20000, fx.filterFreq)), now);
            }
            if (entry.crushShaper) {
                entry.crushShaper.curve = (fx.crush || 0) > 0 ? makeBitcrushCurve(fx.crush) : BYPASS_SHAPER_CURVE;
            }
            if (entry.shaper && entry.postDriveGain) {
                entry.shaper.curve = (fx.drive || 0) > 0 ? makeDistortionCurve(fx.drive) : BYPASS_SHAPER_CURVE;
                entry.postDriveGain.gain.setValueAtTime(1.0 / (1 + ((fx.drive || 0) / 100) * 0.35), now);
            }
            if (entry.jetLfoGain && entry.jetWet) {
                const j = (fx.jet || 0) / 100;
                entry.jetLfoGain.gain.setValueAtTime(j * 0.004, now);
                entry.jetWet.gain.setValueAtTime(j * 0.85, now);
            }
            if (entry.tapeLfoGain) {
                const tp = (fx.tape || 0) / 100;
                entry.tapeLfoGain.gain.setValueAtTime(tp * 0.008, now);
            }
            if (entry.ringOsc && entry.ringWet && entry.ringDry) {
                const rVal = (fx.ring || 0) / 100;
                const freq = 45 + rVal * 850;
                entry.ringOsc.frequency.setValueAtTime(freq, now);
                entry.ringWet.gain.setValueAtTime(rVal, now);
                entry.ringDry.gain.setValueAtTime(1 - rVal * 0.75, now);
            }
            if (entry.delay && entry.delayWet && entry.delayFb) {
                const dTime = delayDivSeconds(fx.delayDiv);
                const dMix = (dTime > 0) ? ((fx.delayMix || 0) / 100) : 0;
                if (dTime > 0) entry.delay.delayTime.setValueAtTime(Math.min(1.9, dTime), now);
                entry.delayFb.gain.setValueAtTime(Math.min(0.88, (fx.delayFb !== undefined ? fx.delayFb : 45) / 100), now);
                entry.delayWet.gain.setValueAtTime(dMix * 0.85, now);
            }
            if (entry.reverbWet) {
                entry.reverbWet.gain.setValueAtTime(((fx.reverbMix || 0) / 100) * 0.75, now);
            }
        } catch (e) {}
    });
}

/**
 * Полный живой FX-рэк на каждый пэд:
 * [Crush -> Acid Filter -> Drive -> Tape Wobble -> Dry + Jet Flanger + Dub Echo + Reverb]
 */
export function connectPadWithFx(ctx, sourceNode, destinationNode, padIndex, fxOverride) {
    ensurePadModeArrays();
    const fx = fxOverride || state.fxPads[padIndex];
    const isPadSelectedInFx = (state.padMode === 'fx' && state.fxSelectedPad === padIndex);
    if (!hasActiveFx(fx) && !isPadSelectedInFx) {
        sourceNode.connect(destinationNode);
        return () => {};
    }

    const nodes = [];
    const oscs = [];
    let current = sourceNode;

    // 1. Bitcrush / Lo-Fi
    const crushShaper = ctx.createWaveShaper();
    crushShaper.curve = (fx.crush || 0) > 0 ? makeBitcrushCurve(fx.crush) : BYPASS_SHAPER_CURVE;
    current.connect(crushShaper);
    current = crushShaper;
    nodes.push(crushShaper);

    // 2. Acid Filter (LP / HP / BP + Resonance)
    const filter = ctx.createBiquadFilter();
    filter.type = fx.filterType || 'lowpass';
    const fActive = isSingleFxActive(fx, 'filter');
    filter.Q.setValueAtTime(fActive ? (fx.filterQ || 3.5) : 0.7, ctx.currentTime);
    filter.frequency.setValueAtTime(Math.max(35, Math.min(20000, fx.filterFreq)), ctx.currentTime);
    current.connect(filter);
    current = filter;
    nodes.push(filter);

    // 3. Drive
    const shaper = ctx.createWaveShaper();
    shaper.curve = (fx.drive || 0) > 0 ? makeDistortionCurve(fx.drive) : BYPASS_SHAPER_CURVE;
    const postDriveGain = ctx.createGain();
    postDriveGain.gain.setValueAtTime(1.0 / (1 + ((fx.drive || 0) / 100) * 0.35), ctx.currentTime);
    current.connect(shaper);
    shaper.connect(postDriveGain);
    current = postDriveGain;
    nodes.push(shaper, postDriveGain);

    // 4. Tape Wobble (винтажная кассетная детонация питча через LFO-модулированный Delay)
    const tapeDelay = ctx.createDelay(0.1);
    tapeDelay.delayTime.setValueAtTime(0.015, ctx.currentTime);
    const tapeLfo = ctx.createOscillator();
    tapeLfo.type = 'sine';
    tapeLfo.frequency.setValueAtTime(3.2, ctx.currentTime);
    const tapeLfoGain = ctx.createGain();
    tapeLfoGain.gain.setValueAtTime(((fx.tape || 0) / 100) * 0.008, ctx.currentTime);
    tapeLfo.connect(tapeLfoGain);
    tapeLfoGain.connect(tapeDelay.delayTime);
    tapeLfo.start();
    current.connect(tapeDelay);
    current = tapeDelay;
    nodes.push(tapeDelay, tapeLfo, tapeLfoGain);
    oscs.push(tapeLfo);

    // 4.5. Ring Modulator (амплитудная модуляция осциллятором для металлического/робот саунда)
    const rModVal = (fx.ring || 0) / 100;
    const ringDry = ctx.createGain();
    ringDry.gain.setValueAtTime(1 - rModVal * 0.75, ctx.currentTime);
    const ringWet = ctx.createGain();
    ringWet.gain.setValueAtTime(rModVal, ctx.currentTime);
    const ringModGain = ctx.createGain();
    ringModGain.gain.setValueAtTime(0, ctx.currentTime);
    const ringOsc = ctx.createOscillator();
    ringOsc.type = 'sine';
    ringOsc.frequency.setValueAtTime(45 + rModVal * 850, ctx.currentTime);
    ringOsc.connect(ringModGain.gain);
    ringOsc.start();

    const postRingBus = ctx.createGain();
    current.connect(ringDry);
    ringDry.connect(postRingBus);
    current.connect(ringModGain);
    ringModGain.connect(ringWet);
    ringWet.connect(postRingBus);

    current = postRingBus;
    nodes.push(ringDry, ringWet, ringModGain, ringOsc, postRingBus);
    oscs.push(ringOsc);

    // Dry выход
    current.connect(destinationNode);

    // 5. Jet Flanger / Phaser
    const jetDelay = ctx.createDelay(0.05);
    jetDelay.delayTime.setValueAtTime(0.006, ctx.currentTime);
    const jetLfo = ctx.createOscillator();
    jetLfo.type = 'sine';
    jetLfo.frequency.setValueAtTime(0.45, ctx.currentTime);
    const jetLfoGain = ctx.createGain();
    const jVal = (fx.jet || 0) / 100;
    jetLfoGain.gain.setValueAtTime(jVal * 0.004, ctx.currentTime);
    const jetFb = ctx.createGain();
    jetFb.gain.setValueAtTime(0.65, ctx.currentTime);
    const jetWet = ctx.createGain();
    jetWet.gain.setValueAtTime(jVal * 0.85, ctx.currentTime);

    jetLfo.connect(jetLfoGain);
    jetLfoGain.connect(jetDelay.delayTime);
    jetLfo.start();
    current.connect(jetDelay);
    jetDelay.connect(jetFb);
    jetFb.connect(jetDelay);
    jetDelay.connect(jetWet);
    jetWet.connect(destinationNode);
    nodes.push(jetDelay, jetLfo, jetLfoGain, jetFb, jetWet);
    oscs.push(jetLfo);

    // 6. Dub Echo (BPM Delay + LP-фильтр в петле обратной связи)
    const delay = ctx.createDelay(2.0);
    const dTime = delayDivSeconds(fx.delayDiv);
    delay.delayTime.setValueAtTime(dTime > 0 ? Math.min(1.9, dTime) : (60 / (state.bpm || 90)) / 2, ctx.currentTime);
    const dubTone = ctx.createBiquadFilter();
    dubTone.type = 'lowpass';
    dubTone.frequency.setValueAtTime(2600, ctx.currentTime);
    const delayFb = ctx.createGain();
    delayFb.gain.setValueAtTime(Math.min(0.88, (fx.delayFb !== undefined ? fx.delayFb : 45) / 100), ctx.currentTime);
    const delayWet = ctx.createGain();
    const dMix = (dTime > 0) ? ((fx.delayMix || 0) / 100) : 0;
    delayWet.gain.setValueAtTime(dMix * 0.85, ctx.currentTime);

    current.connect(delay);
    delay.connect(dubTone);
    dubTone.connect(delayFb);
    delayFb.connect(delay);
    dubTone.connect(delayWet);
    delayWet.connect(destinationNode);
    nodes.push(delay, dubTone, delayFb, delayWet);

    // 7. Reverb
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

    const liveEntry = { filter, crushShaper, shaper, postDriveGain, jetLfoGain, jetWet, tapeLfoGain, ringOsc, ringWet, ringDry, delay, delayFb, delayWet, reverbWet };
    if (!state.livePadFxNodes) state.livePadFxNodes = {};
    if (!state.livePadFxNodes[padIndex]) state.livePadFxNodes[padIndex] = [];
    state.livePadFxNodes[padIndex].push(liveEntry);

    return () => {
        setTimeout(() => {
            if (state.livePadFxNodes && state.livePadFxNodes[padIndex]) {
                const i = state.livePadFxNodes[padIndex].indexOf(liveEntry);
                if (i !== -1) state.livePadFxNodes[padIndex].splice(i, 1);
            }
            for (const o of oscs) {
                try { o.stop(); } catch (e) {}
            }
            for (const n of nodes) {
                try { n.disconnect(); } catch (e) {}
            }
        }, 2500);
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
        padEl.classList.toggle('fx-selected-pad', (state.padMode === 'fx' || state.padMode === 'pad' || state.padMode === 'keys' || state.padMode === 'piano') && state.fxSelectedPad === idx);

        let seqBadge = padEl.querySelector('.pad-seq-badge');
        if (!seqBadge) {
            seqBadge = document.createElement('span');
            seqBadge.className = 'pad-seq-badge';
            padEl.appendChild(seqBadge);
        }
        const seqLbl = (state._seqHooks && state._seqHooks.getPadSeqBadgeLabel)
            ? state._seqHooks.getPadSeqBadgeLabel(idx)
            : '';
        seqBadge.textContent = seqLbl;
        seqBadge.classList.toggle('has-seq', !!seqLbl);
    });
}
window.__updateModeBadgesFn = updateModeBadges;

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

const FX_CATALOG = [
    { key: 'filter', title: 'FILTER' },
    { key: 'crush',  title: 'CRUSH' },
    { key: 'jet',    title: 'JET' },
    { key: 'tape',   title: 'TAPE' },
    { key: 'dub',    title: 'DUB ECHO' },
    { key: 'ring',   title: 'RING MOD' },
    { key: 'drive',  title: 'DRIVE' },
    { key: 'reverb', title: 'REVERB' }
];

function getFxShortBadge(fx, key) {
    if (!isSingleFxActive(fx, key)) return 'OFF';
    if (key === 'filter') {
        const t = fx.filterType === 'highpass' ? 'HP' : (fx.filterType === 'bandpass' ? 'BP' : 'LP');
        const f = fx.filterFreq >= 1000 ? (fx.filterFreq / 1000).toFixed(1) + 'k' : Math.round(fx.filterFreq);
        return t + ' ' + f;
    }
    if (key === 'crush') return fx.crush + '%';
    if (key === 'jet') return fx.jet + '%';
    if (key === 'tape') return fx.tape + '%';
    if (key === 'ring') return fx.ring + '%';
    if (key === 'dub') return fx.delayDiv + ' · ' + fx.delayMix + '%';
    if (key === 'drive') return fx.drive + '%';
    if (key === 'reverb') return fx.reverbMix + '%';
    return 'ON';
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

    const targetIdx = idx;
    const getActiveIdx = () => (state.padMode === 'fx' && state.fxSelectedPad === targetIdx) ? targetIdx : null;
    const getFx = () => {
        const curIdx = getActiveIdx();
        return curIdx != null ? state.fxPads[curIdx] : null;
    };
    const fx = getFx();
    const activeSub = state.fxActiveEffect || null;

    // Режим 1: Выбор эффекта из библиотеки
    if (!activeSub) {
        panel.innerHTML = `
            <div class="fx-header">
                <span class="fx-title">FX · PAD ${idx + 1} (${padName})</span>
                <div class="fx-header-actions">
                    <button class="fx-reset-btn" id="fxResetBtn" type="button">Сброс</button>
                    <button class="fx-close-btn" id="fxCloseBtn" type="button">✕</button>
                </div>
            </div>
            <div class="fx-picker-grid">
                ${FX_CATALOG.map(item => {
                    const isOn = isSingleFxActive(fx, item.key);
                    return `<button class="fx-pick-btn ${isOn ? 'fx-on' : ''}" data-fx-pick="${item.key}" type="button">
                        <span>${item.title}</span>
                        <span class="fx-pick-sub">${getFxShortBadge(fx, item.key)}</span>
                    </button>`;
                }).join('')}
            </div>
        `;
        panel.classList.add('visible');

        panel.querySelector('#fxCloseBtn').addEventListener('click', () => setPadMode(null));
        panel.querySelector('#fxResetBtn').addEventListener('click', () => {
            state.fxPads[idx] = defaultPadFx();
            applyLiveFxToPad(idx);
            renderFxPanel();
            updateModeBadges();
            saveCurrentPreset();
        });
        panel.querySelectorAll('[data-fx-pick]').forEach(btn => {
            btn.addEventListener('click', () => {
                state.fxActiveEffect = btn.dataset.fxPick;
                renderFxPanel();
            });
        });
        return;
    }

    // Режим 2: Детальная настройка выбранного эффекта
    const catItem = FX_CATALOG.find(c => c.key === activeSub) || { title: activeSub.toUpperCase() };
    let detailHtml = '';

    if (activeSub === 'filter') {
        const filterPct = freqToSlider(fx.filterFreq);
        const qPct = Math.round(((Math.min(18, Math.max(0.7, fx.filterQ || 3.5)) - 0.7) / 17.3) * 100);
        const freqDisplay = fx.filterFreq >= 1000 ? (fx.filterFreq / 1000).toFixed(1) + ' kHz' : Math.round(fx.filterFreq) + ' Hz';
        const typeLabel = fx.filterType === 'highpass' ? 'HP' : (fx.filterType === 'bandpass' ? 'BP' : 'LP');
        detailHtml = `
            <div class="fx-cell">
                <div class="fx-cell-top">
                    <span>TYPE & CUTOFF</span>
                    <button class="fx-type-btn" id="fxFilterTypeBtn" type="button">${typeLabel}</button>
                    <span class="fx-val" id="fxP1Val">${freqDisplay}</span>
                </div>
                <div class="fx-step-row">
                    <button class="fx-mini-btn" id="fxP1Down" type="button">−</button>
                    <div class="fx-bar-wrap" id="fxP1Bar"><div class="fx-bar-fill" style="width:${filterPct}%"></div></div>
                    <button class="fx-mini-btn" id="fxP1Up" type="button">+</button>
                </div>
            </div>
            <div class="fx-cell">
                <div class="fx-cell-top">
                    <span>RESONANCE (ACID)</span>
                    <span class="fx-val" id="fxP2Val">${(fx.filterQ || 3.5).toFixed(1)}</span>
                </div>
                <div class="fx-step-row">
                    <button class="fx-mini-btn" id="fxP2Down" type="button">−</button>
                    <div class="fx-bar-wrap" id="fxP2Bar"><div class="fx-bar-fill" style="width:${qPct}%"></div></div>
                    <button class="fx-mini-btn" id="fxP2Up" type="button">+</button>
                </div>
            </div>
        `;
    } else if (activeSub === 'dub') {
        detailHtml = `
            <div class="fx-cell">
                <div class="fx-cell-top">
                    <span>SYNC & MIX</span>
                    <div class="fx-chips">
                        ${['off', '1/4', '1/8', '1/16'].map(d => `<button class="fx-chip ${fx.delayDiv === d ? 'active' : ''}" data-div="${d}" type="button">${d === 'off' ? 'Off' : d}</button>`).join('')}
                    </div>
                    <span class="fx-val" id="fxP1Val">${fx.delayMix}%</span>
                </div>
                <div class="fx-step-row">
                    <button class="fx-mini-btn" id="fxP1Down" type="button">−</button>
                    <div class="fx-bar-wrap" id="fxP1Bar"><div class="fx-bar-fill" style="width:${fx.delayMix}%"></div></div>
                    <button class="fx-mini-btn" id="fxP1Up" type="button">+</button>
                </div>
            </div>
            <div class="fx-cell">
                <div class="fx-cell-top">
                    <span>FEEDBACK (TAIL)</span>
                    <span class="fx-val" id="fxP2Val">${fx.delayFb !== undefined ? fx.delayFb : 45}%</span>
                </div>
                <div class="fx-step-row">
                    <button class="fx-mini-btn" id="fxP2Down" type="button">−</button>
                    <div class="fx-bar-wrap" id="fxP2Bar"><div class="fx-bar-fill" style="width:${fx.delayFb !== undefined ? fx.delayFb : 45}%"></div></div>
                    <button class="fx-mini-btn" id="fxP2Up" type="button">+</button>
                </div>
            </div>
        `;
    } else {
        const valKey = activeSub === 'reverb' ? 'reverbMix' : activeSub;
        const curVal = fx[valKey] || 0;
        detailHtml = `
            <div class="fx-cell">
                <div class="fx-cell-top">
                    <span>AMOUNT</span>
                    <span class="fx-val" id="fxP1Val">${curVal}%</span>
                </div>
                <div class="fx-step-row">
                    <button class="fx-mini-btn" id="fxP1Down" type="button">−</button>
                    <div class="fx-bar-wrap" id="fxP1Bar"><div class="fx-bar-fill" style="width:${curVal}%"></div></div>
                    <button class="fx-mini-btn" id="fxP1Up" type="button">+</button>
                </div>
            </div>
        `;
    }

    panel.innerHTML = `
        <div class="fx-header">
            <div class="fx-header-actions">
                <button class="fx-reset-btn" id="fxBackBtn" type="button">← Эффекты</button>
                <span class="fx-title">PAD ${idx + 1} · ${catItem.title}</span>
            </div>
            <div class="fx-header-actions">
                <button class="fx-reset-btn" id="fxSingleResetBtn" type="button">Off</button>
                <button class="fx-close-btn" id="fxCloseBtn" type="button">✕</button>
            </div>
        </div>
        <div class="fx-detail-stack">${detailHtml}</div>
    `;
    panel.classList.add('visible');

    panel.querySelector('#fxBackBtn').addEventListener('click', () => {
        state.fxActiveEffect = null;
        renderFxPanel();
    });
    panel.querySelector('#fxCloseBtn').addEventListener('click', () => setPadMode(null));
    panel.querySelector('#fxSingleResetBtn').addEventListener('click', () => {
        const curFx = getFx();
        if (!curFx) return;
        if (activeSub === 'filter') { curFx.filterType = 'lowpass'; curFx.filterFreq = 20000; curFx.filterQ = 3.5; }
        else if (activeSub === 'dub') { curFx.delayDiv = 'off'; curFx.delayMix = 0; curFx.delayFb = 45; }
        else if (activeSub === 'reverb') { curFx.reverbMix = 0; }
        else { curFx[activeSub] = 0; }
        applyLiveFxToPad(idx);
        updateModeBadges();
        renderFxPanel();
        saveCurrentPreset();
    });

    const syncDetailView = () => {
        if (getActiveIdx() !== idx) return;
        const curFx = getFx();
        if (!curFx) return;
        const p1Val = panel.querySelector('#fxP1Val');
        const p1Bar = panel.querySelector('#fxP1Bar .fx-bar-fill');
        const p2Val = panel.querySelector('#fxP2Val');
        const p2Bar = panel.querySelector('#fxP2Bar .fx-bar-fill');

        if (activeSub === 'filter') {
            if (p1Val) p1Val.textContent = curFx.filterFreq >= 1000 ? (curFx.filterFreq / 1000).toFixed(1) + ' kHz' : Math.round(curFx.filterFreq) + ' Hz';
            if (p1Bar) p1Bar.style.width = freqToSlider(curFx.filterFreq) + '%';
            if (p2Val) p2Val.textContent = (curFx.filterQ || 3.5).toFixed(1);
            if (p2Bar) p2Bar.style.width = Math.round(((Math.min(18, Math.max(0.7, curFx.filterQ || 3.5)) - 0.7) / 17.3) * 100) + '%';
        } else if (activeSub === 'dub') {
            if (p1Val) p1Val.textContent = (curFx.delayMix || 0) + '%';
            if (p1Bar) p1Bar.style.width = (curFx.delayMix || 0) + '%';
            if (p2Val) p2Val.textContent = (curFx.delayFb !== undefined ? curFx.delayFb : 45) + '%';
            if (p2Bar) p2Bar.style.width = (curFx.delayFb !== undefined ? curFx.delayFb : 45) + '%';
            panel.querySelectorAll('.fx-chip').forEach(ch => ch.classList.toggle('active', ch.dataset.div === curFx.delayDiv));
        } else {
            const valKey = activeSub === 'reverb' ? 'reverbMix' : activeSub;
            const v = curFx[valKey] || 0;
            if (p1Val) p1Val.textContent = v + '%';
            if (p1Bar) p1Bar.style.width = v + '%';
        }
        applyLiveFxToPad(idx);
        updateModeBadges();
    };

    if (activeSub === 'filter') {
        panel.querySelector('#fxFilterTypeBtn').addEventListener('click', () => {
            const curFx = getFx();
            const order = ['lowpass', 'highpass', 'bandpass'];
            curFx.filterType = order[(order.indexOf(curFx.filterType || 'lowpass') + 1) % order.length];
            if (curFx.filterType === 'lowpass' && curFx.filterFreq > 15000) curFx.filterFreq = 1200;
            if (curFx.filterType === 'highpass' && curFx.filterFreq < 100) curFx.filterFreq = 600;
            if (curFx.filterType === 'bandpass' && (curFx.filterFreq > 8000 || curFx.filterFreq < 200)) curFx.filterFreq = 1100;
            applyLiveFxToPad(idx);
            updateModeBadges();
            renderFxPanel();
            saveCurrentPreset();
        });
        panel.querySelector('#fxP1Down').addEventListener('click', () => {
            if (getActiveIdx() !== targetIdx) return; getFx().filterFreq = sliderToFreq(Math.max(0, freqToSlider(getFx().filterFreq) - 10));
            syncDetailView(); saveCurrentPreset();
        });
        panel.querySelector('#fxP1Up').addEventListener('click', () => {
            if (getActiveIdx() !== targetIdx) return; getFx().filterFreq = sliderToFreq(Math.min(100, freqToSlider(getFx().filterFreq) + 10));
            syncDetailView(); saveCurrentPreset();
        });
        bindFxBarControl(panel.querySelector('#fxP1Bar'), (pct) => {
            if (getActiveIdx() !== idx) return;
            if (getActiveIdx() !== targetIdx) return; getFx().filterFreq = sliderToFreq(pct);
            syncDetailView();
        });
        panel.querySelector('#fxP2Down').addEventListener('click', () => {
            if (getActiveIdx() !== targetIdx) return; getFx().filterQ = Math.max(0.7, (getFx().filterQ || 3.5) - 1.5);
            syncDetailView(); saveCurrentPreset();
        });
        panel.querySelector('#fxP2Up').addEventListener('click', () => {
            if (getActiveIdx() !== targetIdx) return; getFx().filterQ = Math.min(18, (getFx().filterQ || 3.5) + 1.5);
            syncDetailView(); saveCurrentPreset();
        });
        bindFxBarControl(panel.querySelector('#fxP2Bar'), (pct) => {
            if (getActiveIdx() !== idx) return;
            if (getActiveIdx() !== targetIdx) return; getFx().filterQ = +(0.7 + (pct / 100) * 17.3).toFixed(1);
            syncDetailView();
        });
    } else if (activeSub === 'dub') {
        panel.querySelectorAll('.fx-chip').forEach(btn => {
            btn.addEventListener('click', () => {
                const curFx = getFx();
                curFx.delayDiv = btn.dataset.div;
                if (curFx.delayDiv !== 'off' && curFx.delayMix === 0) curFx.delayMix = 45;
                syncDetailView(); saveCurrentPreset();
            });
        });
        panel.querySelector('#fxP1Down').addEventListener('click', () => {
            if (getActiveIdx() !== targetIdx) return; getFx().delayMix = Math.max(0, (getFx().delayMix || 0) - 10);
            syncDetailView(); saveCurrentPreset();
        });
        panel.querySelector('#fxP1Up').addEventListener('click', () => {
            const curFx = getFx();
            curFx.delayMix = Math.min(100, (curFx.delayMix || 0) + 10);
            if (curFx.delayMix > 0 && curFx.delayDiv === 'off') curFx.delayDiv = '1/8';
            syncDetailView(); saveCurrentPreset();
        });
        bindFxBarControl(panel.querySelector('#fxP1Bar'), (pct) => {
            if (getActiveIdx() !== idx) return;
            const curFx = getFx();
            curFx.delayMix = pct;
            if (curFx.delayMix > 0 && curFx.delayDiv === 'off') curFx.delayDiv = '1/8';
            syncDetailView();
        });
        panel.querySelector('#fxP2Down').addEventListener('click', () => {
            if (getActiveIdx() !== targetIdx) return; getFx().delayFb = Math.max(0, (getFx().delayFb !== undefined ? getFx().delayFb : 45) - 10);
            syncDetailView(); saveCurrentPreset();
        });
        panel.querySelector('#fxP2Up').addEventListener('click', () => {
            if (getActiveIdx() !== targetIdx) return; getFx().delayFb = Math.min(88, (getFx().delayFb !== undefined ? getFx().delayFb : 45) + 10);
            syncDetailView(); saveCurrentPreset();
        });
        bindFxBarControl(panel.querySelector('#fxP2Bar'), (pct) => {
            if (getActiveIdx() !== idx) return;
            if (getActiveIdx() !== targetIdx) return; getFx().delayFb = Math.min(88, pct);
            syncDetailView();
        });
    } else {
        const valKey = activeSub === 'reverb' ? 'reverbMix' : activeSub;
        panel.querySelector('#fxP1Down').addEventListener('click', () => {
            if (getActiveIdx() !== targetIdx) return; getFx()[valKey] = Math.max(0, (getFx()[valKey] || 0) - 10);
            syncDetailView(); saveCurrentPreset();
        });
        panel.querySelector('#fxP1Up').addEventListener('click', () => {
            if (getActiveIdx() !== targetIdx) return; getFx()[valKey] = Math.min(100, (getFx()[valKey] || 0) + 10);
            syncDetailView(); saveCurrentPreset();
        });
        bindFxBarControl(panel.querySelector('#fxP1Bar'), (pct) => {
            if (getActiveIdx() !== idx) return;
            if (getActiveIdx() !== targetIdx) return; getFx()[valKey] = pct;
            syncDetailView();
        });
    }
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

function renderLiveKeysPanel() {
    const panel = document.getElementById('keysPanel');
    if (!panel) return;
    if (state.padMode !== 'keys') {
        panel.innerHTML = '';
        panel.classList.remove('visible');
        return;
    }
    if (state.fxSelectedPad == null) {
        state.fxSelectedPad = (state.lastTouchedPad != null) ? state.lastTouchedPad : 0;
    }
    if (typeof state.keysOctaveShift !== 'number') {
        state.keysOctaveShift = 0; // -2 .. +2 октавы
    }

    const idx = state.fxSelectedPad;
    const si = state.currentLayout ? state.currentLayout[idx] : idx;
    const padName = getPadLabel(si);
    const oct = state.keysOctaveShift;
    const octLabel = (oct > 0 ? '+' + oct : String(oct)) + ' OCT';

    const whiteNotes = [
        { semi: 0,  label: 'C' },
        { semi: 2,  label: 'D' },
        { semi: 4,  label: 'E' },
        { semi: 5,  label: 'F' },
        { semi: 7,  label: 'G' },
        { semi: 9,  label: 'A' },
        { semi: 11, label: 'B' },
        { semi: 12, label: 'C+' }
    ];
    // Позиции чёрных клавиш (в % от ширины 8 белых клавиш, каждая по 12.5%)
    const blackNotes = [
        { semi: 1,  label: 'C#', leftPct: 8.2 },
        { semi: 3,  label: 'D#', leftPct: 20.7 },
        { semi: 6,  label: 'F#', leftPct: 45.7 },
        { semi: 8,  label: 'G#', leftPct: 58.2 },
        { semi: 10, label: 'A#', leftPct: 70.7 }
    ];

    panel.innerHTML = `
        <div class="fx-header">
            <span class="fx-title">🎹 · PAD ${idx + 1} (${padName})</span>
            <div class="fx-header-actions">
                <button class="fx-reset-btn" id="keysOctDown" type="button">OCT −</button>
                <span class="fx-val" id="keysOctVal">${octLabel}</span>
                <button class="fx-reset-btn" id="keysOctUp" type="button">OCT +</button>
                <button class="fx-close-btn" id="keysCloseBtn" type="button">✕</button>
            </div>
        </div>
        <div class="live-keys-wrap" id="liveKeysWrap">
            <div class="live-white-keys">
                ${whiteNotes.map(n => `<div class="live-key-white" data-key-semi="${n.semi}">${n.label}</div>`).join('')}
            </div>
            ${blackNotes.map(n => `<div class="live-key-black" data-key-semi="${n.semi}" style="left:${n.leftPct}%">${n.label}</div>`).join('')}
        </div>
    `;
    panel.classList.add('visible');

    panel.querySelector('#keysCloseBtn').addEventListener('click', () => setPadMode(null));
    panel.querySelector('#keysOctDown').addEventListener('click', () => {
        state.keysOctaveShift = Math.max(-2, (state.keysOctaveShift || 0) - 1);
        renderLiveKeysPanel();
    });
    panel.querySelector('#keysOctUp').addEventListener('click', () => {
        state.keysOctaveShift = Math.min(2, (state.keysOctaveShift || 0) + 1);
        renderLiveKeysPanel();
    });

    const triggerNoteKey = (keyEl) => {
        if (!keyEl) return;
        resumeAudio();
        const semi = parseInt(keyEl.dataset.keySemi, 10);
        if (isNaN(semi)) return;
        const basePitch = (state.currentPitches && state.currentPitches[idx]) || 0;
        const totalSemi = basePitch + (state.keysOctaveShift || 0) * 12 + semi;
        keyEl.classList.add('pressed');
        setTimeout(() => keyEl.classList.remove('pressed'), 130);
        // Вызываем playPad с _fromPadSeq: true, чтобы играть отдельными нотами даже если в пэд записан паттерн
        playPad(idx, undefined, { padPitch: totalSemi, _fromKeys: true });
    };

    const wrap = panel.querySelector('#liveKeysWrap');
    let lastTouchTs = 0;
    wrap.addEventListener('touchstart', (e) => {
        e.preventDefault();
        e.stopPropagation();
        lastTouchTs = Date.now();
        for (let i = 0; i < e.changedTouches.length; i++) {
            const t = e.changedTouches[i];
            const hitEl = document.elementFromPoint(t.clientX, t.clientY);
            const keyEl = hitEl && hitEl.closest('[data-key-semi]');
            if (keyEl) triggerNoteKey(keyEl);
        }
    }, { passive: false });

    wrap.addEventListener('mousedown', (e) => {
        if (Date.now() - lastTouchTs < 500) return;
        e.preventDefault();
        const keyEl = e.target.closest('[data-key-semi]');
        if (keyEl) triggerNoteKey(keyEl);
    });
}

export function setPadMode(mode) {
    state.padMode = (state.padMode === mode) ? null : mode;
    const holdBtn = document.getElementById('modeHoldBtn');
    const bridgeBtn = document.getElementById('modeBridgeBtn');
    const padBtn = document.getElementById('modePadBtn');
    const keysBtn = document.getElementById('modeKeysBtn');
    const pianoBtn = document.getElementById('modePianoBtn');
    const fxBtn = document.getElementById('modeFxBtn');

    if (holdBtn) holdBtn.classList.toggle('active-hold', state.padMode === 'hold');
    if (bridgeBtn) bridgeBtn.classList.toggle('active-bridge', state.padMode === 'bridge');
    if (padBtn) padBtn.classList.toggle('active-pad', state.padMode === 'pad');
    if (keysBtn) keysBtn.classList.toggle('active-keys', state.padMode === 'keys');
    if (pianoBtn) pianoBtn.classList.toggle('active-piano', state.padMode === 'piano');
    if (fxBtn) fxBtn.classList.toggle('active-fx', state.padMode === 'fx');

    state.fxSelectedPad = (state.padMode === 'keys' || state.padMode === 'piano') ? (state.lastTouchedPad != null ? state.lastTouchedPad : 0) : null;
    state.fxActiveEffect = null;
    if (!state.padMode) {
        setStatus(state.isRecording ? 'recording' : (state.isPlaying ? 'playing' : 'ready'));
    }

    renderFxPanel();
    renderPadParamsPanel();
    renderLiveKeysPanel();
    renderSequencerPanel();
    updateModeBadges();
}
window.__setPadModeFn = setPadMode;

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
        return true;
    }
    if (state.padMode === 'keys') {
        state.fxSelectedPad = padIndex;
        renderLiveKeysPanel();
        updateModeBadges();
        return true;
    }
    if (state.padMode === 'piano') {
        state.fxSelectedPad = padIndex;
        renderSequencerPanel();
        updateModeBadges();
        return true;
    }
    if (state.padMode === 'fx') {
        if (state.fxSelectedPad !== padIndex) {
            saveCurrentPreset();
        }
        state.fxSelectedPad = padIndex;
        state.fxActiveEffect = null;
        renderFxPanel();
        updateModeBadges();
        return true;
    }
    return false;
}

export function hasActiveFx(fx) {
    if (!fx) return false;
    return ['filter', 'crush', 'jet', 'tape', 'ring', 'dub', 'drive', 'reverb'].some(k => isSingleFxActive(fx, k));
}

export function applyLiveFxToPad(padIndex) {
    if (!state.audioCtx || !state.livePadFxNodes || !state.livePadFxNodes[padIndex]) return;
    ensurePadModeArrays();
    const fx = state.fxPads[padIndex];
    const now = state.audioCtx.currentTime;
    state.livePadFxNodes[padIndex].forEach(entry => {
        try {
            if (entry.filter) {
                entry.filter.type = fx.filterType || 'lowpass';
                const active = isSingleFxActive(fx, 'filter');
                entry.filter.Q.setValueAtTime(active ? (fx.filterQ || 3.5) : 0.7, now);
                entry.filter.frequency.setValueAtTime(Math.max(35, Math.min(20000, fx.filterFreq)), now);
            }
            if (entry.crushShaper) {
                entry.crushShaper.curve = (fx.crush || 0) > 0 ? makeBitcrushCurve(fx.crush) : BYPASS_SHAPER_CURVE;
            }
            if (entry.shaper && entry.postDriveGain) {
                entry.shaper.curve = (fx.drive || 0) > 0 ? makeDistortionCurve(fx.drive) : BYPASS_SHAPER_CURVE;
                entry.postDriveGain.gain.setValueAtTime(1.0 / (1 + ((fx.drive || 0) / 100) * 0.35), now);
            }
            if (entry.jetLfoGain && entry.jetWet) {
                const j = (fx.jet || 0) / 100;
                entry.jetLfoGain.gain.setValueAtTime(j * 0.004, now);
                entry.jetWet.gain.setValueAtTime(j * 0.85, now);
            }
            if (entry.tapeLfoGain) {
                const tp = (fx.tape || 0) / 100;
                entry.tapeLfoGain.gain.setValueAtTime(tp * 0.008, now);
            }
            if (entry.ringOsc && entry.ringWet && entry.ringDry) {
                const rVal = (fx.ring || 0) / 100;
                const freq = 45 + rVal * 850;
                entry.ringOsc.frequency.setValueAtTime(freq, now);
                entry.ringWet.gain.setValueAtTime(rVal, now);
                entry.ringDry.gain.setValueAtTime(1 - rVal * 0.75, now);
            }
            if (entry.delay && entry.delayWet && entry.delayFb) {
                const dTime = delayDivSeconds(fx.delayDiv);
                const dMix = (dTime > 0) ? ((fx.delayMix || 0) / 100) : 0;
                if (dTime > 0) entry.delay.delayTime.setValueAtTime(Math.min(1.9, dTime), now);
                entry.delayFb.gain.setValueAtTime(Math.min(0.88, (fx.delayFb !== undefined ? fx.delayFb : 45) / 100), now);
                entry.delayWet.gain.setValueAtTime(dMix * 0.85, now);
            }
            if (entry.reverbWet) {
                entry.reverbWet.gain.setValueAtTime(((fx.reverbMix || 0) / 100) * 0.75, now);
            }
        } catch (e) {}
    });
}

/**
 * Полный живой FX-рэк на каждый пэд:
 * [Crush -> Acid Filter -> Drive -> Tape Wobble -> Dry + Jet Flanger + Dub Echo + Reverb]
 */
export function connectPadWithFx(ctx, sourceNode, destinationNode, padIndex, fxOverride) {
    ensurePadModeArrays();
    const fx = fxOverride || state.fxPads[padIndex];
    const isPadSelectedInFx = (state.padMode === 'fx' && state.fxSelectedPad === padIndex);
    if (!hasActiveFx(fx) && !isPadSelectedInFx) {
        sourceNode.connect(destinationNode);
        return () => {};
    }

    const nodes = [];
    const oscs = [];
    let current = sourceNode;

    // 1. Bitcrush / Lo-Fi
    const crushShaper = ctx.createWaveShaper();
    crushShaper.curve = (fx.crush || 0) > 0 ? makeBitcrushCurve(fx.crush) : BYPASS_SHAPER_CURVE;
    current.connect(crushShaper);
    current = crushShaper;
    nodes.push(crushShaper);

    // 2. Acid Filter (LP / HP / BP + Resonance)
    const filter = ctx.createBiquadFilter();
    filter.type = fx.filterType || 'lowpass';
    const fActive = isSingleFxActive(fx, 'filter');
    filter.Q.setValueAtTime(fActive ? (fx.filterQ || 3.5) : 0.7, ctx.currentTime);
    filter.frequency.setValueAtTime(Math.max(35, Math.min(20000, fx.filterFreq)), ctx.currentTime);
    current.connect(filter);
    current = filter;
    nodes.push(filter);

    // 3. Drive
    const shaper = ctx.createWaveShaper();
    shaper.curve = (fx.drive || 0) > 0 ? makeDistortionCurve(fx.drive) : BYPASS_SHAPER_CURVE;
    const postDriveGain = ctx.createGain();
    postDriveGain.gain.setValueAtTime(1.0 / (1 + ((fx.drive || 0) / 100) * 0.35), ctx.currentTime);
    current.connect(shaper);
    shaper.connect(postDriveGain);
    current = postDriveGain;
    nodes.push(shaper, postDriveGain);

    // 4. Tape Wobble (винтажная кассетная детонация питча через LFO-модулированный Delay)
    const tapeDelay = ctx.createDelay(0.1);
    tapeDelay.delayTime.setValueAtTime(0.015, ctx.currentTime);
    const tapeLfo = ctx.createOscillator();
    tapeLfo.type = 'sine';
    tapeLfo.frequency.setValueAtTime(3.2, ctx.currentTime);
    const tapeLfoGain = ctx.createGain();
    tapeLfoGain.gain.setValueAtTime(((fx.tape || 0) / 100) * 0.008, ctx.currentTime);
    tapeLfo.connect(tapeLfoGain);
    tapeLfoGain.connect(tapeDelay.delayTime);
    tapeLfo.start();
    current.connect(tapeDelay);
    current = tapeDelay;
    nodes.push(tapeDelay, tapeLfo, tapeLfoGain);
    oscs.push(tapeLfo);

    // 4.5. Ring Modulator (амплитудная модуляция осциллятором для металлического/робот саунда)
    const rModVal = (fx.ring || 0) / 100;
    const ringDry = ctx.createGain();
    ringDry.gain.setValueAtTime(1 - rModVal * 0.75, ctx.currentTime);
    const ringWet = ctx.createGain();
    ringWet.gain.setValueAtTime(rModVal, ctx.currentTime);
    const ringModGain = ctx.createGain();
    ringModGain.gain.setValueAtTime(0, ctx.currentTime);
    const ringOsc = ctx.createOscillator();
    ringOsc.type = 'sine';
    ringOsc.frequency.setValueAtTime(45 + rModVal * 850, ctx.currentTime);
    ringOsc.connect(ringModGain.gain);
    ringOsc.start();

    const postRingBus = ctx.createGain();
    current.connect(ringDry);
    ringDry.connect(postRingBus);
    current.connect(ringModGain);
    ringModGain.connect(ringWet);
    ringWet.connect(postRingBus);

    current = postRingBus;
    nodes.push(ringDry, ringWet, ringModGain, ringOsc, postRingBus);
    oscs.push(ringOsc);

    // Dry выход
    current.connect(destinationNode);

    // 5. Jet Flanger / Phaser
    const jetDelay = ctx.createDelay(0.05);
    jetDelay.delayTime.setValueAtTime(0.006, ctx.currentTime);
    const jetLfo = ctx.createOscillator();
    jetLfo.type = 'sine';
    jetLfo.frequency.setValueAtTime(0.45, ctx.currentTime);
    const jetLfoGain = ctx.createGain();
    const jVal = (fx.jet || 0) / 100;
    jetLfoGain.gain.setValueAtTime(jVal * 0.004, ctx.currentTime);
    const jetFb = ctx.createGain();
    jetFb.gain.setValueAtTime(0.65, ctx.currentTime);
    const jetWet = ctx.createGain();
    jetWet.gain.setValueAtTime(jVal * 0.85, ctx.currentTime);

    jetLfo.connect(jetLfoGain);
    jetLfoGain.connect(jetDelay.delayTime);
    jetLfo.start();
    current.connect(jetDelay);
    jetDelay.connect(jetFb);
    jetFb.connect(jetDelay);
    jetDelay.connect(jetWet);
    jetWet.connect(destinationNode);
    nodes.push(jetDelay, jetLfo, jetLfoGain, jetFb, jetWet);
    oscs.push(jetLfo);

    // 6. Dub Echo (BPM Delay + LP-фильтр в петле обратной связи)
    const delay = ctx.createDelay(2.0);
    const dTime = delayDivSeconds(fx.delayDiv);
    delay.delayTime.setValueAtTime(dTime > 0 ? Math.min(1.9, dTime) : (60 / (state.bpm || 90)) / 2, ctx.currentTime);
    const dubTone = ctx.createBiquadFilter();
    dubTone.type = 'lowpass';
    dubTone.frequency.setValueAtTime(2600, ctx.currentTime);
    const delayFb = ctx.createGain();
    delayFb.gain.setValueAtTime(Math.min(0.88, (fx.delayFb !== undefined ? fx.delayFb : 45) / 100), ctx.currentTime);
    const delayWet = ctx.createGain();
    const dMix = (dTime > 0) ? ((fx.delayMix || 0) / 100) : 0;
    delayWet.gain.setValueAtTime(dMix * 0.85, ctx.currentTime);

    current.connect(delay);
    delay.connect(dubTone);
    dubTone.connect(delayFb);
    delayFb.connect(delay);
    dubTone.connect(delayWet);
    delayWet.connect(destinationNode);
    nodes.push(delay, dubTone, delayFb, delayWet);

    // 7. Reverb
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

    const liveEntry = { filter, crushShaper, shaper, postDriveGain, jetLfoGain, jetWet, tapeLfoGain, ringOsc, ringWet, ringDry, delay, delayFb, delayWet, reverbWet };
    if (!state.livePadFxNodes) state.livePadFxNodes = {};
    if (!state.livePadFxNodes[padIndex]) state.livePadFxNodes[padIndex] = [];
    state.livePadFxNodes[padIndex].push(liveEntry);

    return () => {
        setTimeout(() => {
            if (state.livePadFxNodes && state.livePadFxNodes[padIndex]) {
                const i = state.livePadFxNodes[padIndex].indexOf(liveEntry);
                if (i !== -1) state.livePadFxNodes[padIndex].splice(i, 1);
            }
            for (const o of oscs) {
                try { o.stop(); } catch (e) {}
            }
            for (const n of nodes) {
                try { n.disconnect(); } catch (e) {}
            }
        }, 2500);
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
        padEl.classList.toggle('fx-selected-pad', (state.padMode === 'fx' || state.padMode === 'pad' || state.padMode === 'keys' || state.padMode === 'piano') && state.fxSelectedPad === idx);

        let seqBadge = padEl.querySelector('.pad-seq-badge');
        if (!seqBadge) {
            seqBadge = document.createElement('span');
            seqBadge.className = 'pad-seq-badge';
            padEl.appendChild(seqBadge);
        }
        const seqLbl = (state._seqHooks && state._seqHooks.getPadSeqBadgeLabel)
            ? state._seqHooks.getPadSeqBadgeLabel(idx)
            : '';
        seqBadge.textContent = seqLbl;
        seqBadge.classList.toggle('has-seq', !!seqLbl);
    });
}
window.__updateModeBadgesFn = updateModeBadges;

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

const FX_CATALOG = [
    { key: 'filter', title: 'FILTER' },
    { key: 'crush',  title: 'CRUSH' },
    { key: 'jet',    title: 'JET' },
    { key: 'tape',   title: 'TAPE' },
    { key: 'dub',    title: 'DUB ECHO' },
    { key: 'ring',   title: 'RING MOD' },
    { key: 'drive',  title: 'DRIVE' },
    { key: 'reverb', title: 'REVERB' }
];

function getFxShortBadge(fx, key) {
    if (!isSingleFxActive(fx, key)) return 'OFF';
    if (key === 'filter') {
        const t = fx.filterType === 'highpass' ? 'HP' : (fx.filterType === 'bandpass' ? 'BP' : 'LP');
        const f = fx.filterFreq >= 1000 ? (fx.filterFreq / 1000).toFixed(1) + 'k' : Math.round(fx.filterFreq);
        return t + ' ' + f;
    }
    if (key === 'crush') return fx.crush + '%';
    if (key === 'jet') return fx.jet + '%';
    if (key === 'tape') return fx.tape + '%';
    if (key === 'ring') return fx.ring + '%';
    if (key === 'dub') return fx.delayDiv + ' · ' + fx.delayMix + '%';
    if (key === 'drive') return fx.drive + '%';
    if (key === 'reverb') return fx.reverbMix + '%';
    return 'ON';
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

    const targetIdx = idx;
    const getActiveIdx = () => (state.padMode === 'fx' && state.fxSelectedPad === targetIdx) ? targetIdx : null;
    const getFx = () => {
        const curIdx = getActiveIdx();
        return curIdx != null ? state.fxPads[curIdx] : null;
    };
    const fx = getFx();
    const activeSub = state.fxActiveEffect || null;

    // Режим 1: Выбор эффекта из библиотеки
    if (!activeSub) {
        panel.innerHTML = `
            <div class="fx-header">
                <span class="fx-title">FX · PAD ${idx + 1} (${padName})</span>
                <div class="fx-header-actions">
                    <button class="fx-reset-btn" id="fxResetBtn" type="button">Сброс</button>
                    <button class="fx-close-btn" id="fxCloseBtn" type="button">✕</button>
                </div>
            </div>
            <div class="fx-picker-grid">
                ${FX_CATALOG.map(item => {
                    const isOn = isSingleFxActive(fx, item.key);
                    return `<button class="fx-pick-btn ${isOn ? 'fx-on' : ''}" data-fx-pick="${item.key}" type="button">
                        <span>${item.title}</span>
                        <span class="fx-pick-sub">${getFxShortBadge(fx, item.key)}</span>
                    </button>`;
                }).join('')}
            </div>
        `;
        panel.classList.add('visible');

        panel.querySelector('#fxCloseBtn').addEventListener('click', () => setPadMode(null));
        panel.querySelector('#fxResetBtn').addEventListener('click', () => {
            state.fxPads[idx] = defaultPadFx();
            applyLiveFxToPad(idx);
            renderFxPanel();
            updateModeBadges();
            saveCurrentPreset();
        });
        panel.querySelectorAll('[data-fx-pick]').forEach(btn => {
            btn.addEventListener('click', () => {
                state.fxActiveEffect = btn.dataset.fxPick;
                renderFxPanel();
            });
        });
        return;
    }

    // Режим 2: Детальная настройка выбранного эффекта
    const catItem = FX_CATALOG.find(c => c.key === activeSub) || { title: activeSub.toUpperCase() };
    let detailHtml = '';

    if (activeSub === 'filter') {
        const filterPct = freqToSlider(fx.filterFreq);
        const qPct = Math.round(((Math.min(18, Math.max(0.7, fx.filterQ || 3.5)) - 0.7) / 17.3) * 100);
        const freqDisplay = fx.filterFreq >= 1000 ? (fx.filterFreq / 1000).toFixed(1) + ' kHz' : Math.round(fx.filterFreq) + ' Hz';
        const typeLabel = fx.filterType === 'highpass' ? 'HP' : (fx.filterType === 'bandpass' ? 'BP' : 'LP');
        detailHtml = `
            <div class="fx-cell">
                <div class="fx-cell-top">
                    <span>TYPE & CUTOFF</span>
                    <button class="fx-type-btn" id="fxFilterTypeBtn" type="button">${typeLabel}</button>
                    <span class="fx-val" id="fxP1Val">${freqDisplay}</span>
                </div>
                <div class="fx-step-row">
                    <button class="fx-mini-btn" id="fxP1Down" type="button">−</button>
                    <div class="fx-bar-wrap" id="fxP1Bar"><div class="fx-bar-fill" style="width:${filterPct}%"></div></div>
                    <button class="fx-mini-btn" id="fxP1Up" type="button">+</button>
                </div>
            </div>
            <div class="fx-cell">
                <div class="fx-cell-top">
                    <span>RESONANCE (ACID)</span>
                    <span class="fx-val" id="fxP2Val">${(fx.filterQ || 3.5).toFixed(1)}</span>
                </div>
                <div class="fx-step-row">
                    <button class="fx-mini-btn" id="fxP2Down" type="button">−</button>
                    <div class="fx-bar-wrap" id="fxP2Bar"><div class="fx-bar-fill" style="width:${qPct}%"></div></div>
                    <button class="fx-mini-btn" id="fxP2Up" type="button">+</button>
                </div>
            </div>
        `;
    } else if (activeSub === 'dub') {
        detailHtml = `
            <div class="fx-cell">
                <div class="fx-cell-top">
                    <span>SYNC & MIX</span>
                    <div class="fx-chips">
                        ${['off', '1/4', '1/8', '1/16'].map(d => `<button class="fx-chip ${fx.delayDiv === d ? 'active' : ''}" data-div="${d}" type="button">${d === 'off' ? 'Off' : d}</button>`).join('')}
                    </div>
                    <span class="fx-val" id="fxP1Val">${fx.delayMix}%</span>
                </div>
                <div class="fx-step-row">
                    <button class="fx-mini-btn" id="fxP1Down" type="button">−</button>
                    <div class="fx-bar-wrap" id="fxP1Bar"><div class="fx-bar-fill" style="width:${fx.delayMix}%"></div></div>
                    <button class="fx-mini-btn" id="fxP1Up" type="button">+</button>
                </div>
            </div>
            <div class="fx-cell">
                <div class="fx-cell-top">
                    <span>FEEDBACK (TAIL)</span>
                    <span class="fx-val" id="fxP2Val">${fx.delayFb !== undefined ? fx.delayFb : 45}%</span>
                </div>
                <div class="fx-step-row">
                    <button class="fx-mini-btn" id="fxP2Down" type="button">−</button>
                    <div class="fx-bar-wrap" id="fxP2Bar"><div class="fx-bar-fill" style="width:${fx.delayFb !== undefined ? fx.delayFb : 45}%"></div></div>
                    <button class="fx-mini-btn" id="fxP2Up" type="button">+</button>
                </div>
            </div>
        `;
    } else {
        const valKey = activeSub === 'reverb' ? 'reverbMix' : activeSub;
        const curVal = fx[valKey] || 0;
        detailHtml = `
            <div class="fx-cell">
                <div class="fx-cell-top">
                    <span>AMOUNT</span>
                    <span class="fx-val" id="fxP1Val">${curVal}%</span>
                </div>
                <div class="fx-step-row">
                    <button class="fx-mini-btn" id="fxP1Down" type="button">−</button>
                    <div class="fx-bar-wrap" id="fxP1Bar"><div class="fx-bar-fill" style="width:${curVal}%"></div></div>
                    <button class="fx-mini-btn" id="fxP1Up" type="button">+</button>
                </div>
            </div>
        `;
    }

    panel.innerHTML = `
        <div class="fx-header">
            <div class="fx-header-actions">
                <button class="fx-reset-btn" id="fxBackBtn" type="button">← Эффекты</button>
                <span class="fx-title">PAD ${idx + 1} · ${catItem.title}</span>
            </div>
            <div class="fx-header-actions">
                <button class="fx-reset-btn" id="fxSingleResetBtn" type="button">Off</button>
                <button class="fx-close-btn" id="fxCloseBtn" type="button">✕</button>
            </div>
        </div>
        <div class="fx-detail-stack">${detailHtml}</div>
    `;
    panel.classList.add('visible');

    panel.querySelector('#fxBackBtn').addEventListener('click', () => {
        state.fxActiveEffect = null;
        renderFxPanel();
    });
    panel.querySelector('#fxCloseBtn').addEventListener('click', () => setPadMode(null));
    panel.querySelector('#fxSingleResetBtn').addEventListener('click', () => {
        const curFx = getFx();
        if (!curFx) return;
        if (activeSub === 'filter') { curFx.filterType = 'lowpass'; curFx.filterFreq = 20000; curFx.filterQ = 3.5; }
        else if (activeSub === 'dub') { curFx.delayDiv = 'off'; curFx.delayMix = 0; curFx.delayFb = 45; }
        else if (activeSub === 'reverb') { curFx.reverbMix = 0; }
        else { curFx[activeSub] = 0; }
        applyLiveFxToPad(idx);
        updateModeBadges();
        renderFxPanel();
        saveCurrentPreset();
    });

    const syncDetailView = () => {
        if (getActiveIdx() !== idx) return;
        const curFx = getFx();
        if (!curFx) return;
        const p1Val = panel.querySelector('#fxP1Val');
        const p1Bar = panel.querySelector('#fxP1Bar .fx-bar-fill');
        const p2Val = panel.querySelector('#fxP2Val');
        const p2Bar = panel.querySelector('#fxP2Bar .fx-bar-fill');

        if (activeSub === 'filter') {
            if (p1Val) p1Val.textContent = curFx.filterFreq >= 1000 ? (curFx.filterFreq / 1000).toFixed(1) + ' kHz' : Math.round(curFx.filterFreq) + ' Hz';
            if (p1Bar) p1Bar.style.width = freqToSlider(curFx.filterFreq) + '%';
            if (p2Val) p2Val.textContent = (curFx.filterQ || 3.5).toFixed(1);
            if (p2Bar) p2Bar.style.width = Math.round(((Math.min(18, Math.max(0.7, curFx.filterQ || 3.5)) - 0.7) / 17.3) * 100) + '%';
        } else if (activeSub === 'dub') {
            if (p1Val) p1Val.textContent = (curFx.delayMix || 0) + '%';
            if (p1Bar) p1Bar.style.width = (curFx.delayMix || 0) + '%';
            if (p2Val) p2Val.textContent = (curFx.delayFb !== undefined ? curFx.delayFb : 45) + '%';
            if (p2Bar) p2Bar.style.width = (curFx.delayFb !== undefined ? curFx.delayFb : 45) + '%';
            panel.querySelectorAll('.fx-chip').forEach(ch => ch.classList.toggle('active', ch.dataset.div === curFx.delayDiv));
        } else {
            const valKey = activeSub === 'reverb' ? 'reverbMix' : activeSub;
            const v = curFx[valKey] || 0;
            if (p1Val) p1Val.textContent = v + '%';
            if (p1Bar) p1Bar.style.width = v + '%';
        }
        applyLiveFxToPad(idx);
        updateModeBadges();
    };

    if (activeSub === 'filter') {
        panel.querySelector('#fxFilterTypeBtn').addEventListener('click', () => {
            const curFx = getFx();
            const order = ['lowpass', 'highpass', 'bandpass'];
            curFx.filterType = order[(order.indexOf(curFx.filterType || 'lowpass') + 1) % order.length];
            if (curFx.filterType === 'lowpass' && curFx.filterFreq > 15000) curFx.filterFreq = 1200;
            if (curFx.filterType === 'highpass' && curFx.filterFreq < 100) curFx.filterFreq = 600;
            if (curFx.filterType === 'bandpass' && (curFx.filterFreq > 8000 || curFx.filterFreq < 200)) curFx.filterFreq = 1100;
            applyLiveFxToPad(idx);
            updateModeBadges();
            renderFxPanel();
            saveCurrentPreset();
        });
        panel.querySelector('#fxP1Down').addEventListener('click', () => {
            if (getActiveIdx() !== targetIdx) return; getFx().filterFreq = sliderToFreq(Math.max(0, freqToSlider(getFx().filterFreq) - 10));
            syncDetailView(); saveCurrentPreset();
        });
        panel.querySelector('#fxP1Up').addEventListener('click', () => {
            if (getActiveIdx() !== targetIdx) return; getFx().filterFreq = sliderToFreq(Math.min(100, freqToSlider(getFx().filterFreq) + 10));
            syncDetailView(); saveCurrentPreset();
        });
        bindFxBarControl(panel.querySelector('#fxP1Bar'), (pct) => {
            if (getActiveIdx() !== idx) return;
            if (getActiveIdx() !== targetIdx) return; getFx().filterFreq = sliderToFreq(pct);
            syncDetailView();
        });
        panel.querySelector('#fxP2Down').addEventListener('click', () => {
            if (getActiveIdx() !== targetIdx) return; getFx().filterQ = Math.max(0.7, (getFx().filterQ || 3.5) - 1.5);
            syncDetailView(); saveCurrentPreset();
        });
        panel.querySelector('#fxP2Up').addEventListener('click', () => {
            if (getActiveIdx() !== targetIdx) return; getFx().filterQ = Math.min(18, (getFx().filterQ || 3.5) + 1.5);
            syncDetailView(); saveCurrentPreset();
        });
        bindFxBarControl(panel.querySelector('#fxP2Bar'), (pct) => {
            if (getActiveIdx() !== idx) return;
            if (getActiveIdx() !== targetIdx) return; getFx().filterQ = +(0.7 + (pct / 100) * 17.3).toFixed(1);
            syncDetailView();
        });
    } else if (activeSub === 'dub') {
        panel.querySelectorAll('.fx-chip').forEach(btn => {
            btn.addEventListener('click', () => {
                const curFx = getFx();
                curFx.delayDiv = btn.dataset.div;
                if (curFx.delayDiv !== 'off' && curFx.delayMix === 0) curFx.delayMix = 45;
                syncDetailView(); saveCurrentPreset();
            });
        });
        panel.querySelector('#fxP1Down').addEventListener('click', () => {
            if (getActiveIdx() !== targetIdx) return; getFx().delayMix = Math.max(0, (getFx().delayMix || 0) - 10);
            syncDetailView(); saveCurrentPreset();
        });
        panel.querySelector('#fxP1Up').addEventListener('click', () => {
            const curFx = getFx();
            curFx.delayMix = Math.min(100, (curFx.delayMix || 0) + 10);
            if (curFx.delayMix > 0 && curFx.delayDiv === 'off') curFx.delayDiv = '1/8';
            syncDetailView(); saveCurrentPreset();
        });
        bindFxBarControl(panel.querySelector('#fxP1Bar'), (pct) => {
            if (getActiveIdx() !== idx) return;
            const curFx = getFx();
            curFx.delayMix = pct;
            if (curFx.delayMix > 0 && curFx.delayDiv === 'off') curFx.delayDiv = '1/8';
            syncDetailView();
        });
        panel.querySelector('#fxP2Down').addEventListener('click', () => {
            if (getActiveIdx() !== targetIdx) return; getFx().delayFb = Math.max(0, (getFx().delayFb !== undefined ? getFx().delayFb : 45) - 10);
            syncDetailView(); saveCurrentPreset();
        });
        panel.querySelector('#fxP2Up').addEventListener('click', () => {
            if (getActiveIdx() !== targetIdx) return; getFx().delayFb = Math.min(88, (getFx().delayFb !== undefined ? getFx().delayFb : 45) + 10);
            syncDetailView(); saveCurrentPreset();
        });
        bindFxBarControl(panel.querySelector('#fxP2Bar'), (pct) => {
            if (getActiveIdx() !== idx) return;
            if (getActiveIdx() !== targetIdx) return; getFx().delayFb = Math.min(88, pct);
            syncDetailView();
        });
    } else {
        const valKey = activeSub === 'reverb' ? 'reverbMix' : activeSub;
        panel.querySelector('#fxP1Down').addEventListener('click', () => {
            if (getActiveIdx() !== targetIdx) return; getFx()[valKey] = Math.max(0, (getFx()[valKey] || 0) - 10);
            syncDetailView(); saveCurrentPreset();
        });
        panel.querySelector('#fxP1Up').addEventListener('click', () => {
            if (getActiveIdx() !== targetIdx) return; getFx()[valKey] = Math.min(100, (getFx()[valKey] || 0) + 10);
            syncDetailView(); saveCurrentPreset();
        });
        bindFxBarControl(panel.querySelector('#fxP1Bar'), (pct) => {
            if (getActiveIdx() !== idx) return;
            if (getActiveIdx() !== targetIdx) return; getFx()[valKey] = pct;
            syncDetailView();
        });
    }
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

function renderLiveKeysPanel() {
    const panel = document.getElementById('keysPanel');
    if (!panel) return;
    if (state.padMode !== 'keys') {
        panel.innerHTML = '';
        panel.classList.remove('visible');
        return;
    }
    if (state.fxSelectedPad == null) {
        state.fxSelectedPad = (state.lastTouchedPad != null) ? state.lastTouchedPad : 0;
    }
    if (typeof state.keysOctaveShift !== 'number') {
        state.keysOctaveShift = 0; // -2 .. +2 октавы
    }

    const idx = state.fxSelectedPad;
    const si = state.currentLayout ? state.currentLayout[idx] : idx;
    const padName = getPadLabel(si);
    const oct = state.keysOctaveShift;
    const octLabel = (oct > 0 ? '+' + oct : String(oct)) + ' OCT';

    const whiteNotes = [
        { semi: 0,  label: 'C' },
        { semi: 2,  label: 'D' },
        { semi: 4,  label: 'E' },
        { semi: 5,  label: 'F' },
        { semi: 7,  label: 'G' },
        { semi: 9,  label: 'A' },
        { semi: 11, label: 'B' },
        { semi: 12, label: 'C+' }
    ];
    // Позиции чёрных клавиш (в % от ширины 8 белых клавиш, каждая по 12.5%)
    const blackNotes = [
        { semi: 1,  label: 'C#', leftPct: 8.2 },
        { semi: 3,  label: 'D#', leftPct: 20.7 },
        { semi: 6,  label: 'F#', leftPct: 45.7 },
        { semi: 8,  label: 'G#', leftPct: 58.2 },
        { semi: 10, label: 'A#', leftPct: 70.7 }
    ];

    panel.innerHTML = `
        <div class="fx-header">
            <span class="fx-title">🎹 · PAD ${idx + 1} (${padName})</span>
            <div class="fx-header-actions">
                <button class="fx-reset-btn" id="keysOctDown" type="button">OCT −</button>
                <span class="fx-val" id="keysOctVal">${octLabel}</span>
                <button class="fx-reset-btn" id="keysOctUp" type="button">OCT +</button>
                <button class="fx-close-btn" id="keysCloseBtn" type="button">✕</button>
            </div>
        </div>
        <div class="live-keys-wrap" id="liveKeysWrap">
            <div class="live-white-keys">
                ${whiteNotes.map(n => `<div class="live-key-white" data-key-semi="${n.semi}">${n.label}</div>`).join('')}
            </div>
            ${blackNotes.map(n => `<div class="live-key-black" data-key-semi="${n.semi}" style="left:${n.leftPct}%">${n.label}</div>`).join('')}
        </div>
    `;
    panel.classList.add('visible');

    panel.querySelector('#keysCloseBtn').addEventListener('click', () => setPadMode(null));
    panel.querySelector('#keysOctDown').addEventListener('click', () => {
        state.keysOctaveShift = Math.max(-2, (state.keysOctaveShift || 0) - 1);
        renderLiveKeysPanel();
    });
    panel.querySelector('#keysOctUp').addEventListener('click', () => {
        state.keysOctaveShift = Math.min(2, (state.keysOctaveShift || 0) + 1);
        renderLiveKeysPanel();
    });

    const triggerNoteKey = (keyEl) => {
        if (!keyEl) return;
        resumeAudio();
        const semi = parseInt(keyEl.dataset.keySemi, 10);
        if (isNaN(semi)) return;
        const basePitch = (state.currentPitches && state.currentPitches[idx]) || 0;
        const totalSemi = basePitch + (state.keysOctaveShift || 0) * 12 + semi;
        keyEl.classList.add('pressed');
        setTimeout(() => keyEl.classList.remove('pressed'), 130);
        // Вызываем playPad с _fromPadSeq: true, чтобы играть отдельными нотами даже если в пэд записан паттерн
        playPad(idx, undefined, { padPitch: totalSemi, _fromKeys: true });
    };

    const wrap = panel.querySelector('#liveKeysWrap');
    let lastTouchTs = 0;
    wrap.addEventListener('touchstart', (e) => {
        e.preventDefault();
        e.stopPropagation();
        lastTouchTs = Date.now();
        for (let i = 0; i < e.changedTouches.length; i++) {
            const t = e.changedTouches[i];
            const hitEl = document.elementFromPoint(t.clientX, t.clientY);
            const keyEl = hitEl && hitEl.closest('[data-key-semi]');
            if (keyEl) triggerNoteKey(keyEl);
        }
    }, { passive: false });

    wrap.addEventListener('mousedown', (e) => {
        if (Date.now() - lastTouchTs < 500) return;
        e.preventDefault();
        const keyEl = e.target.closest('[data-key-semi]');
        if (keyEl) triggerNoteKey(keyEl);
    });
}

export function setPadMode(mode) {
    state.padMode = (state.padMode === mode) ? null : mode;
    const holdBtn = document.getElementById('modeHoldBtn');
    const bridgeBtn = document.getElementById('modeBridgeBtn');
    const padBtn = document.getElementById('modePadBtn');
    const keysBtn = document.getElementById('modeKeysBtn');
    const pianoBtn = document.getElementById('modePianoBtn');
    const fxBtn = document.getElementById('modeFxBtn');

    if (holdBtn) holdBtn.classList.toggle('active-hold', state.padMode === 'hold');
    if (bridgeBtn) bridgeBtn.classList.toggle('active-bridge', state.padMode === 'bridge');
    if (padBtn) padBtn.classList.toggle('active-pad', state.padMode === 'pad');
    if (keysBtn) keysBtn.classList.toggle('active-keys', state.padMode === 'keys');
    if (pianoBtn) pianoBtn.classList.toggle('active-piano', state.padMode === 'piano');
    if (fxBtn) fxBtn.classList.toggle('active-fx', state.padMode === 'fx');

    state.fxSelectedPad = (state.padMode === 'keys' || state.padMode === 'piano') ? (state.lastTouchedPad != null ? state.lastTouchedPad : 0) : null;
    state.fxActiveEffect = null;
    if (!state.padMode) {
        setStatus(state.isRecording ? 'recording' : (state.isPlaying ? 'playing' : 'ready'));
    }

    renderFxPanel();
    renderPadParamsPanel();
    renderLiveKeysPanel();
    renderSequencerPanel();
    updateModeBadges();
}
window.__setPadModeFn = setPadMode;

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

        const isHoldRunning = !!(state.holdPads && state.holdPads[padIndex] && (
            (state.activeSources && state.activeSources[padIndex]) ||
            hasSyncedHoldRetrig(padIndex)
        ));
        return isHoldRunning;
    }
    if (state.padMode === 'keys') {
        state.fxSelectedPad = padIndex;
        renderLiveKeysPanel();
        updateModeBadges();
        return false; // при выборе пэда сразу слышим его опорную ноту
    }
    if (state.padMode === 'piano') {
        state.fxSelectedPad = padIndex;
        renderSequencerPanel();
        updateModeBadges();
        const isHoldRunning = !!(state.holdPads && state.holdPads[padIndex] && (
            (state.activeSources && state.activeSources[padIndex]) ||
            hasSyncedHoldRetrig(padIndex)
        ));
        return isHoldRunning;
    }

    if (state.padMode === 'fx') {
        if (state.fxSelectedPad !== padIndex) {
            saveCurrentPreset();
        }
        state.fxSelectedPad = padIndex;
        state.fxActiveEffect = null;
        renderFxPanel();
        updateModeBadges();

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
    const keysBtn = document.getElementById('modeKeysBtn');
    const pianoBtn = document.getElementById('modePianoBtn');
    const fxBtn = document.getElementById('modeFxBtn');

    if (holdBtn) holdBtn.addEventListener('click', () => setPadMode('hold'));
    if (bridgeBtn) bridgeBtn.addEventListener('click', () => setPadMode('bridge'));
    if (padBtn) padBtn.addEventListener('click', () => setPadMode('pad'));
    if (keysBtn) keysBtn.addEventListener('click', () => setPadMode('keys'));
    if (pianoBtn) pianoBtn.addEventListener('click', () => setPadMode('piano'));
    if (fxBtn) fxBtn.addEventListener('click', () => setPadMode('fx'));
    updateModeBadges();
}

state._uiHooks = {
    connectPadWithFx,
    updateModeBadges
};

window.__syncLiveFxBpmFn = () => {
    for (let i = 0; i < 16; i++) {
        applyLiveFxToPad(i);
    }
};
