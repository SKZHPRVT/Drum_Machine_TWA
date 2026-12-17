// ============ ОБЩЕЕ СОСТОЯНИЕ ============
// Все мутабельные данные приложения.
// Импортируется во все модули как `state`.

import { DEFAULT_LAYOUT, DEFAULT_PITCHES, BPM_DEFAULT, VOLUME_DEFAULT } from './config.js';

export const state = {
    // Аудио
    audioCtx: null,
    masterGain: null,
    sampleBuffers: [],        // встроенные синтезированные буферы [0..15]
    activeSources: {},        // padIndex -> AudioBufferSourceNode

    // Громкость / BPM
    volume: VOLUME_DEFAULT,
    bpm: BPM_DEFAULT,

    // Запись / воспроизведение
    isRecording: false,
    recordedEvents: [],
    recordingStartTime: 0,
    isPlaying: false,
    playbackTimeout: null,

    // Режимы UI
    editMode: false,
    sampleSelectMode: false,
    currentPreset: 0,
    loadingPreset: false,
    dragPadIndex: null,
    longPressActive: false,
    longPressTimer: null,
    longPressStart: null,     // { x, y } — для отмены long-press при сдвиге

    // Сэмплы / выбор
    selectedSampleIndex: null,
    selectedPadIndex: null,
    customSamples: [],        // [{ id, name, buffer }]
    sampleList: [],           // [{ name, type, index, dbId }]

    // Раскладки / питчи
    presets: [
        { layout: [...DEFAULT_LAYOUT], pitches: [...DEFAULT_PITCHES] },
        { layout: [...DEFAULT_LAYOUT], pitches: [...DEFAULT_PITCHES] },
        { layout: [...DEFAULT_LAYOUT], pitches: [...DEFAULT_PITCHES] },
        { layout: [...DEFAULT_LAYOUT], pitches: [...DEFAULT_PITCHES] }
    ],
    currentLayout: [...DEFAULT_LAYOUT],
    currentPitches: [...DEFAULT_PITCHES],
    globalPitchShift: 0,

    // Мультитач
    activeTouches: new Map(),  // touch.identifier -> padIndex

    // Таймеры/статус
    statusTimeout: null
};
