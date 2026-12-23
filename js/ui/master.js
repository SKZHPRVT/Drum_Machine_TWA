// ============ МАСТЕР-КАНАЛ (ARRANGEMENT / SONG TIMELINE) ============
import { state } from '../state.js?v=152';
import { el } from '../dom.js?v=152';
import { initAudio, playPad, resumeAudio } from '../audio/engine.js?v=152';
import { exportMasterToMp3 } from '../audio/exporter.js?v=152';

const MASTER_STORAGE_KEY = 'drummachine_master_v1';

export function ensureMasterState() {
    if (!Array.isArray(state.masterBlocks)) state.masterBlocks = [];
    if (typeof state.masterOpen !== 'boolean') state.masterOpen = false;
    if (typeof state.masterPlayMode !== 'boolean') state.masterPlayMode = false;
    if (typeof state.masterCounter !== 'number') state.masterCounter = 0;
}

export function saveMasterToStorage() {
    try {
        ensureMasterState();
        localStorage.setItem(MASTER_STORAGE_KEY, JSON.stringify({
            counter: state.masterCounter,
            playMode: !!state.masterPlayMode,
            blocks: state.masterBlocks.map(b => ({
                id: b.id,
                clipId: b.clipId,
                track: b.track || 0,
                startBar: Math.max(0, b.startBar || 0),
                bars: Math.max(1, b.bars || 1)
            }))
        }));
    } catch (e) {}
}

export function loadMasterFromStorage() {
    try {
        const raw = localStorage.getItem(MASTER_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.blocks)) {
            state.masterBlocks = parsed.blocks;
            state.masterCounter = Number.isFinite(parsed.counter) ? parsed.counter : parsed.blocks.length;
            state.masterPlayMode = !!parsed.playMode;
        }
    } catch (e) {}
    ensureMasterState();
}

function isSpecialMasterBlock(b) {
    return b && (b.clipId === '__MUTE__' || b.clipId === '__TAIL__');
}

export function getMasterTotalBars() {
    ensureMasterState();
    if (state.masterBlocks.length === 0) return 1;
    let maxEnd = 1;
    state.masterBlocks.forEach(b => {
        const clip = isSpecialMasterBlock(b) ? null : (state.clips || []).find(c => c.id === b.clipId);
        const len = Math.max(1, b.bars || (clip ? (clip.bars || 1) : 1));
        const end = (b.startBar || 0) + len;
        if (end > maxEnd) maxEnd = end;
    });
    return maxEnd;
}

export function hasMasterBlocks() {
    ensureMasterState();
    if (state.masterBlocks.length === 0) return false;
    return state.masterBlocks.some(b => isSpecialMasterBlock(b) || (state.clips || []).some(c => c.id === b.clipId));
}

export function hasActiveMasterArrangement() {
    return state.playbackSource === 'master' && hasMasterBlocks();
}

/**
 * Вызывается планировщиком транспорта для каждого 1-тактового окна (iterIndex) в режиме MASTER
 */
export function scheduleMasterBar(iterIndex, barStartTime, barDuration) {
    ensureMasterState();
    const totalSongBars = getMasterTotalBars();
    const songBar = iterIndex % totalSongBars;

    // Подсветка текущего играющего такта на линейке Мастер-канала
    const delayVisMs = Math.max(0, (barStartTime - state.audioCtx.currentTime) * 1000);
    const tBar = setTimeout(() => {
        if (!state.isPlaying) return;
        document.querySelectorAll('.master-bar-num.now-playing').forEach(x => x.classList.remove('now-playing'));
        const head = document.querySelector('.master-bar-num[data-mbar="' + songBar + '"]');
        if (head) head.classList.add('now-playing');
    }, delayVisMs);
    if (state.playbackVisualTimers) state.playbackVisualTimers.push(tBar);

    const barEvents = [];

    state.masterBlocks.forEach(block => {
        const clip = (state.clips || []).find(c => c.id === block.clipId);
        if (!clip || !Array.isArray(clip.events) || clip.events.length === 0) return;

        const playBars = Math.max(1, block.bars || clip.bars || 1);
        const bStart = Math.max(0, block.startBar || 0);
        const bEnd = bStart + playBars;

        if (songBar < bStart || songBar >= bEnd) return;

        const barInClip = songBar - bStart;
        const playDur = playBars * barDuration;
        const windowStart = barInClip * barDuration;
        const windowEnd = windowStart + barDuration;
        const tempoRatio = (clip.recordedBpm || state.bpm || 90) / (state.bpm || 90);

        clip.events.forEach(e => {
            if (e.padIndex === undefined) return;
            const scaledTime = (e.time || 0) * tempoRatio;
            const evPos = scaledTime % playDur;
            if (evPos >= windowStart && evPos < windowEnd) {
                const playAt = barStartTime + (evPos - windowStart);
                if (playAt < state.audioCtx.currentTime - 0.01) return;
                // Проверяем, есть ли сразу следом за этим блоком на той же дорожке блок доигрывания '__TAIL__'
                let effectiveEndBar = bEnd;
                let keepExtending = true;
                while (keepExtending) {
                    const nextTail = state.masterBlocks.find(nb =>
                        nb.clipId === '__TAIL__' &&
                        (nb.track || 0) === (block.track || 0) &&
                        (nb.startBar || 0) === effectiveEndBar
                    );
                    if (nextTail) {
                        effectiveEndBar += Math.max(1, nextTail.bars || 1);
                    } else {
                        keepExtending = false;
                    }
                }
                const blockEndTime = barStartTime + (effectiveEndBar - songBar) * barDuration;
                barEvents.push({ e, playAt, blockEndTime });
            }
        });
    });

    // Сортируем строго по времени, чтобы отсечка пэдов и BRIDGE срабатывали последовательно без наложений!
    barEvents.sort((a, b) => a.playAt - b.playAt);

    barEvents.forEach(({ e, playAt, blockEndTime }) => {
        const evBank = (e.bankIndex !== undefined ? e.bankIndex : 0);
        const isCurrentBank = (evBank === state.currentPreset);
        const bankPreset = (!isCurrentBank && state.presets && state.presets[evBank]) ? state.presets[evBank] : null;
        const bankGainArr = isCurrentBank ? state.currentGains : (bankPreset && bankPreset.gains);
        const bankRevArr = isCurrentBank ? state.reversePads : (bankPreset && bankPreset.reverse);
        const bankFxArr = isCurrentBank ? state.fxPads : (bankPreset && bankPreset.fx);
        const bankLayoutArr = isCurrentBank ? state.currentLayout : (bankPreset && bankPreset.layout);
        const bankBridgeArr = isCurrentBank ? state.bridgePads : (bankPreset && bankPreset.bridge);

        const liveGain = (bankGainArr && bankGainArr[e.padIndex] !== undefined)
            ? (bankGainArr[e.padIndex] / 100)
            : (e.gain !== undefined ? e.gain : undefined);
        const liveRev = bankRevArr
            ? !!bankRevArr[e.padIndex]
            : (e.reverse !== undefined ? e.reverse : undefined);
        const liveFx = (bankFxArr && bankFxArr[e.padIndex])
            ? bankFxArr[e.padIndex]
            : e.fx;

        playPad(e.padIndex, playAt, {
            sampleIndex: (bankLayoutArr && bankLayoutArr[e.padIndex] !== undefined) ? bankLayoutArr[e.padIndex] : e.sampleIndex,
            padPitch: e.padPitch || 0,
            globalPitch: state.globalPitchShift || 0,
            gain: liveGain,
            reverse: liveRev,
            holdDuration: e.holdDuration,
            maxStopAt: blockEndTime,
            fx: liveFx,
            bridgeArr: bankBridgeArr,
            _voicePrefix: 'b' + evBank + '_',
            _voiceKey: 'b' + evBank + '_p' + e.padIndex,
            isPlayback: true
        });

        const delayMs = Math.max(0, (playAt - state.audioCtx.currentTime) * 1000);
        const tOn = setTimeout(() => {
            if (!state.isPlaying) return;
            if (evBank !== state.currentPreset) return;
            const pad = document.querySelector('.pad[data-pad="' + e.padIndex + '"]');
            if (pad) {
                pad.classList.add('active');
                const tOff = setTimeout(() => pad.classList.remove('active'), 85);
                if (state.playbackVisualTimers) state.playbackVisualTimers.push(tOff);
            }
        }, delayMs);
        if (state.playbackVisualTimers) state.playbackVisualTimers.push(tOn);
    });
}

function findNextFreeStartBar(trackIndex, clipBars) {
    let maxEnd = 0;
    state.masterBlocks.forEach(b => {
        if ((b.track || 0) === trackIndex) {
            const c = (state.clips || []).find(x => x.id === b.clipId);
            const len = c ? (c.bars || 1) : (b.bars || 1);
            const end = (b.startBar || 0) + len;
            if (end > maxEnd) maxEnd = end;
        }
    });
    return maxEnd;
}

export function renderMasterChannel() {
    const wrap = document.getElementById('masterChannelWrap');
    if (!wrap) return;
    ensureMasterState();

    const prevScrollEl = wrap.querySelector('.master-timeline-scroll');
    const savedScrollLeft = prevScrollEl ? prevScrollEl.scrollLeft : 0;
    const savedScrollTop = prevScrollEl ? prevScrollEl.scrollTop : 0;

    const clips = Array.isArray(state.clips) ? state.clips : [];
    // Показываем полосу Мастер-канала, когда есть хотя бы 1 записанный клип или уже есть блоки на мастере
    if (clips.length === 0 && state.masterBlocks.length === 0) {
        wrap.innerHTML = '';
        wrap.classList.remove('visible');
        return;
    }

    // Чистим осиротевшие блоки (если исходный клип был удалён из песочницы)
    const validIds = new Set(clips.map(c => c.id));
    const beforeLen = state.masterBlocks.length;
    state.masterBlocks = state.masterBlocks.filter(b => isSpecialMasterBlock(b) || validIds.has(b.clipId));
    if (state.masterBlocks.length !== beforeLen) saveMasterToStorage();

    wrap.classList.add('visible');

    const selectedBlock = state.masterBlocks.find(b => b.id === state.selectedMasterBlockId) || null;
    if (!selectedBlock) state.selectedMasterBlockId = null;

    const totalBars = Math.max(8, getMasterTotalBars() + 2);
    const maxUsedTrack = state.masterBlocks.reduce((m, b) => Math.max(m, b.track || 0), 0);
    const tracksCount = Math.max(4, maxUsedTrack + 2); // всегда есть свободная дорожка снизу без лимита

    const isMasterPlaying = !!(state.isPlaying && state.playbackSource === 'master');
    const canPlayMaster = hasMasterBlocks();
    let headerHtml = `
        <div class="master-bar-top">
            <button class="master-toggle-btn ${state.masterOpen ? 'open' : ''}" id="masterOpenBtn" type="button">
                🎛 MASTER (${state.masterBlocks.length}) ${state.masterOpen ? '▾' : '▸'}
            </button>
            <div class="fx-header-actions">
                <button class="master-mode-pill" id="masterExportMp3Btn" type="button" ${!canPlayMaster ? 'disabled' : ''} title="Экспортировать трек в MP3">
                    ⬇ MP3
                </button>
                <button class="master-mode-pill ${isMasterPlaying ? 'is-master' : ''}" id="masterPlayBtn" type="button" ${!canPlayMaster && !isMasterPlaying ? 'disabled' : ''}>
                    ${isMasterPlaying ? '■ STOP' : '▶ PLAY'}
                </button>
            </div>
        </div>
    `;

    if (!state.masterOpen) {
        wrap.innerHTML = headerHtml;
        bindMasterTopEvents(wrap);
        return;
    }

    // Отдельный верхний ряд для Паузы и Хвоста (сразу под шапкой MASTER и над списком клипов)
    const specialToolsHtml = `
        <div class="master-special-row">
            <button class="master-add-chip master-spec-chip" data-madd-special="__MUTE__" type="button" title="Пустой такт (тишина)">+ 🔇 ПАУЗА</button>
            <button class="master-add-chip master-spec-chip" data-madd-special="__TAIL__" type="button" title="Пустой такт с доигрыванием хвоста предыдущего клипа">+ ↷ ХВОСТ</button>
        </div>
    `;

    // Палитра добавления клипов на мастер-канал
    const addClipsHtml = clips.map(c =>
        `<button class="master-add-chip" data-madd-clip="${c.id}" type="button">+ ${c.name} (${c.bars}B)</button>`
    ).join('');

    const actionsHtml = selectedBlock ? `
        <div class="master-block-actions master-fixed-bar">
            <button class="fx-reset-btn" id="mMoveLeftBtn" type="button">◀ Такт</button>
            <button class="fx-reset-btn" id="mMoveRightBtn" type="button">Такт ▶</button>
            <button class="fx-reset-btn" id="mTrackUpBtn" type="button">▲ Дор.</button>
            <button class="fx-reset-btn" id="mTrackDownBtn" type="button">▼ Дор.</button>
            ${isSpecialMasterBlock(selectedBlock) ? `<button class="fx-reset-btn" id="mSpecialBarsBtn" type="button">${selectedBlock.bars || 1}B</button>` : ''}
            <button class="fx-reset-btn" id="mCopyBtn" type="button">⧉ Копия</button>
            <button class="fx-reset-btn" id="mDelBtn" type="button" style="background:#e74c3c;color:#fff;border:1.5px solid #000000;" title="Удалить блок">🗑</button>
        </div>
    ` : `<div class="master-hint master-fixed-bar">Нажми + CLIP или выбери блок/клетку на дорожке</div>`;

    const selSlot = state.selectedMasterSlot || null;
    const conflict = state.pendingMasterConflict || null;
    let hintOrSlotHtml = actionsHtml;
    if (conflict) {
        hintOrSlotHtml = `
            <div class="master-conflict-box">
                <div class="master-hint">Клип (${conflict.clipLen}B) не помещается в окно (${conflict.freeSpace}B) перед соседом:</div>
                <div class="master-block-actions">
                    <button class="fx-reset-btn" id="mConflictBelowBtn" type="button">1. Ниже</button>
                    <button class="fx-reset-btn" id="mConflictTrimBtn" type="button">2. Обрезать (${conflict.freeSpace}B)</button>
                    <button class="fx-reset-btn" id="mConflictPushBtn" type="button">3. Сдвинуть</button>
                    <button class="fx-close-btn" id="mConflictCancelBtn" type="button">✕</button>
                </div>
            </div>
        `;
    } else if (selectedBlock) {
        hintOrSlotHtml = actionsHtml;
    } else if (selSlot) {
        hintOrSlotHtml = `<div class="master-hint master-fixed-bar">Выбрано: Дор. ${selSlot.track + 1}, Такт ${selSlot.bar + 1} — нажми + CLIP или Паузу/Хвост</div>`;
    }

    // Линейка тактов
    let rulerHtml = `<div class="master-ruler" style="--m-cols:${totalBars}">`;
    for (let b = 0; b < totalBars; b++) {
        rulerHtml += `<div class="master-bar-num" data-mbar="${b}">${b + 1}</div>`;
    }
    rulerHtml += `</div>`;

    // Дорожки с блоками и пустыми кликабельными ячейками
    let tracksHtml = '';
    for (let tr = 0; tr < tracksCount; tr++) {
        const blocksOnTrack = state.masterBlocks
            .filter(b => (b.track || 0) === tr)
            .sort((a, b) => (a.startBar || 0) - (b.startBar || 0));
        const occupiedBars = new Set();
        let cellsHtml = '';

        blocksOnTrack.forEach(b => {
            const isSpec = isSpecialMasterBlock(b);
            const clip = isSpec ? null : clips.find(c => c.id === b.clipId);
            if (!isSpec && !clip) return;
            const spanBars = Math.max(1, b.bars || (clip ? clip.bars : 1) || 1);
            const start = Math.max(0, b.startBar || 0);
            for (let k = start; k < start + spanBars; k++) occupiedBars.add(k);
            const isSel = (state.selectedMasterBlockId === b.id);
            const label = b.clipId === '__MUTE__' ? '🔇 ПАУЗА' : (b.clipId === '__TAIL__' ? '↷ ХВОСТ' : clip.name);
            const extraStyle = isSpec ? 'background:rgba(128,128,128,0.28);color:var(--btn-text);border:1px dashed var(--control-border);' : '';
            cellsHtml += `<div class="master-block ${isSel ? 'selected' : ''}" data-mblock-id="${b.id}" style="grid-column: ${start + 1} / span ${spanBars};${extraStyle}">
                <span>${label}</span>
            </div>`;
        });

        for (let bar = 0; bar < totalBars; bar++) {
            if (occupiedBars.has(bar)) continue;
            const isSlotSel = !!(selSlot && selSlot.track === tr && selSlot.bar === bar);
            cellsHtml += `<div class="master-empty-cell ${isSlotSel ? 'selected-slot' : ''}" data-mslot-track="${tr}" data-mslot-bar="${bar}" style="grid-column: ${bar + 1} / span 1;"></div>`;
        }

        tracksHtml += `<div class="master-track-row" data-mtrack="${tr}" style="--m-cols:${totalBars}">
            ${cellsHtml}
        </div>`;
    }

    wrap.innerHTML = `
        ${headerHtml}
        <div class="master-body">
            ${specialToolsHtml}
            <div class="master-add-row">${addClipsHtml}</div>
            ${hintOrSlotHtml}
            <div class="master-timeline-scroll">
                <div class="master-timeline-inner" style="--m-cols:${totalBars}">
                    ${rulerHtml}
                    ${tracksHtml}
                </div>
            </div>
        </div>
    `;

    const newScrollEl = wrap.querySelector('.master-timeline-scroll');
    if (newScrollEl) {
        newScrollEl.scrollLeft = savedScrollLeft;
        newScrollEl.scrollTop = savedScrollTop;
        if (state._masterScrollToBlockId) {
            const targetId = state._masterScrollToBlockId;
            state._masterScrollToBlockId = null;
            const targetBlockEl = newScrollEl.querySelector('[data-mblock-id="' + targetId + '"]');
            if (targetBlockEl) {
                targetBlockEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
            }
        }
    }

    bindMasterTopEvents(wrap);

    // Добавление клипа на первую подходящую дорожку
    wrap.querySelectorAll('[data-madd-clip]').forEach(btn => {
        btn.addEventListener('click', () => {
            const cid = parseInt(btn.dataset.maddClip, 10);
            const clip = clips.find(c => c.id === cid);
            if (!clip) return;
            state.masterCounter = (state.masterCounter || 0) + 1;
            let clipLen = Math.max(1, clip.bars || 1);
            let targetTrack = 0;
            let startBar = 0;
            state.pendingMasterConflict = null;
            if (state.selectedMasterSlot) {
                targetTrack = Math.max(0, state.selectedMasterSlot.track || 0);
                startBar = Math.max(0, state.selectedMasterSlot.bar || 0);
                const sameTrackBlocks = state.masterBlocks
                    .filter(b => (b.track || 0) === targetTrack)
                    .sort((a, b) => (a.startBar || 0) - (b.startBar || 0));

                const nextBlock = sameTrackBlocks.find(b => (b.startBar || 0) > startBar);
                const freeSpace = nextBlock ? Math.max(1, (nextBlock.startBar || 0) - startBar) : clipLen;

                if (nextBlock && clipLen > freeSpace) {
                    // Клип длиннее свободного окна — спрашиваем пользователя: 1. Ниже, 2. Обрезать, 3. Сдвинуть
                    state.pendingMasterConflict = {
                        clipId: clip.id,
                        track: targetTrack,
                        startBar,
                        clipLen,
                        freeSpace
                    };
                    renderMasterChannel();
                    return;
                }
                state.selectedMasterSlot = null;
            } else {
                const existingSameClip = state.masterBlocks.filter(b => b.clipId === cid);
                if (existingSameClip.length > 0) {
                    targetTrack = existingSameClip[existingSameClip.length - 1].track || 0;
                    startBar = findNextFreeStartBar(targetTrack, clipLen);
                } else if (state.masterBlocks.length > 0) {
                    const maxTr = state.masterBlocks.reduce((m, b) => Math.max(m, b.track || 0), 0);
                    targetTrack = maxTr + 1;
                    startBar = 0;
                }
            }
            const newId = state.masterCounter;
            state.masterBlocks.push({
                id: newId,
                clipId: clip.id,
                track: targetTrack,
                startBar,
                bars: clipLen
            });
            state.selectedMasterBlockId = newId;
            state._masterScrollToBlockId = newId;
            saveMasterToStorage();
            renderMasterChannel();
        });
    });

    // Добавление пустых тактов ('__MUTE__' или '__TAIL__') в выделенную пустую ячейку или в конец выбранной дорожки
    wrap.querySelectorAll('[data-madd-special]').forEach(btn => {
        btn.addEventListener('click', () => {
            const specType = btn.dataset.maddSpecial;
            state.masterCounter = (state.masterCounter || 0) + 1;
            let targetTrack = 0;
            let startBar = 0;
            if (state.selectedMasterSlot) {
                targetTrack = Math.max(0, state.selectedMasterSlot.track || 0);
                startBar = Math.max(0, state.selectedMasterSlot.bar || 0);
                state.selectedMasterSlot = null;
            } else if (selectedBlock) {
                targetTrack = selectedBlock.track || 0;
                startBar = findNextFreeStartBar(targetTrack, 1);
            } else {
                targetTrack = 0;
                startBar = findNextFreeStartBar(0, 1);
            }
            const newId = state.masterCounter;
            state.masterBlocks.push({
                id: newId,
                clipId: specType,
                track: targetTrack,
                startBar,
                bars: 1
            });
            state.selectedMasterBlockId = newId;
            state._masterScrollToBlockId = newId;
            saveMasterToStorage();
            renderMasterChannel();
        });
    });

    // Обработка выбора при нехватке места (1. Ниже / 2. Обрезать / 3. Сдвинуть)
    if (conflict) {
        const belowBtn = wrap.querySelector('#mConflictBelowBtn');
        const trimBtn = wrap.querySelector('#mConflictTrimBtn');
        const pushBtn = wrap.querySelector('#mConflictPushBtn');
        const cancelBtn = wrap.querySelector('#mConflictCancelBtn');

        const finishConflictInsert = (tr, bar, finalLen) => {
            state.masterCounter = (state.masterCounter || 0) + 1;
            const newId = state.masterCounter;
            state.masterBlocks.push({
                id: newId,
                clipId: conflict.clipId,
                track: tr,
                startBar: bar,
                bars: finalLen
            });
            state.pendingMasterConflict = null;
            state.selectedMasterSlot = null;
            state.selectedMasterBlockId = newId;
            state._masterScrollToBlockId = newId;
            saveMasterToStorage();
            renderMasterChannel();
        };

        if (belowBtn) belowBtn.addEventListener('click', () => {
            // Ищем ближайшую дорожку ниже, где отрезок [startBar, startBar + clipLen) полностью свободен
            let tr = conflict.track + 1;
            while (state.masterBlocks.some(b => {
                if ((b.track || 0) !== tr) return false;
                const bLen = Math.max(1, b.bars || ((clips.find(x => x.id === b.clipId) || {}).bars) || 1);
                const bStart = b.startBar || 0;
                return bStart < (conflict.startBar + conflict.clipLen) && (bStart + bLen) > conflict.startBar;
            })) {
                tr += 1;
            }
            finishConflictInsert(tr, conflict.startBar, conflict.clipLen);
        });

        if (trimBtn) trimBtn.addEventListener('click', () => {
            finishConflictInsert(conflict.track, conflict.startBar, conflict.freeSpace);
        });

        if (pushBtn) pushBtn.addEventListener('click', () => {
            let cursorEnd = conflict.startBar + conflict.clipLen;
            state.masterBlocks
                .filter(b => (b.track || 0) === conflict.track)
                .sort((a, b) => (a.startBar || 0) - (b.startBar || 0))
                .forEach(b => {
                    const bLen = Math.max(1, b.bars || ((clips.find(x => x.id === b.clipId) || {}).bars) || 1);
                    const bStart = b.startBar || 0;
                    if ((bStart + bLen) > conflict.startBar && bStart < cursorEnd) {
                        b.startBar = cursorEnd;
                        cursorEnd = b.startBar + bLen;
                    } else if (bStart >= cursorEnd) {
                        cursorEnd = Math.max(cursorEnd, bStart + bLen);
                    }
                });
            finishConflictInsert(conflict.track, conflict.startBar, conflict.clipLen);
        });

        if (cancelBtn) cancelBtn.addEventListener('click', () => {
            state.pendingMasterConflict = null;
            renderMasterChannel();
        });
    }

    // Выбор пустой ячейки для точечной вставки клипа
    wrap.querySelectorAll('[data-mslot-track]').forEach(slotEl => {
        slotEl.addEventListener('click', (e) => {
            e.stopPropagation();
            state.pendingMasterConflict = null;
            const tr = parseInt(slotEl.dataset.mslotTrack, 10);
            const bar = parseInt(slotEl.dataset.mslotBar, 10);
            const cur = state.selectedMasterSlot;
            if (cur && cur.track === tr && cur.bar === bar) {
                state.selectedMasterSlot = null;
            } else {
                state.selectedMasterSlot = { track: tr, bar };
                state.selectedMasterBlockId = null;
            }
            renderMasterChannel();
        });
    });

    // Выбор блока на таймлайне
    wrap.querySelectorAll('[data-mblock-id]').forEach(bEl => {
        bEl.addEventListener('click', (e) => {
            e.stopPropagation();
            state.pendingMasterConflict = null;
            const bid = parseInt(bEl.dataset.mblockId, 10);
            state.selectedMasterSlot = null;
            state.selectedMasterBlockId = (state.selectedMasterBlockId === bid) ? null : bid;
            renderMasterChannel();
        });
    });

    // Умное перемещение и обмен (swap) блоков на одной дорожке и между дорожками без визуальных наложений
    if (selectedBlock) {
        const getBlockLen = (b) => {
            if (isSpecialMasterBlock(b)) return Math.max(1, b.bars || 1);
            const c = clips.find(x => x.id === b.clipId);
            return Math.max(1, b.bars || (c ? (c.bars || 1) : 1));
        };
        const overlaps = (aStart, aLen, bStart, bLen) => {
            return aStart < (bStart + bLen) && (aStart + aLen) > bStart;
        };

        const moveLeft = wrap.querySelector('#mMoveLeftBtn');
        const moveRight = wrap.querySelector('#mMoveRightBtn');
        const trackUp = wrap.querySelector('#mTrackUpBtn');
        const trackDown = wrap.querySelector('#mTrackDownBtn');
        const copyBtn = wrap.querySelector('#mCopyBtn');
        const delBtn = wrap.querySelector('#mDelBtn');

        if (moveLeft) moveLeft.addEventListener('click', () => {
            const curTrack = selectedBlock.track || 0;
            const curStart = selectedBlock.startBar || 0;
            const curLen = getBlockLen(selectedBlock);

            // Сортируем все блоки этой дорожки слева направо
            const trackBlocks = state.masterBlocks
                .filter(b => (b.track || 0) === curTrack)
                .sort((a, b) => (a.startBar || 0) - (b.startBar || 0));

            const myIdx = trackBlocks.findIndex(b => b.id === selectedBlock.id);
            const prevBlock = myIdx > 0 ? trackBlocks[myIdx - 1] : null;

            if (prevBlock) {
                const prevStart = prevBlock.startBar || 0;
                const prevEnd = prevStart + getBlockLen(prevBlock);
                if (curStart > prevEnd) {
                    // Слева есть свободный такт — просто шагаем на 1 такт влево
                    selectedBlock.startBar = curStart - 1;
                } else {
                    // Упёрлись в левого соседа — меняемся с ним местами на этой же дорожке!
                    selectedBlock.startBar = prevStart;
                    prevBlock.startBar = prevStart + curLen;
                }
            } else if (curStart > 0) {
                selectedBlock.startBar = curStart - 1;
            }

            state._masterScrollToBlockId = selectedBlock.id;
            saveMasterToStorage();
            renderMasterChannel();
        });

        if (moveRight) moveRight.addEventListener('click', () => {
            const curTrack = selectedBlock.track || 0;
            const curStart = selectedBlock.startBar || 0;
            const curLen = getBlockLen(selectedBlock);
            const curEnd = curStart + curLen;

            // Сортируем все блоки этой дорожки слева направо
            const trackBlocks = state.masterBlocks
                .filter(b => (b.track || 0) === curTrack)
                .sort((a, b) => (a.startBar || 0) - (b.startBar || 0));

            const myIdx = trackBlocks.findIndex(b => b.id === selectedBlock.id);
            const nextBlock = (myIdx >= 0 && myIdx < trackBlocks.length - 1) ? trackBlocks[myIdx + 1] : null;

            if (nextBlock) {
                const nextStart = nextBlock.startBar || 0;
                const nextLen = getBlockLen(nextBlock);
                if (curEnd < nextStart) {
                    // Справа есть свободный такт — просто шагаем на 1 такт вправо
                    selectedBlock.startBar = curStart + 1;
                } else {
                    // Упёрлись в правого соседа — меняемся с ним местами на этой же дорожке!
                    nextBlock.startBar = curStart;
                    selectedBlock.startBar = curStart + nextLen;
                }
            } else {
                selectedBlock.startBar = curStart + 1;
            }

            state._masterScrollToBlockId = selectedBlock.id;
            saveMasterToStorage();
            renderMasterChannel();
        });

        const moveToTrack = (targetTrack) => {
            const curTrack = selectedBlock.track || 0;
            if (targetTrack < 0 || targetTrack === curTrack) return;
            const curStart = selectedBlock.startBar || 0;
            const curLen = getBlockLen(selectedBlock);

            // Находим все блоки на целевой дорожке, которые пересекаются по тактам с нашим блоком
            const colliding = state.masterBlocks.filter(b =>
                b.id !== selectedBlock.id &&
                (b.track || 0) === targetTrack &&
                overlaps(curStart, curLen, b.startBar || 0, getBlockLen(b))
            );

            // Проверяем, свободна ли наша исходная дорожка для обратного обмена (swap)
            const canSwap = colliding.length > 0 && colliding.every(cb => {
                const cbStart = cb.startBar || 0;
                const cbLen = getBlockLen(cb);
                return !state.masterBlocks.some(other =>
                    other.id !== selectedBlock.id &&
                    other.id !== cb.id &&
                    (other.track || 0) === curTrack &&
                    overlaps(cbStart, cbLen, other.startBar || 0, getBlockLen(other))
                );
            });

            if (colliding.length === 0) {
                selectedBlock.track = targetTrack;
            } else if (canSwap) {
                colliding.forEach(cb => { cb.track = curTrack; });
                selectedBlock.track = targetTrack;
            } else {
                // Если обмен невозможен из-за разной длины соседей — ставим наш блок сразу после занятого места на целевой дорожке
                const maxEnd = colliding.reduce((m, cb) => Math.max(m, (cb.startBar || 0) + getBlockLen(cb)), curStart);
                selectedBlock.track = targetTrack;
                selectedBlock.startBar = maxEnd;
            }
            state._masterScrollToBlockId = selectedBlock.id;
            saveMasterToStorage();
            renderMasterChannel();
        };

        if (trackUp) trackUp.addEventListener('click', () => moveToTrack((selectedBlock.track || 0) - 1));
        if (trackDown) trackDown.addEventListener('click', () => moveToTrack((selectedBlock.track || 0) + 1));

        if (copyBtn) copyBtn.addEventListener('click', () => {
            const len = getBlockLen(selectedBlock);
            const curTrack = selectedBlock.track || 0;
            // Ставим копию сразу после последнего блока на этой дорожке, чтобы никогда не накладывалась поверх существующих
            let insertBar = (selectedBlock.startBar || 0) + len;
            while (state.masterBlocks.some(b =>
                (b.track || 0) === curTrack &&
                overlaps(insertBar, len, b.startBar || 0, getBlockLen(b))
            )) {
                insertBar += 1;
            }
            state.masterCounter = (state.masterCounter || 0) + 1;
            const copyId = state.masterCounter;
            state.masterBlocks.push({
                id: copyId,
                clipId: selectedBlock.clipId,
                track: curTrack,
                startBar: insertBar,
                bars: len
            });
            state.selectedMasterBlockId = copyId;
            state._masterScrollToBlockId = copyId;
            saveMasterToStorage();
            renderMasterChannel();
        });

        const specBarsBtn = wrap.querySelector('#mSpecialBarsBtn');
        if (specBarsBtn) specBarsBtn.addEventListener('click', () => {
            const steps = [1, 2, 4];
            selectedBlock.bars = steps[(steps.indexOf(selectedBlock.bars || 1) + 1) % steps.length];
            saveMasterToStorage();
            renderMasterChannel();
        });

        if (delBtn) delBtn.addEventListener('click', () => {
            state.masterBlocks = state.masterBlocks.filter(b => b.id !== selectedBlock.id);
            state.selectedMasterBlockId = null;
            if (state.masterBlocks.length === 0 && state.isPlaying && state.playbackSource === 'master' && state._transportHooks) {
                state._transportHooks.stopPlayback(false);
            }
            saveMasterToStorage();
            renderMasterChannel();
        });
    }
}

function bindMasterTopEvents(wrap) {
    const openBtn = wrap.querySelector('#masterOpenBtn');
    const mPlayBtn = wrap.querySelector('#masterPlayBtn');
    const mp3Btn = wrap.querySelector('#masterExportMp3Btn');
    if (openBtn) {
        openBtn.addEventListener('click', () => {
            state.masterOpen = !state.masterOpen;
            saveMasterToStorage();
            renderMasterChannel();
        });
    }
    if (mPlayBtn) {
        mPlayBtn.addEventListener('click', () => {
            if (!state.audioCtx) initAudio();
            resumeAudio();
            if (state.audioCtx && state.audioCtx.state === 'suspended') {
                state.audioCtx.resume();
            }
            if (state.isPlaying && state.playbackSource === 'master') {
                if (state._transportHooks) state._transportHooks.stopPlayback(false);
            } else {
                if (state._transportHooks) state._transportHooks.startPlayback('master');
            }
            renderMasterChannel();
        });
    }
    if (mp3Btn) {
        mp3Btn.addEventListener('click', async () => {
            if (mp3Btn.dataset.exporting === '1') return;
            mp3Btn.dataset.exporting = '1';
            mp3Btn.disabled = true;
            const prevText = mp3Btn.textContent;
            try {
                await exportMasterToMp3((pct) => {
                    mp3Btn.textContent = `⏳ ${pct}%`;
                });
                mp3Btn.textContent = '✓ MP3';
                setTimeout(() => {
                    mp3Btn.textContent = prevText;
                    mp3Btn.disabled = false;
                    mp3Btn.dataset.exporting = '0';
                }, 1500);
            } catch (err) {
                console.error('MP3 export failed:', err);
                alert(err && err.message ? err.message : 'Ошибка экспорта в MP3');
                mp3Btn.textContent = prevText;
                mp3Btn.disabled = false;
                mp3Btn.dataset.exporting = '0';
            }
        });
    }
}
