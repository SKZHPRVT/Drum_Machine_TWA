import { initAudio } from './audio/engine.js?v=149';
// ============ INDEXEDDB ============
import { DB_NAME, DB_VERSION } from './config.js?v=149';
import { state } from './state.js?v=149';

let db = null;

export function getDB() {
    return db;
}

export function openDB() {
    if (db) return Promise.resolve(db);
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = (e) => {
            const database = e.target.result;
            if (!database.objectStoreNames.contains('samples')) {
                database.createObjectStore('samples', { keyPath: 'id', autoIncrement: true });
            }
            if (!database.objectStoreNames.contains('layouts')) {
                database.createObjectStore('layouts', { keyPath: 'presetIndex' });
            }
        };
        request.onsuccess = (e) => { db = e.target.result; resolve(db); };
        request.onerror = (e) => reject(e.target.error);
        request.onblocked = () => reject(new Error('IndexedDB blocked'));
    });
}

export function saveSampleToDB(name, audioBuffer) {
    return new Promise((resolve, reject) => {
        if (!db) return reject(new Error('DB not opened'));
        const tx = db.transaction('samples', 'readwrite');
        const store = tx.objectStore('samples');
        const channels = [];
        for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
            // Храним Float32Array напрямую (structured clone), а не Array.from —
            // это в разы меньше места и быстрее.
            channels.push(audioBuffer.getChannelData(ch));
        }
        const req = store.add({
            name: name,
            sampleRate: audioBuffer.sampleRate,
            length: audioBuffer.length,
            numberOfChannels: audioBuffer.numberOfChannels,
            channels: channels
        });
        req.onsuccess = (e) => resolve(e.target.result);
        req.onerror = (e) => reject(e.target.error);
        tx.onerror = (e) => reject(e.target.error);
    });
}

export function loadAllSamplesFromDB() {
    return new Promise((resolve) => {
        if (!db) return resolve([]);
        const tx = db.transaction('samples', 'readonly');
        const req = tx.objectStore('samples').getAll();
        req.onsuccess = (e) => {
            const results = e.target.result || [];
            if (!state.audioCtx) {
                console.warn('loadAllSamplesFromDB: audioCtx not ready, skipping');
                return resolve([]);
            }
            const buffers = results.map(item => {
                const buf = state.audioCtx.createBuffer(
                    item.numberOfChannels,
                    item.length,
                    item.sampleRate
                );
                for (let ch = 0; ch < item.numberOfChannels; ch++) {
                    // Совместимость со старым форматом (обычный массив) и новым (Float32Array)
                    const raw = item.channels[ch];
                    const data = raw instanceof Float32Array ? raw : new Float32Array(raw);
                    buf.copyToChannel(data, ch);
                }
                return { id: item.id, name: item.name, buffer: buf };
            });
            resolve(buffers);
        };
        req.onerror = (e) => {
            console.error('loadAllSamplesFromDB failed', e.target.error);
            resolve([]);
        };
    });
}

export function deleteSampleFromDB(id) {
    return new Promise((resolve) => {
        if (!db) return resolve();
        const tx = db.transaction('samples', 'readwrite');
        const req = tx.objectStore('samples').delete(id);
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        tx.onerror = () => resolve();
    });
}

export function saveLayoutToDB(idx, layout, pitches, gains, reverse, retrig, bpm, hold, bridge, fx, seq) {
    return new Promise((resolve, reject) => {
        if (!db) return reject(new Error('DB not opened'));
        const tx = db.transaction('layouts', 'readwrite');
        tx.objectStore('layouts').put({
            presetIndex: idx,
            layout: layout,
            pitches: pitches,
            gains: gains,
            reverse: reverse,
            retrig: retrig,
            bpm: bpm,
            hold: hold,
            bridge: bridge,
            fx: fx,
            seq: seq || null
        });
        tx.oncomplete = () => resolve();
        tx.onerror = (e) => reject(e.target.error);
    });
}

export function loadLayoutFromDB(idx) {
    return new Promise((resolve) => {
        if (!db) return resolve(null);
        const tx = db.transaction('layouts', 'readonly');
        const req = tx.objectStore('layouts').get(idx);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
    });
}

export function loadAllLayoutsFromDB() {
    return new Promise((resolve) => {
        if (!db) return resolve({});
        const tx = db.transaction('layouts', 'readonly');
        const req = tx.objectStore('layouts').getAll();
        req.onsuccess = (e) => {
            const result = {};
            (e.target.result || []).forEach(item => {
                result[item.presetIndex] = item;
            });
            resolve(result);
        };
        req.onerror = () => resolve({});
    });
}

export function clearLayoutsDB() {
    return new Promise((resolve) => {
        if (!db) return resolve();
        const tx = db.transaction('layouts', 'readwrite');
        tx.objectStore('layouts').clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
    });
}

export function updateSampleNameInDB(id, name) {
    return new Promise((resolve) => {
        if (!db) return resolve();
        const tx = db.transaction('samples', 'readwrite');
        const store = tx.objectStore('samples');
        const req = store.get(id);
        req.onsuccess = () => {
            const item = req.result;
            if (item) {
                item.name = name;
                store.put(item);
            }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
    });
}

export function overwriteSampleInDB(id, name, audioBuffer) {
    return new Promise((resolve, reject) => {
        if (!db) return reject(new Error('DB not opened'));
        const channels = [];
        for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
            channels.push(new Float32Array(audioBuffer.getChannelData(ch)));
        }
        const tx = db.transaction('samples', 'readwrite');
        const store = tx.objectStore('samples');
        const req = store.put({
            id: id,
            name: name,
            sampleRate: audioBuffer.sampleRate,
            length: audioBuffer.length,
            numberOfChannels: audioBuffer.numberOfChannels,
            channels: channels
        });
        req.onsuccess = () => resolve(id);
        req.onerror = (e) => reject(e.target.error);
    });
}
