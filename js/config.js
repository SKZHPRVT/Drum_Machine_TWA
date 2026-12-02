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
