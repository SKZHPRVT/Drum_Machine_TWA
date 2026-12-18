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

    // Метроном
    metronomeOn: false,
    metronomeTimer: null,
    metronomeNextTime: 0,
    metronomeBeat: 0,

    // Тема
    theme: 'dark',              // 'mpc' | 'dark' | 'telegram' | 'custom'
    customTheme: null,         // { bg, plate, panel, controlBg, ... , pads: [...] } — если theme === 'custom'
    customPads: null           // 16 hex-цветов (если пользователь перекрасил пэды в рамках любой темы)
};
