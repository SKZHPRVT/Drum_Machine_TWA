// ============ ЭКСПОРТ И ИМПОРТ ПРОЕКТА (.dmtwa) ============
import { state } from '../state.js?v=153';
import { el } from '../dom.js?v=153';
import { PRESET_COUNT, DEFAULT_LAYOUT, DEFAULT_PITCHES } from '../config.js?v=153';
import { initAudio, resumeAudio, stopAllSources } from './engine.js?v=153';
import { saveSampleToDB, saveLayoutToDB, clearLayoutsDB } from '../db.js?v=153';
import { buildSampleList, updatePadsDisplay } from '../ui/pads.js?v=153';
import { updatePresetButtons } from '../ui/presets.js?v=153';
import { saveClipsToStorage, renderClipsSandbox } from '../ui/transport.js?v=153';
import { saveMasterToStorage, renderMasterChannel } from '../ui/master.js?v=153';
import { ensurePadModeArrays, updateModeBadges } from '../ui/modes.js?v=153';

function audioBufferToWavBase64(buffer) {
    const numCh = buffer.numberOfChannels;
    const sampleRate = buffer.sampleRate;
    const numSamples = buffer.length;
    const bytesPerSample = 2;
    const blockAlign = numCh * bytesPerSample;
    const dataSize = numSamples * blockAlign;
    const ab = new ArrayBuffer(44 + dataSize);
    const view = new DataView(ab);

    const writeStr = (off, str) => {
        for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numCh, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);

    const channels = [];
    for (let ch = 0; ch < numCh; ch++) channels.push(buffer.getChannelData(ch));

    let pos = 44;
    for (let i = 0; i < numSamples; i++) {
        for (let ch = 0; ch < numCh; ch++) {
            const s = Math.max(-1, Math.min(1, channels[ch][i]));
            view.setInt16(pos, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
            pos += 2;
        }
    }

    const bytes = new Uint8Array(ab);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
}

function base64ToArrayBuffer(b64) {
    const binary = atob(b64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
}

export async function exportProjectArchive(onProgress) {
    if (onProgress) onProgress(10);

    // Фиксируем актуальное состояние текущего открытого банка в state.presets
    state.presets[state.currentPreset] = {
        layout: [...state.currentLayout],
        pitches: [...state.currentPitches],
        gains: [...(state.currentGains || Array(16).fill(100))],
        reverse: [...(state.reversePads || Array(16).fill(false))],
        retrig: [...(state.retrigPads || Array(16).fill('off'))],
        hold: [...(state.holdPads || Array(16).fill(false))],
        bridge: [...(state.bridgePads || Array(16).fill(false))],
        fx: JSON.parse(JSON.stringify(state.fxPads || [])),
        seq: state._seqHooks ? state._seqHooks.getBankSeqSnapshot() : null,
        bpm: state.bpm
    };

    // Собираем индексы ТОЛЬКО тех кастомных сэмплов (>=16), которые реально назначены на пэды в банках A/B/C/D
    const usedSampleIndices = new Set();
    for (let b = 0; b < PRESET_COUNT; b++) {
        const pr = state.presets[b];
        if (pr && Array.isArray(pr.layout)) {
            pr.layout.forEach(si => { if (typeof si === 'number' && si >= 16) usedSampleIndices.add(si); });
        }
    }

    const sortedUsed = Array.from(usedSampleIndices).sort((a, b) => a - b);
    const indexMap = new Map();
    const packedSamples = [];

    for (let i = 0; i < sortedUsed.length; i++) {
        const oldIdx = sortedUsed[i];
        const ci = oldIdx - 16;
        const cs = state.customSamples && state.customSamples[ci];
        if (!cs || !cs.buffer) continue;
        const newIdx = 16 + packedSamples.length;
        indexMap.set(oldIdx, newIdx);
        packedSamples.push({
            name: cs.name,
            wavBase64: audioBufferToWavBase64(cs.buffer)
        });
        if (onProgress) onProgress(10 + Math.round(((i + 1) / Math.max(1, sortedUsed.length)) * 60));
        await new Promise(r => setTimeout(r, 0));
    }

    const remapSampleIndex = (si) => {
        if (typeof si !== 'number' || si < 16) return si;
        return indexMap.has(si) ? indexMap.get(si) : 0;
    };

    const packedPresets = [];
    for (let b = 0; b < PRESET_COUNT; b++) {
        const pr = state.presets[b] || {};
        let seqSnap = pr.seq || null;
        if (!seqSnap) {
            try {
                const rawSeq = localStorage.getItem('drummachine_seq_bank_' + b);
                if (rawSeq) seqSnap = JSON.parse(rawSeq);
            } catch (e) {}
        }
        packedPresets.push({
            layout: (pr.layout || DEFAULT_LAYOUT).map(remapSampleIndex),
            pitches: [...(pr.pitches || DEFAULT_PITCHES)],
            gains: [...(pr.gains || Array(16).fill(100))],
            reverse: [...(pr.reverse || Array(16).fill(false))],
            retrig: [...(pr.retrig || Array(16).fill('off'))],
            hold: [...(pr.hold || Array(16).fill(false))],
            bridge: [...(pr.bridge || Array(16).fill(false))],
            fx: JSON.parse(JSON.stringify(pr.fx || [])),
            seq: seqSnap ? JSON.parse(JSON.stringify(seqSnap)) : null,
            bpm: pr.bpm != null ? pr.bpm : state.bpm
        });
    }

    const packedClips = (state.clips || []).map(c => ({
        id: c.id,
        name: c.name,
        bars: c.bars || 1,
        cycleMult: c.cycleMult || 1,
        recordedBpm: c.recordedBpm || state.bpm || 90,
        quantized: !!c.quantized,
        duration: c.duration || 0,
        enabled: !!c.enabled,
        rawEvents: Array.isArray(c.rawEvents) ? c.rawEvents.map(ev => ({
            ...ev,
            sampleIndex: remapSampleIndex(ev.sampleIndex)
        })) : null,
        events: Array.isArray(c.events) ? c.events.map(ev => ({
            ...ev,
            sampleIndex: remapSampleIndex(ev.sampleIndex)
        })) : []
    }));

    const payload = {
        format: 'DrumMachineTWA_Project',
        version: 1,
        createdAt: new Date().toISOString(),
        bpm: state.bpm || 90,
        globalPitchShift: state.globalPitchShift || 0,
        currentPreset: state.currentPreset || 0,
        clipCounter: state.clipCounter || packedClips.length,
        masterCounter: state.masterCounter || (state.masterBlocks ? state.masterBlocks.length : 0),
        presets: packedPresets,
        clips: packedClips,
        masterBlocks: JSON.parse(JSON.stringify(state.masterBlocks || [])),
        samples: packedSamples
    };

    if (onProgress) onProgress(85);
    const jsonStr = JSON.stringify(payload);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const fileName = `project_${state.bpm || 90}bpm.dmtwa`;
    const file = new File([blob], fileName, { type: 'application/json' });
    if (onProgress) onProgress(100);

    if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
            await navigator.share({ files: [file] });
            return fileName;
        } catch (err) {
            if (err && err.name === 'AbortError') return fileName;
        }
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }, 1500);

    return fileName;
}

export async function importProjectArchive(file, onProgress) {
    if (!file) return;
    if (!state.audioCtx) initAudio();
    await resumeAudio();

    if (state.isPlaying && state._transportHooks) {
        state._transportHooks.stopPlayback(false);
    }
    stopAllSources();

    if (onProgress) onProgress(10);
    const text = await file.text();
    let data = null;
    try {
        data = JSON.parse(text);
    } catch (e) {
        throw new Error('Файл проекта повреждён или имеет неверный формат');
    }
    if (!data || data.format !== 'DrumMachineTWA_Project' || !Array.isArray(data.presets)) {
        throw new Error('Это не файл проекта Drum Machine (.dmtwa)');
    }

    const importedSamples = Array.isArray(data.samples) ? data.samples : [];
    const importedToLocalMap = new Map();

    for (let i = 0; i < importedSamples.length; i++) {
        const item = importedSamples[i];
        if (!item || !item.wavBase64) continue;
        const ab = base64ToArrayBuffer(item.wavBase64);
        const audioBuffer = await state.audioCtx.decodeAudioData(ab);
        const cleanName = (item.name || ('PROJ_SMP_' + (i + 1))).toUpperCase().substring(0, 32);

        let existingIdx = state.customSamples.findIndex(cs =>
            cs.name === cleanName && cs.buffer && cs.buffer.length === audioBuffer.length
        );
        if (existingIdx === -1) {
            const dbId = await saveSampleToDB(cleanName, audioBuffer);
            state.customSamples.push({ id: dbId, name: cleanName, buffer: audioBuffer });
            existingIdx = state.customSamples.length - 1;
        }
        importedToLocalMap.set(16 + i, 16 + existingIdx);
        if (onProgress) onProgress(15 + Math.round(((i + 1) / Math.max(1, importedSamples.length)) * 55));
    }

    try {
        const meta = state.customSamples.map(cs => ({ id: cs.id, name: cs.name }));
        localStorage.setItem('drummachine_sample_meta', JSON.stringify(meta));
    } catch (e) {}

    const mapImportedSample = (si) => {
        if (typeof si !== 'number' || si < 16) return si;
        return importedToLocalMap.has(si) ? importedToLocalMap.get(si) : 0;
    };

    try { await clearLayoutsDB(); } catch (e) {}
    for (let b = 0; b < PRESET_COUNT; b++) {
        const srcPr = data.presets[b] || {};
        const restored = {
            layout: (srcPr.layout || DEFAULT_LAYOUT).map(mapImportedSample),
            pitches: [...(srcPr.pitches || DEFAULT_PITCHES)],
            gains: [...(srcPr.gains || Array(16).fill(100))],
            reverse: [...(srcPr.reverse || Array(16).fill(false))],
            retrig: [...(srcPr.retrig || Array(16).fill('off'))],
            hold: [...(srcPr.hold || Array(16).fill(false))],
            bridge: [...(srcPr.bridge || Array(16).fill(false))],
            fx: JSON.parse(JSON.stringify(srcPr.fx || [])),
            seq: srcPr.seq ? JSON.parse(JSON.stringify(srcPr.seq)) : null,
            bpm: srcPr.bpm != null ? srcPr.bpm : (data.bpm || 90)
        };
        state.presets[b] = restored;
        try {
            if (restored.seq) {
                localStorage.setItem('drummachine_seq_bank_' + b, JSON.stringify(restored.seq));
            } else {
                localStorage.removeItem('drummachine_seq_bank_' + b);
            }
        } catch (e) {}
        try {
            await saveLayoutToDB(
                b, restored.layout, restored.pitches, restored.gains,
                restored.reverse, restored.retrig, restored.bpm,
                restored.hold, restored.bridge, restored.fx, restored.seq
            );
        } catch (e) {}
    }

    state.bpm = data.bpm || 90;
    state.globalPitchShift = data.globalPitchShift || 0;
    state.currentPreset = Math.max(0, Math.min(PRESET_COUNT - 1, data.currentPreset || 0));

    const activePr = state.presets[state.currentPreset];
    state.currentLayout = [...activePr.layout];
    state.currentPitches = [...activePr.pitches];
    state.currentGains = [...activePr.gains];
    state.reversePads = [...activePr.reverse];
    state.retrigPads = [...activePr.retrig];
    state.holdPads = [...activePr.hold];
    state.bridgePads = [...activePr.bridge];
    state.fxPads = JSON.parse(JSON.stringify(activePr.fx || []));
    if (state._seqHooks) {
        state._seqHooks.applyBankSeqSnapshot(activePr.seq || null);
    }
    ensurePadModeArrays();

    state.clips = (Array.isArray(data.clips) ? data.clips : []).map(c => ({
        ...c,
        rawEvents: Array.isArray(c.rawEvents) ? c.rawEvents.map(ev => ({
            ...ev,
            sampleIndex: mapImportedSample(ev.sampleIndex)
        })) : null,
        events: Array.isArray(c.events) ? c.events.map(ev => ({
            ...ev,
            sampleIndex: mapImportedSample(ev.sampleIndex)
        })) : []
    }));
    state.clipCounter = Number.isFinite(data.clipCounter) ? data.clipCounter : state.clips.length;

    state.masterBlocks = Array.isArray(data.masterBlocks) ? JSON.parse(JSON.stringify(data.masterBlocks)) : [];
    state.masterCounter = Number.isFinite(data.masterCounter) ? data.masterCounter : state.masterBlocks.length;
    state.selectedMasterBlockId = null;
    state.selectedMasterSlot = null;

    try {
        localStorage.setItem('drummachine_presets', JSON.stringify(state.presets));
        localStorage.setItem('drummachine_bpm', String(state.bpm));
        localStorage.setItem('drummachine_global_pitch', String(state.globalPitchShift));
    } catch (e) {}

    saveClipsToStorage();
    saveMasterToStorage();

    if (el.bpmValue) el.bpmValue.textContent = state.bpm;
    if (el.globalPitchUpBtn) el.globalPitchUpBtn.style.color = state.globalPitchShift > 0 ? 'var(--accent)' : '';
    if (el.globalPitchDownBtn) el.globalPitchDownBtn.style.color = state.globalPitchShift < 0 ? 'var(--accent)' : '';

    buildSampleList();
    updatePadsDisplay();
    updateModeBadges();
    updatePresetButtons();
    renderClipsSandbox();
    renderMasterChannel();
    window.dispatchEvent(new CustomEvent('samples-changed'));

    if (onProgress) onProgress(100);
}
