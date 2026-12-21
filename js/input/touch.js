// ============ ОБРАБОТКА КАСАНИЙ / DRAG&DROP ============
import { state } from '../state.js?v=43';
import { el } from '../dom.js?v=43';
import { LONG_PRESS_MS } from '../config.js?v=43';
import { playPad, releasePad, resumeAudio } from '../audio/engine.js?v=43';
import { handlePadModeTap } from '../ui/modes.js?v=43';
import { registerSyncedRetrig, unregisterSyncedRetrig, hasSyncedHoldRetrig } from '../audio/clock.js?v=43';
import { updatePadsDisplay, swapPads } from '../ui/pads.js?v=43';

function getPadAtPoint(x, y) {
    const elt = document.elementFromPoint(x, y);
    if (elt) return elt.closest('.pad');
    return null;
}

function hapticDrag() {
    const t = window.Telegram && window.Telegram.WebApp;
    if (t && t.HapticFeedback) t.HapticFeedback.impactOccurred('medium');
    else if (navigator.vibrate) navigator.vibrate(10);
}

function cancelLongPress() {
    if (state.longPressTimer) {
        clearTimeout(state.longPressTimer);
        state.longPressTimer = null;
    }
    state.longPressStart = null;
}

function retrigStepMs(mode) {
    const map = { '1/1': 8, '1/2': 4, '1/4': 2, '1/8': 1, '1/16': 0.5, '1/32': 0.25 };
    const mult = map[mode] || 0;
    if (!mult) return 0;
    return (60000 / state.bpm) / mult;
}

const retrigArmTimers = new Map();
const RETRIG_HOLD_DELAY_MS = 110;

function startRetrig(touchId, idx) {
    if (state.holdPads && state.holdPads[idx]) return;
    const mode = (state.retrigPads && state.retrigPads[idx]) || 'off';
    if (!mode || mode === 'off') return;
    stopRetrig(touchId);
    const armTimer = setTimeout(() => {
        retrigArmTimers.delete(touchId);
        registerSyncedRetrig('touch-' + touchId, idx, { isHold: false });
    }, RETRIG_HOLD_DELAY_MS);
    retrigArmTimers.set(touchId, armTimer);
}

function stopRetrig(touchId) {
    if (retrigArmTimers.has(touchId)) {
        clearTimeout(retrigArmTimers.get(touchId));
        retrigArmTimers.delete(touchId);
    }
    unregisterSyncedRetrig('touch-' + touchId);
}

export function setupTouchHandlers() {
    el.padsGrid.addEventListener('touchstart', function(e) {
        if (state.editMode || state.sampleSelectMode) {
            e.preventDefault();
            const touch = e.changedTouches[0];
            const pad = getPadAtPoint(touch.clientX, touch.clientY);
            if (!pad) return;

            if (state.sampleSelectMode) {
                document.querySelectorAll('.pad.selected-pad').forEach(p => p.classList.remove('selected-pad'));
                pad.classList.add('selected-pad');
                state.selectedPadIndex = parseInt(pad.dataset.pad);
                updatePadsDisplay();

                state.dragPadIndex = parseInt(pad.dataset.pad);
                state.longPressStart = { x: touch.clientX, y: touch.clientY };
                state.longPressTimer = setTimeout(function() {
                    state.longPressActive = true;
                    pad.classList.add('dragging');
                    hapticDrag();
                }, LONG_PRESS_MS);
                return;
            }

            if (state.editMode) {
                state.dragPadIndex = parseInt(pad.dataset.pad);
                state.longPressStart = { x: touch.clientX, y: touch.clientY };
                state.longPressTimer = setTimeout(function() {
                    state.longPressActive = true;
                    pad.classList.add('dragging');
                    hapticDrag();
                }, LONG_PRESS_MS);
                return;
            }
            return;
        }

        e.preventDefault();
        resumeAudio();

        for (let i = 0; i < e.changedTouches.length; i++) {
            const touch = e.changedTouches[i];
            if (state.activeTouches.has(touch.identifier)) continue;
            const targetEl = touch.target || e.target;
            const pad = targetEl && targetEl.closest ? targetEl.closest('.pad') : getPadAtPoint(touch.clientX, touch.clientY);
            if (pad) {
                const idx = parseInt(pad.dataset.pad, 10);
                if (state.padMode) {
                    const consumed = handlePadModeTap(idx);
                    if (consumed) continue;
                }
                state.activeTouches.set(touch.identifier, idx);
                playPad(idx);
                pad.classList.add('active');
                startRetrig(touch.identifier, idx);
            }
        }
    }, { passive: false });

    el.padsGrid.addEventListener('touchmove', function(e) {
        if ((state.editMode || state.sampleSelectMode) && state.longPressTimer && !state.longPressActive && state.longPressStart) {
            const t = e.changedTouches[0];
            const dx = t.clientX - state.longPressStart.x;
            const dy = t.clientY - state.longPressStart.y;
            if (Math.hypot(dx, dy) > 10) {
                cancelLongPress();
                state.dragPadIndex = null;
            }
        }

        if ((state.editMode || state.sampleSelectMode) && state.longPressActive && state.dragPadIndex !== null) {
            e.preventDefault();
            const touch = e.changedTouches[0];
            const pad = getPadAtPoint(touch.clientX, touch.clientY);
            document.querySelectorAll('.pad.drag-over').forEach(p => p.classList.remove('drag-over'));
            if (pad && parseInt(pad.dataset.pad) !== state.dragPadIndex) {
                pad.classList.add('drag-over');
            }
        }
    }, { passive: false });

    el.padsGrid.addEventListener('touchend', function(e) {
        if (state.editMode || state.sampleSelectMode) {
            cancelLongPress();

            if (state.longPressActive && state.dragPadIndex !== null) {
                const touch = e.changedTouches[0];
                const pad = getPadAtPoint(touch.clientX, touch.clientY);
                document.querySelectorAll('.pad.dragging, .pad.drag-over').forEach(p => {
                    p.classList.remove('dragging');
                    p.classList.remove('drag-over');
                });
                if (pad) {
                    const targetIndex = parseInt(pad.dataset.pad);
                    if (targetIndex !== state.dragPadIndex) swapPads(state.dragPadIndex, targetIndex);
                }
            }

            state.longPressActive = false;
            state.dragPadIndex = null;
            return;
        }

        for (let i = 0; i < e.changedTouches.length; i++) {
            const touch = e.changedTouches[i];
            stopRetrig(touch.identifier);
            if (state.activeTouches.has(touch.identifier)) {
                const idx = state.activeTouches.get(touch.identifier);
                state.activeTouches.delete(touch.identifier);
                releasePad(idx);
                const pad = document.querySelector('.pad[data-pad="' + idx + '"]');
                if (pad) pad.classList.remove('active');
            }
        }
    });

    document.addEventListener('touchcancel', function() {
        cancelLongPress();
        state.longPressActive = false;
        state.dragPadIndex = null;
        document.querySelectorAll('.pad.dragging, .pad.drag-over').forEach(p => {
            p.classList.remove('dragging');
            p.classList.remove('drag-over');
        });
        retrigArmTimers.forEach((t, id) => {
            clearTimeout(t);
            unregisterSyncedRetrig('touch-' + id);
        });
        retrigArmTimers.clear();
        state.activeTouches.forEach(function(val, key) {
            unregisterSyncedRetrig('touch-' + key);
            const pad = document.querySelector('.pad[data-pad="' + val + '"]');
            if (pad) pad.classList.remove('active');
        });
        state.activeTouches.clear();
    });

    el.padsGrid.addEventListener('contextmenu', function(e) { e.preventDefault(); });

    const hasTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
    if (!hasTouch) {
        el.padsGrid.addEventListener('mousedown', function(e) {
            if (state.editMode || state.sampleSelectMode) return;
            const pad = e.target.closest('.pad');
            if (!pad) return;
            e.preventDefault();
            resumeAudio();
            const idx = parseInt(pad.dataset.pad, 10);
            if (state.padMode && handlePadModeTap(idx)) return;
            state.mouseActivePad = idx;
            pad.classList.add('active');
            playPad(idx);
            startRetrig('mouse', idx);
        });
        el.padsGrid.addEventListener('mouseup', function(e) {
            stopRetrig('mouse');
            if (state.mouseActivePad != null) {
                releasePad(state.mouseActivePad);
                state.mouseActivePad = null;
            }
            const pad = e.target.closest('.pad');
            if (pad) pad.classList.remove('active');
        });
        el.padsGrid.addEventListener('mouseleave', function() {
            stopRetrig('mouse');
            state.mouseActivePad = null;
            document.querySelectorAll('.pad.active').forEach(p => p.classList.remove('active'));
        });
    }

    const warmUp = () => {
        resumeAudio();
        document.removeEventListener('touchstart', warmUp);
        document.removeEventListener('click', warmUp);
        document.removeEventListener('keydown', warmUp);
    };
    document.addEventListener('touchstart', warmUp, { passive: true });
    document.addEventListener('click', warmUp);
    document.addEventListener('keydown', warmUp);
}
