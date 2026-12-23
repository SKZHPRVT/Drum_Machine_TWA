// ============ ЭКСПОРТ МАСТЕР-КАНАЛА В MP3 ============
import { state } from '../state.js?v=153';
import { getMasterTotalBars } from '../ui/master.js?v=153';

let lameLoadPromise = null;

function ensureLameJs() {
    if (window.lamejs) return Promise.resolve(window.lamejs);
    if (lameLoadPromise) return lameLoadPromise;
    lameLoadPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'js/vendor/lame.min.js?v=101';
        script.onload = () => {
            if (window.lamejs) resolve(window.lamejs);
            else reject(new Error('lamejs не инициализирован'));
        };
        script.onerror = () => {
            lameLoadPromise = null;
            reject(new Error('Не удалось загрузить MP3-кодек (проверь интернет)'));
        };
        document.head.appendChild(script);
    });
    return lameLoadPromise;
}

function reverseAudioBufferOffline(ctx, buffer) {
    if (!buffer) return null;
    const rev = ctx.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
        const src = buffer.getChannelData(ch);
        const dst = rev.getChannelData(ch);
        for (let i = 0, len = src.length; i < len; i++) {
            dst[i] = src[len - 1 - i];
        }
    }
    return rev;
}

function floatTo16BitPCM(float32Arr) {
    const out = new Int16Array(float32Arr.length);
    for (let i = 0; i < float32Arr.length; i++) {
        const s = Math.max(-1, Math.min(1, float32Arr[i]));
        out[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
    }
    return out;
}

async function encodeAudioBufferToMp3Blob(audioBuffer, onProgress) {
    const lamejs = await ensureLameJs();
    const numChannels = Math.min(2, audioBuffer.numberOfChannels || 1);
    const sampleRate = audioBuffer.sampleRate || 44100;
    const kbps = 320;
    const mp3encoder = new lamejs.Mp3Encoder(numChannels, sampleRate, kbps);

    const left = floatTo16BitPCM(audioBuffer.getChannelData(0));
    const right = numChannels > 1 ? floatTo16BitPCM(audioBuffer.getChannelData(1)) : left;

    const mp3Data = [];
    const blockSize = 1152;
    const totalSamples = left.length;

    for (let i = 0; i < totalSamples; i += blockSize) {
        const leftChunk = left.subarray(i, i + blockSize);
        const rightChunk = right.subarray(i, i + blockSize);
        const mp3buf = numChannels === 1
            ? mp3encoder.encodeBuffer(leftChunk)
            : mp3encoder.encodeBuffer(leftChunk, rightChunk);
        if (mp3buf.length > 0) mp3Data.push(mp3buf);

        if (onProgress && (i % (blockSize * 40) === 0)) {
            onProgress(Math.min(99, Math.round((i / totalSamples) * 100)));
            await new Promise(r => setTimeout(r, 0));
        }
    }
    const endBuf = mp3encoder.flush();
    if (endBuf.length > 0) mp3Data.push(endBuf);
    if (onProgress) onProgress(100);

    return new Blob(mp3Data, { type: 'audio/mp3' });
}

export async function exportMasterToMp3(onProgress) {
    const blocks = Array.isArray(state.masterBlocks) ? state.masterBlocks : [];
    const clips = Array.isArray(state.clips) ? state.clips : [];
    if (blocks.length === 0) {
        throw new Error('Добавь хотя бы один клип на Мастер-канал');
    }

    const bpm = state.bpm || 90;
    const barDuration = (60 / bpm) * 4;
    const totalBars = Math.max(1, getMasterTotalBars());
    const songDuration = totalBars * barDuration;
    const tailSec = 0; // закрываем MP3 строго по окончании последнего блока (клипа, паузы или хвоста)
    const sampleRate = 44100;
    const totalLength = Math.ceil((songDuration + tailSec) * sampleRate);

    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OfflineCtx) {
        throw new Error('OfflineAudioContext не поддерживается на этом устройстве');
    }

    const offCtx = new OfflineCtx(2, totalLength, sampleRate);
    const masterGain = offCtx.createGain();
    masterGain.gain.setValueAtTime(state.volume !== undefined ? state.volume : 0.85, 0);
    masterGain.connect(offCtx.destination);

    // Собираем все события со всех блоков Мастер-канала в единый хронологический список
    const scheduledEvents = [];
    blocks.forEach(block => {
        const clip = clips.find(c => c.id === block.clipId);
        if (!clip || !Array.isArray(clip.events) || clip.events.length === 0) return;

        const playBars = Math.max(1, block.bars || clip.bars || 1);
        const bStart = Math.max(0, block.startBar || 0);
        const blockStartSec = bStart * barDuration;
        const playDur = playBars * barDuration;
        const tempoRatio = (clip.recordedBpm || bpm) / bpm;

        for (let barInClip = 0; barInClip < playBars; barInClip++) {
            const windowStart = barInClip * barDuration;
            const windowEnd = windowStart + barDuration;

            clip.events.forEach(e => {
                if (e.padIndex === undefined) return;
                const scaledTime = (e.time || 0) * tempoRatio;
                const evPos = scaledTime % playDur;
                if (evPos >= windowStart - 0.0001 && evPos < windowEnd - 0.0001) {
                    const playAt = blockStartSec + barInClip * barDuration + (evPos - windowStart);
                    let effEnd = bStart + playBars;
                    let ext = true;
                    while (ext) {
                        const nt = blocks.find(nb => nb.clipId === '__TAIL__' && (nb.track || 0) === (block.track || 0) && (nb.startBar || 0) === effEnd);
                        if (nt) effEnd += Math.max(1, nt.bars || 1);
                        else ext = false;
                    }
                    const blockEndSec = Math.min(songDuration, effEnd * barDuration);
                    if (playAt >= 0 && playAt < blockEndSec) {
                        const evBank = (e.bankIndex !== undefined ? e.bankIndex : 0);
                        const isCurB = (evBank === state.currentPreset);
                        const bPres = (!isCurB && state.presets && state.presets[evBank]) ? state.presets[evBank] : null;
                        const bGains = isCurB ? state.currentGains : (bPres && bPres.gains);
                        const bRevs = isCurB ? state.reversePads : (bPres && bPres.reverse);
                        const bFxs = isCurB ? state.fxPads : (bPres && bPres.fx);
                        const bLay = isCurB ? state.currentLayout : (bPres && bPres.layout);
                        scheduledEvents.push({
                            time: playAt,
                            blockEndSec: blockEndSec,
                            padIndex: e.padIndex,
                            sampleIndex: (bLay && bLay[e.padIndex] !== undefined) ? bLay[e.padIndex] : e.sampleIndex,
                            padPitch: e.padPitch || 0,
                            globalPitch: state.globalPitchShift || 0,
                            gain: (bGains && bGains[e.padIndex] !== undefined) ? (bGains[e.padIndex] / 100) : (e.gain !== undefined ? e.gain : 1),
                            reverse: bRevs ? !!bRevs[e.padIndex] : !!e.reverse,
                            holdDuration: e.holdDuration,
                            fx: (bFxs && bFxs[e.padIndex]) ? bFxs[e.padIndex] : e.fx
                        });
                    }
                }
            });
        }
    });

    scheduledEvents.sort((a, b) => a.time - b.time);

    const activePadNodes = {};
    const reversedCache = new Map();

    scheduledEvents.forEach(ev => {
        const padIndex = ev.padIndex;
        const sampleIndex = ev.sampleIndex;
        let buffer = null;
        if (sampleIndex >= 16) {
            const cs = state.customSamples && state.customSamples[sampleIndex - 16];
            if (cs) buffer = cs.buffer;
        } else {
            buffer = state.sampleBuffers && state.sampleBuffers[sampleIndex];
        }
        if (!buffer) return;

        if (ev.reverse) {
            if (!reversedCache.has(buffer)) {
                reversedCache.set(buffer, reverseAudioBufferOffline(offCtx, buffer));
            }
            buffer = reversedCache.get(buffer) || buffer;
        }

        const safeWhen = Math.max(0, ev.time);
        // Отсечка предыдущего звука на том же пэде и по BRIDGE
        if (activePadNodes[padIndex]) {
            try {
                activePadNodes[padIndex].gain.gain.setValueAtTime(0.0001, safeWhen);
                activePadNodes[padIndex].source.stop(safeWhen);
            } catch (err) {}
        }
        if (state.bridgePads && state.bridgePads[padIndex]) {
            for (let b = 0; b < 16; b++) {
                if (b !== padIndex && state.bridgePads[b] && activePadNodes[b]) {
                    try {
                        activePadNodes[b].gain.gain.setValueAtTime(0.0001, safeWhen);
                        activePadNodes[b].source.stop(safeWhen);
                    } catch (err) {}
                    activePadNodes[b] = null;
                }
            }
        }

        const source = offCtx.createBufferSource();
        source.buffer = buffer;
        const totalPitch = (ev.padPitch || 0) + (ev.globalPitch || 0);
        source.playbackRate.value = Math.pow(2, totalPitch / 12);

        const builtinScale = (sampleIndex < 16) ? 0.85 : 1.0;
        const curvedGain = Math.pow(Math.max(0, Math.min(1, ev.gain !== undefined ? ev.gain : 1)), 1.6);
        const clampedGain = Math.max(0, Math.min(1, curvedGain * builtinScale));
        const gainNode = offCtx.createGain();
        gainNode.gain.setValueAtTime(clampedGain, safeWhen);
        source.connect(gainNode);

        if (state._uiHooks && state._uiHooks.connectPadWithFx) {
            state._uiHooks.connectPadWithFx(offCtx, gainNode, masterGain, padIndex, ev.fx);
        } else {
            gainNode.connect(masterGain);
        }

        const maxBound = (typeof ev.blockEndSec === 'number' && ev.blockEndSec > safeWhen) ? ev.blockEndSec : songDuration;
        if (typeof ev.holdDuration === 'number' && ev.holdDuration > 0) {
            source.loop = true;
            const stopAt = Math.min(maxBound, safeWhen + ev.holdDuration);
            gainNode.gain.setValueAtTime(clampedGain, Math.max(safeWhen, stopAt - 0.012));
            gainNode.gain.linearRampToValueAtTime(0.0001, stopAt);
            try { source.stop(stopAt + 0.005); } catch (err) {}
        } else if (maxBound > safeWhen) {
            gainNode.gain.setValueAtTime(clampedGain, Math.max(safeWhen, maxBound - 0.01));
            gainNode.gain.linearRampToValueAtTime(0.0001, maxBound);
            try { source.stop(maxBound + 0.004); } catch (err) {}
        }

        activePadNodes[padIndex] = { source, gain: gainNode };
        source.start(safeWhen);
    });

    if (onProgress) onProgress(5);
    const renderedBuffer = await offCtx.startRendering();
    if (onProgress) onProgress(25);

    const mp3Blob = await encodeAudioBufferToMp3Blob(renderedBuffer, (pct) => {
        if (onProgress) onProgress(25 + Math.round(pct * 0.75));
    });

    const fileName = `beat_${bpm}bpm_${totalBars}bars.mp3`;
    const mp3File = new File([mp3Blob], fileName, { type: 'audio/mp3' });

    // На iPhone / Telegram Mini App открываем нативное меню "Сохранить в Файлы / Поделиться"
    if (navigator.canShare && navigator.canShare({ files: [mp3File] })) {
        try {
            await navigator.share({
                files: [mp3File]
            });
            return fileName;
        } catch (err) {
            if (err && err.name === 'AbortError') return fileName;
        }
    }

    // Запасной вариант скачивания файла для десктопа / браузеров без Web Share API
    const url = URL.createObjectURL(mp3Blob);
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
