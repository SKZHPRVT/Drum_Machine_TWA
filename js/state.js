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
    infoOpen: false,
    samplerOpen: false,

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
        { layout: [...DEFAULT_LAYOUT], pitches: [...DEFAULT_PITCHES], gains: Array(16).fill(100) },
        { layout: [...DEFAULT_LAYOUT], pitches: [...DEFAULT_PITCHES], gains: Array(16).fill(100) },
        { layout: [...DEFAULT_LAYOUT], pitches: [...DEFAULT_PITCHES], gains: Array(16).fill(100) },
        { layout: [...DEFAULT_LAYOUT], pitches: [...DEFAULT_PITCHES], gains: Array(16).fill(100) }
    ],
    currentLayout: [...DEFAULT_LAYOUT],
    currentPitches: [...DEFAULT_PITCHES],
    currentGains: Array(16).fill(100),
    globalPitchShift: 0,

    activeTouches: new Map(),
    statusTimeout: null,

    metronomeOn: false,
    metronomeTimer: null,
    metronomeNextTime: 0,
    metronomeBeat: 0,

    samplerBuffer: null,
    samplerName: '',
    samplerStart: 0,
    samplerEnd: 0,
    samplerPlaying: false,
    samplerSource: null,
    samplerZoom: 1,
    samplerOffset: 0,

    // Retrig / Reverse
    retrig: 'off',              // 'off' | '1/4' | '1/8' | '1/16' | '1/32'
    reversePads: Array(16).fill(false),
    reversedBuffers: new Map()  // AudioBuffer -> reversed AudioBuffer (WeakMap? Map ок)
};
