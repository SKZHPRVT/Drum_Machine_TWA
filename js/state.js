// ============ ОБЩЕЕ СОСТОЯНИЕ ============
import { DEFAULT_LAYOUT, DEFAULT_PITCHES, BPM_DEFAULT, VOLUME_DEFAULT } from './config.js';

export const state = {
    audioCtx: null,
    masterGain: null,
    sampleBuffers: [],
    activeSources: {},

    volume: VOLUME_DEFAULT,
    bpm: BPM_DEFAULT,

    isRecording: false,
    recordedEvents: [],
    recordingStartTime: 0,
    isPlaying: false,
    playbackTimeout: null,

    editMode: false,
    sampleSelectMode: false,
    settingsOpen: false,
    currentPreset: 0,
    loadingPreset: false,
    dragPadIndex: null,
    longPressActive: false,
    longPressTimer: null,
    longPressStart: null,

    selectedSampleIndex: null,
    selectedPadIndex: null,
    customSamples: [],
    sampleList: [],

    presets: [
        { layout: [...DEFAULT_LAYOUT], pitches: [...DEFAULT_PITCHES] },
        { layout: [...DEFAULT_LAYOUT], pitches: [...DEFAULT_PITCHES] },
        { layout: [...DEFAULT_LAYOUT], pitches: [...DEFAULT_PITCHES] },
        { layout: [...DEFAULT_LAYOUT], pitches: [...DEFAULT_PITCHES] }
    ],
    currentLayout: [...DEFAULT_LAYOUT],
    currentPitches: [...DEFAULT_PITCHES],
    globalPitchShift: 0,

    activeTouches: new Map(),
    statusTimeout: null,

    // Тема / кастомизация
    theme: 'default',         // 'default' | 'custom'
    customTheme: null,        // объект с цветами (если 'custom')
    customPads: null          // 16 hex-цветов (базовый цвет пэда), либо null
};
