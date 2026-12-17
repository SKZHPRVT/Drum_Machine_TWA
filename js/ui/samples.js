// ============ СПИСОК СЭМПЛОВ / ЗАГРУЗКА / НАЗНАЧЕНИЕ ============
import { state } from '../state.js';
import { el } from '../dom.js';
import { AUDIO_EXTENSIONS, PRESET_COUNT } from '../config.js';
import { saveSampleToDB, deleteSampleFromDB, saveLayoutToDB } from '../db.js';
import { buildSampleList, updatePadsDisplay, changeSelectedPadPitch } from './pads.js';
import { saveCurrentPreset } from './presets.js';
import { setStatus } from './transport.js';

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_SAMPLE_NAME = 32;

let padsWrapOriginalParent = null;
let padsWrapOriginalNext = null;

function movePadsIntoPanel() {
    const padsWrap = document.querySelector('.pads-wrap');
    if (!padsWrap) return;
    if (padsWrap.parentElement === el.sampleListContainer) return;
    // запомнить, куда вернуть
    padsWrapOriginalParent = padsWrap.parentElement;
    padsWrapOriginalNext = padsWrap.nextSibling;
    el.sampleListContainer.appendChild(padsWrap);
}

function returnPadsFromPanel() {
    const padsWrap = document.querySelector('.pads-wrap');
    if (!padsWrap) return;
    if (padsWrap.parentElement !== el.sampleListContainer) return;
    if (padsWrapOriginalParent) {
        if (padsWrapOriginalNext) {
            padsWrapOriginalParent.insertBefore(padsWrap, padsWrapOriginalNext);
        } else {
            padsWrapOriginalParent.appendChild(padsWrap);
        }
    } else {
        // fallback: перед первым .controls-row
        const firstControls = document.querySelector('.controls-row');
        if (firstControls && firstControls.parentElement) {
            firstControls.parentElement.insertBefore(padsWrap, firstControls);
        }
    }
    padsWrapOriginalParent = null;
    padsWrapOriginalNext = null;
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
        html += '<div class="' + cls + '" data-sample="' + s.index + '">' + s.name + '</div>';
    }
    el.sampleListEl.innerHTML = html;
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
        movePadsIntoPanel();
        renderSampleList();
        updatePadsDisplay();
        setStatus('selecting', 'SELECT PAD');
    } else {
        el.sampleListContainer.classList.remove('visible');
        el.sampleBtn.classList.remove('active');
        state.selectedSampleIndex = null;
        state.selectedPadIndex = null;
        document.querySelectorAll('.pad.selected-pad').forEach(p => p.classList.remove('selected-pad'));
        returnPadsFromPanel();
        updatePadsDisplay();
        setStatus('ready', 'READY');
    }
}

export function setupSamplesUI() {
    // Кнопка закрытия панели
    const closeBtn = document.getElementById('samplePanelClose');
    if (closeBtn) {
        closeBtn.addEventListener('click', () => {
            if (state.sampleSelectMode) toggleSampleList();
        });
    }

    // Делегирование клика по списку сэмплов
    el.sampleListEl.addEventListener('click', (e) => {
        const item = e.target.closest('.sample-item');
        if (!item) return;
        state.selectedSampleIndex = parseInt(item.dataset.sample);
        renderSampleList(el.sampleSearch.value);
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
        if (state.selectedSampleIndex == null || state.selectedSampleIndex < 16) return;
        const ci = state.selectedSampleIndex - 16;
        if (!state.customSamples[ci]) return;
        if (!confirm('Удалить "' + state.customSamples[ci].name + '"?')) return;

        const removedIndex = state.selectedSampleIndex;
        await deleteSampleFromDB(state.customSamples[ci].id);
        state.customSamples.splice(ci, 1);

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
            pitches: [...state.currentPitches]
        };

        state.selectedSampleIndex = null;
        buildSampleList();
        renderSampleList(el.sampleSearch.value);
        updatePadsDisplay();

        for (let p = 0; p < PRESET_COUNT; p++) {
            try { await saveLayoutToDB(p, state.presets[p].layout, state.presets[p].pitches); } catch(e) {}
        }
        saveCurrentPreset();
    });

    el.sampleSearch.addEventListener('input', function() {
        renderSampleList(el.sampleSearch.value);
    });

    el.padPitchUp.addEventListener('click', () => changeSelectedPadPitch(1));
    el.padPitchDown.addEventListener('click', () => changeSelectedPadPitch(-1));
}
