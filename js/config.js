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

// ============ ИСХОДНЫЕ ЦВЕТА ПЭДОВ (как в самом начале) ============
// Пары [тёмный, светлый] для градиента 135deg.
export const PAD_COLORS = [
    ['#b71c1c', '#f44336'], // 0  KICK 1
    ['#e65100', '#ff9800'], // 1  KICK 2
    ['#f9a825', '#fdd835'], // 2  SNARE 1
    ['#33691e', '#8bc34a'], // 3  SNARE 2
    ['#0d47a1', '#42a5f5'], // 4  HH CL
    ['#4a148c', '#ab47bc'], // 5  HH OP
    ['#004d40', '#26a69a'], // 6  TOM HI
    ['#880e4f', '#ec407a'], // 7  TOM MID
    ['#bf360c', '#ff7043'], // 8  TOM LO
    ['#e65100', '#ffb74d'], // 9  CLAP
    ['#827717', '#d4e157'], // 10 RIM
    ['#1b5e20', '#66bb6a'], // 11 SHAKER
    ['#01579b', '#29b6f6'], // 12 CRASH
    ['#6a1b9a', '#ce93d8'], // 13 RIDE
    ['#00695c', '#4db6ac'], // 14 PERC 1
    ['#c2185b', '#f06292']  // 15 PERC 2
];

// Для пикера — базовый (тёмный) цвет
export const PAD_COLORS_BASE = PAD_COLORS.map(p => p[0]);

// ============ ТЕМЫ ============
// Дефолт — Dark Neon (тёмный фон, цветные пэды, красный акцент).
// MPC 2000XL — опциональная. Telegram — убрана.
export const THEMES = {
    dark: {
        name: 'Dark Neon',
        bg: '#0d0d0d',
        plate: '#151515',
        panel: '#1a1a1a',
        controlBg: '#1a1a1a',
        controlText: '#ffffff',
        hint: '#888888',
        accent: '#ff4757',
        accentText: '#ffffff',
        padBorder: 'transparent',
        padText: '#ffffff',
        padNumber: 'rgba(255,255,255,0.7)',
        pads: PAD_COLORS
    },
    mpc: {
        name: 'MPC 2000XL',
        bg: '#d4d0c8',
        plate: '#c8c4bc',
        panel: '#b8b4ac',
        controlBg: '#e8e4dc',
        controlText: '#1a1a1a',
        hint: '#5a564e',
        accent: '#d32f2f',
        accentText: '#ffffff',
        padBorder: '#1a1a1a',
        padText: '#d0d0d0',
        padNumber: 'rgba(255,255,255,0.45)',
        pads: [
            ['#4a4a4a', '#2e2e2e'], ['#4a4a4a', '#2e2e2e'],
            ['#4a4a4a', '#2e2e2e'], ['#4a4a4a', '#2e2e2e'],
            ['#4a4a4a', '#2e2e2e'], ['#4a4a4a', '#2e2e2e'],
            ['#4a4a4a', '#2e2e2e'], ['#4a4a4a', '#2e2e2e'],
            ['#4a4a4a', '#2e2e2e'], ['#4a4a4a', '#2e2e2e'],
            ['#4a4a4a', '#2e2e2e'], ['#4a4a4a', '#2e2e2e'],
            ['#4a4a4a', '#2e2e2e'], ['#4a4a4a', '#2e2e2e'],
            ['#4a4a4a', '#2e2e2e'], ['#4a4a4a', '#2e2e2e']
        ]
    }
};

export const DEFAULT_THEME_NAME = 'dark';
