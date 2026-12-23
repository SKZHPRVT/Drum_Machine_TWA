// ============ СПИСОК СЭМПЛОВ / ЗАГРУЗКА / НАЗНАЧЕНИЕ ============
import { state } from '../state.js?v=153';
import { el } from '../dom.js?v=153';
import { AUDIO_EXTENSIONS, PRESET_COUNT } from '../config.js?v=153';
import { saveSampleToDB, deleteSampleFromDB, saveLayoutToDB, updateSampleNameInDB } from '../db.js?v=153';
import { buildSampleList, updatePadsDisplay } from './pads.js?v=153';
import { saveCurrentPreset } from './presets.js?v=153';
import { setStatus } from './transport.js?v=153';
import { openSampler } from '../audio/sampler.js?v=153';
import { exportProjectArchive, importProjectArchive } from '../audio/project.js?v=153';
import { initAudio, stopAllSources } from '../audio/engine.js?v=153';

const MAX_FILE_SIZE = 50 * 1024 * 1024;
const MAX_SAMPLE_NAME = 32;

function syncSampleMeta() {
    try {
        const meta = state.customSamples.map(cs => ({ id: cs.id, name: cs.name }));
        localStorage.setItem('drummachine_sample_meta', JSON.stringify(meta));
    } catch(e) {}
}

export function renderSampleList(filter) {
    filter = filter || '';
    const f = filter.toLowerCase();
    const filtered = state.sampleList.filter(s => s.name.toLowerCase().indexOf(f) !== -1);

    let html = '';
    for (let i = 0; i < filtered.length; i++) {
        const s = filtered[i];
        let cls = 'sample-item';
        if (s.type === 'custom') cls += ' custom';
        if (s.index === state.selectedSampleIndex) cls += ' selected';
        if (s.type === 'custom') {
            html += '<div class="' + cls + '" data-sample="' + s.index + '">' + s.name +
                    '<span class="sample-btn sample-play" data-play="' + s.index + '" title="Прослушать">▶</span>' +
                    '<span class="sample-btn sample-stop" data-stop="' + s.index + '" title="Стоп">⏹</span>' +
                    '<span class="sample-btn sample-edit" data-edit="' + s.index + '" title="Редактировать">✂</span>' +
                    '<span class="sample-btn sample-rename" data-rename="' + s.index + '" title="Переименовать">✎</span>' +
                    '<span class="sample-btn sample-del" data-del="' + s.index + '" title="Удалить">🗑</span></div>';
        } else {
            html += '<div class="' + cls + '" data-sample="' + s.index + '">' + s.name +
                    '<span class="sample-btn sample-play" data-play="' + s.index + '" title="Прослушать">▶</span>' +
                    '<span class="sample-btn sample-stop" data-stop="' + s.index + '" title="Стоп">⏹</span></div>';
        }
    }
    el.sampleListEl.innerHTML = html;
}

function playSampleByIndex(idx) {
    if (idx == null) return;
    if (!state.audioCtx) return;
    if (state.audioCtx.state === 'suspended') state.audioCtx.resume();
    let buffer = null;
    if (idx >= 16) {
        const ci = idx - 16;
        if (state.customSamples[ci]) buffer = state.customSamples[ci].buffer;
    } else {
        buffer = state.sampleBuffers[idx];
    }
    if (!buffer) return;
    if (state.activeSources['preview']) {
        try { state.activeSources['preview'].stop(); } catch(e) {}
        state.activeSources['preview'] = null;
    }
    const src = state.audioCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(state.masterGain);
    src.start();
    state.activeSources['preview'] = src;
    src.onended = () => { if (state.activeSources['preview'] === src) state.activeSources['preview'] = null; };
}

async function deleteSampleByIndex(idx) {
    if (idx == null || idx < 16) return;
    const ci = idx - 16;
    if (!state.customSamples[ci]) return;
    if (!confirm('Удалить "' + state.customSamples[ci].name + '"?')) return;

    const removedIndex = idx;
    await deleteSampleFromDB(state.customSamples[ci].id);
    state.customSamples.splice(ci, 1);
    syncSampleMeta();

    for (let p = 0; p < PRESET_COUNT; p++) {
        const layout = state.presets[p].layout;
        for (let i = 0; i < layout.length; i++) {
            if (layout[i] === removedIndex) layout[i] = 0;
            else if (layout[i] > removedIndex) layout[i] -= 1;
        }
    }
    for (let i = 0; i < state.currentLayout.length; i++) {
        if (state.currentLayout[i] === removedIndex) state.currentLayout[i] = 0;
        else if (state.currentLayout[i] > removedIndex) state.currentLayout[i] -= 1;
    }
    state.presets[state.currentPreset] = {
        layout: [...state.currentLayout],
        pitches: [...state.currentPitches],
        gains: [...(state.currentGains || Array(16).fill(100))],
        reverse: [...(state.reversePads || Array(16).fill(false))],
        retrig: [...(state.retrigPads || Array(16).fill('off'))],
        hold: [...(state.holdPads || Array(16).fill(false))],
        bridge: [...(state.bridgePads || Array(16).fill(false))],
        fx: JSON.parse(JSON.stringify(state.fxPads || [])),
        bpm: state.bpm
    };

    state.selectedSampleIndex = null;
    buildSampleList();
    renderSampleList(el.sampleSearch.value);
    updatePadsDisplay();

    for (let p = 0; p < PRESET_COUNT; p++) {
        try { await saveLayoutToDB(p, state.presets[p].layout, state.presets[p].pitches, state.presets[p].gains, state.presets[p].reverse, state.presets[p].retrig); } catch(e) {}
    }
    saveCurrentPreset();
    window.dispatchEvent(new CustomEvent('samples-changed'));
}

export function toggleSampleList() {
    state.sampleSelectMode = !state.sampleSelectMode;

    if (state.sampleSelectMode) {
        el.sampleListContainer.classList.add('visible');
        el.sampleBtn.classList.add('active');
        state.editMode = false;
        state.selectedPadIndex = null;
        document.querySelectorAll('.pad.selected-pad').forEach(p => p.classList.remove('selected-pad'));
        renderSampleList();
        updatePadsDisplay();
        setStatus('selecting', 'SELECT PAD');
    } else {
        el.sampleListContainer.classList.remove('visible');
        el.sampleBtn.classList.remove('active');
        state.selectedSampleIndex = null;
        state.selectedPadIndex = null;
        document.querySelectorAll('.pad.selected-pad').forEach(p => p.classList.remove('selected-pad'));
        updatePadsDisplay();
        setStatus('ready', 'READY');
    }
}

export function setupSamplesUI() {
    const closeBtn = document.getElementById('samplePanelClose');
    if (closeBtn) {
        closeBtn.addEventListener('click', () => {
            if (state.sampleSelectMode) toggleSampleList();
        });
    }

    el.sampleListEl.addEventListener('click', (e) => {
        const stop = e.target.closest('.sample-stop');
        if (stop) { stopAllSources(); return; }
        const play = e.target.closest('.sample-play');
        if (play) { playSampleByIndex(parseInt(play.dataset.play)); return; }
        const edit = e.target.closest('.sample-edit');
        if (edit) {
            const idx = parseInt(edit.dataset.edit);
            const ci = idx - 16;
            const cs = state.customSamples[ci];
            if (cs && cs.buffer) openSampler(cs.buffer, cs.name, ci);
            return;
        }
        const rename = e.target.closest('.sample-rename');
        if (rename) {
            const idx = parseInt(rename.dataset.rename);
            const ci = idx - 16;
            const cs = state.customSamples[ci];
            if (!cs) return;
            const newName = prompt('Новое имя сэмпла:', cs.name);
            if (newName === null) return;
            const trimmed = newName.trim().toUpperCase().substring(0, MAX_SAMPLE_NAME);
            if (!trimmed) return;
            cs.name = trimmed;
            syncSampleMeta();
            if (cs.id) updateSampleNameInDB(cs.id, trimmed).catch(()=>{});
            buildSampleList();
            renderSampleList(el.sampleSearch.value);
            updatePadsDisplay();
            saveCurrentPreset();
            return;
        }
        const del = e.target.closest('.sample-del');
        if (del) { deleteSampleByIndex(parseInt(del.dataset.del)); return; }
        const item = e.target.closest('.sample-item');
        if (!item) return;
        state.selectedSampleIndex = parseInt(item.dataset.sample);
        renderSampleList(el.sampleSearch.value);
    });

    window.addEventListener('samples-changed', () => {
        syncSampleMeta();
        renderSampleList(el.sampleSearch ? el.sampleSearch.value : '');
    });

    el.fileInput.addEventListener('change', async function(e) {
        const files = Array.from(e.target.files);
        if (files.length === 0) return;
        if (!state.audioCtx) return;
        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            const ext = file.name.split('.').pop().toLowerCase();
            if (ext === 'dmtwa' || ext === 'json') {
                const uploadLbl = document.getElementById('uploadFileLabel');
                const prevTxt = uploadLbl ? uploadLbl.textContent : '📁 ЗАГРУЗИТЬ';
                try {
                    await importProjectArchive(file, (pct) => {
                        if (uploadLbl) uploadLbl.textContent = '⏳ ' + pct + '%';
                    });
                    if (uploadLbl) uploadLbl.textContent = '✓ ПРОЕКТ';
                    setStatus('ready', 'PROJECT LOADED');
                    setTimeout(() => {
                        if (uploadLbl) uploadLbl.textContent = prevTxt;
                    }, 1200);
                } catch (err) {
                    console.error('importProjectArchive failed:', err);
                    alert(err && err.message ? err.message : 'Ошибка загрузки проекта');
                    if (uploadLbl) uploadLbl.textContent = prevTxt;
                }
                continue;
            }
            const isAudio = AUDIO_EXTENSIONS.indexOf(ext) !== -1 || file.type.indexOf('audio/') === 0;
            if (!isAudio) { alert('Пропущен (не аудио и не проект): ' + file.name); continue; }
            if (file.size > MAX_FILE_SIZE) {
                alert('Пропущен (слишком большой, > ' + (MAX_FILE_SIZE / 1024 / 1024) + ' МБ): ' + file.name);
                continue;
            }
            try {
                const arrayBuffer = await file.arrayBuffer();
                const audioBuffer = await state.audioCtx.decodeAudioData(arrayBuffer);
                const name = file.name.replace(/\.[^/.]+$/, '').substring(0, MAX_SAMPLE_NAME).toUpperCase();
                const dbId = await saveSampleToDB(name, audioBuffer);
                state.customSamples.push({ id: dbId, name: name, buffer: audioBuffer });
                syncSampleMeta();
            } catch(err) {
                console.error('Failed to load sample:', file.name, err);
                alert('Ошибка загрузки: ' + file.name + '\n' + (err && err.message ? err.message : err));
            }
        }
        buildSampleList();
        renderSampleList(el.sampleSearch.value);
        updatePadsDisplay();
        saveCurrentPreset();
        el.fileInput.value = '';
    });

    el.assignSampleBtn.addEventListener('click', function() {
        if (state.selectedSampleIndex == null || state.selectedPadIndex == null) return;
        state.currentLayout[state.selectedPadIndex] = state.selectedSampleIndex;
        const pad = document.querySelector('.pad.selected-pad');
        if (pad) pad.classList.remove('selected-pad');
        state.selectedSampleIndex = null;
        state.selectedPadIndex = null;
        updatePadsDisplay();
        saveCurrentPreset();
        renderSampleList(el.sampleSearch.value);
    });

    el.deleteSampleBtn.addEventListener('click', async function() {
        await deleteSampleByIndex(state.selectedSampleIndex);
    });

    el.sampleSearch.addEventListener('input', function() {
        renderSampleList(el.sampleSearch.value);
    });



    // ============ ЗАПИСЬ С МИКРОФОНА В БИБЛИОТЕКУ СЭМПЛОВ ============
    const micBtn = document.getElementById('micRecordSampleBtn');
    let micStream = null;
    let micSourceNode = null;
    let micProcNode = null;
    let micMuteGain = null;
    let micChunks = [];
    let micRecording = false;
    let micStartTs = 0;
    let micTimerInt = null;

    const cleanupMicNodes = () => {
        if (micTimerInt) { clearInterval(micTimerInt); micTimerInt = null; }
        if (micProcNode) {
            try { micProcNode.disconnect(); } catch (e) {}
            micProcNode.onaudioprocess = null;
            micProcNode = null;
        }
        if (micMuteGain) {
            try { micMuteGain.disconnect(); } catch (e) {}
            micMuteGain = null;
        }
        if (micSourceNode) {
            try { micSourceNode.disconnect(); } catch (e) {}
            micSourceNode = null;
        }
        if (micStream) {
            try { micStream.getTracks().forEach(t => t.stop()); } catch (e) {}
            micStream = null;
        }
        try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
        micRecording = false;
        if (micBtn) {
            micBtn.textContent = '🎙 ЗАПИСЬ';
            micBtn.style.background = '';
            micBtn.style.color = '';
        }
    };

    if (micBtn) {
        micBtn.addEventListener('click', async () => {
            if (!micRecording) {
                if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                    alert('Микрофон не поддерживается на этом устройстве');
                    return;
                }
                if (!state.audioCtx) initAudio();
                if (state.audioCtx && state.audioCtx.state === 'suspended') {
                    await state.audioCtx.resume();
                }
                try {
                    try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch (e) {}
                    micStream = await navigator.mediaDevices.getUserMedia({
                        audio: {
                            echoCancellation: false,
                            noiseSuppression: false,
                            autoGainControl: false
                        }
                    });
                    micChunks = [];
                    micSourceNode = state.audioCtx.createMediaStreamSource(micStream);
                    micProcNode = state.audioCtx.createScriptProcessor(4096, 1, 1);
                    micMuteGain = state.audioCtx.createGain();
                    micMuteGain.gain.value = 0; // не пускаем микрофон в динамик во время записи (без свиста фидбэка)

                    micProcNode.onaudioprocess = (ev) => {
                        if (!micRecording) return;
                        const input = ev.inputBuffer.getChannelData(0);
                        micChunks.push(new Float32Array(input));
                    };

                    micSourceNode.connect(micProcNode);
                    micProcNode.connect(micMuteGain);
                    micMuteGain.connect(state.audioCtx.destination);

                    micRecording = true;
                    micStartTs = Date.now();
                    micBtn.style.background = '#e74c3c';
                    micBtn.style.color = '#ffffff';
                    micBtn.innerHTML = '<span class="mic-rec-top">⏹ СТОП</span><span class="mic-rec-sec" id="micRecSec">0.0с</span>';

                    micTimerInt = setInterval(() => {
                        if (!micRecording) return;
                        const sec = ((Date.now() - micStartTs) / 1000).toFixed(1);
                        const secEl = document.getElementById('micRecSec');
                        if (secEl) secEl.textContent = sec + 'с';
                        // Ограничиваем максимальную длину одного сэмпла до 15 секунд
                        if (parseFloat(sec) >= 15.0) {
                            micBtn.click();
                        }
                    }, 100);
                } catch (err) {
                    cleanupMicNodes();
                    alert('Нет доступа к микрофону: ' + (err && err.message ? err.message : 'разреши микрофон в настройках Telegram'));
                }
            } else {
                // Останавливаем запись и собираем AudioBuffer
                const capturedChunks = micChunks.slice();
                cleanupMicNodes();

                const totalSamples = capturedChunks.reduce((acc, c) => acc + c.length, 0);
                if (totalSamples < 400) {
                    alert('Запись слишком короткая — попробуй ещё раз');
                    return;
                }

                const sr = state.audioCtx.sampleRate || 44100;
                const audioBuffer = state.audioCtx.createBuffer(1, totalSamples, sr);
                const channel = audioBuffer.getChannelData(0);
                let offset = 0;
                let peak = 0;
                for (let i = 0; i < capturedChunks.length; i++) {
                    const chunk = capturedChunks[i];
                    channel.set(chunk, offset);
                    for (let j = 0; j < chunk.length; j++) {
                        const a = Math.abs(chunk[j]);
                        if (a > peak) peak = a;
                    }
                    offset += chunk.length;
                }

                // Студийная нормализация с мягким лимитером (подтягивает тихий сигнал по RMS и мягко ограничивает пики до 0.92)
                if (peak > 0.0015) {
                    let sumSq = 0;
                    for (let i = 0; i < totalSamples; i++) {
                        sumSq += channel[i] * channel[i];
                    }
                    const rms = Math.sqrt(sumSq / totalSamples);
                    // Целевой плотный уровень с запасом по громкости, но без перегруза
                    const targetRms = 0.22;
                    const desiredGain = Math.min(35.0, Math.max(1.0, 0.92 / peak));
                    const threshold = 0.72;
                    const ceiling = 0.92;
                    const kneeRange = ceiling - threshold;

                    for (let i = 0; i < totalSamples; i++) {
                        const x = channel[i] * desiredGain;
                        const ax = Math.abs(x);
                        let limited;
                        if (ax <= threshold) {
                            limited = x;
                        } else {
                            // Мягкое колено лимитера (brickwall soft-knee до 0.92)
                            const over = (ax - threshold) / kneeRange;
                            const compressed = threshold + kneeRange * Math.tanh(over);
                            limited = (x < 0 ? -1 : 1) * compressed;
                        }
                        channel[i] = Math.max(-ceiling, Math.min(ceiling, limited));
                    }
                }

                const micCount = state.customSamples.filter(cs => cs.name && cs.name.startsWith('MIC ')).length + 1;
                const sampleName = ('MIC ' + micCount).substring(0, MAX_SAMPLE_NAME);
                const dbId = await saveSampleToDB(sampleName, audioBuffer);
                state.customSamples.push({ id: dbId, name: sampleName, buffer: audioBuffer });
                syncSampleMeta();

                buildSampleList();
                state.selectedSampleIndex = 16 + state.customSamples.length - 1;
                renderSampleList(el.sampleSearch ? el.sampleSearch.value : '');
                saveCurrentPreset();

                // Сразу открываем записанный сэмпл в редакторе волны, чтобы можно было обрезать начало/конец!
                openSampler(audioBuffer, sampleName, state.customSamples.length - 1);
            }
        });
    }


    // ============ СОХРАНЕНИЕ ПРОЕКТА (.dmtwa) ============
    const saveProjBtn = document.getElementById('saveProjectArchiveBtn');
    if (saveProjBtn) {
        saveProjBtn.addEventListener('click', async () => {
            if (saveProjBtn.dataset.busy === '1') return;
            saveProjBtn.dataset.busy = '1';
            const prevTxt = saveProjBtn.textContent;
            try {
                await exportProjectArchive((pct) => {
                    saveProjBtn.textContent = '⏳ ' + pct + '%';
                });
                saveProjBtn.textContent = '✓ ПРОЕКТ СОХРАНЁН';
                setTimeout(() => {
                    saveProjBtn.textContent = prevTxt;
                    saveProjBtn.dataset.busy = '0';
                }, 1400);
            } catch (err) {
                console.error('exportProjectArchive failed:', err);
                alert(err && err.message ? err.message : 'Ошибка сохранения проекта');
                saveProjBtn.textContent = prevTxt;
                saveProjBtn.dataset.busy = '0';
            }
        });
    }

}
