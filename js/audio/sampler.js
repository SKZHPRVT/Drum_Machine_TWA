// ============ РЕДАКТОР СЭМПЛА (WAVEFORM) ============
import { state } from '../state.js';
import { el } from '../dom.js';
import { saveSampleToDB } from '../db.js';
import { buildSampleList, updatePadsDisplay } from '../ui/pads.js';
import { saveCurrentPreset } from '../ui/presets.js';

let canvas = null;
let ctx2d = null;
let dragMode = null;
let pointerId = null;

function getBuffer() { return state.samplerBuffer; }

function getColors() {
    const cs = getComputedStyle(document.documentElement);
    return {
        bg: cs.getPropertyValue('--app-bg').trim() || '#ffffff',
        text: cs.getPropertyValue('--control-text').trim() || '#000000',
        accent: cs.getPropertyValue('--accent').trim() || '#ff4757'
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
    const len = ch.length;
    const step = Math.max(1, Math.floor(len / w));
    const mid = h / 2;

    ctx2d.strokeStyle = c.text;
    ctx2d.lineWidth = 1;
    ctx2d.beginPath();
    for (let x = 0; x < w; x++) {
        let min = 1, max = -1;
        const start = x * step;
        const end = Math.min(len, start + step);
        for (let i = start; i < end; i++) {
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

    const dur = buf.duration;
    const startX = (state.samplerStart / dur) * w;
    const endX = (state.samplerEnd / dur) * w;

    ctx2d.fillStyle = 'rgba(255,71,87,0.15)';
    ctx2d.fillRect(startX, 0, endX - startX, h);

    ctx2d.strokeStyle = c.accent;
    ctx2d.lineWidth = 2;
    ctx2d.beginPath();
    ctx2d.moveTo(startX, 0); ctx2d.lineTo(startX, h);
    ctx2d.moveTo(endX, 0); ctx2d.lineTo(endX, h);
    ctx2d.stroke();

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
    return rel * buf.duration;
}

function pickMarker(clientX) {
    const rect = canvas.getBoundingClientRect();
    const relX = clientX - rect.left;
    const buf = getBuffer();
    if (!buf) return null;
    const dur = buf.duration;
    const startX = (state.samplerStart / dur) * rect.width;
    const endX = (state.samplerEnd / dur) * rect.width;
    const dStart = Math.abs(relX - startX);
    const dEnd = Math.abs(relX - endX);
    if (dStart < 18 || dEnd < 18) return dStart <= dEnd ? 'start' : 'end';
    return relX < (startX + endX) / 2 ? 'start' : 'end';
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

function onPointerDown(e) {
    if (!canvas || !getBuffer()) return;
    dragMode = pickMarker(e.clientX);
    pointerId = e.pointerId;
    try { canvas.setPointerCapture(e.pointerId); } catch(err) {}
    moveMarker(xToTime(e.clientX));
}

function onPointerMove(e) {
    if (dragMode === null || e.pointerId !== pointerId) return;
    moveMarker(xToTime(e.clientX));
}

function onPointerUp(e) {
    if (pointerId !== null && e.pointerId !== pointerId) return;
    dragMode = null;
    pointerId = null;
    try { if (canvas) canvas.releasePointerCapture(e.pointerId); } catch(err) {}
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

export function openSampler(buffer, name) {
    if (!buffer) return;
    state.samplerBuffer = buffer;
    state.samplerName = name || 'SAMPLE';
    state.samplerStart = 0;
    state.samplerEnd = buffer.duration;
    state.samplerOpen = true;
    state.samplerPlaying = false;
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
}

export function setupSamplerUI() {
    if (el.samplerCloseBtn) el.samplerCloseBtn.addEventListener('click', closeSampler);
    if (el.samplerPlayBtn) el.samplerPlayBtn.addEventListener('click', playPreview);
    if (el.samplerSaveBtn) el.samplerSaveBtn.addEventListener('click', saveSlice);
}
