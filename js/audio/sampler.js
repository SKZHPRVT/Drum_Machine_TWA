// ============ РЕДАКТОР СЭМПЛА (WAVEFORM) ============
import { state } from '../state.js?v=152';
import { el } from '../dom.js?v=152';
import { saveSampleToDB, overwriteSampleInDB } from '../db.js?v=152';
import { buildSampleList, updatePadsDisplay } from '../ui/pads.js?v=152';
import { saveCurrentPreset } from '../ui/presets.js?v=152';

let canvas = null;
let ctx2d = null;
let dragMode = null; // 'start' | 'end' | 'pan' | null
let pointerId = null;
let pointers = new Map(); // pointerId -> {x,y}
let pinchStartDist = 0;
let pinchStartZoom = 1;
let pinchStartOffset = 0;
let lastTapTime = 0;

const MIN_ZOOM = 1;
const MAX_ZOOM = 64;

function getBuffer() { return state.samplerBuffer; }

function getColors() {
    const cs = getComputedStyle(document.documentElement);
    return {
        bg: cs.getPropertyValue('--app-bg').trim() || '#ffffff',
        text: cs.getPropertyValue('--control-text').trim() || '#000000',
        accent: cs.getPropertyValue('--accent').trim() || '#ff4757'
    };
}

function visibleRange() {
    const buf = getBuffer();
    if (!buf) return { start: 0, end: 0 };
    const dur = buf.duration;
    const zoom = state.samplerZoom || 1;
    const offset = state.samplerOffset || 0;
    return {
        start: offset * dur,
        end: Math.min(dur, (offset + 1 / zoom) * dur)
    };
}

function drawWaveform() {
    if (!canvas || !ctx2d) return;
    const w = canvas.width / (window.devicePixelRatio || 1);
    const h = canvas.height / (window.devicePixelRatio || 1);
    const buf = getBuffer();
    const c = getColors();

    ctx2d.clearRect(0, 0, w, h);
    ctx2d.fillStyle = c.bg;
    ctx2d.fillRect(0, 0, w, h);

    if (!buf) return;

    const ch = buf.getChannelData(0);
    const dur = buf.duration;
    const zoom = state.samplerZoom || 1;
    const offset = state.samplerOffset || 0;
    const startSec = offset * dur;
    const endSec = Math.min(dur, (offset + 1 / zoom) * dur);
    const startSample = Math.floor(startSec * buf.sampleRate);
    const endSample = Math.floor(endSec * buf.sampleRate);
    const visibleLen = Math.max(1, endSample - startSample);
    const step = Math.max(1, Math.floor(visibleLen / w));
    const mid = h / 2;

    ctx2d.strokeStyle = c.text;
    ctx2d.lineWidth = 1;
    ctx2d.beginPath();
    for (let x = 0; x < w; x++) {
        let min = 1, max = -1;
        const s = startSample + x * step;
        const e = Math.min(endSample, s + step);
        for (let i = s; i < e; i++) {
            const v = ch[i];
            if (v < min) min = v;
            if (v > max) max = v;
        }
        const y1 = mid - max * mid * 0.9;
        const y2 = mid - min * mid * 0.9;
        ctx2d.moveTo(x, y1);
        ctx2d.lineTo(x, y2);
    }
    ctx2d.stroke();

    // маркеры в экранных координатах
    const toX = (sec) => ((sec / dur) - offset) * zoom * w;
    const startX = toX(state.samplerStart);
    const endX = toX(state.samplerEnd);

    // выделение (только видимая часть)
    const selStart = Math.max(0, Math.min(w, startX));
    const selEnd = Math.max(0, Math.min(w, endX));
    if (selEnd > selStart) {
        ctx2d.fillStyle = 'rgba(255,71,87,0.15)';
        ctx2d.fillRect(selStart, 0, selEnd - selStart, h);
    }

    ctx2d.strokeStyle = c.accent;
    ctx2d.lineWidth = 2;
    if (startX >= -2 && startX <= w + 2) {
        ctx2d.beginPath(); ctx2d.moveTo(startX, 0); ctx2d.lineTo(startX, h); ctx2d.stroke();
    }
    if (endX >= -2 && endX <= w + 2) {
        ctx2d.beginPath(); ctx2d.moveTo(endX, 0); ctx2d.lineTo(endX, h); ctx2d.stroke();
    }

    if (el.samplerTimeStart) el.samplerTimeStart.textContent = state.samplerStart.toFixed(2) + 's';
    if (el.samplerTimeEnd) el.samplerTimeEnd.textContent = state.samplerEnd.toFixed(2) + 's';
}

function resizeCanvas() {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(rect.width * dpr);
    canvas.height = Math.floor(rect.height * dpr);
    ctx2d = canvas.getContext('2d');
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawWaveform();
}

function xToTime(clientX) {
    const rect = canvas.getBoundingClientRect();
    const rel = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const buf = getBuffer();
    if (!buf) return 0;
    const zoom = state.samplerZoom || 1;
    const offset = state.samplerOffset || 0;
    return Math.max(0, Math.min(buf.duration, (offset + rel / zoom) * buf.duration));
}

function pickMarker(clientX) {
    const rect = canvas.getBoundingClientRect();
    const relX = clientX - rect.left;
    const buf = getBuffer();
    if (!buf) return null;
    const dur = buf.duration;
    const zoom = state.samplerZoom || 1;
    const offset = state.samplerOffset || 0;
    const startX = ((state.samplerStart / dur) - offset) * zoom * rect.width;
    const endX = ((state.samplerEnd / dur) - offset) * zoom * rect.width;
    const dStart = Math.abs(relX - startX);
    const dEnd = Math.abs(relX - endX);
    if (dStart < 18 || dEnd < 18) return dStart <= dEnd ? 'start' : 'end';
    return null;
}

function moveMarker(t) {
    const buf = getBuffer();
    if (!buf) return;
    const dur = buf.duration;
    if (dragMode === 'start') {
        state.samplerStart = Math.max(0, Math.min(t, state.samplerEnd - 0.01));
    } else if (dragMode === 'end') {
        state.samplerEnd = Math.max(state.samplerStart + 0.01, Math.min(t, dur));
    }
    drawWaveform();
}

function clampOffset() {
    const buf = getBuffer();
    if (!buf) return;
    const zoom = state.samplerZoom || 1;
    const maxOff = Math.max(0, 1 - 1 / zoom);
    state.samplerOffset = Math.max(0, Math.min(maxOff, state.samplerOffset || 0));
}

function onPointerDown(e) {
    if (!canvas || !getBuffer()) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { canvas.setPointerCapture(e.pointerId); } catch(err) {}

    if (pointers.size === 2) {
        // pinch start
        const pts = Array.from(pointers.values());
        pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        pinchStartZoom = state.samplerZoom || 1;
        pinchStartOffset = state.samplerOffset || 0;
        dragMode = 'pinch';
        return;
    }

    if (pointers.size === 1) {
        // double-tap reset
        const now = Date.now();
        if (now - lastTapTime < 300) {
            state.samplerZoom = 1;
            state.samplerOffset = 0;
            drawWaveform();
            lastTapTime = 0;
            return;
        }
        lastTapTime = now;

        const marker = pickMarker(e.clientX);
        if (marker) {
            dragMode = marker;
            pointerId = e.pointerId;
            moveMarker(xToTime(e.clientX));
        } else {
            dragMode = 'pan';
            pointerId = e.pointerId;
        }
    }
}

function onPointerMove(e) {
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (dragMode === 'pinch' && pointers.size === 2) {
        const pts = Array.from(pointers.values());
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const ratio = dist / Math.max(1, pinchStartDist);
        const newZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, pinchStartZoom * ratio));
        // сохранить центр
        const centerX = (pts[0].x + pts[1].x) / 2;
        const rect = canvas.getBoundingClientRect();
        const relCenter = (centerX - rect.left) / rect.width;
        const timeAtCenter = (pinchStartOffset + relCenter / pinchStartZoom);
        state.samplerZoom = newZoom;
        state.samplerOffset = timeAtCenter - relCenter / newZoom;
        clampOffset();
        drawWaveform();
        return;
    }

    if (dragMode === 'start' || dragMode === 'end') {
        if (e.pointerId !== pointerId) return;
        moveMarker(xToTime(e.clientX));
        return;
    }

    if (dragMode === 'pan') {
        if (e.pointerId !== pointerId) return;
        const rect = canvas.getBoundingClientRect();
        const dx = (e.clientX - prev.x) / rect.width;
        const zoom = state.samplerZoom || 1;
        state.samplerOffset = (state.samplerOffset || 0) - dx / zoom;
        clampOffset();
        drawWaveform();
    }
}

function onPointerUp(e) {
    pointers.delete(e.pointerId);
    try { if (canvas) canvas.releasePointerCapture(e.pointerId); } catch(err) {}
    if (pointers.size === 0) {
        dragMode = null;
        pointerId = null;
    } else if (pointers.size === 1) {
        dragMode = null;
        pointerId = null;
    }
}

function stopPreview() {
    if (state.samplerSource) {
        try { state.samplerSource.stop(); } catch(e) {}
        state.samplerSource = null;
    }
    state.samplerPlaying = false;
    if (el.samplerPlayBtn) el.samplerPlayBtn.textContent = '▶ Прослушать';
}

function playPreview() {
    if (state.samplerPlaying) { stopPreview(); return; }
    const buf = getBuffer();
    if (!buf || !state.audioCtx) return;
    if (state.audioCtx.state === 'suspended') state.audioCtx.resume();

    const src = state.audioCtx.createBufferSource();
    src.buffer = buf;
    src.connect(state.masterGain);
    const dur = Math.max(0.01, state.samplerEnd - state.samplerStart);
    src.start(0, state.samplerStart, dur);
    state.samplerSource = src;
    state.samplerPlaying = true;
    if (el.samplerPlayBtn) el.samplerPlayBtn.textContent = '■ Стоп';
    src.onended = () => {
        if (state.samplerSource === src) {
            state.samplerSource = null;
            state.samplerPlaying = false;
            if (el.samplerPlayBtn) el.samplerPlayBtn.textContent = '▶ Прослушать';
        }
    };
}

async function saveSlice() {
    const buf = getBuffer();
    if (!buf || !state.audioCtx) return;
    const startSample = Math.floor(state.samplerStart * buf.sampleRate);
    const endSample = Math.floor(state.samplerEnd * buf.sampleRate);
    const length = Math.max(1, endSample - startSample);

    const newBuf = state.audioCtx.createBuffer(buf.numberOfChannels, length, buf.sampleRate);
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
        const src = buf.getChannelData(ch).subarray(startSample, endSample);
        newBuf.copyToChannel(src, ch);
    }

    const name = (el.samplerNameInput && el.samplerNameInput.value.trim())
        ? el.samplerNameInput.value.trim().toUpperCase().substring(0, 32)
        : (state.samplerName || 'SAMPLE') + '_CUT';

    try {
        const dbId = await saveSampleToDB(name, newBuf);
        state.customSamples.push({ id: dbId, name: name, buffer: newBuf });
        buildSampleList();
        updatePadsDisplay();
        saveCurrentPreset();
        window.dispatchEvent(new CustomEvent('samples-changed'));
        closeSampler();
    } catch (e) {
        console.error('saveSlice failed', e);
        alert('Не удалось сохранить фрагмент: ' + (e && e.message ? e.message : e));
    }
}


async function overwriteCurrentSample() {
    const buf = getBuffer();
    if (!buf || !state.audioCtx) return;
    const ci = state.samplerEditingCustomIndex;
    if (ci == null || !state.customSamples[ci]) {
        return saveSlice();
    }

    const startSample = Math.floor(state.samplerStart * buf.sampleRate);
    const endSample = Math.floor(state.samplerEnd * buf.sampleRate);
    const length = Math.max(1, endSample - startSample);

    const newBuf = state.audioCtx.createBuffer(buf.numberOfChannels, length, buf.sampleRate);
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
        const src = buf.getChannelData(ch).subarray(startSample, endSample);
        newBuf.copyToChannel(src, ch);
    }

    const target = state.customSamples[ci];
    const name = (el.samplerNameInput && el.samplerNameInput.value.trim())
        ? el.samplerNameInput.value.trim().toUpperCase().substring(0, 32)
        : target.name;

    try {
        if (target.id != null) {
            await overwriteSampleInDB(target.id, name, newBuf);
        } else {
            target.id = await saveSampleToDB(name, newBuf);
        }
        target.name = name;
        target.buffer = newBuf;
        // Сбрасываем кэш реверс-буферов, чтобы реверс на пэдах тоже подхватил обновлённую волну
        if (state.reversedBuffers && state.reversedBuffers.clear) {
            state.reversedBuffers.clear();
        }
        buildSampleList();
        updatePadsDisplay();
        saveCurrentPreset();
        window.dispatchEvent(new CustomEvent('samples-changed'));
        closeSampler();
    } catch (e) {
        console.error('overwriteCurrentSample failed', e);
        alert('Не удалось обновить сэмпл: ' + (e && e.message ? e.message : e));
    }
}

export function openSampler(buffer, name, customIndex = null) {
    state.samplerEditingCustomIndex = customIndex;
    if (!buffer) return;
    state.samplerBuffer = buffer;
    state.samplerName = name || 'SAMPLE';
    state.samplerStart = 0;
    state.samplerEnd = buffer.duration;
    state.samplerZoom = 1;
    state.samplerOffset = 0;
    state.samplerOpen = true;
    state.samplerPlaying = false;
    const ovBtn = document.getElementById('samplerOverwriteBtn');
    if (ovBtn) ovBtn.style.display = (customIndex != null && state.customSamples[customIndex]) ? '' : 'none';
    if (el.samplerNameInput) el.samplerNameInput.value = state.samplerName;
    el.samplerPanel.classList.add('visible');
    requestAnimationFrame(() => {
        canvas = el.samplerCanvas;
        if (!canvas) return;
        resizeCanvas();
        canvas.addEventListener('pointerdown', onPointerDown);
        canvas.addEventListener('pointermove', onPointerMove);
        canvas.addEventListener('pointerup', onPointerUp);
        canvas.addEventListener('pointercancel', onPointerUp);
    });
    window.addEventListener('resize', resizeCanvas);
}

export function closeSampler() {
    stopPreview();
    state.samplerOpen = false;
    state.samplerBuffer = null;
    state.samplerEditingCustomIndex = null;
    state.samplerZoom = 1;
    state.samplerOffset = 0;
    el.samplerPanel.classList.remove('visible');
    window.removeEventListener('resize', resizeCanvas);
    if (canvas) {
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerup', onPointerUp);
        canvas.removeEventListener('pointercancel', onPointerUp);
        canvas = null;
        ctx2d = null;
    }
    pointers.clear();
}

function reverseSlice() {
    const buf = getBuffer();
    if (!buf || !state.audioCtx) return;
    const startSample = Math.floor(state.samplerStart * buf.sampleRate);
    const endSample = Math.floor(state.samplerEnd * buf.sampleRate);
    const length = Math.max(1, endSample - startSample);
    const newBuf = state.audioCtx.createBuffer(buf.numberOfChannels, length, buf.sampleRate);
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
        const src = buf.getChannelData(ch).subarray(startSample, endSample);
        const dst = newBuf.getChannelData(ch);
        for (let i = 0, j = src.length - 1; i < src.length; i++, j--) {
            dst[i] = src[j];
        }
    }
    state.samplerBuffer = newBuf;
    state.samplerStart = 0;
    state.samplerEnd = newBuf.duration;
    state.samplerZoom = 1;
    state.samplerOffset = 0;
    drawWaveform();
}


function applyGainToBuffer(gainFactor, normalizeToCeiling = false) {
    const buf = getBuffer();
    if (!buf || !state.audioCtx) return;
    stopPreview();

    const numCh = buf.numberOfChannels;
    const len = buf.length;
    const newBuf = state.audioCtx.createBuffer(numCh, len, buf.sampleRate);

    // Если включён режим NORM — считаем реальный пик внутри выделенного фрагмента (start..end)
    let mult = gainFactor;
    if (normalizeToCeiling) {
        const s0 = Math.max(0, Math.floor((state.samplerStart || 0) * buf.sampleRate));
        const s1 = Math.min(len, Math.ceil((state.samplerEnd || buf.duration) * buf.sampleRate));
        let peak = 0;
        for (let ch = 0; ch < numCh; ch++) {
            const data = buf.getChannelData(ch);
            for (let i = s0; i < s1; i++) {
                const a = Math.abs(data[i]);
                if (a > peak) peak = a;
            }
        }
        mult = peak > 0.0001 ? Math.min(40.0, 0.95 / peak) : 1.0;
    }

    const threshold = 0.78;
    const ceiling = 0.96;
    const knee = ceiling - threshold;

    for (let ch = 0; ch < numCh; ch++) {
        const src = buf.getChannelData(ch);
        const dst = newBuf.getChannelData(ch);
        for (let i = 0; i < len; i++) {
            const x = src[i] * mult;
            const ax = Math.abs(x);
            if (ax <= threshold) {
                dst[i] = x;
            } else {
                const over = (ax - threshold) / knee;
                const comp = threshold + knee * Math.tanh(over);
                dst[i] = (x < 0 ? -1 : 1) * comp;
            }
        }
    }

    state.samplerBuffer = newBuf;
    drawWaveform();
}

export function setupSamplerUI() {
    if (el.samplerCloseBtn) el.samplerCloseBtn.addEventListener('click', closeSampler);
    if (el.samplerPlayBtn) el.samplerPlayBtn.addEventListener('click', playPreview);
    const ovBtn = document.getElementById('samplerOverwriteBtn');
    if (ovBtn) ovBtn.addEventListener('click', overwriteCurrentSample);
    if (el.samplerSaveBtn) el.samplerSaveBtn.addEventListener('click', saveSlice);
    if (el.samplerReverseBtn) el.samplerReverseBtn.addEventListener('click', reverseSlice);

    const gDown = document.getElementById('samplerGainDown');
    const gNorm = document.getElementById('samplerNormalizeBtn');
    const gUp = document.getElementById('samplerGainUp');
    if (gDown) gDown.addEventListener('click', () => applyGainToBuffer(0.75, false));
    if (gNorm) gNorm.addEventListener('click', () => applyGainToBuffer(1.0, true));
    if (gUp) gUp.addEventListener('click', () => applyGainToBuffer(1.35, false));

    const zoomBy = (factor) => {
        const oldZoom = state.samplerZoom || 1;
        const newZoom = Math.max(1, Math.min(64, oldZoom * factor));
        const center = 0.5;
        const timeAtCenter = (state.samplerOffset || 0) + center / oldZoom;
        state.samplerZoom = newZoom;
        state.samplerOffset = timeAtCenter - center / newZoom;
        const maxOff = Math.max(0, 1 - 1 / newZoom);
        state.samplerOffset = Math.max(0, Math.min(maxOff, state.samplerOffset));
        drawWaveform();
    };
    if (el.samplerZoomIn) el.samplerZoomIn.addEventListener('click', () => zoomBy(1.5));
    if (el.samplerZoomOut) el.samplerZoomOut.addEventListener('click', () => zoomBy(1 / 1.5));
    if (el.samplerZoomReset) el.samplerZoomReset.addEventListener('click', () => {
        state.samplerZoom = 1;
        state.samplerOffset = 0;
        drawWaveform();
    });
}
