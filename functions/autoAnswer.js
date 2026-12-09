(function (global) {
    'use strict';
    const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const IOE = global.IOE || win.IOE;
    if (!IOE) return;

    const nativeSetInterval = IOE.timers?.setInterval || win.setInterval.bind(win);

    /* ================= 1. SAFE FREEZE EXAM TIMER ================= */
    let frozenTickCount = 0;
    if (!win.__YANZIOE_TIMER_HOOKED__) {
        win.__YANZIOE_TIMER_HOOKED__ = true;
        const rawSetInterval = win.setInterval.bind(win);
        win.setInterval = function (fn, ms, ...args) {
            const delayMs = Number(ms || 0);
            let fnSrc = '';
            try { fnSrc = typeof fn === 'function' ? Function.prototype.toString.call(fn) : String(fn || ''); } catch (e) {}
            const isCountdownTick = delayMs >= 850 && delayMs <= 1200 &&
                /(time|timer|second|sec|countdown|remain|left|demnguoc|clock|minutes?|phut|giay)/i.test(fnSrc) &&
                !fnSrc.includes('yanzioe');

            if (isCountdownTick && typeof fn === 'function') {
                const wrapped = function (...wArgs) {
                    if (IOE.features?.freezeTimer && IOE.license?.verifySeal?.('93e7d590b85d867a')) {
                        frozenTickCount++;
                        return;
                    }
                    return fn.apply(this, wArgs);
                };
                return rawSetInterval(wrapped, delayMs, ...args);
            }
            return rawSetInterval(fn, ms, ...args);
        };
    }

    const nativeSetTimeout = IOE.timers?.setTimeout || win.setTimeout.bind(win);

    function computeStepDelay() {
        if (IOE.pacing?.getSolveDelayMs) return IOE.pacing.getSolveDelayMs(false, false);
        const mode = IOE.featureConfigs?.questionMode || 'stealth';
        if (mode === 'turbo') return 220;
        const cfgDelay = Number(IOE.featureConfigs?.solveDelayMs ?? IOE.featureConfigs?.autoDelay ?? 2800);
        return Math.round(cfgDelay * (0.85 + Math.random() * 0.35));
    }

    let isProcessing = false;
    let processingStartedAt = 0;

    function isElVisible(el) {
        if (!el || el.closest('#yanzioe-root, #yanzioe-license-modal, #yanzioe-revealer-hud, nav, header, footer, aside, [role="navigation"]')) return false;
        const st = win.getComputedStyle ? win.getComputedStyle(el) : null;
        if (st && (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') <= 0.02)) return false;
        return el.offsetParent !== null || (st && st.position === 'fixed');
    }

    function isActionChromeText(txt) {
        const s = String(txt || '').trim().toLowerCase();
        return !s || /^(nộp bài|thoát|bỏ qua|tiếp tục|tiếp theo|câu tiếp|câu tiếp theo|câu sau|qua câu|nghe lại|xác nhận|kiểm tra|trả lời|submit|next|next question|skip|close|back|exit|ok|start|replay|play|continue|check|answer|hủy|cancel)$/.test(s);
    }

    function isLobbyNavigationText(txt) {
        const s = String(txt || '').trim().toLowerCase();
        return /^(vào thi|vào tự luyện|làm bài|xem lại|xem kết quả|thể lệ|chi tiết|bảng xếp hạng|đăng nhập|đăng ký|nâng cấp|mua gói|bắt đầu ngay|khám phá|tìm hiểu thêm|trở về|trang chủ)/.test(s);
    }

    function isLobbyDashboardPage() {
        try {
            const path = String(location.pathname || '').toLowerCase();
            if (!/^\/($|trang-chu|hoc-sinh(\/tu-luyen|\/ket-qua|\/lich-su|\/bang-xep-hang|\/tai-khoan)?|tin-tuc|gioi-thieu|huong-dan)\/?$/.test(path)) return false;
            return !document.querySelector('.question-content, .exam-content, .ioe-exam-card, #question-content, .quiz-question');
        } catch (e) { return false; }
    }

    function getElRichText(el) {
        if (!el) return '';
        const dec = IOE.question?.decodeHtmlEntities || ((s) => String(s || ''));
        try {
            if (el.querySelector && el.querySelector('u, [style*="underline"]')) {
                const fmt = IOE.question?.preserveEmphasisText;
                if (fmt) return fmt(el.innerHTML);
            }
        } catch (e) {}
        return dec((el.innerText || el.textContent || '')).replace(/\s+/g, ' ').trim();
    }

    function getEditableInputs(root) {
        const legacy = Array.from(root.querySelectorAll('input.blank-input, input[type="text"].answer, input.form-control, input.input-answer, textarea.answer'))
            .filter(el => isElVisible(el) && !el.disabled && !el.readOnly);
        if (legacy.length > 0) return legacy;
        return Array.from(root.querySelectorAll('input[type="text"], input:not([type]), textarea, [contenteditable="true"]'))
            .filter(el => {
                if (!isElVisible(el) || el.disabled || el.readOnly) return false;
                const ph = String(el.placeholder || el.name || el.id || '').toLowerCase();
                if (/(search|tìm kiếm|username|password|mật khẩu|email|phone|mã ca|mã phòng|examkey|roomcode)/.test(ph)) return false;
                return true;
            });
    }

    function extractDomMedia(root, choiceEls = []) {
        let audioUrl = '';
        let imageUrl = '';
        const optionImageUrls = [];
        try {
            const audioEl = root.querySelector('audio[src], audio source[src], [data-audio], [data-src*=".mp3" i]');
            if (audioEl) {
                audioUrl = audioEl.getAttribute('src') || audioEl.getAttribute('data-audio') || audioEl.getAttribute('data-src') || audioEl.src || '';
            }
            if (!audioUrl && IOE.state.lastMediaAudioUrl && (Date.now() - (IOE.state.lastMediaAudioAt || 0) < 25000)) {
                const txt = (root.innerText || '').toLowerCase();
                if (/(listen|nghe|audio|sound|recording)/.test(txt)) audioUrl = IOE.state.lastMediaAudioUrl;
            }
            const choiceSet = new Set(choiceEls);
            const imgs = Array.from(root.querySelectorAll('img[src]')).filter(img => {
                if (!isElVisible(img)) return false;
                const src = String(img.getAttribute('src') || '');
                if (!src || /^data:image\/svg/i.test(src) || /(icon|logo|avatar|banner|bg|ic_|arrow|star|coin)/i.test(src)) return false;
                return (img.naturalWidth === 0 || img.naturalWidth >= 40);
            });
            for (const img of imgs) {
                const insideChoice = choiceEls.some(c => c.contains(img));
                if (!insideChoice && !choiceSet.has(img) && !imageUrl) {
                    imageUrl = img.src || img.getAttribute('src') || '';
                }
            }
            choiceEls.forEach((c, idx) => {
                const cImg = c.querySelector?.('img[src]');
                if (cImg && isElVisible(cImg)) {
                    const src = cImg.src || cImg.getAttribute('src') || '';
                    if (src && !/^data:image\/svg/i.test(src)) optionImageUrls[idx] = src;
                }
            });
        } catch (e) {}
        return { audioUrl: String(audioUrl || '').trim(), imageUrl: String(imageUrl || '').trim(), optionImageUrls: optionImageUrls.filter(Boolean) };
    }

    function extractGenericDomQuestion() {
        if (isLobbyDashboardPage()) return null;
        const rawContainers = Array.from(document.querySelectorAll('[class*="question" i], [class*="quiz" i], [class*="exam" i], [class*="card" i], section, article, main, #root'))
            .filter(isElVisible);

        // Sort innermost / most specific containers first so outer wrappers (#root/main) don't swallow whole page
        const containers = rawContainers.sort((a, b) => {
            if (a.contains(b)) return 1;
            if (b.contains(a)) return -1;
            const aSpec = /(question|quiz|exam)/i.test(a.className || '') ? 0 : 1;
            const bSpec = /(question|quiz|exam)/i.test(b.className || '') ? 0 : 1;
            if (aSpec !== bSpec) return aSpec - bSpec;
            return (a.querySelectorAll('*').length) - (b.querySelectorAll('*').length);
        });

        const optSelector = 'button, [role="button"], [role="radio"], label, [class*="option" i], [class*="choice" i], [class*="answer" i], [class*="btn" i]';

        for (const box of containers) {
            const rawChoices = Array.from(box.querySelectorAll(optSelector)).filter(el => {
                if (!isElVisible(el) || el.tagName === 'A') return false;
                const txt = (el.innerText || el.textContent || '').trim();
                if (!txt && !el.querySelector('img[src]')) return false;
                if (txt && isActionChromeText(txt)) return false;
                if (/^\d{1,2}$/.test(txt) && el.closest('[class*="paginat" i], [class*="nav" i], [class*="list-quest" i], [class*="question-list" i]')) return false;
                return true;
            });
            const dedupChoices = rawChoices.filter((el, idx) => !rawChoices.some((other, oIdx) => oIdx !== idx && other.contains(el) && (other.innerText || '').trim() === (el.innerText || '').trim()));
            const inputs = getEditableInputs(box);
            const selects = Array.from(box.querySelectorAll('select')).filter(el => isElVisible(el) && !el.disabled);
            const chips = Array.from(box.querySelectorAll('.word-item, .drag-item, .card-word, .item-reorder, [draggable="true"], [class*="word" i][class*="item" i], [class*="chip" i], [class*="tile" i]'))
                .filter(isElVisible);

            if (dedupChoices.length < 2 && inputs.length === 0 && selects.length === 0 && chips.length < 3) continue;
            const lobbyChoiceCount = dedupChoices.filter(c => isLobbyNavigationText(c.innerText || c.textContent)).length;
            if (dedupChoices.length > 0 && lobbyChoiceCount * 2 >= dedupChoices.length) continue;

            const choiceSet = new Set([...dedupChoices, ...chips]);
            const stemNodes = Array.from(box.querySelectorAll('h1, h2, h3, h4, p, div, span')).filter(el => {
                if (!isElVisible(el) || choiceSet.has(el)) return false;
                if (dedupChoices.some(c => el.contains(c) || c.contains(el))) return false;
                if (chips.some(c => el.contains(c) || c.contains(el))) return false;
                const t = (el.innerText || el.textContent || '').trim();
                return t.length >= 6 && !/^\d{1,2}:\d{2}$/.test(t) && !isActionChromeText(t);
            });
            const leafStems = stemNodes.filter(el => !stemNodes.some(other => other !== el && el.contains(other) && (other.innerText || '').trim().length >= 6));
            const chosenStems = (leafStems.length ? leafStems : stemNodes).slice(0, 3);
            const qText = chosenStems.map(getElRichText).filter((t, i, arr) => t && arr.indexOf(t) === i).join('\n').trim();
            const stemEl = chosenStems[0] || box;

            if (qText.length >= 6 && !/^(vòng tự luyện|cấp (trường|xã|phường|huyện|tỉnh|quốc gia)|hành trình cuộc thi|bảng xếp hạng|danh sách vòng)\b/i.test(qText)) {
                return { qEl: stemEl, scopeRoot: box, qText, choiceEls: dedupChoices, chips, inputs, selects };
            }
        }
        return null;
    }

    async function stepOnce(forceRun = false) {
        const lastAlive = Math.max(processingStartedAt, IOE.state?.lastPacingHeartbeat || 0);
        if (isProcessing && (Date.now() - lastAlive < 45000)) return false;
        if (!forceRun && !IOE.features?.autoAnswer) return false;
        if (!IOE.license?.verifySeal?.('93e7d590b85d867a')) return false;
        isProcessing = true;
        processingStartedAt = Date.now();
        IOE.state.lastPacingHeartbeat = processingStartedAt;

        try {
            // 1. Canvas / Cocos2d / CreateJS minigame
            if (IOE.features?.canvasMode !== false && IOE.canvas?.solveCanvasGame) {
                const canvasSolved = await IOE.canvas.solveCanvasGame(forceRun);
                if (canvasSolved) {
                    IOE.events?.emit?.('frameSolved', { engine: IOE.state.lastEngine || 'Canvas' });
                    const settleMs = IOE.pacing?.getSettleDelayMs?.() ?? (IOE.featureConfigs?.questionMode === 'turbo' ? 220 : 950);
                    await IOE.delay(settleMs);
                    return true;
                }
            }

            // 2. Web DOM Question Extraction (legacy selectors -> generic React DOM fallback)
            const qSelectors = '.question-content, .exam-content, .title-question, .content-question, #question-content, .ques-content, .quiz-question';
            const qEls = Array.from(document.querySelectorAll(qSelectors)).filter(isElVisible);
            let qEl = qEls[0] || null;
            let qText = qEl ? getElRichText(qEl) : '';
            let scopeRoot = qEl ? (qEl.closest('.question-container, .question-box, .quiz-item, .exam-item') || document) : document;
            let choiceEls = [];
            let chips = [];
            let inputs = [];
            let selects = [];

            if (qText) {
                choiceEls = Array.from(scopeRoot.querySelectorAll('.answer-item, .choice-item, .btn-answer, .item-answer, label, [role="radio"]'))
                    .filter(el => isElVisible(el));
                chips = Array.from(scopeRoot.querySelectorAll('.word-item, .drag-item, .card-word, .item-reorder, [draggable="true"]'))
                    .filter(isElVisible);
                inputs = getEditableInputs(scopeRoot);
                selects = Array.from(scopeRoot.querySelectorAll('select')).filter(el => isElVisible(el) && !el.disabled);
            } else {
                const fallbackDom = extractGenericDomQuestion();
                if (fallbackDom) {
                    qEl = fallbackDom.qEl;
                    qText = fallbackDom.qText;
                    scopeRoot = fallbackDom.scopeRoot;
                    choiceEls = fallbackDom.choiceEls;
                    chips = fallbackDom.chips;
                    inputs = fallbackDom.inputs || [];
                    selects = fallbackDom.selects || [];
                }
            }

            if (qText) {
                IOE.state.lastEngine = 'Web DOM';
                const media = extractDomMedia(scopeRoot === document ? document.body : scopeRoot, choiceEls);

                // Special Case A: Multi-dropdown Cloze in DOM (<select> >= 2)
                if (selects.length >= 2) {
                    const clozeRows = selects.map((sel, idx) => ({
                        index: idx + 1,
                        options: Array.from(sel.options).map(o => (o.textContent || o.value || '').trim()).filter(t => t && !/^(--|chọn|select)/i.test(t))
                    }));
                    const clozeAns = await IOE.question?.solveClozePassage(qText, clozeRows);
                    if (clozeAns && Object.keys(clozeAns).length > 0) {
                        let filledSel = 0;
                        selects.forEach((sel, idx) => {
                            const ans = clozeAns[String(idx + 1)];
                            if (ans && setSelectValue(sel, ans)) filledSel++;
                        });
                        if (filledSel > 0) {
                            IOE.toast(`🎉 Đã điền ${filledSel}/${selects.length} ô chọn!`, 1500);
                            if (IOE.features?.autoAnswer) {
                                await IOE.delay(computeStepDelay());
                                clickNextButton(scopeRoot);
                            }
                            return true;
                        }
                    }
                }

                const options = choiceEls.map((c, idx) => {
                    const txt = (c.innerText || c.textContent || '').replace(/\s+/g, ' ').trim();
                    if (txt) return txt;
                    const img = c.querySelector?.('img[src]');
                    if (img) return `[Image: ${String(img.getAttribute('src') || idx).split('/').pop()}]`;
                    return '';
                }).filter(Boolean);
                const displayOptions = choiceEls.map((c, idx) => getElRichText(c) || options[idx] || '').filter(Boolean);

                const isDomReorder = chips.length >= 2 && !options.length && !inputs.length && !selects.length;
                const isSingleSelect = selects.length === 1 && !options.length;
                const selectOpts = isSingleSelect
                    ? Array.from(selects[0].options).map(o => (o.textContent || o.value || '').trim()).filter(t => t && !/^(--|chọn|select)/i.test(t))
                    : [];
                const taskOpts = isDomReorder
                    ? chips.map(c => (c.innerText || c.textContent || '').trim()).filter(Boolean)
                    : (isSingleSelect ? selectOpts : options);

                const isLetterBoxes = inputs.length >= 2 && inputs.every(i => Number(i.maxLength) === 1);
                const isMultiBlankInputs = inputs.length >= 2 && !isLetterBoxes && !options.length;
                const blankLengths = isMultiBlankInputs
                    ? inputs.map(i => (Number(i.maxLength) > 0 && Number(i.maxLength) <= 32) ? Number(i.maxLength) : 0)
                    : [];
                const singleMaxLen = inputs.length === 1 && Number(inputs[0].maxLength) > 0 && Number(inputs[0].maxLength) <= 24 ? Number(inputs[0].maxLength) : 0;
                const maxInput = isLetterBoxes ? inputs.length : singleMaxLen;
                const taskHint = isDomReorder ? 'reorder' : (isMultiBlankInputs ? 'multiblank' : (inputs.length > 0 && !options.length ? 'blank' : ''));

                const rawDomId = qEl?.dataset?.id || (qEl?.id && !/^(question|exam|quiz|root|content|title)/i.test(qEl.id) ? qEl.id : '');
                const domMediaSig = `${media.audioUrl.slice(-36)}|${media.imageUrl.slice(-36)}|${(media.optionImageUrls || []).join(',').slice(-48)}`;
                const qKey = `${rawDomId || 'dom'}::${qText.slice(0, 72)}#${qText.slice(-48)}:${taskOpts.join('|').slice(0, 64)}|${domMediaSig}`;

                const cooldownMs = IOE.pacing?.getCooldownMs?.() ?? (IOE.featureConfigs?.questionMode === 'turbo' ? 700 : 2200);
                if (!forceRun && IOE.state.lastAnsweredQuestKey === qKey && (Date.now() - (IOE.state.lastAnsweredAt || 0)) < cooldownMs) {
                    return false;
                }
                if (IOE.state.currentQuestKey !== qKey) {
                    IOE.state.currentQuestKey = qKey;
                    IOE.state.questStartedAt = Date.now();
                }

                let meta = IOE.state.solvedMeta.get(qKey);
                if (!meta) {
                    meta = await IOE.question.solveQuestion(
                        rawDomId || null,
                        qText,
                        taskOpts,
                        taskHint,
                        { ...media, maxInput, blankLengths, displayOptions: isDomReorder ? taskOpts : displayOptions }
                    );
                    if (meta) IOE.state.solvedMeta.set(qKey, meta);
                }

                if (meta?.answer) {
                    if (IOE.pacing?.isHumanPacingActive?.()) {
                        await IOE.pacing.waitQuestionReadTime(qText.length >= 120 ? 3200 : 2600, !!media.audioUrl);
                    }
                    // Verify Auto-Answer still enabled & DOM question did NOT change while solving/waiting!
                    if (!forceRun && !IOE.features?.autoAnswer) return false;
                    if (qEl && (!qEl.isConnected || getElRichText(qEl) !== qText)) return false;
                    const filled = await fillAnswerHuman(meta.answer, scopeRoot === document ? null : scopeRoot, meta);
                    if (filled) {
                        IOE.state.lastAnsweredQuestKey = qKey;
                        IOE.state.lastAnsweredAt = Date.now();
                        if (IOE.features?.autoAnswer) {
                            if (IOE.pacing?.waitFillStep) await IOE.pacing.waitFillStep('submit');
                            else await IOE.delay(computeStepDelay());
                            if (!qEl || (qEl.isConnected && getElRichText(qEl) === qText)) {
                                clickNextButton(scopeRoot);
                            }
                        }
                        return true;
                    }
                }
            } else if (forceRun) {
                const hasIframes = (win === win.top) && document.querySelectorAll('iframe').length > 0;
                const diag = IOE.canvas?.getSceneDiagnostics ? IOE.canvas.getSceneDiagnostics() : {};
                IOE.appendLog?.(`[Debug] Không phát hiện câu hỏi ở frame hiện tại: ${JSON.stringify({ href: location.href, top: win === win.top, ...diag })}`);
                if (!hasIframes) {
                    IOE.toast('⚠️ Không thấy câu hỏi trên trang (xem tab 🛠 Logs -> Soi trang)', 2500);
                }
            }
        } catch (e) {
            console.error('[IOE AutoAnswer Error]', e);
            if (forceRun) IOE.toast(`⚠️ Lỗi AutoAnswer: ${e?.message || e}`, 2500);
        } finally {
            isProcessing = false;
        }
        return false;
    }

    function setNativeInputValue(inp, val, emitChange = true) {
        if (!inp) return;
        if (inp.isContentEditable) {
            inp.focus();
            inp.textContent = val;
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            if (emitChange) inp.dispatchEvent(new Event('change', { bubbles: true }));
            return;
        }
        const proto = inp.tagName === 'TEXTAREA' ? win.HTMLTextAreaElement?.prototype : win.HTMLInputElement?.prototype;
        const desc = proto && Object.getOwnPropertyDescriptor(proto, 'value');
        if (inp._valueTracker && typeof inp._valueTracker.setValue === 'function') {
            inp._valueTracker.setValue('');
        }
        if (desc && typeof desc.set === 'function') desc.set.call(inp, val);
        else inp.value = val;
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        if (emitChange) inp.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function setSelectValue(sel, targetAns) {
        if (!sel || sel.tagName !== 'SELECT') return false;
        const cleanAns = stripPrefix(targetAns).toLowerCase();
        const noDotAns = cleanAns.replace(/[.!?;:,]+$/, '').trim();
        const opts = Array.from(sel.options);
        let matched = opts.find(o => stripPrefix(o.textContent || o.value || '').toLowerCase() === cleanAns);
        if (!matched && noDotAns) {
            matched = opts.find(o => stripPrefix(o.textContent || o.value || '').toLowerCase().replace(/[.!?;:,]+$/, '').trim() === noDotAns);
        }
        if (!matched && /^[a-d]\.?$/i.test(String(targetAns).trim())) {
            const validOpts = opts.filter(o => o.value && !/^(--|chọn|select)/i.test((o.textContent || '').trim()));
            const idx = String(targetAns).trim().toLowerCase().charCodeAt(0) - 97;
            if (validOpts[idx]) matched = validOpts[idx];
        }
        if (!matched && noDotAns.length >= 2) {
            const esc = noDotAns.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const rx = new RegExp(`(?:^|\\b)${esc}(?:\\b|$)`, 'i');
            const wbHits = opts.filter(o => rx.test(stripPrefix(o.textContent || o.value || '')));
            if (wbHits.length === 1) matched = wbHits[0];
        }
        if (!matched) return false;
        const desc = Object.getOwnPropertyDescriptor(win.HTMLSelectElement?.prototype || HTMLSelectElement.prototype, 'value');
        if (sel._valueTracker && typeof sel._valueTracker.setValue === 'function') sel._valueTracker.setValue('');
        if (desc && typeof desc.set === 'function') desc.set.call(sel, matched.value);
        else sel.value = matched.value;
        sel.dispatchEvent(new Event('input', { bubbles: true }));
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
    }

    function stripPrefix(s) {
        const dec = IOE.question?.decodeHtmlEntities || ((x) => String(x || ''));
        return dec(String(s || '')).replace(/^[A-D]\s*[.:)\]]\s*/, '').replace(/\[([^\]]+)\]/g, '$1').trim();
    }

    function fillAnswer(ans, area = null, meta = null) {
        if (!ans) return false;
        const rawAns = String(ans).trim();
        const normAns = rawAns.toLowerCase();
        const cleanAns = stripPrefix(rawAns).toLowerCase();
        const root = area || document;

        // 1. Word Reordering chips (supports explicit index order + punctuation-safe alignment)
        const chips = Array.from(root.querySelectorAll('.word-item, .drag-item, .card-word, .item-reorder, [draggable="true"], [class*="word" i][class*="item" i]'))
            .filter(isElVisible);
        if (chips.length >= 2 && (cleanAns.includes(' ') || Array.isArray(meta?.order))) {
            chips.forEach(c => { delete c.dataset.kwClicked; });
            let orderedChips = [];
            if (IOE.canvas?.alignReorderBlocks) {
                const blkList = chips.map(el => ({ node: el, text: (el.innerText || el.textContent || '').trim() }));
                orderedChips = IOE.canvas.alignReorderBlocks(blkList, rawAns, meta?.order).map(b => b.node);
            }
            if (orderedChips.length < chips.length) {
                orderedChips = [];
                const words = rawAns.split(/\s+/).map(w => w.toLowerCase().replace(/[^a-z0-9']/g, '')).filter(Boolean);
                words.forEach(targetWord => {
                    const matchedChip = chips.find(chip => {
                        const cText = (chip.innerText || chip.textContent || '').trim().toLowerCase().replace(/[^a-z0-9']/g, '');
                        return cText === targetWord && !chip.dataset.kwClicked;
                    });
                    if (matchedChip) {
                        matchedChip.dataset.kwClicked = '1';
                        orderedChips.push(matchedChip);
                    }
                });
            }
            if (orderedChips.length >= chips.length) {
                orderedChips.forEach(chip => {
                    chip.dataset.kwClicked = '1';
                    chip.click();
                });
                IOE.toast('🧩 Đã sắp xếp câu!', 1200);
                return true;
            }
            return false;
        }

        // 2. Dropdown <select>
        const selects = Array.from(root.querySelectorAll('select')).filter(el => isElVisible(el) && !el.disabled);
        if (selects.length === 1 && setSelectValue(selects[0], rawAns)) {
            IOE.toast(`📋 Đã chọn: ${rawAns}`, 1000);
            return true;
        }

        // 3. Fill-in-the-blank input(s) (legacy classes + generic React inputs + letter-box inputs + contenteditable)
        const inputs = getEditableInputs(root);
        if (inputs.length > 0) {
            // 3A. Letter-by-letter inputs (e.g. 5 boxes with maxlength=1)
            if (inputs.length >= 2 && inputs.every(i => Number(i.maxLength) === 1)) {
                const chars = rawAns.replace(/\s+/g, '').split('');
                inputs.forEach((inp, idx) => {
                    if (chars[idx] !== undefined) setNativeInputValue(inp, chars[idx]);
                });
                IOE.toast(`✍️ Đã điền ${Math.min(chars.length, inputs.length)} ký tự: ${rawAns}`, 1000);
                return true;
            }
            // 3B. Multi-blank inputs when meta.blanks or "|" / "," separated values exist
            if (inputs.length >= 2) {
                const parts = (Array.isArray(meta?.blanks) && meta.blanks.length === inputs.length)
                    ? meta.blanks.map(s => String(s ?? '').trim())
                    : (/[|,]/.test(rawAns) ? rawAns.split(/\s*[|,]\s*/).filter(Boolean) : []);
                if (parts.length === inputs.length) {
                    inputs.forEach((inp, idx) => setNativeInputValue(inp, parts[idx]));
                    IOE.toast(`✍️ Đã điền ${inputs.length} chỗ trống!`, 1000);
                    return true;
                }
            }
            // 3C. Standard single input / textarea
            const inp = inputs.find(el => !(el.value || el.textContent)) || inputs[0];
            if (inp) {
                setNativeInputValue(inp, rawAns);
                IOE.toast(`✍️ Đã điền: ${rawAns}`, 1000);
                return true;
            }
        }

        // 4. Multiple Choice buttons / radios (strict match, no single-letter substring collision)
        let choices = Array.from(root.querySelectorAll('.answer-item, .choice-item, .btn-answer, .item-answer, input[type="radio"], [role="radio"]'))
            .filter(el => isElVisible(el));
        if (choices.length === 0) {
            choices = Array.from(root.querySelectorAll('button, [role="button"], label, [class*="option" i], [class*="choice" i], [class*="answer" i], [class*="btn" i]'))
                .filter(el => isElVisible(el) && el.tagName !== 'A' && !isActionChromeText(el.innerText || el.textContent));
        }
        if (choices.length > 0) {
            const noDotAns = cleanAns.replace(/[.!?;:,]+$/, '').trim();
            // Pass 1: exact text match
            let matched = choices.find(c => {
                const ct = stripPrefix(c.innerText || c.textContent || c.value || '').toLowerCase();
                return ct && ct === cleanAns;
            });
            // Pass 1B: trailing-punctuation-tolerant exact match
            if (!matched && noDotAns) {
                matched = choices.find(c => {
                    const ct = stripPrefix(c.innerText || c.textContent || c.value || '').toLowerCase().replace(/[.!?;:,]+$/, '').trim();
                    return ct && ct === noDotAns;
                });
            }
            // Pass 2: word-boundary match (>= 2 chars)
            if (!matched && noDotAns.length >= 2) {
                const esc = noDotAns.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const rx = new RegExp(`(?:^|\\b)${esc}(?:\\b|$)`, 'i');
                const wbHits = choices.filter(c => rx.test(stripPrefix(c.innerText || c.textContent || c.value || '')));
                if (wbHits.length === 1) matched = wbHits[0];
            }
            // Pass 3: explicit letter A/B/C/D
            if (!matched && /^[a-d]\.?$/.test(normAns)) {
                const letIdx = normAns.charCodeAt(0) - 97;
                if (choices[letIdx]) matched = choices[letIdx];
            }
            // Pass 4: explicit AI option index fallback (great for image options)
            if (!matched && typeof meta?.index === 'number' && choices[meta.index]) {
                matched = choices[meta.index];
            }
            if (matched) {
                if (matched.tagName === 'INPUT') {
                    matched.checked = true;
                    matched.dispatchEvent(new Event('change', { bubbles: true }));
                }
                matched.click();
                IOE.toast(`🎯 Đã chọn: ${(matched.innerText || matched.textContent || matched.value || rawAns).trim()}`, 1000);
                return true;
            }
        }
        return false;
    }

    function clickNextButton(scopeRoot = null) {
        const allBtns = Array.from(document.querySelectorAll('button, a, input[type="button"], input[type="submit"], [role="button"]')).filter(btn => {
            if (btn.closest('#yanzioe-root') || btn.closest('#yanzioe-revealer-hud') || btn.closest('#yanzioe-license-modal')) return false;
            if (btn.disabled || btn.getAttribute('aria-disabled') === 'true') return false;
            const style = win.getComputedStyle ? win.getComputedStyle(btn) : null;
            if (style && (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') <= 0.02)) return false;
            return btn.offsetParent !== null || (style && style.position === 'fixed');
        });

        // Priority 1: Explicit next-question / check-answer buttons (NEVER triggers global whole-exam "Nộp bài" prematurely!)
        const nextBtn = allBtns.find(btn => {
            const t = (btn.innerText || btn.value || btn.getAttribute('aria-label') || '').toLowerCase().trim();
            return /^(tiếp tục|tiếp theo|câu tiếp|câu tiếp theo|câu sau|qua câu|trả lời|kiểm tra|next|next question|continue|check|answer)$/.test(t) ||
                /^(tiếp tục|câu tiếp|câu sau|qua câu|next question)/.test(t);
        });
        if (nextBtn) {
            nextBtn.click();
            IOE.toast('⏩ Đã chuyển câu tiếp theo', 900);
            return true;
        }

        // Priority 2: Numbered question pagination bar (advance from active question N to N+1)
        const pagBtns = allBtns.filter(btn => /^\d{1,2}$/.test((btn.innerText || '').trim()));
        if (pagBtns.length >= 2) {
            const activeIdx = pagBtns.findIndex(b => /active|current|selected|bg-blue|border-blue/i.test(b.className || '') || b.getAttribute('aria-current') === 'page');
            if (activeIdx >= 0 && pagBtns[activeIdx + 1]) {
                pagBtns[activeIdx + 1].click();
                IOE.toast(`⏩ Chuyển sang câu ${pagBtns[activeIdx + 1].innerText.trim()}`, 900);
                return true;
            }
        }

        // Priority 3: Local per-question Confirm / Submit button ONLY (never click a global header/nav "Nộp bài" while questions remain)
        const localRoot = (scopeRoot && scopeRoot !== document) ? scopeRoot : null;
        const submitCandidate = allBtns.find(btn => {
            if (btn.closest('header, nav, footer, aside')) return false;
            if (localRoot && !localRoot.contains(btn)) return false;
            const t = (btn.innerText || btn.value || '').toLowerCase().trim();
            return /^(xác nhận|submit|nộp bài|hoàn thành)$/.test(t);
        });
        if (submitCandidate) {
            submitCandidate.click();
            IOE.toast('📨 Đã xác nhận / nộp câu hỏi', 900);
            return true;
        }

        return false;
    }

    async function typeDomInputHuman(inp, val) {
        if (!inp) return;
        const str = String(val ?? '');
        const charDelay = IOE.pacing?.getFillCharDelayMs?.() || 0;
        if (charDelay <= 0 || str.length <= 1) {
            setNativeInputValue(inp, str);
            return;
        }
        try { inp.focus?.(); } catch (e) {}
        setNativeInputValue(inp, '', false);
        for (let i = 0; i < str.length; i++) {
            const ch = str[i];
            const partial = str.slice(0, i + 1);
            const isLast = (i === str.length - 1);
            try { inp.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true })); } catch (e) {}
            setNativeInputValue(inp, partial, isLast);
            try { inp.dispatchEvent(new KeyboardEvent('keyup', { key: ch, bubbles: true })); } catch (e) {}
            if (!isLast) {
                const stepMs = IOE.pacing?.getFillCharDelayMs?.() || charDelay;
                const extra = /[\s.,!?'-]/.test(ch) ? Math.round(stepMs * 0.25) : 0;
                IOE.state.lastPacingHeartbeat = Date.now();
                await IOE.delay(stepMs + extra);
            }
        }
    }

    async function fillAnswerHuman(ans, area = null, meta = null) {
        if (!ans) return false;
        const charDelay = IOE.pacing?.getFillCharDelayMs?.() || 0;
        const pacingOn = IOE.pacing?.isHumanPacingActive?.() || !!IOE.state?._forceFillDelayForTest;
        if (!pacingOn || charDelay <= 0) {
            return fillAnswer(ans, area, meta);
        }
        const rawAns = String(ans).trim();
        const cleanAns = stripPrefix(rawAns).toLowerCase();
        const root = area || document;

        // 1. Word Reordering chips with humanized tile intervals
        const chips = Array.from(root.querySelectorAll('.word-item, .drag-item, .card-word, .item-reorder, [draggable="true"], [class*="word" i][class*="item" i]'))
            .filter(isElVisible);
        if (chips.length >= 2 && (cleanAns.includes(' ') || Array.isArray(meta?.order))) {
            chips.forEach(c => { delete c.dataset.kwClicked; });
            let orderedChips = [];
            if (IOE.canvas?.alignReorderBlocks) {
                const blkList = chips.map(el => ({ node: el, text: (el.innerText || el.textContent || '').trim() }));
                orderedChips = IOE.canvas.alignReorderBlocks(blkList, rawAns, meta?.order).map(b => b.node);
            }
            if (orderedChips.length >= chips.length) {
                for (let i = 0; i < orderedChips.length; i++) {
                    orderedChips[i].dataset.kwClicked = '1';
                    orderedChips[i].click();
                    if (i < orderedChips.length - 1) await IOE.pacing?.waitFillStep?.('tile');
                }
                IOE.toast('🧩 Đã sắp xếp câu!', 1200);
                return true;
            }
        }

        // 2. Inputs with humanized char-by-char typing
        const inputs = getEditableInputs(root);
        if (inputs.length > 0) {
            if (inputs.length >= 2 && inputs.every(i => Number(i.maxLength) === 1)) {
                const chars = rawAns.replace(/\s+/g, '').split('');
                for (let idx = 0; idx < inputs.length && chars[idx] !== undefined; idx++) {
                    setNativeInputValue(inputs[idx], chars[idx]);
                    if (idx < inputs.length - 1) await IOE.pacing?.waitFillStep?.('char');
                }
                IOE.toast(`✍️ Đã điền ${Math.min(chars.length, inputs.length)} ký tự: ${rawAns}`, 1000);
                return true;
            }
            if (inputs.length >= 2) {
                const parts = (Array.isArray(meta?.blanks) && meta.blanks.length === inputs.length)
                    ? meta.blanks.map(s => String(s ?? '').trim())
                    : (/[|,]/.test(rawAns) ? rawAns.split(/\s*[|,]\s*/).filter(Boolean) : []);
                if (parts.length === inputs.length) {
                    for (let idx = 0; idx < inputs.length; idx++) {
                        await typeDomInputHuman(inputs[idx], parts[idx]);
                        if (idx < inputs.length - 1) await IOE.pacing?.waitFillStep?.('blank');
                    }
                    IOE.toast(`✍️ Đã điền ${inputs.length} chỗ trống!`, 1000);
                    return true;
                }
            }
            const inp = inputs.find(el => !(el.value || el.textContent)) || inputs[0];
            if (inp) {
                await typeDomInputHuman(inp, rawAns);
                IOE.toast(`✍️ Đã điền: ${rawAns}`, 1000);
                return true;
            }
        }
        return fillAnswer(ans, area, meta);
    }

    function scheduleAutoPoll() {
        const ms = IOE.pacing?.getPollIntervalMs?.() || 1400;
        nativeSetTimeout(async () => {
            try { await stepOnce(false); } catch (e) {}
            scheduleAutoPoll();
        }, ms);
    }
    scheduleAutoPoll();

    IOE.auto = {
        stepOnce,
        fillAnswer,
        fillAnswerHuman,
        typeDomInputHuman,
        clickNextButton,
        extractGenericDomQuestion,
        getFreezeTicks: () => frozenTickCount
    };
})(typeof window !== 'undefined' ? window : globalThis);
