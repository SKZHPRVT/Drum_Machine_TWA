// ============ СПИСОК СЭМПЛОВ / ЗАГРУЗКА / НАЗНАЧЕНИЕ ============
import { state } from '../state.js';
import { el } from '../dom.js';
import { AUDIO_EXTENSIONS } from '../config.js';
import { saveSampleToDB, deleteSampleFromDB } from '../db.js';
import { buildSampleList, updatePadsDisplay, changeSelectedPadPitch } from './pads.js';
import { saveCurrentPreset } from './presets.js';
import { setStatus } from './transport.js';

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
        html += '<div class="' + cls + '" data-sample="' + s.index + '">' + s.name + '</div>';
    }
    el.sampleListEl.innerHTML = html;

    el.sampleListEl.querySelectorAll('.sample-item').forEach(item => {
        item.addEventListener('click', () => {
            state.selectedSampleIndex = parseInt(item.dataset.sample);
            renderSampleList(el.sampleSearch.value);
        });
    });
}

export function toggleSampleList() {
    state.sampleSelectMode = !state.sampleSelectMode;

    if (state.sampleSelectMode) {
        el.sampleListContainer.classList.add('visible');
        el.sampleBtn.classList.add('active');
        state.editMode = false;
        el.editBtn.classList.remove('active');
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
    el.fileInput.addEventListener('change', async function(e) {
        const files = Array.from(e.target.files);
        if (files.length === 0) return;
        if (!state.audioCtx) return;

        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            const ext = file.name.split('.').pop().toLowerCase();
            const isAudio = AUDIO_EXTENSIONS.indexOf(ext) !== -1 || file.type.indexOf('audio/') === 0;
            if (!isAudio) { alert('Пропущен (не аудио): ' + file.name); continue; }

            try {
                const arrayBuffer = await file.arrayBuffer();
                const audioBuffer = await state.audioCtx.decodeAudioData(arrayBuffer);
                const name = file.name.replace(/\.[^/.]+$/, '').substring(0, 15).toUpperCase();
                const dbId = await saveSampleToDB(name, audioBuffer);
                state.customSamples.push({ id: dbId, name: name, buffer: audioBuffer });
            } catch(err) {
                console.error('Failed to load sample:', file.name, err);
                alert('Ошибка загрузки: ' + file.name + '\n' + err.message);
            }
        }

        buildSampleList();
        renderSampleList(el.sampleSearch.value);
        updatePadsDisplay();
        saveCurrentPreset();
        el.fileInput.value = '';
    });

    el.assignSampleBtn.addEventListener('click', function() {
        if (state.selectedSampleIndex === null || state.selectedPadIndex === null) return;
        state.currentLayout[state.selectedPadIndex] = state.selectedSampleIndex;
        const pad = document.querySelector('.pad.selected-pad');
        if (pad) pad.classList.remove('selected-pad');
        state.selectedSampleIndex = null;
        updatePadsDisplay();
        saveCurrentPreset();
        renderSampleList(el.sampleSearch.value);
    });

    el.deleteSampleBtn.addEventListener('click', async function() {
        if (state.selectedSampleIndex === null || state.selectedSampleIndex < 16) return;
        const ci = state.selectedSampleIndex - 16;
        if (!state.customSamples[ci]) return;
        if (!confirm('Удалить "' + state.customSamples[ci].name + '"?')) return;

        await deleteSampleFromDB(state.customSamples[ci].id);
        state.customSamples.splice(ci, 1);

        for (let i = 0; i < state.currentLayout.length; i++) {
            if (state.currentLayout[i] === state.selectedSampleIndex) {
                state.currentLayout[i] = 0;
            } else if (state.currentLayout[i] > state.selectedSampleIndex) {
                state.currentLayout[i] = state.currentLayout[i] - 1;
            }
        }

        state.selectedSampleIndex = null;
        buildSampleList();
        renderSampleList(el.sampleSearch.value);
        updatePadsDisplay();
        saveCurrentPreset();
    });

    el.sampleSearch.addEventListener('input', function() {
        renderSampleList(el.sampleSearch.value);
    });

    el.padPitchUp.addEventListener('click', () => changeSelectedPadPitch(1));
    el.padPitchDown.addEventListener('click', () => changeSelectedPadPitch(-1));
}
