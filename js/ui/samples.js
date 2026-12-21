// ============ СПИСОК СЭМПЛОВ / ЗАГРУЗКА / НАЗНАЧЕНИЕ ============
import { state } from '../state.js?v=36';
import { el } from '../dom.js?v=36';
import { AUDIO_EXTENSIONS, PRESET_COUNT } from '../config.js?v=36';
import { saveSampleToDB, deleteSampleFromDB, saveLayoutToDB, updateSampleNameInDB } from '../db.js?v=36';
import { buildSampleList, updatePadsDisplay, changeSelectedPadPitch, changeSelectedPadGain, togglePadReverse, setRetrig } from './pads.js?v=36';
import { saveCurrentPreset } from './presets.js?v=36';
import { setStatus } from './transport.js?v=36';
import { openSampler } from '../audio/sampler.js?v=36';
import { stopAllSources } from '../audio/engine.js?v=36';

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
            if (cs && cs.buffer) openSampler(cs.buffer, cs.name);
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
            const isAudio = AUDIO_EXTENSIONS.indexOf(ext) !== -1 || file.type.indexOf('audio/') === 0;
            if (!isAudio) { alert('Пропущен (не аудио): ' + file.name); continue; }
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

    if (el.padPitchUp) el.padPitchUp.addEventListener('click', () => changeSelectedPadPitch(1));
    if (el.padPitchDown) el.padPitchDown.addEventListener('click', () => changeSelectedPadPitch(-1));
    if (el.padVolumeUp) el.padVolumeUp.addEventListener('click', () => changeSelectedPadGain(5));
    if (el.padVolumeDown) el.padVolumeDown.addEventListener('click', () => changeSelectedPadGain(-5));
    if (el.padReverseBtn) el.padReverseBtn.addEventListener('click', () => togglePadReverse(state.selectedPadIndex));

    if (el.retrigChips) {
        el.retrigChips.querySelectorAll('.retrig-chip').forEach(btn => {
            btn.addEventListener('click', () => {
                if (state.selectedPadIndex == null) return;
                setRetrig(state.selectedPadIndex, btn.dataset.retrig);
            });
        });
    }
}
