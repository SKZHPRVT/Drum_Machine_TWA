// ============ КОНСТАНТЫ ПРИЛОЖЕНИЯ ============

export const DB_NAME = 'DrumMachineDB';
export const DB_VERSION = 1;

export const BUILTIN_NAMES = [
    'KICK 1', 'KICK 2', 'SNARE 1', 'SNARE 2',
    'HH CL', 'HH OP', 'TOM HI', 'TOM MID',
    'TOM LO', 'CLAP', 'RIM', 'SHAKER',
    'CRASH', 'RIDE', 'PERC 1', 'PERC 2'
];

export const BANK_NAMES = ['BANK A', 'BANK B', 'BANK C', 'BANK D'];

// Дефолтная раскладка пэдов (сверху вниз, слева направо):
//   CRASH   | CLAP    | PERC 1 | PERC 2
//   TOM LO  | TOM MID | TOM HI | RIM
//   KICK 2  | SNARE 2 | RIDE   | HH OP
//   KICK 1  | SNARE 1 | SHAKER | HH CL
//
// Значения — индексы в BUILTIN_NAMES:
//   0=KICK 1, 1=KICK 2, 2=SNARE 1, 3=SNARE 2,
//   4=HH CL, 5=HH OP, 6=TOM HI, 7=TOM MID,
//   8=TOM LO, 9=CLAP, 10=RIM, 11=SHAKER,
//   12=CRASH, 13=RIDE, 14=PERC 1, 15=PERC 2
export const DEFAULT_LAYOUT = [
    12, 9, 14, 15,
    8, 7, 6, 10,
    1, 3, 13, 5,
    0, 2, 11, 4
];

export const DEFAULT_PITCHES = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

export const BPM_MIN = 40;
export const BPM_MAX = 240;
export const BPM_DEFAULT = 120;
export const BPM_HOLD_INTERVAL = 80;

export const PITCH_MIN = -12;
export const PITCH_MAX = 12;

export const VOLUME_DEFAULT = 0.8;

export const AUDIO_EXTENSIONS = ['wav', 'mp3', 'ogg', 'm4a', 'aac', 'flac', 'aiff', 'wma', 'opus'];

export const LONG_PRESS_MS = 400;
export const PRESET_COUNT = 4;
export const PAD_COUNT = 16;

// ============ ТЕМЫ / ПАЛИТРЫ ============
// Дефолт — Akai MPC 2000XL: светло-серый корпус, тёмные пэды, красный акцент.
export const PAD_COLORS_MPC = [
    '#3a3a3a', '#3a3a3a', '#3a3a3a', '#3a3a3a',
    '#3a3a3a', '#3a3a3a', '#3a3a3a', '#3a3a3a',
    '#3a3a3a', '#3a3a3a', '#3a3a3a', '#3a3a3a',
    '#3a3a3a', '#3a3a3a', '#3a3a3a', '#3a3a3a'
];

export const THEMES = {
    mpc: {
        name: 'MPC 2000XL',
        bg: '#d4d0c8',          // задник — бежево-серый корпус
        plate: '#c8c4bc',       // плита под пэдами
        panel: '#b8b4ac',       // панели/шапка
        controlBg: '#e8e4dc',   // кнопки — светлые
        controlText: '#1a1a1a', // текст на кнопках
        hint: '#5a564e',
        accent: '#d32f2f',      // красный MPC
        accentText: '#ffffff',
        padBorder: '#1a1a1a',
        padText: '#d0d0d0',
        padNumber: 'rgba(255,255,255,0.45)',
        padGradientTop: '#4a4a4a',
        padGradientBottom: '#2e2e2e',
        pads: PAD_COLORS_MPC
    },
    dark: {
        name: 'Dark Neon',
        bg: '#0d0d0d',
        plate: '#151515',
        panel: '#1a1a1a',
        controlBg: '#2a2a2a',
        controlText: '#ffffff',
        hint: '#888888',
        accent: '#ff4757',
        accentText: '#ffffff',
        padBorder: 'transparent',
        padText: '#ffffff',
        padNumber: 'rgba(255,255,255,0.7)',
        padGradientTop: null,   // null = использовать flat цвет пэда
        padGradientBottom: null,
        pads: [
            '#b71c1c', '#e65100', '#f9a825', '#33691e',
            '#0d47a1', '#4a148c', '#004d40', '#880e4f',
            '#bf360c', '#e65100', '#827717', '#1b5e20',
            '#01579b', '#6a1b9a', '#00695c', '#c2185b'
        ]
    },
    telegram: {
        name: 'Telegram',
        // цвета подставляются из themeParams динамически,
        // здесь — fallback на тёмную тему
        bg: '#1a1a1a',
        plate: '#1a1a1a',
        panel: '#2a2a2a',
        controlBg: '#2a2a2a',
        controlText: '#ffffff',
        hint: '#888888',
        accent: '#3498db',
        accentText: '#ffffff',
        padBorder: 'transparent',
        padText: '#ffffff',
        padNumber: 'rgba(255,255,255,0.7)',
        padGradientTop: null,
        padGradientBottom: null,
        pads: [
            '#b71c1c', '#e65100', '#f9a825', '#33691e',
            '#0d47a1', '#4a148c', '#004d40', '#880e4f',
            '#bf360c', '#e65100', '#827717', '#1b5e20',
            '#01579b', '#6a1b9a', '#00695c', '#c2185b'
        ]
    }
};
