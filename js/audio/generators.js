// ============ ГЕНЕРАТОРЫ ВСТРОЕННЫХ СЭМПЛОВ ============
import { state } from '../state.js';

export function generateKick(length, freqStart, freqEnd, decay) {
    const sampleRate = state.audioCtx.sampleRate;
    const numSamples = Math.floor(sampleRate * length);
    const buffer = state.audioCtx.createBuffer(1, numSamples, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < numSamples; i++) {
        const t = i / sampleRate;
        const progress = i / numSamples;
        const freq = freqStart * Math.pow(freqEnd / freqStart, progress);
        const envelope = Math.exp(-t * decay);
        const click = t < 0.005 ? (1 - t / 0.005) * 0.4 : 0;
        data[i] = Math.sin(2 * Math.PI * freq * t) * envelope * 0.8 + click;
    }
    return buffer;
}

export function generateSnare(length, freq, decay, toneMix, noiseMix) {
    const sampleRate = state.audioCtx.sampleRate;
    const numSamples = Math.floor(sampleRate * length);
    const buffer = state.audioCtx.createBuffer(1, numSamples, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < numSamples; i++) {
        const t = i / sampleRate;
        const envelope = Math.exp(-t * decay);
        const tone = Math.sin(2 * Math.PI * freq * t) * toneMix;
        const noise = (Math.random() * 2 - 1) * noiseMix;
        data[i] = (tone + noise) * envelope * 0.7;
    }
    return buffer;
}

export function generateHH(length, decay, hpf) {
    const sampleRate = state.audioCtx.sampleRate;
    const numSamples = Math.floor(sampleRate * length);
    const buffer = state.audioCtx.createBuffer(1, numSamples, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < numSamples; i++) {
        const t = i / sampleRate;
        const envelope = Math.exp(-t * decay);
        let s = (Math.random() * 2 - 1);
        if (i > 0) s = s - data[i - 1] * hpf;
        data[i] = s * envelope * 0.4;
    }
    return buffer;
}

export function generateTom(freqBase, length, decay) {
    const sampleRate = state.audioCtx.sampleRate;
    const numSamples = Math.floor(sampleRate * length);
    const buffer = state.audioCtx.createBuffer(1, numSamples, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < numSamples; i++) {
        const t = i / sampleRate;
        const progress = i / numSamples;
        const freq = freqBase * Math.pow(0.5, progress);
        const envelope = Math.exp(-t * decay);
        data[i] = Math.sin(2 * Math.PI * freq * t) * envelope * 0.6;
    }
    return buffer;
}

export function generateClap(length) {
    const sampleRate = state.audioCtx.sampleRate;
    const numSamples = Math.floor(sampleRate * length);
    const buffer = state.audioCtx.createBuffer(1, numSamples, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < numSamples; i++) {
        const t = i / sampleRate;
        const envelope = Math.exp(-t * 25) * 0.7;
        const secondPeak = (t > 0.02 && t < 0.04 ? 0.35 : 0) * Math.exp(-(t - 0.03) * 40);
        data[i] = (Math.random() * 2 - 1) * (envelope + secondPeak) * 0.5;
    }
    return buffer;
}

export function generateRim(length) {
    const sampleRate = state.audioCtx.sampleRate;
    const numSamples = Math.floor(sampleRate * length);
    const buffer = state.audioCtx.createBuffer(1, numSamples, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < numSamples; i++) {
        const t = i / sampleRate;
        const envelope = Math.exp(-t * 40);
        const tone = Math.sin(2 * Math.PI * 1000 * t) * 0.3;
        const noise = (Math.random() * 2 - 1) * 0.7;
        data[i] = (tone + noise) * envelope * 0.5;
    }
    return buffer;
}

export function generateShaker(length) {
    const sampleRate = state.audioCtx.sampleRate;
    const numSamples = Math.floor(sampleRate * length);
    const buffer = state.audioCtx.createBuffer(1, numSamples, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < numSamples; i++) {
        const t = i / sampleRate;
        const envelope = Math.exp(-t * 15) * (0.7 + 0.3 * Math.sin(t * 80));
        data[i] = (Math.random() * 2 - 1) * envelope * 0.35;
    }
    return buffer;
}

export function generateCrash(length) {
    const sampleRate = state.audioCtx.sampleRate;
    const numSamples = Math.floor(sampleRate * length);
    const buffer = state.audioCtx.createBuffer(1, numSamples, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < numSamples; i++) {
        const t = i / sampleRate;
        const envelope = Math.exp(-t * 4);
        let s = (Math.random() * 2 - 1);
        if (i > 0) s = s - data[i - 1] * 0.2;
        data[i] = s * envelope * 0.5;
    }
    return buffer;
}

export function generateRide(length) {
    const sampleRate = state.audioCtx.sampleRate;
    const numSamples = Math.floor(sampleRate * length);
    const buffer = state.audioCtx.createBuffer(1, numSamples, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < numSamples; i++) {
        const t = i / sampleRate;
        const envelope = Math.exp(-t * 6);
        const tone = Math.sin(2 * Math.PI * 800 * t) * 0.4;
        let noise = (Math.random() * 2 - 1);
        if (i > 0) noise = noise - data[i - 1] * 0.3;
        data[i] = (tone + noise * 0.6) * envelope * 0.45;
    }
    return buffer;
}

export function generatePerc(length, freqStart, freqEnd) {
    const sampleRate = state.audioCtx.sampleRate;
    const numSamples = Math.floor(sampleRate * length);
    const buffer = state.audioCtx.createBuffer(1, numSamples, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < numSamples; i++) {
        const t = i / sampleRate;
        const progress = i / numSamples;
        const freq = freqStart * Math.pow(freqEnd / freqStart, progress);
        const envelope = Math.exp(-t * 30);
        data[i] = Math.sin(2 * Math.PI * freq * t) * envelope * 0.5;
    }
    return buffer;
}
