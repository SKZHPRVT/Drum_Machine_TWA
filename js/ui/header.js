// ============ КНОПКИ ШАПКИ ============
import { state } from '../state.js';
import { el } from '../dom.js';
import { PITCH_MIN, PITCH_MAX, DONATE_URL_TG, DONATE_URL_WEB } from '../config.js';
import { updatePadsDisplay } from './pads.js';
import { loadPreset, saveCurrentPreset, updatePresetButtons, resetRecordingOnBankSwitch } from './presets.js';
import { toggleSampleList } from './samples.js';
import { setStatus } from './transport.js';

function tg() {
    return (window.Telegram && window.Telegram.WebApp) || null;
}

export function shiftGlobalPitch(semitones) {
    state.globalPitchShift = Math.max(PITCH_MIN, Math.min(PITCH_MAX, state.globalPitchShift + semitones));
    el.globalPitchUpBtn.style.color = state.globalPitchShift > 0 ? 'var(--accent)' : '';
    el.globalPitchDownBtn.style.color = state.globalPitchShift < 0 ? 'var(--accent)' : '';
    setStatus('ready', 'GLOBAL: ' + (state.globalPitchShift >= 0 ? '+' : '') + state.globalPitchShift);
    if (state.statusTimeout) clearTimeout(state.statusTimeout);
    state.statusTimeout = setTimeout(() => {
        if (el.statusLabel.textContent.startsWith('GLOBAL')) setStatus('ready', 'READY');
        state.statusTimeout = null;
    }, 1500);
}

async function switchBank(newIndex) {
    const t = tg();
    if (t && t.HapticFeedback) t.HapticFeedback.selectionChanged();
    await loadPreset(newIndex);
    resetRecordingOnBankSwitch();
    setStatus('ready');
}

export function setupHeaderUI() {
    if (el.editBtn) {
        el.editBtn.addEventListener('click', function() {
            if (state.sampleSelectMode) toggleSampleList();
            state.editMode = !state.editMode;
            if (state.editMode) {
                el.editBtn.classList.add('active');
                setStatus('editing', 'EDIT MODE');
            } else {
                el.editBtn.classList.remove('active');
                setStatus('ready', 'READY');
            }
            updatePadsDisplay();
        });
    }

    el.sampleBtn.addEventListener('click', toggleSampleList);

    el.globalPitchUpBtn.addEventListener('click', () => shiftGlobalPitch(1));
    el.globalPitchDownBtn.addEventListener('click', () => shiftGlobalPitch(-1));

    el.bankPrev.addEventListener('click', () => switchBank((state.currentPreset - 1 + 4) % 4));
    el.bankNext.addEventListener('click', () => switchBank((state.currentPreset + 1) % 4));

    if (el.donateBtn) {
        el.donateBtn.addEventListener('click', () => {
            const t = tg();
            if (t && t.openTelegramLink) {
                t.openTelegramLink(DONATE_URL_TG);
            } else {
                window.open(DONATE_URL_WEB, '_blank');
            }
        });
    }

    el.presetBar.addEventListener('click', async (e) => {
        const btn = e.target.closest('.preset-btn');
        if (!btn) return;

        if (btn === el.savePresetBtn) {
            await saveCurrentPreset();
            btn.style.color = 'var(--accent)';
            setTimeout(() => { btn.style.color = ''; }, 500);
            const t = tg();
            if (t && t.HapticFeedback) t.HapticFeedback.impactOccurred('light');
            return;
        }

        const presetIndex = parseInt(btn.dataset.preset);
        await switchBank(presetIndex);
    });
}
