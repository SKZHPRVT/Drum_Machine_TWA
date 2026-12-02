// ============ INDEXEDDB ============
import { DB_NAME, DB_VERSION } from './config.js';
import { state } from './state.js';

let db = null;

export function openDB() {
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
    });
}

export function saveSampleToDB(name, audioBuffer) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction('samples', 'readwrite');
        const store = tx.objectStore('samples');
        const channels = [];
        for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
            channels.push(Array.from(audioBuffer.getChannelData(ch)));
        }
        store.add({
            name: name,
            sampleRate: audioBuffer.sampleRate,
            length: audioBuffer.length,
            numberOfChannels: audioBuffer.numberOfChannels,
            channels: channels
        }).onsuccess = (e) => resolve(e.target.result);
    });
}

export function loadAllSamplesFromDB() {
    return new Promise((resolve) => {
        const tx = db.transaction('samples', 'readonly');
        tx.objectStore('samples').getAll().onsuccess = (e) => {
            const results = e.target.result;
            const buffers = results.map(item => {
                if (!state.audioCtx) return null;
                const buf = state.audioCtx.createBuffer(
                    item.numberOfChannels,
                    item.length,
                    item.sampleRate
                );
                for (let ch = 0; ch < item.numberOfChannels; ch++) {
                    buf.copyToChannel(new Float32Array(item.channels[ch]), ch);
                }
                return { id: item.id, name: item.name, buffer: buf };
            }).filter(Boolean);
            resolve(buffers);
        };
    });
}

export function deleteSampleFromDB(id) {
    return new Promise((resolve) => {
        const tx = db.transaction('samples', 'readwrite');
        tx.objectStore('samples').delete(id).onsuccess = resolve;
    });
}

export function saveLayoutToDB(idx, layout, pitches) {
    return new Promise((resolve) => {
        const tx = db.transaction('layouts', 'readwrite');
        tx.objectStore('layouts').put({
            presetIndex: idx,
            layout: layout,
            pitches: pitches
        });
        tx.oncomplete = resolve;
    });
}

export function loadLayoutFromDB(idx) {
    return new Promise((resolve) => {
        const tx = db.transaction('layouts', 'readonly');
        const req = tx.objectStore('layouts').get(idx);
        req.onsuccess = () => resolve(req.result || null);
    });
}

export function loadAllLayoutsFromDB() {
    return new Promise((resolve) => {
        const tx = db.transaction('layouts', 'readonly');
        tx.objectStore('layouts').getAll().onsuccess = (e) => {
            const result = {};
            e.target.result.forEach(item => {
                result[item.presetIndex] = item;
            });
            resolve(result);
        };
    });
}
