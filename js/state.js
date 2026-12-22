// ============ ОБЩЕЕ СОСТОЯНИЕ ============
import { DEFAULT_LAYOUT, DEFAULT_PITCHES, BPM_DEFAULT, VOLUME_DEFAULT } from './config.js?v=146';

export const state = {
    audioCtx: null,
    masterGain: null,
    sampleBuffers: [],
    activeSources: {},

    volume: VOLUME_DEFAULT,
    bpm: BPM_DEFAULT,

    isRecording: false,
    recordedEvents: [],
    clips: [],
    clipCounter: 0,
    recordingStartTime: 0,
    isPlaying: false,
    playbackTimeout: null,
    loopSchedulerTimer: null,
    loopDuration: 0,
    loopBars: 1,
    loopScheduledIter: -1,
    playbackSources: [],
    playbackPadSources: {},
    playbackVisualTimers: [],
    waitingFirstHit: false,
    isPrecounting: false,
    precountPickupTime: 0,
    precountTimers: [],
    metronomeAutoStarted: false,

    editMode: false,
    padMode: null,
    fxSelectedPad: null,
    holdPads: Array(16).fill(false),
    bridgePads: Array(16).fill(false),
    fxPads: Array(16).fill(null),
    activePadGains: {},
    holdRetrigTimers: {},
    playbackPadGains: {},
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
        { layout: [...DEFAULT_LAYOUT], pitches: [...DEFAULT_PITCHES], gains: Array(16).fill(100), reverse: Array(16).fill(false), retrig: Array(16).fill('off'), bpm: null },
        { layout: [...DEFAULT_LAYOUT], pitches: [...DEFAULT_PITCHES], gains: Array(16).fill(100), reverse: Array(16).fill(false), retrig: Array(16).fill('off'), bpm: null },
        { layout: [...DEFAULT_LAYOUT], pitches: [...DEFAULT_PITCHES], gains: Array(16).fill(100), reverse: Array(16).fill(false), retrig: Array(16).fill('off'), bpm: null },
        { layout: [...DEFAULT_LAYOUT], pitches: [...DEFAULT_PITCHES], gains: Array(16).fill(100), reverse: Array(16).fill(false), retrig: Array(16).fill('off'), bpm: null }
    ],
    currentLayout: [...DEFAULT_LAYOUT],
    currentPitches: [...DEFAULT_PITCHES],
    currentGains: Array(16).fill(100),
    reversePads: Array(16).fill(false),
    retrigPads: Array(16).fill('off'),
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
    reversedBuffers: new Map()
};
