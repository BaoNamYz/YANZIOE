(function (global) {
    'use strict';
    const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const IOE = win.IOE || global.IOE;
    if (!IOE) return;

    function isLicensed() {
        return !!IOE.license?.verifySeal?.('93e7d590b85d867a');
    }

    function decodeHtml(s) {
        if (IOE.question?.decodeHtmlEntities) return IOE.question.decodeHtmlEntities(s);
        return String(s || '')
            .replace(/&nbsp;/gi, ' ')
            .replace(/&amp;/gi, '&')
            .replace(/&apos;|&#0*39;|&#x0*27;|&rsquo;|&lsquo;/gi, "'")
            .replace(/&quot;|&ldquo;|&rdquo;/gi, '"');
    }

    function stripOptPrefix(s, allowBareA = false) {
        let out = decodeHtml(s).replace(/^[A-D]\s*[.:)\]]\s*/, '');
        if (allowBareA) out = out.replace(/^[A-D]\s+/, '');
        return out.replace(/\[([^\]]+)\]/g, '$1').trim();
    }

    function getCanvasEl() {
        return document.getElementById('gameCanvas') ||
            document.getElementById('GameCanvas') ||
            document.querySelector('canvas.gameCanvas') ||
            document.querySelector('canvas');
    }

    /* ================= 1. COCOS2D-JS / COCOS CREATOR ENGINE ================= */
    function getCocosScene() {
        try {
            const cc = win.cc;
            if (cc && cc.director) {
                if (typeof cc.director.getRunningScene === 'function') {
                    const s = cc.director.getRunningScene();
                    if (s) { IOE.state.lastEngine = 'Cocos2d-html5'; return s; }
                }
                if (typeof cc.director.getScene === 'function') {
                    const s = cc.director.getScene();
                    if (s) { IOE.state.lastEngine = 'Cocos Creator'; return s; }
                }
            }
        } catch (e) {}
        return null;
    }

    function getLogicalCanvasSize() {
        try {
            const cc = win.cc;
            const vis = cc?.winSize || (typeof cc?.director?.getWinSize === 'function' ? cc.director.getWinSize() : null);
            if (vis && vis.width > 100 && vis.height > 100) return { width: vis.width, height: vis.height };
            const v2 = cc?.view?.getVisibleSize?.();
            if (v2 && v2.width > 100 && v2.height > 100) return { width: v2.width, height: v2.height };
        } catch (e) {}
        return { width: 960, height: 640 };
    }

    function canTraverseNode(node) {
        if (!node) return false;
        try {
            if (node.activeInHierarchy === false) return false;
            if (node.activeInHierarchy === undefined && node.active === false) return false;
            if (node.visible === false) return false;
            if (typeof node.isVisible === 'function' && !node.isVisible()) return false;
            if (node.scaleX === 0 || node.scaleY === 0) return false;
        } catch (e) {}
        return true;
    }

    function isSelfOpaque(node) {
        if (!node) return false;
        try {
            if (typeof node.opacity === 'number' && node.opacity <= 8) return false;
            if (typeof node.getOpacity === 'function' && node.getOpacity() <= 8) return false;
            if (node._uiProps && typeof node._uiProps.localOpacity === 'number' && node._uiProps.localOpacity <= 0.03) return false;
            const uiOp = findComp(node, win.cc?.UIOpacity, 'cc.UIOpacity');
            if (uiOp && typeof uiOp.opacity === 'number' && uiOp.opacity <= 8) return false;
        } catch (e) {}
        return true;
    }

    function isNodeVisible(node) {
        return canTraverseNode(node) && isSelfOpaque(node);
    }

    function findComp(node, ccClass, typeName) {
        if (!node) return null;
        if (typeof node.getComponent === 'function') {
            const c = (ccClass && node.getComponent(ccClass)) || node.getComponent(typeName);
            if (c) return c;
        }
        if (Array.isArray(node._components)) {
            for (const c of node._components) {
                if (c && ((ccClass && c instanceof ccClass) || c.__classname__ === typeName)) return c;
            }
        }
        return null;
    }

    function getNodeRawText(node) {
        if (!node) return '';
        try {
            if (typeof node.getString === 'function') {
                const s = node.getString();
                if (s && typeof s === 'string') return s.trim();
            }
            if (typeof node.getTitleText === 'function') {
                const s = node.getTitleText();
                if (s && typeof s === 'string') return s.trim();
            }
            if (typeof node.getStringText === 'function') {
                const s = node.getStringText();
                if (s && typeof s === 'string') return s.trim();
            }
            const cc = win.cc;
            if (typeof node.getComponent === 'function' && cc) {
                let comp = null;
                if (cc.Label) comp = node.getComponent(cc.Label);
                if (!comp && cc.RichText) comp = node.getComponent(cc.RichText);
                if (!comp && cc.EditBox) comp = node.getComponent(cc.EditBox);
                if (!comp) comp = node.getComponent('cc.Label') || node.getComponent('cc.RichText');
                const s = comp?.string ?? comp?.text;
                if (s && typeof s === 'string') return s.trim();
            }
            if (Array.isArray(node._components)) {
                for (const comp of node._components) {
                    const s = comp?.string ?? comp?._string ?? comp?.text ?? comp?.btnTxt ?? comp?.btnContent;
                    if (s && typeof s === 'string' && s.trim()) {
                        return s.trim();
                    }
                }
            }
            if (node._string && typeof node._string === 'string') return node._string.trim();
            if (node.string && typeof node.string === 'string') return node.string.trim();
        } catch (e) {}
        return '';
    }

    function getNodeText(node) {
        const raw = getNodeRawText(node);
        return raw ? decodeHtml(raw.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim() : '';
    }

    function getNodeWorldPos(node) {
        let pos = { x: node.x || 0, y: node.y || 0 };
        try {
            const cc = win.cc;
            const origin = cc?.p ? cc.p(0, 0) : (cc?.v2 ? cc.v2(0, 0) : { x: 0, y: 0 });
            if (typeof node.convertToWorldSpaceAR === 'function') {
                pos = node.convertToWorldSpaceAR(origin);
            } else if (typeof node.convertToWorldSpace === 'function') {
                pos = node.convertToWorldSpace(origin);
            } else if (node.worldPosition && typeof node.worldPosition.x === 'number') {
                pos = { x: node.worldPosition.x, y: node.worldPosition.y };
            }
        } catch (e) {}
        return pos;
    }

    function extractCocosTexts(node, maxDepth = 24, curDepth = 0) {
        if (!node || curDepth > maxDepth || !canTraverseNode(node)) return [];
        const results = [];
        try {
            const cc = win.cc;
            const hasRichText = !!findComp(node, cc?.RichText, 'cc.RichText');
            if (isSelfOpaque(node)) {
                const clean = getNodeText(node);
                if (clean.length > 0) {
                    const worldPos = getNodeWorldPos(node);
                    results.push({ node, text: clean, y: node.y || 0, x: node.x || 0, worldX: worldPos.x, worldY: worldPos.y });
                }
            }
            if (!hasRichText) {
                const children = (typeof node.getChildren === 'function' ? node.getChildren() : node.children) || [];
                for (const child of children) {
                    if (child?.name === 'RICHTEXT_CHILD') continue;
                    results.push(...extractCocosTexts(child, maxDepth, curDepth + 1));
                }
            }
        } catch (e) {}
        return results;
    }

    function extractSceneSpriteClues(node, maxDepth = 16, curDepth = 0, out = []) {
        if (!node || curDepth > maxDepth || !canTraverseNode(node)) return out;
        try {
            if (isSelfOpaque(node)) {
                const cc = win.cc;
                let rawName = '';
                if (typeof node.getComponent === 'function' && cc?.Sprite) {
                    const sp = node.getComponent(cc.Sprite);
                    rawName = sp?.spriteFrame?._name || sp?._spriteFrame?.name || '';
                }
                if (!rawName && node._spriteFrame) {
                    rawName = node._spriteFrame._name || node._spriteFrame.name || '';
                }
                if (rawName && typeof rawName === 'string') {
                    const clean = rawName.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim();
                    const lower = clean.toLowerCase();
                    if (clean.length >= 3 && clean.length <= 32 && /[a-z]/i.test(clean) &&
                        !/^(bg|btn|button|panel|frame|border|icon|bar|box|popup|dialog|mask|cloud|star|coin|heart|sound|audio|close|next|back|ok|start|sprite|default|avatar|logo|arrow|line|dot|check|tick|cross|white|black)/i.test(lower) &&
                        !out.includes(clean)) {
                        out.push(clean);
                    }
                }
            }
            const ch = (typeof node.getChildren === 'function' ? node.getChildren() : node.children) || [];
            for (const c of ch) extractSceneSpriteClues(c, maxDepth, curDepth + 1, out);
        } catch (e) {}
        return out;
    }

    function extractSceneRemoteImageUrls(node, maxDepth = 16, curDepth = 0, out = []) {
        if (!node || curDepth > maxDepth || !canTraverseNode(node)) return out;
        try {
            if (isSelfOpaque(node)) {
                const cc = win.cc;
                const sp = (typeof node.getComponent === 'function' && cc?.Sprite) ? node.getComponent(cc.Sprite) : null;
                const sf = sp?.spriteFrame || sp?._spriteFrame || node._spriteFrame || null;
                const tex = sf?._texture || sf?.texture || null;
                const candUrl = String(tex?.url || tex?._nativeUrl || tex?.image?.src || sf?._nativeUrl || '').trim();
                if (/^https?:\/\/.+\.(png|jpe?g|gif|webp)(\?|$)/i.test(candUrl) &&
                    !/(bg|background|btn|button|panel|frame|border|icon|bar|box|popup|dialog|mask|cloud|star|coin|heart|sound|audio|avatar|logo|arrow|ui_|ic_)/i.test(candUrl) &&
                    !out.includes(candUrl)) {
                    out.push(candUrl);
                }
            }
            const ch = (typeof node.getChildren === 'function' ? node.getChildren() : node.children) || [];
            for (const c of ch) extractSceneRemoteImageUrls(c, maxDepth, curDepth + 1, out);
        } catch (e) {}
        return out;
    }

    function hasEventListeners(node) {
        const pools = [node._bubblingListeners, node._capturingListeners, node._eventTarget?._bubblingListeners];
        for (const pool of pools) {
            if (pool && typeof pool === 'object' && Object.keys(pool).length > 0) return true;
        }
        return false;
    }

    function findCocosClickables(node, maxDepth = 24, curDepth = 0) {
        if (!node || curDepth > maxDepth || !canTraverseNode(node)) return [];
        const results = [];
        try {
            const cc = win.cc;
            let isClickable = false;
            let btnComp = null;

            const isNonButtonWidget = !!(
                findComp(node, cc?.ScrollView, 'cc.ScrollView') ||
                findComp(node, cc?.Scrollbar, 'cc.Scrollbar') ||
                findComp(node, cc?.RichText, 'cc.RichText') ||
                findComp(node, cc?.Mask, 'cc.Mask')
            );

            if (!isNonButtonWidget) {
                btnComp = findComp(node, cc?.Button, 'cc.Button') || findComp(node, cc?.Toggle, 'cc.Toggle') || null;
                if (btnComp && btnComp.interactable !== false && btnComp.enabled !== false) isClickable = true;
                if (cc?.MenuItem && node instanceof cc.MenuItem && (typeof node.isEnabled !== 'function' || node.isEnabled())) isClickable = true;
                if (cc?.ui?.Button && node instanceof cc.ui.Button && (typeof node.isEnabled !== 'function' || node.isEnabled())) isClickable = true;
                if (cc?.ui?.Widget && node instanceof cc.ui.Widget && typeof node.isTouchEnabled === 'function' && node.isTouchEnabled()) isClickable = true;
                if (node._hasClickEventListener || node._touchListener || node._touchEnabled || hasEventListeners(node)) isClickable = true;

                const name = (node.name || '').toLowerCase();
                if (name.includes('btn') || name.includes('opt') || name.includes('choice') || name.includes('item') || name.includes('ans') || name.includes('block') || name.includes('word') || name.includes('apple')) {
                    isClickable = true;
                }
            }

            if (isClickable) {
                let txt = isSelfOpaque(node) ? getNodeText(node) : '';
                if (!txt) {
                    txt = extractCocosTexts(node, 5).map(t => t.text).join(' ');
                }
                if (isSelfOpaque(node) || txt.trim() || btnComp) {
                    const worldPos = getNodeWorldPos(node);
                    results.push({ node, text: txt.trim(), btnComp, y: node.y || 0, x: node.x || 0, worldX: worldPos.x, worldY: worldPos.y, name: node.name || '' });
                }
            }

            const hasRichText = !!findComp(node, cc?.RichText, 'cc.RichText');
            if (!hasRichText) {
                const children = (typeof node.getChildren === 'function' ? node.getChildren() : node.children) || [];
                for (const child of children) {
                    if (child?.name === 'RICHTEXT_CHILD') continue;
                    results.push(...findCocosClickables(child, maxDepth, curDepth + 1));
                }
            }
        } catch (e) {}
        return results;
    }

    async function clickCocosNode(node) {
        if (!node || !canTraverseNode(node)) return false;
        try {
            const cc = win.cc;
            const worldPos = getNodeWorldPos(node);

            const mockTouch = {
                getLocation: () => ({ x: worldPos.x, y: worldPos.y }),
                getPreviousLocation: () => ({ x: worldPos.x, y: worldPos.y }),
                getDelta: () => ({ x: 0, y: 0 }),
                getID: () => 0
            };

            const mockEvent = {
                type: 'touchend',
                target: node,
                currentTarget: node,
                touch: mockTouch,
                bubbles: true,
                stopPropagation: () => {},
                isStopped: () => false
            };

            if (typeof node.activate === 'function') {
                try { node.activate(); } catch (e) {}
            }

            let firedClickEvents = false;
            let btnComp = null;
            const toggleComp = findComp(node, cc?.Toggle, 'cc.Toggle');
            if (toggleComp && toggleComp.interactable !== false) {
                btnComp = toggleComp;
                toggleComp.isChecked = true;
                try { toggleComp._updateCheckMark?.(); } catch (e) {}
                const tEvs = (Array.isArray(toggleComp.checkEvents) && toggleComp.checkEvents.length > 0)
                    ? toggleComp.checkEvents
                    : (Array.isArray(toggleComp.clickEvents) ? toggleComp.clickEvents : []);
                if (tEvs.length > 0) {
                    if (typeof cc?.Component?.EventHandler?.emitEvents === 'function') {
                        try { cc.Component.EventHandler.emitEvents(tEvs, mockEvent); firedClickEvents = true; } catch (e) {}
                    } else {
                        for (const ev of tEvs) {
                            if (typeof ev?.emit === 'function') { try { ev.emit([mockEvent, ev.customEventData]); firedClickEvents = true; } catch (e) {} }
                        }
                    }
                }
                if (!firedClickEvents && typeof toggleComp.check === 'function') {
                    try { toggleComp.check(); firedClickEvents = true; } catch (e) {}
                }
                if (typeof node.emit === 'function') {
                    try { node.emit('toggle', toggleComp); } catch (e) {}
                }
                // Stop here for cc.Toggle: emitting 'click' invokes cc.Toggle.toggle() and immediately unchecks it
                return true;
            }

            let usedTouchEnded = false;
            if (!btnComp) {
                btnComp = findComp(node, cc?.Button, 'cc.Button');
                if (btnComp && btnComp.interactable !== false) {
                    btnComp._pressed = true;
                    if (Array.isArray(btnComp.clickEvents) && btnComp.clickEvents.length > 0) {
                        if (typeof cc?.Component?.EventHandler?.emitEvents === 'function') {
                            try {
                                cc.Component.EventHandler.emitEvents(btnComp.clickEvents, mockEvent);
                                firedClickEvents = true;
                            } catch (e) {}
                        } else {
                            for (const ev of btnComp.clickEvents) {
                                if (typeof ev?.emit === 'function') {
                                    try { ev.emit([mockEvent, ev.customEventData]); firedClickEvents = true; } catch (e) {}
                                }
                            }
                        }
                    }
                    if (!firedClickEvents && typeof btnComp._onTouchEnded === 'function') {
                        try { btnComp._onTouchEnded(mockEvent); firedClickEvents = true; usedTouchEnded = true; } catch (e) {}
                    }
                    btnComp._pressed = false;
                }
            }

            if (!firedClickEvents) {
                if (cc?.eventManager && typeof cc.eventManager.dispatchEvent === 'function' && cc.EventTouch) {
                    try {
                        const touchEvt = new cc.EventTouch([mockTouch]);
                        touchEvt.setEventCode(cc.EventTouch.EventCode.BEGAN);
                        cc.eventManager.dispatchEvent(touchEvt);
                        touchEvt.setEventCode(cc.EventTouch.EventCode.ENDED);
                        cc.eventManager.dispatchEvent(touchEvt);
                    } catch (e) {}
                }

                if (typeof node.emit === 'function') {
                    node.emit('touchstart', { ...mockEvent, type: 'touchstart' });
                    node.emit('touchend', mockEvent);
                    node.emit('click', btnComp || mockEvent);
                }

                const canvas = getCanvasEl();
                if (canvas) {
                    const rect = canvas.getBoundingClientRect();
                    const { width: canvasW, height: canvasH } = getLogicalCanvasSize();
                    const scaleX = rect.width / (canvasW || rect.width);
                    const scaleY = rect.height / (canvasH || rect.height);
                    const clientX = rect.left + (worldPos.x * scaleX);
                    const clientY = rect.bottom - (worldPos.y * scaleY);
                    dispatchCanvasClick(canvas, clientX, clientY);
                }
            } else if (!usedTouchEnded && typeof node.emit === 'function') {
                node.emit('click', btnComp || mockEvent);
            }
            return true;
        } catch (e) {
            return false;
        }
    }

    function matchCocosButton(buttons, ansStr) {
        if (!Array.isArray(buttons) || !buttons.length || !ansStr) return null;
        const hasPairedBare = buttons.length >= 2 &&
            buttons.some(b => /^A\s+\S/.test(decodeHtml(b?.text || '').trim())) &&
            buttons.some(b => /^B\s+\S/.test(decodeHtml(b?.text || '').trim()));
        const cleanAns = stripOptPrefix(ansStr, false).replace(/\s+/g, ' ').trim().toLowerCase();
        const noDotAns = cleanAns.replace(/[.!?;:,]+$/, '').trim();
        const ansUpper = decodeHtml(ansStr).trim().toUpperCase();

        // 1. Exact clean text equality
        let match = buttons.find(b => stripOptPrefix(b.text, hasPairedBare).replace(/\s+/g, ' ').trim().toLowerCase() === cleanAns);
        if (match) return match;

        // 2. Trailing-punctuation-tolerant exact equality ("went." === "went")
        if (noDotAns) {
            match = buttons.find(b => stripOptPrefix(b.text, hasPairedBare).replace(/\s+/g, ' ').trim().toLowerCase().replace(/[.!?;:,]+$/, '').trim() === noDotAns);
            if (match) return match;
        }

        // 3. Explicit single option letter A/B/C/D -> prefix match or index
        const mLet = /^([A-D])\.?$/.exec(ansUpper);
        if (mLet) {
            const letCh = mLet[1];
            match = buttons.find(b => {
                const up = decodeHtml(b.text).trim().toUpperCase();
                return up === letCh || up.startsWith(letCh + '.') || up.startsWith(letCh + ')') || up.startsWith(letCh + ':') || up.startsWith(letCh + ' ');
            });
            if (match) return match;
            const idx = letCh.charCodeAt(0) - 65;
            if (buttons[idx]) return buttons[idx];
        }

        // 4. Word-boundary exact match ONLY (length >= 2; NEVER unanchored .includes() like "the" -> "there"!)
        if (noDotAns.length >= 2) {
            const esc = noDotAns.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const rx = new RegExp(`(?:^|\\b)${esc}(?:\\b|$)`, 'i');
            const hits = buttons.filter(b => rx.test(stripOptPrefix(b.text, hasPairedBare)));
            if (hits.length === 1) return hits[0];
        }
        return null;
    }

    /* ================= 2. CLOZE PASSAGE SOLVER (COCOS2D) ================= */
    async function solveCocosClozePassage(scene) {
        try { IOE.question?.bypassIOESystemAnswers?.(); } catch (e) {}
        const { width: W, height: H } = getLogicalCanvasSize();
        const { gamePlayComp, clozeComp: rawClozeComp, dienDoanVanComp, thiThuSceneComp, dialogueSortComp, fixSentenceComp, coc3UiQuestComp } = inspectIoeGameComponents(scene);
        if (!rawClozeComp && (dienDoanVanComp || thiThuSceneComp?.nQA?.active || dialogueSortComp?.nQA?.active || fixSentenceComp || coc3UiQuestComp)) return false;
        const clozeComp = rawClozeComp || ((gamePlayComp?.quest?.contentAnswer && gamePlayComp?.quest?.txtQuestion && !Array.isArray(gamePlayComp.quest.results)) ? gamePlayComp.quest : null);
        const clozeLockObj = clozeComp || scene;
        if (clozeLockObj._yanzClozeBusy) return false;
        clozeLockObj._yanzClozeBusy = true;
        try {
        const allTexts = extractCocosTexts(scene);
        if (allTexts.length === 0 && !clozeComp) return false;

        let passageObj = clozeComp?.txtQuestion
            ? { text: decodeHtml(((typeof clozeComp.questData === 'string' && clozeComp.questData.trim()) ? clozeComp.questData : getNodeText(clozeComp.txtQuestion.node || clozeComp.txtQuestion)).replace(/<[^>]+>/g, '')).trim() }
            : allTexts.find(t => t.text.length > 50 && (/\(\s*\d+\s*\)|_{3,}|\.{3,}/i.test(t.text)));
        if (!passageObj) passageObj = allTexts.find(t => t.text.length > 85 && t.worldY > H * 0.42);
        if (!passageObj || !passageObj.text) return false;
        const passageText = passageObj.text;

        function extractRowsFromScene() {
            if (clozeComp?.contentAnswer?.children?.length) {
                const cRows = [];
                clozeComp.contentAnswer.children.forEach((rowNode, idx) => {
                    if (!rowNode || rowNode.active === false) return;
                    const cont = (typeof rowNode.getChildByName === 'function' ? rowNode.getChildByName('container') : null) ||
                        (rowNode.children || []).find(ch => /container/i.test(ch.name || '')) || rowNode;
                    const optNodes = (cont.children || []).filter(n => n && n.active !== false);
                    const btns = optNodes.map(n => {
                        const ansTxt = String(n.dataAnswer?.answer || getNodeText(n) || extractCocosTexts(n, 3).map(t => t.text).join(' ')).trim();
                        return { node: n, text: ansTxt, name: n.name || '', worldX: n.x || 0, worldY: n.y || 0 };
                    }).filter(b => b.text);
                    const rowIdx = Number(optNodes[0]?.dataAnswer?.questIdx) || (idx + 1);
                    if (btns.length >= 2) cRows.push({ rowNumber: rowIdx, buttons: btns, y: 0 });
                });
                if (cRows.length > 0) return cRows.sort((a, b) => a.rowNumber - b.rowNumber);
            }

            const curTexts = extractCocosTexts(scene);
            const clickables = findCocosClickables(scene);
            const candBtns = [];
            for (const c of clickables) {
                const nl = (c.name || '').toLowerCase();
                if (/(submit|refresh|close|sound|time|score|back|exit|mute|help)/.test(nl)) continue;
                if (c.worldX > W * 0.78 && c.worldY > H * 0.72) continue;
                const t = (c.text || '').trim();
                if (!t || /^(ok|start|tiếp tục|nộp bài|submit)$/i.test(t)) continue;
                if (/^[A-Da-d][.:)\s]/i.test(t) || (t.length >= 1 && t.length <= 42 && !/^\d+$/.test(t))) {
                    if (!candBtns.some(b => Math.abs(b.worldX - c.worldX) < 15 && Math.abs(b.worldY - c.worldY) < 15)) {
                        candBtns.push(c);
                    }
                }
            }
            if (candBtns.length < 4) return [];

            candBtns.sort((a, b) => b.worldY - a.worldY);
            const rows = [];
            for (const btn of candBtns) {
                let r = rows.find(row => Math.abs(row.y - btn.worldY) < 22);
                if (!r) { r = { y: btn.worldY, buttons: [] }; rows.push(r); }
                r.buttons.push(btn);
            }
            rows.forEach(r => r.buttons.sort((a, b) => a.worldX - b.worldX));

            const numLabels = [];
            for (const tObj of curTexts) {
                const m = /^([0-9]{1,2})[.:)]?$/.exec(tObj.text.trim());
                if (m && tObj.worldX < W * 0.20) {
                    numLabels.push({ ...tObj, rowNumber: parseInt(m[1], 10) });
                }
            }
            rows.forEach((r, idx) => {
                const lbl = numLabels.find(l => Math.abs(l.worldY - r.y) < 30);
                r.rowNumber = (lbl && lbl.rowNumber > 0) ? lbl.rowNumber : (idx + 1);
            });
            return rows.filter(r => r.rowNumber > 0 && r.buttons.length >= 2).sort((a, b) => a.rowNumber - b.rowNumber);
        }

        const initialRowsRaw = extractRowsFromScene();
        if (!clozeComp && initialRowsRaw.length < 2 && !/\(\s*\d+\s*\)|_{3,}/.test(passageText)) return false;

        const initialRows = initialRowsRaw.map(r => ({
            index: r.rowNumber,
            rowNumber: r.rowNumber,
            options: r.buttons.map(b => stripOptPrefix(b.text)).filter(Boolean)
        }));

        let fullAnswers = await IOE.question?.solveClozePassage(passageText, initialRows);
        if (!fullAnswers || Object.keys(fullAnswers).length === 0) return false;

        const blankMatches = [...passageText.matchAll(/\(([0-9]{1,2})\)/g)].map(m => parseInt(m[1], 10));
        let detectedCount = blankMatches.length > 0 ? Math.max(...blankMatches) : Object.keys(fullAnswers).length;
        if (detectedCount > 15 || detectedCount < 1) detectedCount = Math.min(Object.keys(fullAnswers).length, 10);
        const totalBlanks = Math.min(Math.max(detectedCount, 2), 12);

        let scrollViewComp = null;
        try {
            (function findSV(n) {
                if (!n || scrollViewComp) return;
                const cc = win.cc;
                if (typeof n.getComponent === 'function' && cc?.ScrollView) {
                    const sv = n.getComponent(cc.ScrollView);
                    if (sv) { scrollViewComp = sv; return; }
                }
                if (win.ccui?.ScrollView && n instanceof win.ccui.ScrollView) { scrollViewComp = n; return; }
                const ch = (typeof n.getChildren === 'function' ? n.getChildren() : n.children) || [];
                for (const c of ch) findSV(c);
            })(scene);
        } catch (e) {}

        const clickedRowNumbers = new Set();
        const recordedAnswers = {};
        let filledCount = 0;
        let alreadyAllDone = false;

        async function solveVisibleRows() {
            let stepFilled = 0;
            let matchedCount = 0;
            const validRows = extractRowsFromScene();
            const cc = win.cc;
            for (const row of validRows) {
                const rNum = row.rowNumber;
                const targetRaw = fullAnswers[rNum] || fullAnswers[String(rNum)] || '';
                const targetStr = String(targetRaw).trim();
                if (!targetStr) continue;
                const targetButton = matchCocosButton(row.buttons, targetStr);
                if (!targetButton) continue;
                matchedCount++;
                if (clickedRowNumbers.has(rNum)) continue;

                const tComp = findComp(targetButton.node, cc?.Toggle, 'cc.Toggle');
                const alreadyRecorded = clozeComp?.results
                    ? (clozeComp.results[rNum] === targetButton.node && (!tComp || tComp.isChecked))
                    : false;
                if (alreadyRecorded) {
                    clickedRowNumbers.add(rNum);
                    continue;
                }

                try {
                    await clickCocosNode(targetButton.node);
                    if (tComp) {
                        tComp.isChecked = true;
                        try { tComp._updateCheckMark?.(); } catch (e) {}
                    }
                    if (clozeComp && typeof clozeComp.onHandlerChooseAnswerCross === 'function' && clozeComp.results?.[rNum] !== targetButton.node) {
                        clozeComp.onHandlerChooseAnswerCross({ target: targetButton.node, currentTarget: targetButton.node });
                    }
                    clickedRowNumbers.add(rNum);
                    filledCount++;
                    stepFilled++;
                    const chosenIdx = row.buttons.indexOf(targetButton);
                    const chosenLetter = chosenIdx >= 0 ? String.fromCharCode(65 + chosenIdx) : '';
                    const cleanBtnTxt = stripOptPrefix(targetButton.text);
                    recordedAnswers[rNum] = chosenLetter ? `${chosenLetter} (${cleanBtnTxt || targetStr})` : (cleanBtnTxt || targetStr);
                    IOE.updateQuizSummary?.(totalBlanks, filledCount);
                    if (IOE.pacing?.waitFillStep) await IOE.pacing.waitFillStep('row');
                    else await IOE.delay?.(IOE.featureConfigs?.questionMode === 'turbo' ? 75 : 150);
                } catch (e) {}
            }
            const validRecordedCount = Array.isArray(clozeComp?.results) ? clozeComp.results.filter(Boolean).length : 0;
            if (matchedCount >= totalBlanks && validRecordedCount >= totalBlanks && stepFilled === 0) {
                alreadyAllDone = true;
            }
            return stepFilled;
        }

        const hasDirectClozeTree = !!(clozeComp?.contentAnswer?.children?.length);
        if (!hasDirectClozeTree && scrollViewComp) {
            try {
                if (typeof scrollViewComp.scrollToTop === 'function') scrollViewComp.scrollToTop(0.1);
                else if (typeof scrollViewComp.scrollToPercentVertical === 'function') scrollViewComp.scrollToPercentVertical(0, 0.1);
            } catch (e) {}
            await IOE.delay?.(220);
        }
        await solveVisibleRows();

        if (!hasDirectClozeTree && !alreadyAllDone && filledCount < totalBlanks) {
            if (scrollViewComp) {
                try {
                    if (typeof scrollViewComp.scrollToBottom === 'function') scrollViewComp.scrollToBottom(0.15);
                    else if (typeof scrollViewComp.scrollToPercentVertical === 'function') scrollViewComp.scrollToPercentVertical(1.0, 0.15);
                } catch (e) {}
            }
            const canvas = getCanvasEl();
            if (canvas) canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 800, clientX: 400, clientY: 400, bubbles: true }));
            await IOE.delay?.(320);

            // Solve any newly visible rows that weren't in initialRows
            const scrolledRows = extractRowsFromScene();
            const missingAfterScroll = scrolledRows
                .filter(r => !fullAnswers[r.rowNumber] && !fullAnswers[String(r.rowNumber)])
                .map(r => ({
                    index: r.rowNumber,
                    rowNumber: r.rowNumber,
                    options: r.buttons.map(b => stripOptPrefix(b.text)).filter(Boolean)
                }));
            if (missingAfterScroll.length > 0) {
                const extraAns = await IOE.question?.solveClozePassage(passageText, missingAfterScroll);
                if (extraAns && typeof extraAns === 'object') {
                    Object.assign(fullAnswers, extraAns);
                }
            }
            await solveVisibleRows();
        }

        const totalFilledNow = Math.max(
            clickedRowNumbers.size,
            Array.isArray(clozeComp?.results) ? clozeComp.results.filter(Boolean).length : 0
        );
        if (filledCount > 0) {
            IOE.toast(`🎉 Đã điền ${totalFilledNow}/${totalBlanks} đáp án Cloze Test!`, 2400);
        }

        // Auto-click Submit ONLY when ALL blanks are genuinely filled (NEVER submit partial Cloze!)
        const submitNode = gamePlayComp?.btnSubmit?.node || gamePlayComp?.btnSubmit || clozeComp?.btnSubmit?.node || clozeComp?.btnSubmit || null;
        const canConfirmSubmit = !submitNode && typeof gamePlayComp?.confirmSubmit === 'function' && !gamePlayComp.isEndGame;
        const clozeSig = passageText.slice(0, 64);
        const allClozeReady = totalFilledNow >= totalBlanks && gamePlayComp?.isAnswerAllQuest !== false;
        if ((allClozeReady || (alreadyAllDone && totalFilledNow >= totalBlanks)) && IOE.state._lastSubmittedCloze !== clozeSig) {
            if (submitNode && canTraverseNode(submitNode)) {
                if (IOE.pacing?.isHumanPacingActive?.() && IOE.pacing?.waitUntilMinElapsed) {
                    await IOE.pacing.waitUntilMinElapsed(IOE.pacing.getMinExamSeconds(totalBlanks), 'nộp bài Cloze Test');
                }
                IOE.state._lastSubmittedCloze = clozeSig;
                await IOE.delay?.(260);
                await clickCocosNode(submitNode);
                IOE.toast('📨 Đã nộp bài Cloze Test!', 1500);
                return true;
            }
            if (canConfirmSubmit) {
                if (IOE.pacing?.isHumanPacingActive?.() && IOE.pacing?.waitUntilMinElapsed) {
                    await IOE.pacing.waitUntilMinElapsed(IOE.pacing.getMinExamSeconds(totalBlanks), 'nộp bài Cloze Test');
                }
                IOE.state._lastSubmittedCloze = clozeSig;
                await IOE.delay?.(260);
                try { gamePlayComp.confirmSubmit(); } catch (e) {}
                await IOE.delay?.(320);
                const popClickables = findCocosClickables(scene);
                const confirmNode = popClickables.find(c =>
                    /^(nameSubmit|btn_confirm_submit)$/i.test(String(c.name || '').trim()) ||
                    (/nộp bài/i.test(c.text || '') && !/chưa trả lời/i.test(c.text || ''))
                )?.node;
                if (confirmNode && canTraverseNode(confirmNode)) {
                    await clickCocosNode(confirmNode);
                }
                IOE.toast('📨 Đã xác nhận nộp bài Cloze Test!', 1500);
                return true;
            }
        }
        return filledCount > 0;
        } finally {
            clozeLockObj._yanzClozeBusy = false;
        }
    }

    /* ================= 3. DISPATCH CANVAS CLICK, KEYBOARD & EDITBOX ================= */
    function dispatchCanvasClick(canvas, x, y) {
        if (!canvas) return;
        const opts = { bubbles: true, cancelable: true, view: win, clientX: x, clientY: y, pageX: x, pageY: y };
        try {
            if (typeof PointerEvent !== 'undefined') {
                canvas.dispatchEvent(new PointerEvent('pointerdown', opts));
                canvas.dispatchEvent(new PointerEvent('pointerup', opts));
            }
            canvas.dispatchEvent(new MouseEvent('mousedown', opts));
            canvas.dispatchEvent(new MouseEvent('mouseup', opts));
            canvas.dispatchEvent(new MouseEvent('click', opts));
        } catch (e) {}
    }

    function setDomInputValue(el, value, emitChange = true) {
        if (!el) return;
        try {
            const proto = el.tagName === 'TEXTAREA' ? win.HTMLTextAreaElement?.prototype : win.HTMLInputElement?.prototype;
            const desc = proto && Object.getOwnPropertyDescriptor(proto, 'value');
            if (el._valueTracker && typeof el._valueTracker.setValue === 'function') {
                el._valueTracker.setValue('');
            }
            if (desc && typeof desc.set === 'function') desc.set.call(el, value);
            else el.value = value;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            if (emitChange) el.dispatchEvent(new Event('change', { bubbles: true }));
        } catch (e) {}
    }

    function keyInfoForChar(ch) {
        if (ch === ' ') return { key: ' ', code: 'Space', keyCode: 32 };
        if (ch === "'") return { key: "'", code: 'Quote', keyCode: 222 };
        if (ch === '.') return { key: '.', code: 'Period', keyCode: 190 };
        if (ch === ',') return { key: ',', code: 'Comma', keyCode: 188 };
        if (ch === '-') return { key: '-', code: 'Minus', keyCode: 189 };
        if (ch === '?') return { key: '?', code: 'Slash', keyCode: 191 };
        const up = ch.toUpperCase();
        const isDigit = ch >= '0' && ch <= '9';
        return {
            key: ch,
            code: isDigit ? `Digit${ch}` : `Key${up}`,
            keyCode: up.charCodeAt(0)
        };
    }

    function typeCanvasString(str) {
        const cleanStr = String(str || '').trim();
        if (!cleanStr) return false;

        // 1. Check active Cocos DOM EditBox input overlay first
        const domInputs = Array.from(document.querySelectorAll('input.cocosEditBox, textarea.cocosEditBox, input[type="text"], input:not([type])'))
            .filter(el => el.offsetParent !== null && !el.closest('#yanzioe-root') && !el.closest('#yanzioe-license-modal'));
        if (domInputs.length > 0) {
            const tgt = domInputs.find(el => el === document.activeElement) || domInputs[0];
            tgt.focus();
            setDomInputValue(tgt, cleanStr);
            tgt.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
            tgt.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
            return true;
        }

        // 2. Fallback Canvas / Document keyboard events
        const canvas = getCanvasEl();
        const targets = canvas ? [canvas, document] : [win];
        for (let i = 0; i < cleanStr.length; i++) {
            const info = keyInfoForChar(cleanStr[i]);
            const keyOpts = { key: info.key, code: info.code, keyCode: info.keyCode, which: info.keyCode, bubbles: true };
            targets[0].dispatchEvent(new KeyboardEvent('keydown', keyOpts));
            targets[0].dispatchEvent(new KeyboardEvent('keypress', keyOpts));
            targets[0].dispatchEvent(new KeyboardEvent('keyup', keyOpts));
            try { win.cc?.systemEvent?.emit?.('keydown', keyOpts); } catch (e) {}
        }
        const enterOpts = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true };
        targets[0].dispatchEvent(new KeyboardEvent('keydown', enterOpts));
        targets[0].dispatchEvent(new KeyboardEvent('keyup', enterOpts));
        try { win.cc?.systemEvent?.emit?.('keydown', enterOpts); } catch (e) {}
        return true;
    }

    /* ================= 3B. WORD REORDERING (COCOS2D) ================= */
    function isAncestorNamed(node, pattern) {
        let p = node?.parent || node?._parent;
        let guard = 0;
        while (p && guard++ < 12) {
            if (pattern.test(String(p.name || ''))) return true;
            p = p.parent || p._parent;
        }
        return false;
    }

    function inspectIoeGameComponents(scene) {
        let gamePlayComp = null;
        let fallbackSubmitBtn = null;
        let nextBtnComp = null;
        let reorderComp = null;
        let fixSentenceComp = null;
        let matchComp = null;
        let clozeComp = null;
        let dienDoanVanComp = null;
        let thiThuSceneComp = null;
        let dialogueSortComp = null;
        let coc3UiQuestComp = null;
        let textComp = null;
        let startBtnNode = null;
        let startBtnComp = null;
        const seen = new WeakSet();
        (function walk(n, d = 0) {
            if (!n || d > 24 || seen.has(n) || !canTraverseNode(n)) return;
            seen.add(n);
            const nodeName = String(n.name || '');
            if (!startBtnNode && /^(btn[_-]?start|start[_-]?game|star[_-]?game|btn[_-]?play|btn[_-]?batdau)$/i.test(nodeName)) {
                const b = findComp(n, win.cc?.Button, 'cc.Button');
                if ((b && b.interactable !== false && b.enabled !== false) || hasEventListeners(n)) {
                    startBtnNode = n;
                }
            }
            for (const c of (n._components || [])) {
                if (!c) continue;
                const clsName = String(c.__classname__ || '');
                if (!startBtnNode && c.enabled !== false && (
                    /^(star|start)gamebutton$/i.test(clsName) ||
                    typeof c.onStartGame === 'function'
                )) {
                    startBtnNode = c.node || n;
                    startBtnComp = c;
                }
                if (c.btnSubmit && !fallbackSubmitBtn) fallbackSubmitBtn = c.btnSubmit;
                if (!nextBtnComp && (c.btnNext || c.btnContinue)) nextBtnComp = c.btnNext || c.btnContinue;
                if (c.btnSubmit || c.quest || typeof c.findQuestModel === 'function' || typeof c.confirmSubmit === 'function' || typeof c.onHandlerSubmit === 'function') {
                    if (!gamePlayComp || (!gamePlayComp.btnSubmit && c.btnSubmit) || (!gamePlayComp.confirmSubmit && typeof c.confirmSubmit === 'function') || (!gamePlayComp.onHandlerSubmit && typeof c.onHandlerSubmit === 'function')) {
                        gamePlayComp = c;
                    }
                }
                if (!fixSentenceComp && c.ctnImage && Array.isArray(c.listText) && typeof c.setupCtnImage === 'function') {
                    fixSentenceComp = c;
                } else if (!reorderComp && !c.ctnImage && Array.isArray(c.listText) && (Array.isArray(c.listAnswer) || typeof c._enableClick === 'boolean')) {
                    reorderComp = c;
                }
                if (!matchComp && c.ctnCross && (c.rootGame || c.data?.game?.question)) matchComp = c;

                const isDienDoanVan = !!(
                    c.txtQuestion &&
                    Array.isArray(c.results) &&
                    (typeof c.getFirstEditBox === 'function' ||
                     typeof c.splitData === 'function' ||
                     typeof c.isAnswerAll === 'function' ||
                     clsName === 'DienDoanVan')
                );
                if (isDienDoanVan) {
                    if (!dienDoanVanComp || (dienDoanVanComp.results.length === 0 && c.results.length > 0)) {
                        dienDoanVanComp = c;
                    }
                } else if (
                    !clozeComp &&
                    c.contentAnswer &&
                    c.txtQuestion &&
                    (c.listViewQuestion ||
                     c.answersData ||
                     typeof c.onHandlerChooseAnswerCross === 'function' ||
                     clsName === 'QuestDoanVanDienTu' ||
                     (Array.isArray(c.contentAnswer.children) && c.contentAnswer.children.length > 0))
                ) {
                    clozeComp = c;
                }

                if (!dialogueSortComp && c.nQA && c.gameData && Array.isArray(c.gameData.question) && (Array.isArray(c.arrSort) || typeof c.calSort === 'function')) {
                    dialogueSortComp = c;
                } else if (!thiThuSceneComp && c.nQA && c.gameData && Array.isArray(c.gameData.question) && typeof c.initQuestion === 'function' && typeof c.calSort !== 'function') {
                    thiThuSceneComp = c;
                }
                if (!coc3UiQuestComp && c.answersContainer && c.currentQuestion && typeof c.onSelectAnswer === 'function') {
                    coc3UiQuestComp = c;
                }
                if (c.questionModel && Array.isArray(c.buttons) && c.node?.activeInHierarchy !== false && c.enabled !== false) {
                    if (!textComp || (textComp.canClick === false && c.canClick !== false)) textComp = c;
                }
            }
            const ch = (typeof n.getChildren === 'function' ? n.getChildren() : n.children) || [];
            for (const x of ch) walk(x, d + 1);
        })(scene, 0);
        if (!dienDoanVanComp && textComp?.dienDoanVan && Array.isArray(textComp.dienDoanVan.results) && (!textComp.dienDoanVan.node || canTraverseNode(textComp.dienDoanVan.node))) {
            dienDoanVanComp = textComp.dienDoanVan;
        }
        if (gamePlayComp && !gamePlayComp.btnSubmit && fallbackSubmitBtn) {
            gamePlayComp = Object.assign(Object.create(Object.getPrototypeOf(gamePlayComp)), gamePlayComp, { btnSubmit: fallbackSubmitBtn });
        }
        return {
            gamePlayComp,
            reorderComp,
            fixSentenceComp,
            matchComp,
            clozeComp,
            dienDoanVanComp,
            thiThuSceneComp,
            dialogueSortComp,
            coc3UiQuestComp,
            textComp,
            nextBtnComp,
            startBtnNode,
            startBtnComp
        };
    }

    function populateCocosEditBox(ebNode, ebComp, value, emitEnd = true) {
        if (!ebComp) return false;
        const str = String(value ?? '');
        const cc = win.cc;
        try {
            ebComp.string = str;
            if (ebComp._impl?._elem) setDomInputValue(ebComp._impl._elem, str, emitEnd);
            if (typeof ebComp._updateStringLabel === 'function') ebComp._updateStringLabel();
            if (cc?.Component?.EventHandler?.emitEvents) {
                if (Array.isArray(ebComp.textChanged) && ebComp.textChanged.length > 0) {
                    cc.Component.EventHandler.emitEvents(ebComp.textChanged, str, ebComp);
                }
                if (emitEnd && Array.isArray(ebComp.editingDidEnded) && ebComp.editingDidEnded.length > 0) {
                    cc.Component.EventHandler.emitEvents(ebComp.editingDidEnded, ebComp);
                }
            }
            ebNode?.emit?.('text-changed', ebComp);
            if (emitEnd) ebNode?.emit?.('editing-did-ended', ebComp);
            return true;
        } catch (e) {
            return false;
        }
    }

    async function populateCocosEditBoxHuman(ebNode, ebComp, value, onStep = null) {
        if (!ebComp) return false;
        const str = String(value ?? '');
        const charDelay = IOE.pacing?.getFillCharDelayMs?.() || 0;
        if (charDelay <= 0 || str.length <= 1) {
            const ok = populateCocosEditBox(ebNode, ebComp, str, true);
            if (onStep) { try { onStep(str, ebComp); } catch (e) {} }
            return ok;
        }
        try {
            for (let i = 0; i < str.length; i++) {
                const partial = str.slice(0, i + 1);
                const isLast = (i === str.length - 1);
                populateCocosEditBox(ebNode, ebComp, partial, isLast);
                if (onStep) { try { onStep(partial, ebComp); } catch (e) {} }
                if (!isLast) {
                    const stepMs = IOE.pacing?.getFillCharDelayMs?.() || charDelay;
                    const extra = /[\s.,!?'-]/.test(str[i]) ? Math.round(stepMs * 0.25) : 0;
                    IOE.state.lastPacingHeartbeat = Date.now();
                    await IOE.delay?.(stepMs + extra);
                }
            }
            return true;
        } catch (e) {
            return populateCocosEditBox(ebNode, ebComp, str, true);
        }
    }

    async function typeInputTxtHuman(textComp, finalTyped) {
        if (!textComp || typeof textComp.inputTxt !== 'string') return false;
        const str = String(finalTyped ?? '');
        const charDelay = IOE.pacing?.getFillCharDelayMs?.() || 0;
        if (charDelay <= 0 || str.length <= 1) {
            textComp.inputTxt = str;
            try { textComp.updateQuestContent?.(); } catch (e) {}
            return true;
        }
        textComp.inputTxt = '';
        for (let i = 0; i < str.length; i++) {
            textComp.inputTxt = str.slice(0, i + 1);
            try { textComp.updateQuestContent?.(); } catch (e) {}
            if (i < str.length - 1) {
                const stepMs = IOE.pacing?.getFillCharDelayMs?.() || charDelay;
                IOE.state.lastPacingHeartbeat = Date.now();
                await IOE.delay?.(stepMs);
            }
        }
        return true;
    }

    /* ================= 3A. DIEN DOAN VAN / MULTI-EDITBOX SOLVER (HANH TINH TIM & DAO KHO BAU) ================= */
    async function solveCocosDienDoanVan(scene, forceRun = false) {
        if (!scene) return false;
        let ddvRef = null;
        try {
            const { gamePlayComp, textComp, dienDoanVanComp } = inspectIoeGameComponents(scene);
            if (!dienDoanVanComp || !Array.isArray(dienDoanVanComp.results) || dienDoanVanComp.results.length === 0) return false;
            if (dienDoanVanComp.node && !canTraverseNode(dienDoanVanComp.node)) return false;
            if (dienDoanVanComp._yanzBusy) return false;
            if (textComp && textComp.canClick === false) return false;
            const activeChoiceBtns = (textComp?.buttons || []).filter(b => b?.node && canTraverseNode(b.node) && b.btnIdx !== 6);
            if (activeChoiceBtns.length >= 2) return false;

            const cc = win.cc;
            const boxes = [];
            for (const rNode of dienDoanVanComp.results) {
                if (!rNode || !canTraverseNode(rNode)) continue;
                const eb = findComp(rNode, cc?.EditBox, 'cc.EditBox') || (typeof rNode.maxLength === 'number' ? rNode : null);
                if (!eb) continue;
                const rawMax = Number(eb.maxLength || 0);
                // Cocos EditBox uses -1 or >= 18 (often 20/30) for unrestricted free-word blanks; only 1..17 is fixed char length
                const maxLen = (rawMax > 0 && rawMax < 18) ? rawMax : 0;
                boxes.push({ node: rNode, eb, maxLen });
            }
            if (boxes.length === 0) return false;

            const qModel = textComp?.questionModel;
            const descPart = qModel?.questionDescription;
            const contPart = qModel?.questionContent;
            const isUrlStr = (s) => /^https?:\/\//i.test(String(s || '').trim());
            const fmtEmph = IOE.question?.preserveEmphasisText || ((s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());

            const rawQuestData = (typeof dienDoanVanComp.questData === 'string' && dienDoanVanComp.questData.trim())
                ? fmtEmph(dienDoanVanComp.questData)
                : fmtEmph(getNodeText(dienDoanVanComp.txtQuestion?.node || dienDoanVanComp.txtQuestion));
            const contText = (contPart && !contPart.hasAudio && !contPart.hasImage && !isUrlStr(contPart.content)) ? fmtEmph(contPart.content) : '';
            const descText = (descPart && !descPart.hasAudio && !descPart.hasImage && !isUrlStr(descPart.content)) ? fmtEmph(descPart.content) : '';

            const promptParts = [];
            if (contText && (!rawQuestData || !rawQuestData.includes(contText))) promptParts.push(contText);
            if (descText && !promptParts.includes(descText) && (!rawQuestData || !rawQuestData.includes(descText))) promptParts.push(descText);
            if (rawQuestData && !promptParts.includes(rawQuestData)) promptParts.push(rawQuestData);
            const qPrompt = promptParts.join('\n').trim();
            if (!qPrompt) return false;

            const blankLengths = boxes.map(b => b.maxLen);
            const isAudioUrlStr = (s) => /\.(mp3|wav|ogg|m4a)(\?|$)/i.test(String(s || '').trim());
            const isImgUrlStr = (s) => /\.(png|jpe?g|gif|webp)(\?|$)/i.test(String(s || '').trim());
            const qModelHasAudio = !!(descPart?.hasAudio || contPart?.hasAudio || isAudioUrlStr(descPart?.content) || isAudioUrlStr(contPart?.content) || qModel?.sound || qModel?.audioUrl);
            const qModelHasImage = !!(descPart?.hasImage || contPart?.hasImage || isImgUrlStr(descPart?.content) || isImgUrlStr(contPart?.content) || qModel?.imageUrl);
            let audioUrl = String(
                ((descPart?.hasAudio || isAudioUrlStr(descPart?.content)) && descPart.content) ||
                ((contPart?.hasAudio || isAudioUrlStr(contPart?.content)) && contPart.content) ||
                qModel?.sound || qModel?.audioUrl ||
                ((!qModel || qModelHasAudio) ? (textComp?.remoteSound || gamePlayComp?.remoteSound || '') : '')
            ).replace(/\.MP3$/i, '.mp3').trim();
            if (!audioUrl && /(listen|nghe|audio|sound|recording)/i.test(qPrompt) && IOE.state.lastMediaAudioUrl && (Date.now() - (IOE.state.lastMediaAudioAt || 0) < 25000)) {
                audioUrl = IOE.state.lastMediaAudioUrl;
            }
            let imageUrl = String(
                ((descPart?.hasImage || isImgUrlStr(descPart?.content)) && descPart.content) ||
                ((contPart?.hasImage || isImgUrlStr(contPart?.content)) && contPart.content) ||
                qModel?.imageUrl ||
                ((!qModel || qModelHasImage) ? (textComp?.imageUrl || '') : '')
            ).trim();
            if (!imageUrl && (!qModel || qModelHasImage)) {
                imageUrl = extractSceneRemoteImageUrls(scene)[0] || '';
            }

            const qId = qModel?.questionId ?? null;
            const qKey = String(qId || `ddv:${qPrompt.slice(0, 84)}#${blankLengths.join(',')}|${audioUrl.slice(-28)}|${imageUrl.slice(-28)}`);
            const cooldownMs = IOE.pacing?.getCooldownMs?.() ?? (IOE.featureConfigs?.questionMode === 'turbo' ? 700 : 2200);
            if (!forceRun && IOE.state.lastAnsweredQuestKey === qKey && (Date.now() - (IOE.state.lastAnsweredAt || 0)) < cooldownMs) {
                return false;
            }
            if (IOE.state.currentQuestKey !== qKey) {
                IOE.state.currentQuestKey = qKey;
                IOE.state.questStartedAt = Date.now();
            }

            ddvRef = dienDoanVanComp;
            ddvRef._yanzBusy = true;
            const autoWasOnDdv = !!IOE.features?.autoAnswer;

            const meta = await IOE.question?.solveQuestion(
                qId,
                qPrompt,
                [],
                'multiblank',
                {
                    audioUrl,
                    imageUrl,
                    blankLengths,
                    maxInput: blankLengths.length === 1 ? blankLengths[0] : 0
                }
            );
            if (!meta?.answer) return false;

            let vals = (Array.isArray(meta.blanks) && meta.blanks.length === boxes.length)
                ? meta.blanks.map(s => String(s ?? '').trim())
                : (IOE.question?.alignMultiBlanks
                    ? IOE.question.alignMultiBlanks(qPrompt, IOE.question.splitMultiBlankString ? IOE.question.splitMultiBlankString(meta.answer, boxes.length) : String(meta.answer).split('|'), blankLengths)
                    : String(meta.answer).split('|').map(s => s.trim()));

            if (vals.length !== boxes.length) return false;
            const badBlank = boxes.findIndex((b, i) => !String(vals[i] || '').trim() || (b.maxLen > 0 && String(vals[i] || '').length !== b.maxLen));
            if (badBlank >= 0) {
                IOE.toast(`⚠️ Ô trống #${badBlank + 1} cần ${boxes[badBlank].maxLen || 'từ hợp lệ'} ký tự (nhận "${vals[badBlank] || ''}") — tạm dừng nộp!`, 2200);
                return false;
            }

            if (IOE.pacing?.isHumanPacingActive?.()) {
                await IOE.pacing.waitQuestionReadTime(2800, !!audioUrl);
                const totalQ = Number(IOE.state?.totalExamQuestions || 10);
                const curNum = Number(textComp?.currentQuestionNumber || 0);
                if (curNum > 0 && curNum >= totalQ && IOE.pacing?.waitUntilMinElapsed) {
                    await IOE.pacing.waitUntilMinElapsed(IOE.pacing.getMinExamSeconds(totalQ), audioUrl ? 'nghe kỹ câu cuối' : 'đọc kỹ câu cuối');
                }
            }

            // Re-verify question did NOT change and autoAnswer wasn't disabled mid-solve while AI/pacing was awaiting
            if (!forceRun && autoWasOnDdv && !IOE.features?.autoAnswer) return false;
            if (textComp && textComp.canClick === false) return false;
            if (qModel && textComp?.questionModel && textComp.questionModel !== qModel && qId && textComp.questionModel.questionId !== qId) {
                return false;
            }
            if (dienDoanVanComp.node && !canTraverseNode(dienDoanVanComp.node)) return false;

            for (let i = 0; i < boxes.length; i++) {
                await populateCocosEditBoxHuman(boxes[i].node, boxes[i].eb, vals[i]);
                if (i < boxes.length - 1) await IOE.pacing?.waitFillStep?.('blank');
            }
            // Verify EVERY EditBox is completely populated before touching Submit!
            const allPopulated = boxes.every((b, i) => String(b.eb.string || '') === String(vals[i]));
            if (!allPopulated || (typeof dienDoanVanComp.isAnswerAll === 'function' && !dienDoanVanComp.isAnswerAll())) {
                IOE.toast('⚠️ Ô trống chưa điền đủ sau khi gõ — tạm dừng nộp!', 2000);
                return false;
            }
            // Sync inputTxt for dao-kho-bau / AudioContent / ImageContent without calling updateQuestContent (which resets DienDoanVan!)
            if (textComp && typeof textComp.inputTxt === 'string') {
                textComp.inputTxt = vals.join('');
            }
            IOE.state.lastEngine = 'Cocos2d (DienDoanVan)';
            IOE.toast(`✍️ Đã điền ${boxes.length} ô trống: ${vals.join(' | ')}`, 1500);

            if (IOE.pacing?.waitFillStep) await IOE.pacing.waitFillStep('submit');
            else await IOE.delay?.(220);
            // Final stale-question check right before clicking Submit
            if (qModel && textComp?.questionModel && textComp.questionModel !== qModel && qId && textComp.questionModel.questionId !== qId) {
                return false;
            }
            const submitBtnComp = textComp?.buttons?.find?.(b => b?.btnIdx === 6 && b.node && canTraverseNode(b.node));
            if (submitBtnComp?.node) {
                await clickCocosNode(submitBtnComp.node);
                await IOE.delay?.(80);
                if (textComp && textComp.canClick !== false) {
                    if (typeof textComp.onButtonClick === 'function') {
                        textComp.onButtonClick({ target: submitBtnComp.node, currentTarget: submitBtnComp.node });
                    } else if (typeof textComp.onKeyEnterPress === 'function') {
                        textComp.onKeyEnterPress();
                    }
                }
            } else if (typeof textComp?.onKeyEnterPress === 'function') {
                textComp.onKeyEnterPress();
            } else if (gamePlayComp?.btnSubmit) {
                await clickCocosNode(gamePlayComp.btnSubmit.node || gamePlayComp.btnSubmit);
            }

            IOE.state.lastAnsweredQuestKey = qKey;
            IOE.state.lastAnsweredAt = Date.now();
            return true;
        } catch (e) {
            IOE.appendLog?.(`[DienDoanVan Error] ${e?.message || e}`);
            return false;
        } finally {
            if (ddvRef) ddvRef._yanzBusy = false;
        }
    }

    /* ================= 3A2. DIALOGUE / SENTENCE VERTICAL DRAG-SORT (lam-bai/game11) ================= */
    async function solveCocosDialogueSort(scene, forceRun = false) {
        if (!scene) return false;
        let dsRef = null;
        try {
            const { dialogueSortComp: dsComp } = inspectIoeGameComponents(scene);
            if (!dsComp || dsComp.wait || dsComp.end || dsComp._yanzBusy) return false;

            if (dsComp.nMenu?.active && typeof dsComp.onClickStartGame === 'function') {
                dsComp.onClickStartGame();
                IOE.toast('🚀 Bắt đầu bài Sắp xếp hội thoại!', 1100);
                await IOE.delay?.(600);
                return true;
            }
            if (!dsComp.nQA?.active || !Array.isArray(dsComp.arrSort) || dsComp.arrSort.length < 2) return false;

            const qIdx = Number(dsComp.t || 0);
            const q = dsComp.gameData?.question?.[qIdx];
            if (!q) return false;

            const qKey = `dsort:${qIdx}:${q.id || ''}`;
            const cooldownMs = IOE.featureConfigs?.questionMode === 'turbo' ? 700 : 2200;
            if (!forceRun && IOE.state.lastAnsweredQuestKey === qKey && (Date.now() - (IOE.state.lastAnsweredAt || 0)) < cooldownMs) {
                return false;
            }
            if (IOE.state.currentQuestKey !== qKey) {
                IOE.state.currentQuestKey = qKey;
                IOE.state.questStartedAt = Date.now();
            }

            const activeLines = dsComp.arrSort.filter(n => n && n.active !== false);
            if (activeLines.length < 2) return false;

            const getLineText = (node) => {
                const txtChild = typeof node.getChildByName === 'function' ? node.getChildByName('txt') : (node.children || []).find(c => c.name === 'txt');
                return String(getNodeText(txtChild) || getNodeText(node) || '').trim();
            };
            const getLineFull = (node) => {
                const nameChild = typeof node.getChildByName === 'function' ? node.getChildByName('txtName') : (node.children || []).find(c => c.name === 'txtName');
                const spk = getNodeText(nameChild);
                const body = getLineText(node);
                return spk ? `${spk}: ${body}` : body;
            };

            dsRef = dsComp;
            dsRef._yanzBusy = true;

            const rawLines = String(q.content?.content || '').split('|').map(s => s.trim()).filter(Boolean);
            let orderedNodes = [];
            if (rawLines.length === activeLines.length) {
                const pool = activeLines.slice();
                for (const expected of rawLines) {
                    const parts = expected.split(': ');
                    const expectedBody = parts.length >= 2 ? parts.slice(1).join(': ').trim() : expected;
                    const idx = pool.findIndex(n => {
                        const t = getLineText(n);
                        return t === expectedBody || t === expected || getLineFull(n) === expected;
                    });
                    if (idx >= 0) orderedNodes.push(pool.splice(idx, 1)[0]);
                }
            }

            if (orderedNodes.length < activeLines.length) {
                const blocks = activeLines.map(n => ({ node: n, text: getLineFull(n) }));
                const meta = await IOE.question?.solveQuestion(q.id ?? null, `Arrange these dialogue/paragraph sentences in logical order: ${blocks.map(b => b.text).join(' | ')}`, blocks.map(b => b.text), 'reorder');
                if (meta?.answer) {
                    orderedNodes = alignReorderBlocks(blocks, meta.answer, meta.order).map(b => b.node);
                }
            }
            if (orderedNodes.length !== activeLines.length) return false;

            if (IOE.pacing?.isHumanPacingActive?.()) {
                await IOE.pacing.waitQuestionReadTime(3000, false);
                const totalQ = Number(dsComp.gameData?.question?.length || 1);
                if (qIdx >= totalQ - 1 && IOE.pacing?.waitUntilMinElapsed) {
                    await IOE.pacing.waitUntilMinElapsed(IOE.pacing.getMinExamSeconds(Math.max(totalQ, activeLines.length)), 'nộp bài Sắp xếp hội thoại');
                }
            }

            let curY = 250;
            for (let i = 0; i < orderedNodes.length; i++) {
                dsComp.arrSort[i] = orderedNodes[i];
                orderedNodes[i].y = curY;
                curY -= Number(orderedNodes[i].height || 60);
            }
            try { dsComp.calSort?.(); } catch (e) {}
            IOE.state.lastEngine = 'Cocos2d (Dialogue Sort)';
            IOE.toast(`🧩 Đã sắp xếp ${orderedNodes.length} dòng hội thoại!`, 1400);

            await IOE.delay?.(260);
            if (typeof dsComp.onTheEnd === 'function') dsComp.onTheEnd();
            IOE.state.lastAnsweredQuestKey = qKey;
            IOE.state.lastAnsweredAt = Date.now();
            return true;
        } catch (e) {
            IOE.appendLog?.(`[DialogueSort Error] ${e?.message || e}`);
            return false;
        } finally {
            if (dsRef) dsRef._yanzBusy = false;
        }
    }

    /* ================= 3A3. FIX SENTENCE IMAGE-WORD MATCHING (bach-tuoc-thu-ngoc FixSentence) ================= */
    async function solveCocosFixSentence(scene, forceRun = false) {
        if (!scene) return false;
        let fsRef = null;
        try {
            const { gamePlayComp, fixSentenceComp: fsComp } = inspectIoeGameComponents(scene);
            if (!fsComp || !Array.isArray(fsComp.listText) || fsComp.listText.length < 2 || fsComp._yanzBusy) return false;
            if (gamePlayComp?.isEndGame) return false;

            const l1 = typeof fsComp.ctnAnwser?.getChildByName === 'function' ? fsComp.ctnAnwser.getChildByName('layout1') : (fsComp.ctnAnwser?.children || []).find(c => c.name === 'layout1');
            const l2 = typeof fsComp.ctnAnwser?.getChildByName === 'function' ? fsComp.ctnAnwser.getChildByName('layout2') : (fsComp.ctnAnwser?.children || []).find(c => c.name === 'layout2');
            const slots = [...(l1?.children || []), ...(l2?.children || [])].filter(Boolean);
            if (slots.length === 0) return false;

            const qKey = `fixsent:${fsComp.listText.map(n => n?.dataAnswer?.content?.content || getNodeText(n)).join('|').slice(0, 96)}`;
            const cooldownMs = IOE.featureConfigs?.questionMode === 'turbo' ? 700 : 2200;
            if (!forceRun && IOE.state.lastAnsweredQuestKey === qKey && (Date.now() - (IOE.state.lastAnsweredAt || 0)) < cooldownMs) {
                return false;
            }
            if (IOE.state.currentQuestKey !== qKey) {
                IOE.state.currentQuestKey = qKey;
                IOE.state.questStartedAt = Date.now();
            }

            fsRef = fsComp;
            fsRef._yanzBusy = true;

            const imgAnsList = fsComp.data?.game?.ans || [];
            const normUrl = s => String(s || '').replace(/\.(PNG|JPG|JPEG|GIF)$/i, m => m.toLowerCase()).trim();
            const pairs = [];
            const usedWords = new WeakSet();

            // Tier 0: exact URL/content match between data.game.ans[slotIdx] and listText[j].dataAnswer
            const matchedSlots = new Set();
            for (let i = 0; i < slots.length; i++) {
                const targetUrl = normUrl(imgAnsList[i]?.ans || imgAnsList[i]?.content || '');
                if (!targetUrl) continue;
                const wNode = fsComp.listText.find(w => {
                    if (!w || usedWords.has(w)) return false;
                    const da = w.dataAnswer;
                    const wAns = normUrl(da?.ans?.[0]?.content || da?.answearArr?.[0]?.content || da?.ans || '');
                    return wAns && wAns === targetUrl;
                });
                if (wNode) {
                    usedWords.add(wNode);
                    matchedSlots.add(i);
                    pairs.push([wNode, slots[i]]);
                }
            }

            // Tier 2 AI Vision fallback if any image slot was not matched via Tier 0 RAM URLs
            if (pairs.length < slots.length) {
                const slotImgUrls = slots.map((sNode, i) => {
                    const direct = String(imgAnsList[i]?.ans || imgAnsList[i]?.content || '').trim();
                    if (/^https?:\/\//i.test(direct)) return direct;
                    return extractSceneRemoteImageUrls(sNode, 6)[0] || '';
                });
                for (let i = 0; i < slots.length; i++) {
                    if (matchedSlots.has(i)) continue;
                    const remWords = fsComp.listText.filter(w => w && !usedWords.has(w)).map(w => ({
                        node: w,
                        text: decodeHtml(String(w.dataAnswer?.content?.content || w.dataAnswer?.content || getNodeText(w) || '')).trim()
                    })).filter(x => x.text);
                    if (remWords.length === 1) {
                        usedWords.add(remWords[0].node);
                        matchedSlots.add(i);
                        pairs.push([remWords[0].node, slots[i]]);
                        continue;
                    }
                    if (!slotImgUrls[i] || remWords.length < 2) continue;
                    const vMeta = await IOE.question?.solveQuestion(
                        null,
                        'Look at the picture carefully and choose the exact matching word/phrase:',
                        remWords.map(x => x.text),
                        '',
                        { imageUrl: slotImgUrls[i] }
                    );
                    if (vMeta?.answer) {
                        const hit = (typeof vMeta.index === 'number' && remWords[vMeta.index])
                            ? remWords[vMeta.index]
                            : matchCocosButton(remWords, vMeta.answer);
                        if (hit) {
                            usedWords.add(hit.node);
                            matchedSlots.add(i);
                            pairs.push([hit.node, slots[i]]);
                        }
                    }
                }
            }

            if (pairs.length < slots.length) return false;
            const pacingOn = IOE.pacing?.isHumanPacingActive?.();
            for (const [wNode, slotNode] of pairs) {
                if (slotNode.dataTextCross) continue;
                if (typeof fsComp.onHandlerChooseTextCross === 'function') fsComp.onHandlerChooseTextCross({ target: wNode, currentTarget: wNode });
                else await clickCocosNode(wNode);
                if (IOE.pacing?.waitFillStep) await IOE.pacing.waitFillStep('click');
                else await IOE.delay?.(pacingOn ? 220 : 80);
                if (typeof fsComp.onHandlerChooseAnswerCross === 'function') fsComp.onHandlerChooseAnswerCross({ target: slotNode, currentTarget: slotNode });
                else await clickCocosNode(slotNode);
                if (IOE.pacing?.waitFillStep) await IOE.pacing.waitFillStep('pair');
                else await IOE.delay?.(pacingOn ? 240 : 80);
            }

            if (pacingOn && IOE.pacing?.waitUntilMinElapsed) {
                await IOE.pacing.waitUntilMinElapsed(IOE.pacing.getMinExamSeconds(slots.length), 'nộp bài Ghép từ với ảnh');
            }
            IOE.state.lastEngine = 'Cocos2d (FixSentence)';
            IOE.toast(`🧩 Đã ghép ${pairs.length} từ với hình ảnh!`, 1400);

            const submitNode = gamePlayComp?.btnSubmit?.node || gamePlayComp?.btnSubmit || null;
            await IOE.delay?.(220);
            if (submitNode && canTraverseNode(submitNode)) await clickCocosNode(submitNode);
            else if (typeof gamePlayComp?.onHandlerSubmit === 'function') gamePlayComp.onHandlerSubmit();

            IOE.state.lastAnsweredQuestKey = qKey;
            IOE.state.lastAnsweredAt = Date.now();
            return true;
        } catch (e) {
            IOE.appendLog?.(`[FixSentence Error] ${e?.message || e}`);
            return false;
        } finally {
            if (fsRef) fsRef._yanzBusy = false;
        }
    }

    function prefetchThiThuNext(ttComp, nextIdx) {
        try {
            if (typeof location === 'undefined' || !/^https?:$/i.test(location.protocol || '')) return;
            if (!IOE.question?.prefetchQuestion || !ttComp) return;
            const qList = ttComp.gameData?.question || [];
            const q = qList[nextIdx];
            if (!q) return;
            const fmtEmph = IOE.question?.preserveEmphasisText || ((s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
            const isUrl = (s) => /^https?:\/\//i.test(String(s || '').trim());
            const isAud = (s) => /\.(mp3|wav|ogg|m4a)(\?|$)/i.test(String(s || '').trim());
            const isImg = (s) => /\.(png|jpe?g|gif|webp)(\?|$)/i.test(String(s || '').trim());
            const desc = q.Description || null;
            let audioUrl = '', imageUrl = '', passage = '';
            if (desc) {
                if ((desc.type === 1 || isImg(desc.content)) && desc.content) imageUrl = String(desc.content).trim();
                else if ((desc.type === 2 || isAud(desc.content)) && desc.content) audioUrl = String(desc.content).replace(/\.MP3$/i, '.mp3').trim();
                else if (desc.type === 4 && desc.content) passage = fmtEmph(desc.content);
            }
            if (q.content) {
                if (!imageUrl && (q.content.type === 1 || isImg(q.content.content)) && q.content.content) imageUrl = String(q.content.content).trim();
                else if (!audioUrl && (q.content.type === 2 || isAud(q.content.content)) && q.content.content) audioUrl = String(q.content.content).replace(/\.MP3$/i, '.mp3').trim();
            }
            const rawCont = (q.content?.content && !isUrl(q.content.content)) ? q.content.content : '';
            const rawStem = fmtEmph(rawCont);
            const qPrompt = passage ? `[Passage]: ${passage}\nQuestion: ${rawStem}` : rawStem;
            const qId = q.id ?? nextIdx;
            const rawAns = Array.isArray(q.ans) ? q.ans : [];
            // Prefetch MC (type 10) with text options, or Word Sort (type 5)
            if (q.type === 10 && rawAns.length >= 2) {
                const optionImageUrls = [];
                const opts = [];
                const dispOpts = [];
                for (const a of rawAns) {
                    const raw = String(a?.content || '').trim();
                    if (!raw) continue;
                    if ((a?.type === 1 || isImg(raw)) && isUrl(raw)) {
                        optionImageUrls.push(raw);
                        opts.push(`[Image: ${raw.split('/').pop()}]`);
                        dispOpts.push(`[Image: ${raw.split('/').pop()}]`);
                    } else {
                        const plain = stripOptPrefix(decodeHtml(raw.replace(/<[^>]+>/g, '')).trim());
                        if (plain) {
                            opts.push(plain);
                            dispOpts.push(fmtEmph(raw) || plain);
                        }
                    }
                }
                if (opts.length >= 2) {
                    IOE.question.prefetchQuestion(qId, qPrompt || 'Choose the best answer', opts, '', {
                        audioUrl, imageUrl, optionImageUrls, displayOptions: dispOpts
                    });
                }
            } else if (q.type === 5 && rawAns.length >= 2) {
                const words = rawAns.map(a => decodeHtml(String(a?.content || '').replace(/<[^>]+>/g, '')).trim()).filter(Boolean);
                if (words.length >= 2) {
                    IOE.question.prefetchQuestion(qId, `Arrange words: ${words.join(' | ')}`, words, 'reorder', { audioUrl, imageUrl });
                }
            }
        } catch (e) {}
    }

    /* ================= 3B. THI THU / 200-QUESTION EXAM SCENE SOLVER (lam-bai/thi-thu) ================= */
    async function solveCocosThiThu(scene, forceRun = false) {
        if (!scene) return false;
        let ttRef = null;
        try {
            const { thiThuSceneComp: ttComp } = inspectIoeGameComponents(scene);
            if (!ttComp || !ttComp.nQA?.active || ttComp.wait || ttComp.end || ttComp._yanzBusy) return false;
            const qIdx = Number(ttComp.t || 0);
            const qList = ttComp.gameData?.question || [];
            const q = qList[qIdx];
            if (!q) return false;

            const qId = q.id ?? qIdx;
            const qKey = `thithu:${qIdx}:${qId}`;
            const cooldownMs = IOE.pacing?.getCooldownMs?.() ?? (IOE.featureConfigs?.questionMode === 'turbo' ? 300 : 900);
            if (!forceRun && IOE.state.lastAnsweredQuestKey === qKey && (Date.now() - (IOE.state.lastAnsweredAt || 0)) < cooldownMs) {
                return false;
            }
            if (IOE.state.currentQuestKey !== qKey) {
                IOE.state.currentQuestKey = qKey;
                IOE.state.questStartedAt = Date.now();
            }

            const fmtEmph = IOE.question?.preserveEmphasisText || ((s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
            const isUrlStrTT = (s) => /^https?:\/\//i.test(String(s || '').trim());
            const isAudioUrlTT = (s) => /\.(mp3|wav|ogg|m4a)(\?|$)/i.test(String(s || '').trim());
            const isImgUrlTT = (s) => /\.(png|jpe?g|gif|webp)(\?|$)/i.test(String(s || '').trim());
            const desc = q.Description || null;
            let audioUrl = '';
            let imageUrl = '';
            let passage = '';
            if (desc) {
                if ((desc.type === 1 || isImgUrlTT(desc.content)) && desc.content) imageUrl = String(desc.content).trim();
                else if ((desc.type === 2 || isAudioUrlTT(desc.content)) && desc.content) audioUrl = String(desc.content).replace(/\.MP3$/i, '.mp3').trim();
                else if (desc.type === 4 && desc.content) passage = fmtEmph(desc.content);
            }
            if (q.content) {
                if (!imageUrl && (q.content.type === 1 || isImgUrlTT(q.content.content)) && q.content.content) {
                    imageUrl = String(q.content.content).trim();
                } else if (!audioUrl && (q.content.type === 2 || isAudioUrlTT(q.content.content)) && q.content.content) {
                    audioUrl = String(q.content.content).replace(/\.MP3$/i, '.mp3').trim();
                }
            }
            if (!passage && ttComp.txtQDV?.string) passage = fmtEmph(ttComp.txtQDV.string);
            const rawContStr = (q.content?.content && !isUrlStrTT(q.content.content)) ? q.content.content : '';
            const rawStem = fmtEmph(rawContStr || ttComp.txtQ?.string || '');
            const qPrompt = passage ? `[Passage]: ${passage}\nQuestion: ${rawStem}` : rawStem;

            const totalQ = qList.length || IOE.state?.totalExamQuestions || 10;
            const doneCount = Array.isArray(ttComp.arrDone) ? ttComp.arrDone.length : qIdx;
            const isLastQ = doneCount >= totalQ - 1;

            ttRef = ttComp;
            ttRef._yanzBusy = true;
            const autoWasOnTT = !!IOE.features?.autoAnswer;
            IOE.state.lastEngine = 'Cocos2d (Thi Thử)';

            // 1. Multiple Choice (nABCD / type 10)
            if (ttComp.nABCD?.active) {
                const rawAns = Array.isArray(q.ans) ? q.ans : [];
                const btnArr = Array.isArray(ttComp.arrBtnABCD) ? ttComp.arrBtnABCD : [];
                const txtArr = Array.isArray(ttComp.arrTxtABCD) ? ttComp.arrTxtABCD : [];
                const slotCount = Math.max(rawAns.length, btnArr.length);
                const optionImageUrls = [];
                const optObjs = [];
                for (let idx = 0; idx < slotCount; idx++) {
                    const bNode = btnArr[idx] || null;
                    if (bNode && bNode.active === false) continue;
                    // Prefer live button value/label first (in case arrBtnABCD was shuffled relative to q.ans!)
                    const liveVal = String(bNode?.value || txtArr[idx]?.string || '').trim();
                    let matchedRaw = rawAns[idx] || null;
                    if (liveVal && rawAns.length > 0) {
                        const livePlain = decodeHtml(liveVal.replace(/<[^>]+>/g, '')).trim().toLowerCase();
                        const byPlain = rawAns.find(a => decodeHtml(String(a?.content || '').replace(/<[^>]+>/g, '')).trim().toLowerCase() === livePlain);
                        if (byPlain) matchedRaw = byPlain;
                    }
                    const raw = String(matchedRaw?.content || liveVal || '').trim();
                    if (!raw) continue;
                    const isImgOpt = (matchedRaw?.type === 1) || isImgUrlTT(raw);
                    if (isImgOpt && isUrlStrTT(raw)) {
                        optionImageUrls[optObjs.length] = raw;
                        optObjs.push({ idx: optObjs.length, raw, text: `[Image: ${raw.split('/').pop()}]`, btnNode: bNode });
                    } else {
                        const plain = stripOptPrefix(decodeHtml(raw.replace(/<[^>]+>/g, '')).trim());
                        if (plain) optObjs.push({ idx: optObjs.length, raw, text: plain, btnNode: bNode });
                    }
                }
                if (optObjs.length < 2) return false;

                const meta = await IOE.question?.solveQuestion(
                    qId,
                    qPrompt || 'Choose the best answer',
                    optObjs.map(o => o.text),
                    '',
                    {
                        audioUrl,
                        imageUrl,
                        optionImageUrls: optionImageUrls.filter(Boolean),
                        displayOptions: optObjs.map(o => fmtEmph(o.raw) || o.text)
                    }
                );
                if (!meta?.answer) return false;

                let matched = (optionImageUrls.filter(Boolean).length > 0 && typeof meta.index === 'number' && optObjs[meta.index])
                    ? optObjs[meta.index]
                    : matchCocosButton(optObjs, meta.answer);
                if (!matched && typeof meta.index === 'number' && optObjs[meta.index]) matched = optObjs[meta.index];
                if (!matched) return false;

                if (IOE.pacing?.isHumanPacingActive?.()) {
                    await IOE.pacing.waitQuestionReadTime(passage ? 3200 : 2400, !!audioUrl);
                    if (isLastQ && IOE.pacing?.waitUntilMinElapsed) {
                        await IOE.pacing.waitUntilMinElapsed(IOE.pacing.getMinExamSeconds(totalQ), 'nộp bài Thi thử');
                    }
                }
                if ((!forceRun && autoWasOnTT && !IOE.features?.autoAnswer) || Number(ttComp.t || 0) !== qIdx || ttComp.wait || ttComp.end) return false;
                const targetNode = matched.btnNode || { value: matched.raw };
                if (targetNode.value === undefined) targetNode.value = matched.raw;
                if (typeof ttComp.onClickABCD === 'function') {
                    ttComp.onClickABCD({ currentTarget: targetNode });
                } else if (matched.btnNode) {
                    await clickCocosNode(matched.btnNode);
                }
                IOE.state.lastAnsweredQuestKey = qKey;
                IOE.state.lastAnsweredAt = Date.now();
                IOE.toast(`⚡ [Thi Thử] Câu ${qIdx + 1}: ${matched.text}`, 1200);
                prefetchThiThuNext(ttComp, qIdx + 1);
                return true;
            }

            // 2. Multi-Blank Fill (nFill / type 2)
            if (ttComp.nFill?.active) {
                const dataFill = Array.isArray(ttComp.dataFill) ? ttComp.dataFill : [];
                const arrEB = Array.isArray(ttComp.arrEB) ? ttComp.arrEB : [];
                const activeEbs = dataFill.length > 0
                    ? arrEB.slice(0, dataFill.length)
                    : arrEB.filter(eb => eb && (!eb.node || typeof eb.node.x !== 'number' || eb.node.x < 1000));
                if (activeEbs.length === 0) return false;

                const blankLengths = activeEbs.map((eb, i) => {
                    const rawL = Number(dataFill[i]?.length || eb.maxLength || 0);
                    return (rawL > 0 && rawL < 18) ? rawL : 0;
                });
                const meta = await IOE.question?.solveQuestion(
                    qId,
                    qPrompt,
                    [],
                    'multiblank',
                    { audioUrl, imageUrl, blankLengths, maxInput: blankLengths.length === 1 ? blankLengths[0] : 0 }
                );
                if (!meta?.answer) return false;

                const vals = (Array.isArray(meta.blanks) && meta.blanks.length === activeEbs.length)
                    ? meta.blanks.map(s => String(s ?? '').trim())
                    : (IOE.question?.alignMultiBlanks
                        ? IOE.question.alignMultiBlanks(qPrompt, IOE.question.splitMultiBlankString ? IOE.question.splitMultiBlankString(meta.answer, activeEbs.length) : String(meta.answer).split('|'), blankLengths)
                        : String(meta.answer).split('|').map(s => s.trim()));

                if (vals.length !== activeEbs.length) return false;
                const badIdx = blankLengths.findIndex((len, i) => !String(vals[i] || '').trim() || (len > 0 && String(vals[i] || '').length !== len));
                if (badIdx >= 0) {
                    IOE.toast(`⚠️ [Thi Thử] Ô #${badIdx + 1} cần ${blankLengths[badIdx] || 'từ hợp lệ'} ký tự (nhận "${vals[badIdx] || ''}")!`, 2000);
                    return false;
                }

                if (IOE.pacing?.isHumanPacingActive?.()) {
                    await IOE.pacing.waitQuestionReadTime(2600, !!audioUrl);
                    if (isLastQ && IOE.pacing?.waitUntilMinElapsed) {
                        await IOE.pacing.waitUntilMinElapsed(IOE.pacing.getMinExamSeconds(totalQ), 'nộp bài Thi thử');
                    }
                }
                if ((!forceRun && autoWasOnTT && !IOE.features?.autoAnswer) || Number(ttComp.t || 0) !== qIdx || ttComp.wait || ttComp.end) return false;
                if (!Array.isArray(ttComp.myAns) || ttComp.myAns.length < activeEbs.length) {
                    ttComp.myAns = new Array(activeEbs.length).fill('');
                }
                for (let i = 0; i < activeEbs.length; i++) {
                    const eb = activeEbs[i];
                    if (eb.index === undefined) eb.index = i;
                    await populateCocosEditBoxHuman(eb.node, eb, vals[i], (partial) => {
                        if (typeof ttComp.onEbChange === 'function') ttComp.onEbChange(partial, eb);
                        else ttComp.myAns[i] = partial;
                    });
                    if (i < activeEbs.length - 1) await IOE.pacing?.waitFillStep?.('blank');
                }
                if (Number(ttComp.t || 0) !== qIdx || ttComp.wait || ttComp.end) return false;
                const allFilledTT = activeEbs.every((eb, i) => String(eb.string || '') === String(vals[i]));
                if (!allFilledTT) return false;
                if (IOE.pacing?.waitFillStep) await IOE.pacing.waitFillStep('submit');
                else await IOE.delay?.(180);
                if (Number(ttComp.t || 0) !== qIdx || ttComp.wait || ttComp.end) return false;
                if (typeof ttComp.onClickAnswerFill === 'function') ttComp.onClickAnswerFill();
                IOE.state.lastAnsweredQuestKey = qKey;
                IOE.state.lastAnsweredAt = Date.now();
                IOE.toast(`✍️ [Thi Thử] Câu ${qIdx + 1}: ${vals.join(' | ')}`, 1200);
                prefetchThiThuNext(ttComp, qIdx + 1);
                return true;
            }

            // 3. Word Sort (nSort / type 5)
            if (ttComp.nSort?.active && ttComp.nObject?.children?.length) {
                const activeTiles = ttComp.nObject.children.filter(n => n && n.active !== false);
                if (activeTiles.length < 2) return false;

                // Reset any already-placed tile back to oldPos cleanly
                for (const tile of activeTiles) {
                    if (tile.pos !== undefined && tile.pos !== -1 && typeof ttComp.onClickSort === 'function') {
                        ttComp.onClickSort({ currentTarget: tile });
                    }
                }

                const wordBlocks = activeTiles.map(n => ({
                    node: n,
                    text: String(n.value || getNodeText(n) || extractCocosTexts(n, 3).map(t => t.text).join(' ')).trim()
                })).filter(b => b.text);
                if (wordBlocks.length < 2) return false;

                const words = wordBlocks.map(b => b.text);
                const meta = await IOE.question?.solveQuestion(qId, `Arrange words: ${words.join(' | ')}`, words, 'reorder', { audioUrl, imageUrl });
                if (!meta?.answer) return false;

                const clickOrder = alignReorderBlocks(wordBlocks, meta.answer, meta.order, meta.chunks);
                if (clickOrder.length < wordBlocks.length) return false;

                const pacingOn = IOE.pacing?.isHumanPacingActive?.();
                for (const blk of clickOrder) {
                    if (typeof ttComp.onClickSort === 'function') ttComp.onClickSort({ currentTarget: blk.node });
                    else await clickCocosNode(blk.node);
                    if (IOE.pacing?.waitFillStep) await IOE.pacing.waitFillStep('tile');
                    else await IOE.delay?.(pacingOn ? (240 + Math.floor(Math.random() * 180)) : 90);
                }
                if (pacingOn) {
                    await IOE.pacing.waitQuestionReadTime(2600, !!audioUrl);
                    if (isLastQ && IOE.pacing?.waitUntilMinElapsed) {
                        await IOE.pacing.waitUntilMinElapsed(IOE.pacing.getMinExamSeconds(totalQ), 'nộp bài Thi thử');
                    }
                }
                if (IOE.pacing?.waitFillStep) await IOE.pacing.waitFillStep('submit');
                else await IOE.delay?.(160);
                if (typeof ttComp.onClickAnswerSort === 'function') ttComp.onClickAnswerSort();
                IOE.state.lastAnsweredQuestKey = qKey;
                IOE.state.lastAnsweredAt = Date.now();
                IOE.toast(`🧩 [Thi Thử] Sắp xếp câu ${qIdx + 1} (${clickOrder.length} thẻ)`, 1200);
                prefetchThiThuNext(ttComp, qIdx + 1);
                return true;
            }

            // 4. Yes/No panel if active (handles both text & sprite-only Yes/No buttons)
            if (ttComp.nYESNO?.active) {
                const meta = await IOE.question?.solveQuestion(qId, qPrompt || 'True or False', ['True', 'False'], '', { audioUrl, imageUrl });
                if (!meta?.answer) return false;
                const wantTrue = /^(true|yes|đúng|1|t)$/i.test(String(meta.answer).trim());
                const btns = findCocosClickables(ttComp.nYESNO);
                let matched = matchCocosButton(btns, wantTrue ? 'True' : 'False');
                if (!matched) {
                    matched = btns.find(b => {
                        const clues = `${b.name || ''} ${b.text || ''} ${extractSceneSpriteClues(b.node, 3).join(' ')}`.toLowerCase();
                        return wantTrue
                            ? /\b(true|yes|dung|right|btn_?true|btn_?yes|btn1)\b/.test(clues)
                            : /\b(false|no|sai|wrong|btn_?false|btn_?no|btn0)\b/.test(clues);
                    });
                }
                if (matched) {
                    await clickCocosNode(matched.node);
                    IOE.state.lastAnsweredQuestKey = qKey;
                    IOE.state.lastAnsweredAt = Date.now();
                    return true;
                } else if (typeof ttComp.onClickYesNo === 'function') {
                    ttComp.onClickYesNo(null, wantTrue ? '1' : '0');
                    IOE.state.lastAnsweredQuestKey = qKey;
                    IOE.state.lastAnsweredAt = Date.now();
                    return true;
                }
            }

            return false;
        } catch (e) {
            return false;
        } finally {
            if (ttRef) ttRef._yanzBusy = false;
        }
    }

    /* ================= 3C. COCOS CREATOR 3.X UI QUESTION SOLVER (lam-bai/tau-vu-tru) ================= */
    async function solveCocos3UIQuestion(scene, forceRun = false) {
        if (!scene) return false;
        let uiRef = null;
        try {
            const { coc3UiQuestComp: uiComp } = inspectIoeGameComponents(scene);
            if (!uiComp || !uiComp.currentQuestion || !uiComp.answersContainer || uiComp._yanzBusy) return false;
            if (uiComp.nodeContainerQuestion && uiComp.nodeContainerQuestion.active === false) return false;
            if (uiComp.nodeBad?.active || uiComp.nodeGood?.active || uiComp.nodePerfect?.active) return false;

            const q = uiComp.currentQuestion;
            const ansArr = Array.isArray(q.ans) ? q.ans : [];
            if (ansArr.length < 2) return false;

            const qId = q.id ?? null;
            const qKey = `coc3:${String(qId ?? q.STT ?? '')}`;
            const cooldownMs = IOE.pacing?.getCooldownMs?.() ?? (IOE.featureConfigs?.questionMode === 'turbo' ? 350 : 1000);
            if (!forceRun && IOE.state.lastAnsweredQuestKey === qKey && (Date.now() - (IOE.state.lastAnsweredAt || 0)) < cooldownMs) {
                return false;
            }
            if (IOE.state.currentQuestKey !== qKey) {
                IOE.state.currentQuestKey = qKey;
                IOE.state.questStartedAt = Date.now();
            }

            const fmtEmph = IOE.question?.preserveEmphasisText || ((s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
            const isUrlStrC3 = (s) => /^https?:\/\//i.test(String(s || '').trim());
            const isAudioUrlC3 = (s) => /\.(mp3|wav|ogg|m4a)(\?|$)/i.test(String(s || '').trim());
            const isImgUrlC3 = (s) => /\.(png|jpe?g|gif|webp)(\?|$)/i.test(String(s || '').trim());
            const rawContC3 = (q.content?.content && !isUrlStrC3(q.content.content)) ? q.content.content : '';
            const qPrompt = fmtEmph(rawContC3 || getNodeText(uiComp.rtQuestion?.node || uiComp.rtQuestion) || '') || 'Listen and choose the correct answer';
            const rawDesc = String(q.Description?.content || '').trim();
            let audioUrl = '';
            let imageUrl = '';
            if (rawDesc) {
                if (isAudioUrlC3(rawDesc) || q.Description?.type === 2 || (uiComp.isQuesAudio && isUrlStrC3(rawDesc))) {
                    audioUrl = rawDesc.replace(/\.MP3$/i, '.mp3');
                } else if (isImgUrlC3(rawDesc) || q.Description?.type === 1) {
                    imageUrl = rawDesc;
                }
            }
            if (q.content?.content) {
                if (!audioUrl && (q.content.type === 2 || isAudioUrlC3(q.content.content))) audioUrl = String(q.content.content).replace(/\.MP3$/i, '.mp3').trim();
                if (!imageUrl && (q.content.type === 1 || isImgUrlC3(q.content.content))) imageUrl = String(q.content.content).trim();
            }

            const optionImageUrls = [];
            const optObjs = ansArr.map((a, idx) => {
                const raw = String(a?.content || '').trim();
                if (isImgUrlC3(raw) || a?.type === 1) {
                    optionImageUrls[idx] = raw;
                    return { idx, raw, text: `[Image: ${raw.split('/').pop()}]` };
                }
                return { idx, raw, text: stripOptPrefix(decodeHtml(raw.replace(/<[^>]+>/g, '')).trim()) };
            });

            uiRef = uiComp;
            uiRef._yanzBusy = true;
            const autoWasOnC3 = !!IOE.features?.autoAnswer;

            const meta = await IOE.question?.solveQuestion(
                qId,
                qPrompt,
                optObjs.map(o => o.text),
                '',
                {
                    audioUrl,
                    imageUrl,
                    optionImageUrls: optionImageUrls.filter(Boolean),
                    displayOptions: optObjs.map(o => fmtEmph(o.raw) || o.text)
                }
            );
            if (!meta?.answer) return false;

            let winIdx = -1;
            if (typeof meta.index === 'number' && ansArr[meta.index]) {
                winIdx = meta.index;
            } else {
                const matched = matchCocosButton(optObjs, meta.answer);
                if (matched) winIdx = matched.idx;
            }
            if (winIdx < 0 || !ansArr[winIdx]) return false;

            if (IOE.pacing?.isHumanPacingActive?.()) {
                await IOE.pacing.waitQuestionReadTime(2800, !!audioUrl);
                if (uiComp.hasNextQuestion === false && IOE.pacing?.waitUntilMinElapsed) {
                    const totalQ = Number(IOE.state?.totalExamQuestions || parseInt(uiComp.lbExamCount1?.string || '10', 10) || 10);
                    await IOE.pacing.waitUntilMinElapsed(IOE.pacing.getMinExamSeconds(totalQ), audioUrl ? 'nghe kỹ bài cuối' : 'đọc kỹ câu cuối');
                }
            }
            if ((!forceRun && autoWasOnC3 && !IOE.features?.autoAnswer) || uiComp.currentQuestion !== q) return false;

            IOE.state.lastEngine = 'Cocos Creator 3.x (Tàu Vũ Trụ)';
            uiComp.onSelectAnswer(ansArr[winIdx].content, winIdx);
            IOE.state.lastAnsweredQuestKey = qKey;
            IOE.state.lastAnsweredAt = Date.now();
            IOE.toast(`🚀 [Tàu Vũ Trụ] Chọn đáp án #${winIdx + 1}: ${optObjs[winIdx].text}`, 1400);
            return true;
        } catch (e) {
            return false;
        } finally {
            if (uiRef) uiRef._yanzBusy = false;
        }
    }

    async function solveCocosMatchingPairs(scene) {
        if (!scene) return false;
        let matchCompRef = null;
        try {
            const cc = win.cc;
            const { gamePlayComp, matchComp } = inspectIoeGameComponents(scene);
            if (!matchComp || !matchComp.ctnCross || matchComp._yanzBusy) return false;
            matchCompRef = matchComp;
            matchCompRef._yanzBusy = true;
            const rootGame = matchComp.rootGame || gamePlayComp;
            if (rootGame?.isEndGame) return false;

            const cardNodes = (matchComp.ctnCross.children || []).filter(n => {
                if (!canTraverseNode(n)) return false;
                if (typeof n.opacity === 'number' && n.opacity <= 8) return false;
                const btn = typeof n.getComponent === 'function' ? ((cc?.Button && n.getComponent(cc.Button)) || n.getComponent('cc.Button')) : null;
                return !(btn && btn.interactable === false);
            });
            if (cardNodes.length < 2) return false;

            // If user had 1 card half-selected, clear it before pairing cleanly
            if (matchComp.selectCross1) {
                await clickCocosNode(matchComp.selectCross1);
                await IOE.delay?.(120);
            }

            const pairsToClick = [];
            const usedNodes = new WeakSet();
            const qList = matchComp.data?.game?.question || [];

            // Tier 0A: Direct matching ID / questId on card pairs (works for text, IPA, image & audio cards!)
            const idBuckets = new Map();
            for (const n of cardNodes) {
                const cid = n.dataAnswer?.id ?? n.dataAnswer?.questId ?? n.dataAnswer?.questionId;
                if (cid !== undefined && cid !== null && String(cid) !== '') {
                    const k = String(cid);
                    if (!idBuckets.has(k)) idBuckets.set(k, []);
                    idBuckets.get(k).push(n);
                }
            }
            for (const [k, pairNodes] of idBuckets.entries()) {
                if (pairNodes.length === 2 && !usedNodes.has(pairNodes[0]) && !usedNodes.has(pairNodes[1])) {
                    usedNodes.add(pairNodes[0]);
                    usedNodes.add(pairNodes[1]);
                    const l1 = String(pairNodes[0].dataAnswer?.content?.content ?? pairNodes[0].dataAnswer?.content ?? pairNodes[0].dataAnswer?.ans ?? k).trim();
                    const l2 = String(pairNodes[1].dataAnswer?.ans ?? pairNodes[1].dataAnswer?.content?.content ?? pairNodes[1].dataAnswer?.content ?? k).trim();
                    pairsToClick.push([pairNodes[0], pairNodes[1], `${l1} ↔ ${l2}`]);
                }
            }

            // Tier 0B (RAM / ClientData.AppModel exact pairs - supports text, IPA & image cards!)
            if (pairsToClick.length === 0 && (qList.length > 0 || typeof rootGame?.findQuestModel === 'function')) {
                const leftCards = cardNodes.filter(n => n.dataAnswer && (n.dataAnswer.content?.content || (typeof n.dataAnswer.content === 'string' && typeof n.dataAnswer.ans !== 'string')));
                for (const leftNode of leftCards) {
                    if (usedNodes.has(leftNode)) continue;
                    const i = String(leftNode.dataAnswer?.content?.content ?? leftNode.dataAnswer?.content ?? '').trim();
                    if (!i) continue;
                    const qModel = rootGame?.findQuestModel?.(i);
                    let targetAns = qModel?.answearArr?.[0]?.content;
                    if (!targetAns) {
                        const rawQ = qList.find(q => String(q.content?.content ?? q.content ?? '').trim() === i);
                        targetAns = rawQ?.ans?.[0]?.content ?? rawQ?.answearArr?.[0]?.content;
                    }
                    if (!targetAns) continue;
                    const targetNorm = String(targetAns).replace(/\.(PNG|JPG|JPEG|GIF)$/i, m => m.toLowerCase()).trim();

                    const rightNode = cardNodes.find(n => {
                        if (n === leftNode || usedNodes.has(n) || !n.dataAnswer) return false;
                        const a = typeof n.dataAnswer.ans === 'string' ? n.dataAnswer.ans : '';
                        const aNorm = a.replace(/\.(PNG|JPG|JPEG|GIF)$/i, m => m.toLowerCase()).trim();
                        return a && (a.trim() === String(targetAns).trim() || aNorm === targetNorm);
                    });
                    if (rightNode) {
                        usedNodes.add(leftNode);
                        usedNodes.add(rightNode);
                        pairsToClick.push([leftNode, rightNode, `${i} ↔ ${targetNorm}`]);
                    }
                }
            }

            // Tier 2 Fallback (AI Batch Pair Matching if dataAnswer RAM not bound; supports text & image cards)
            if (pairsToClick.length === 0) {
                const cardImgUrls = [];
                const cardsWithText = cardNodes.map(n => {
                    const txt = (getNodeText(n) || extractCocosTexts(n, 3).map(t => t.text).join(' ')).trim();
                    const rawImg = String(n.dataAnswer?.ans || n.dataAnswer?.content?.content || n.dataAnswer?.content || '').trim();
                    const imgUrl = /^https?:\/\/.+\.(png|jpe?g|gif|webp)(\?|$)/i.test(rawImg)
                        ? rawImg
                        : (!txt ? (extractSceneRemoteImageUrls(n, 5)[0] || '') : '');
                    const spriteClue = (!txt && !imgUrl) ? extractSceneSpriteClues(n, 4)[0] : '';
                    const label = txt || (imgUrl ? `[Image: ${imgUrl.split('/').pop()}]` : (spriteClue ? `[Image: ${spriteClue}]` : ''));
                    if (label) cardImgUrls.push(imgUrl || '');
                    return { node: n, text: label, imgUrl };
                }).filter(c => c.text);
                if (cardsWithText.length >= 2) {
                    const qPrompt = getNodeText(matchComp.txtQuestion?.node || matchComp.txtQuestion) || 'Match the exact pairs';
                    const optImgs = cardImgUrls.some(Boolean) ? cardImgUrls : [];
                    const meta = await IOE.question?.solveQuestion(null, qPrompt, cardsWithText.map(c => c.text), 'pairs', optImgs.length ? { optionImageUrls: optImgs } : null);
                    if (Array.isArray(meta?.pairs) && meta.pairs.length > 0 && typeof meta.pairs[0]?.[0] === 'number') {
                        for (const pair of meta.pairs) {
                            const cardA = cardsWithText[pair[0]];
                            const cardB = cardsWithText[pair[1]];
                            if (cardA && cardB && cardA !== cardB && !usedNodes.has(cardA.node) && !usedNodes.has(cardB.node)) {
                                usedNodes.add(cardA.node);
                                usedNodes.add(cardB.node);
                                pairsToClick.push([cardA.node, cardB.node, `${cardA.text} ↔ ${cardB.text}`]);
                            }
                        }
                    }
                    if (pairsToClick.length === 0) {
                        let pairsArr = null;
                        try { pairsArr = meta?.answer ? JSON.parse(meta.answer) : null; } catch (e) {}
                        if (Array.isArray(pairsArr)) {
                            for (const pair of pairsArr) {
                                if (!Array.isArray(pair) || pair.length < 2) continue;
                                const cardA = cardsWithText.find(c => !usedNodes.has(c.node) && c.text.toLowerCase() === String(pair[0]).trim().toLowerCase());
                                const cardB = cardsWithText.find(c => c !== cardA && !usedNodes.has(c.node) && c.text.toLowerCase() === String(pair[1]).trim().toLowerCase());
                                if (cardA && cardB) {
                                    usedNodes.add(cardA.node);
                                    usedNodes.add(cardB.node);
                                    pairsToClick.push([cardA.node, cardB.node, `${cardA.text} ↔ ${cardB.text}`]);
                                }
                            }
                        }
                    }
                }
            }

            if (pairsToClick.length === 0) return false;
            IOE.state.lastEngine = 'Cocos2d (Ghép Cặp)';
            const pacingOn = IOE.pacing?.isHumanPacingActive?.();
            const totalPairs = Math.max(qList.length || 0, pairsToClick.length);
            let solvedPairs = 0;
            for (let idx = 0; idx < pairsToClick.length; idx++) {
                const [n1, n2, label] = pairsToClick[idx];
                if (rootGame?.isEndGame) break;
                if (pacingOn) {
                    const pairBase = Math.max(800, Math.round((IOE.pacing?.getSolveDelayMs?.(false, false) || 2600) * 0.85));
                    if (idx === 0) {
                        IOE.state.lastPacingHeartbeat = Date.now();
                        await IOE.delay?.(Math.max(600, Math.round(pairBase * 0.7)));
                    } else {
                        IOE.state.lastPacingHeartbeat = Date.now();
                        await IOE.delay?.(pairBase);
                    }
                    if (idx === pairsToClick.length - 1 && IOE.pacing?.waitUntilMinElapsed) {
                        await IOE.pacing.waitUntilMinElapsed(IOE.pacing.getMinExamSeconds(totalPairs), 'đọc bài Ghép Cặp');
                    }
                }
                let waitMs = 0;
                while (matchComp.mask?.active && waitMs < 4000) {
                    await IOE.delay?.(80);
                    waitMs += 80;
                }
                if (typeof n1.opacity === 'number' && n1.opacity <= 8) continue;
                if (typeof n2.opacity === 'number' && n2.opacity <= 8) continue;
                await clickCocosNode(n1);
                if (IOE.pacing?.waitFillStep) await IOE.pacing.waitFillStep('pair');
                else await IOE.delay?.(pacingOn ? (380 + Math.floor(Math.random() * 260)) : 160);
                await clickCocosNode(n2);
                solvedPairs++;
                IOE.toast(`🧩 Ghép cặp (${solvedPairs}/${pairsToClick.length}): ${label}`, 1200);
                if (IOE.pacing?.waitFillStep) await IOE.pacing.waitFillStep('click');
                else await IOE.delay?.(pacingOn ? 450 : 260);
            }
            return solvedPairs > 0;
        } catch (e) {
            return false;
        } finally {
            if (matchCompRef) matchCompRef._yanzBusy = false;
        }
    }

    function alignReorderBlocks(wordBlocks, targetSentence, explicitOrder = null, exactChunks = null) {
        // 0. Direct exact-chunk match from live IOE orderTrue ground truth (zero string-slicing ambiguity!)
        if (Array.isArray(exactChunks) && exactChunks.length === wordBlocks.length) {
            const pool = wordBlocks.slice();
            const matched = [];
            const normChunk = (s) => decodeHtml(String(s || '')).replace(/\s+/g, ' ').trim();
            for (const ch of exactChunks) {
                const want = normChunk(ch);
                let idx = pool.findIndex(b => normChunk(b.text) === want);
                if (idx < 0) idx = pool.findIndex(b => normChunk(b.text).toLowerCase() === want.toLowerCase());
                if (idx < 0) {
                    const wantA = want.toLowerCase().replace(/[^a-z0-9'\s]/g, '').replace(/\s+/g, ' ').trim();
                    if (wantA) idx = pool.findIndex(b => normChunk(b.text).toLowerCase().replace(/[^a-z0-9'\s]/g, '').replace(/\s+/g, ' ').trim() === wantA);
                }
                if (idx >= 0) matched.push(pool.splice(idx, 1)[0]);
            }
            if (matched.length === wordBlocks.length) return matched;
        }

        // 1. Direct validated index permutation from AI
        if (Array.isArray(explicitOrder) && explicitOrder.length === wordBlocks.length) {
            const uniq = new Set(explicitOrder.map(Number));
            if (uniq.size === wordBlocks.length && [...uniq].every(n => Number.isInteger(n) && n >= 0 && n < wordBlocks.length)) {
                return explicitOrder.map(i => wordBlocks[Number(i)]);
            }
        }

        const normReo = s => decodeHtml(String(s || '')).toLowerCase()
            .replace(/[\u2018\u2019`]/g, "'")
            .replace(/[^a-z0-9\s']/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();

        const rawTarget = decodeHtml(String(targetSentence || '')).trim();
        const targetStartsUpper = /^[A-Z]/.test(rawTarget);
        const punctOnlyBlocks = [];
        const availableBlocks = [];
        for (const blk of wordBlocks) {
            if (!normReo(blk.text) && /^[.,!?;:]+$/.test(blk.text.trim())) {
                punctOnlyBlocks.push(blk);
            } else {
                availableBlocks.push(blk);
            }
        }

        const fullTarget = normReo(rawTarget);
        const clickOrder = [];
        let remaining = fullTarget;
        let missingInsertIdx = -1;

        const pickBestCaseIdx = (indices) => {
            if (indices.length <= 1) return indices[0] ?? -1;
            const atStart = clickOrder.length === 0;
            if (atStart && targetStartsUpper) {
                const capIdx = indices.find(i => /^[A-Z]/.test(String(availableBlocks[i]?.text || '').trim()));
                if (capIdx !== undefined) return capIdx;
            } else if (!atStart) {
                const lowIdx = indices.find(i => /^[a-z]/.test(String(availableBlocks[i]?.text || '').trim()));
                if (lowIdx !== undefined) return lowIdx;
            }
            return indices[0];
        };

        while (remaining.length > 0 && availableBlocks.length > 0) {
            remaining = remaining.trim();
            const exactHits = [];
            availableBlocks.forEach((block, i) => {
                const cb = normReo(block.text);
                if (cb && (remaining === cb || remaining.startsWith(cb + ' '))) exactHits.push(i);
            });
            let foundIdx = pickBestCaseIdx(exactHits);
            if (foundIdx < 0) {
                const prefixHits = [];
                availableBlocks.forEach((block, i) => {
                    const cb = normReo(block.text);
                    if (cb && remaining.startsWith(cb)) prefixHits.push(i);
                });
                foundIdx = pickBestCaseIdx(prefixHits);
            }
            if (foundIdx < 0) {
                let bestPos = Infinity, bestIdx = -1, bestLen = 0;
                availableBlocks.forEach((block, i) => {
                    const cb = normReo(block.text);
                    if (!cb) return;
                    const esc = cb.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                    const m = new RegExp(`(?:^|\\s)${esc}(?:\\s|$)`).exec(remaining);
                    const pos = m ? (m[0].startsWith(' ') ? m.index + 1 : m.index) : remaining.indexOf(cb);
                    if (pos >= 0 && (pos < bestPos || (pos === bestPos && cb.length > bestLen))) {
                        bestPos = pos; bestIdx = i; bestLen = cb.length;
                    }
                });
                if (bestIdx >= 0 && bestPos < 36) {
                    if (missingInsertIdx < 0) missingInsertIdx = clickOrder.length;
                    const chosen = availableBlocks.splice(bestIdx, 1)[0];
                    clickOrder.push(chosen);
                    remaining = remaining.slice(bestPos + bestLen).trim();
                    continue;
                }
                if (missingInsertIdx < 0) missingInsertIdx = clickOrder.length;
                remaining = remaining.replace(/^\S+\s*/, '');
                continue;
            }
            const chosen = availableBlocks.splice(foundIdx, 1)[0];
            const cb = normReo(chosen.text);
            clickOrder.push(chosen);
            remaining = remaining.slice(cb.length).trim();
        }

        if (availableBlocks.length === 1 && clickOrder.length >= 2) {
            const lastBlk = availableBlocks.pop();
            const idxAt = (missingInsertIdx >= 0 && missingInsertIdx <= clickOrder.length) ? missingInsertIdx : clickOrder.length;
            clickOrder.splice(idxAt, 0, lastBlk);
        }

        // Place standalone punctuation tiles (e.g. ",", ".", "?", "!") accurately according to rawTarget
        for (const pBlk of punctOnlyBlocks) {
            const ch = pBlk.text.trim();
            if (/^[.!?]$/.test(ch)) {
                clickOrder.push(pBlk);
            } else {
                const posInRaw = rawTarget.indexOf(ch);
                if (posInRaw > 0) {
                    const beforeNorm = normReo(rawTarget.slice(0, posInRaw));
                    let acc = '';
                    let insAt = clickOrder.length;
                    for (let i = 0; i < clickOrder.length; i++) {
                        acc = (acc + ' ' + normReo(clickOrder[i].text)).trim();
                        if (acc.length >= beforeNorm.length) { insAt = i + 1; break; }
                    }
                    clickOrder.splice(insAt, 0, pBlk);
                } else {
                    clickOrder.push(pBlk);
                }
            }
        }

        return clickOrder;
    }

    async function solveCocosWordReordering(scene) {
        if (!scene) return false;
        let lockTarget = null;
        try {
            const { width: W, height: H } = getLogicalCanvasSize();
            const { gamePlayComp, reorderComp, fixSentenceComp, matchComp, clozeComp, dienDoanVanComp, thiThuSceneComp, dialogueSortComp, coc3UiQuestComp, textComp } = inspectIoeGameComponents(scene);
            if (!reorderComp && (fixSentenceComp || matchComp || clozeComp || textComp || dienDoanVanComp || thiThuSceneComp || dialogueSortComp || coc3UiQuestComp)) return false;
            if (reorderComp && reorderComp._enableClick === false) return false;
            lockTarget = reorderComp || scene;
            if (lockTarget._yanzReoBusy) return false;
            lockTarget._yanzReoBusy = true;

            const clickables = findCocosClickables(scene);
            let wordBlocks = [];
            let answerBtn = gamePlayComp?.btnSubmit ? { node: gamePlayComp.btnSubmit.node || gamePlayComp.btnSubmit, text: 'ANSWER', name: 'btnSubmit' } : null;

            if (reorderComp && reorderComp.listText.length >= 2) {
                // Live Game11.listAnswer ALWAYS contains all slot nodes even when empty; only slots with dataTextCross are filled!
                const filledSlots = Array.isArray(reorderComp.listAnswer)
                    ? reorderComp.listAnswer.filter(s => s && (s.dataTextCross || (s.dataTextCross === undefined && getNodeText(s))))
                    : [];
                // Clear any dirty filled answer slots cleanly so we click full sentence in exact order
                if (filledSlots.length > 0) {
                    for (const slotNode of filledSlots) {
                        if (typeof reorderComp.resetAnswerCross === 'function') {
                            try { reorderComp.resetAnswerCross(slotNode); } catch (e) {}
                            await IOE.delay?.(80);
                        } else if (slotNode && typeof slotNode === 'object' && canTraverseNode(slotNode)) {
                            await clickCocosNode(slotNode);
                            await IOE.delay?.(120);
                        }
                    }
                }
                for (const tileNode of reorderComp.listText) {
                    if (!canTraverseNode(tileNode)) continue;
                    if (typeof tileNode.opacity === 'number' && tileNode.opacity <= 8) continue;
                    const txt = getNodeText(tileNode) || extractCocosTexts(tileNode, 4).map(x => x.text).join(' ');
                    if (txt.trim()) {
                        wordBlocks.push({ node: tileNode, text: txt.trim(), name: tileNode.name || '' });
                    }
                }
                if (wordBlocks.length < reorderComp.listText.length) return false;
            } else {
                const sceneHasLongPassage = extractCocosTexts(scene).some(x => x.text.length > 90);
                if (sceneHasLongPassage) return false;
                const lowerClickTexts = clickables.map(c => (c.text || '').trim().toLowerCase());
                if (lowerClickTexts.includes('true') && lowerClickTexts.includes('false')) return false;

                for (const c of clickables) {
                    const nl = (c.name || '').toLowerCase();
                    const t = (c.text || '').trim();
                    const tl = t.toLowerCase();
                    if (c.worldX > W * 0.72 && c.worldY > H * 0.65) continue;
                    if (nl.includes('submit') || nl.includes('answer') || nl.includes('traloi') || tl === 'answer' || tl === 'trả lời' || tl === 'nộp bài' || tl === 'submit') {
                        if (!answerBtn) answerBtn = c;
                        continue;
                    }
                    if (!t || /^\d{1,2}$/.test(t) || /^\d+\s+\d+$/.test(t)) continue;
                    if (isAncestorNamed(c.node, /ctnAnwser|ctnAnswer|profile|header/i)) continue;
                    if (typeof c.node?.opacity === 'number' && c.node.opacity <= 8) continue;
                    if (t.length > 0 && t.length < 48 && !isHudChromeText(t) && !/^(ok|start|close|back|reset|sound|skip|replay|score|round:.*|true|false)$/i.test(tl) && !/^[A-D][.:)]/i.test(t)) {
                        wordBlocks.push(c);
                    }
                }
            }

            const minBlocks = reorderComp ? 2 : 4;
            if (wordBlocks.length < minBlocks) return false;
            const looksLikeMC = wordBlocks.every(w => /^[A-D][.:)]/i.test(w.text));
            if (looksLikeMC) return false;

            const words = wordBlocks.map(b => b.text.trim());
            const texts = extractCocosTexts(scene)
                .filter(x => !(x.worldX > W * 0.72 && x.worldY > H * 0.65))
                .map(x => x.text.trim())
                .filter(t => !words.includes(t) && !isHudChromeText(t) && !/^(id:|round:|score|\d+(\.\d+)?)$/i.test(t));
            const stem = texts.join(' ');
            let appModelQuestId = null;
            try {
                if (typeof win.__require === 'function' && typeof gamePlayComp?.currentQuestIdx === 'number') {
                    const cd = win.__require('ClientData');
                    const am = cd?.default?.AppModel || cd?.AppModel;
                    const curQ = am?.game?.questionArr?.[gamePlayComp.currentQuestIdx] || am?.game?.question?.[gamePlayComp.currentQuestIdx];
                    appModelQuestId = curQ?.questionId ?? curQ?.id ?? null;
                }
            } catch (e) {}
            const reorderQId = reorderComp?.questionId ?? reorderComp?.data?.id ?? gamePlayComp?.currentQuest?.id ?? appModelQuestId ?? null;
            const promptContext = `Arrange words: ${words.join(' | ')}${stem ? ' (' + stem + ')' : ''}`;
            const meta = await IOE.question?.solveQuestion(reorderQId, promptContext, words, 'reorder');
            if (!meta || !meta.answer) return false;

            const clickOrder = alignReorderBlocks(wordBlocks, meta.answer, meta.order, meta.chunks);
            if (clickOrder.length < Math.max(minBlocks, wordBlocks.length)) {
                IOE.toast(`⚠️ Chưa ghép đủ từ (${clickOrder.length}/${wordBlocks.length}) — tạm dừng nộp để tránh sót!`, 2000);
                return false;
            }
            const totalReorderQ = IOE.state?.totalExamQuestions || gamePlayComp?.quest?.data?.questionArr?.length || 10;
            const curKey = `${promptContext.slice(0, 64)}`;
            if (IOE.state.currentQuestKey !== curKey) {
                IOE.state.currentQuestKey = curKey;
                IOE.state.questStartedAt = Date.now();
            }
            const pacingOn = IOE.pacing?.isHumanPacingActive?.();
            // Verify every block is still on screen before clicking sequence
            if (!clickOrder.every(b => b?.node && canTraverseNode(b.node))) return false;
            for (const block of clickOrder) {
                await clickCocosNode(block.node);
                if (IOE.pacing?.waitFillStep) await IOE.pacing.waitFillStep('tile');
                else await IOE.delay?.(pacingOn ? (340 + Math.floor(Math.random() * 220)) : 240);
                // If this exact tile didn't register yet in Cocos animation, retry IT in-place (NEVER append out of order at the end!)
                if (reorderComp?.listText?.length) {
                    for (let retry = 0; retry < 2 && canTraverseNode(block.node) && (typeof block.node.opacity !== 'number' || block.node.opacity > 10); retry++) {
                        await IOE.delay?.(160);
                        await clickCocosNode(block.node);
                        await IOE.delay?.(180);
                    }
                }
            }
            if (reorderComp?.listText?.length) {
                const unplaced = reorderComp.listText.filter(t => canTraverseNode(t) && (typeof t.opacity !== 'number' || t.opacity > 10));
                if (unplaced.length > 0 || (typeof reorderComp.isAnswerAll === 'function' && !reorderComp.isAnswerAll())) {
                    IOE.toast('⚠️ Còn ô từ chưa lên khung đúng vị trí — tạm hoãn nhấn Submit!', 1800);
                    return false;
                }
                if (typeof reorderComp.getSubmit === 'function') {
                    try {
                        const placedArr = reorderComp.getSubmit();
                        const expectedArr = clickOrder.map(b => b.text.trim());
                        if (Array.isArray(placedArr) && placedArr.length === expectedArr.length) {
                            const normSeq = (arr) => arr.map(s => decodeHtml(String(s || '')).replace(/\s+/g, ' ').trim().toLowerCase()).join('|');
                            if (normSeq(placedArr) !== normSeq(expectedArr)) {
                                IOE.toast('⚠️ Thứ tự trên khung chưa khớp — đang xếp lại!', 1600);
                                return false;
                            }
                        }
                    } catch (e) {}
                }
            }
            if (pacingOn && IOE.pacing?.waitQuestionReadTime) {
                await IOE.pacing.waitQuestionReadTime(3000, false);
                if (typeof gamePlayComp?.currentQuestIdx === 'number' && gamePlayComp.currentQuestIdx >= totalReorderQ - 1 && IOE.pacing?.waitUntilMinElapsed) {
                    await IOE.pacing.waitUntilMinElapsed(IOE.pacing.getMinExamSeconds(totalReorderQ), 'nộp bài cuối');
                }
            }
            if (answerBtn?.node && clickOrder.length >= wordBlocks.length) {
                if (IOE.pacing?.waitFillStep) await IOE.pacing.waitFillStep('submit');
                else await IOE.delay?.(320);
                await clickCocosNode(answerBtn.node);
            }
            IOE.state.lastAnsweredQuestKey = curKey;
            IOE.state.lastAnsweredAt = Date.now();
            IOE.toast(`🧩 Đã ghép ${clickOrder.length} khối từ!`, 1500);
            return true;
        } catch (e) {
            return false;
        } finally {
            if (lockTarget) lockTarget._yanzReoBusy = false;
        }
    }

    /* ================= 4. CREATEJS / ADOBE ANIMATE ENGINE ================= */
    function isCreateJSVisible(obj) {
        if (!obj) return false;
        if (obj.visible === false) return false;
        if (typeof obj.alpha === 'number' && obj.alpha <= 0.05) return false;
        return true;
    }

    function extractCreateJSData(root) {
        const texts = [];
        const clickables = [];
        const seen = new WeakSet();

        function walk(obj, depth = 0) {
            if (!obj || depth > 14 || !isCreateJSVisible(obj) || seen.has(obj)) return;
            seen.add(obj);

            if (typeof obj.text === 'string' && obj.text.trim()) {
                let gx = obj.x || 0, gy = obj.y || 0;
                try {
                    if (typeof obj.localToGlobal === 'function') {
                        const gp = obj.localToGlobal(0, 0);
                        gx = gp.x; gy = gp.y;
                    }
                } catch (e) {}
                texts.push({ obj, text: obj.text.trim(), x: gx, y: gy });
            }

            const hasListener = !!(obj._listeners?.click || obj._listeners?.mousedown || obj.cursor === 'pointer');
            const nameLower = (obj.name || '').toLowerCase();
            const isNamedBtn = /(btn|opt|choice|ans|item|next|submit|start|ok)/.test(nameLower);
            if (obj.mouseEnabled !== false && (hasListener || isNamedBtn) && obj.children) {
                const subTexts = [];
                (obj.children || []).forEach(c => {
                    if (isCreateJSVisible(c) && typeof c.text === 'string' && c.text.trim()) subTexts.push(c.text.trim());
                });
                const label = subTexts.join(' ').trim();
                let gx = obj.x || 0, gy = obj.y || 0;
                try {
                    if (typeof obj.localToGlobal === 'function') {
                        const gp = obj.localToGlobal(0, 0);
                        gx = gp.x; gy = gp.y;
                    }
                } catch (e) {}
                if (label || isNamedBtn) {
                    clickables.push({ obj, text: label, x: gx, y: gy, name: obj.name || '' });
                }
            }

            if (Array.isArray(obj.children)) {
                for (const ch of obj.children) walk(ch, depth + 1);
            }
        }

        walk(root, 0);
        return { texts, clickables };
    }

    function clickCreateJSObj(item, canvas) {
        if (!item?.obj) return false;
        try {
            const obj = item.obj;
            if (typeof obj.dispatchEvent === 'function') {
                obj.dispatchEvent('mousedown');
                obj.dispatchEvent('pressup');
                obj.dispatchEvent('click');
            }
            if (canvas && (canvas.width || 1) > 0) {
                const rect = canvas.getBoundingClientRect();
                const cx = rect.left + (item.x / canvas.width) * rect.width;
                const cy = rect.top + (item.y / canvas.height) * rect.height;
                dispatchCanvasClick(canvas, cx, cy);
            }
            return true;
        } catch (e) {
            return false;
        }
    }

    async function solveCreateJSGame() {
        const stage = win.stage || win.exportRoot?.stage || null;
        const root = win.exportRoot || stage;
        if (!root) return false;
        IOE.state.lastEngine = 'CreateJS / Animate';

        const canvas = getCanvasEl();
        const { texts, clickables } = extractCreateJSData(root);
        if (texts.length === 0 && clickables.length === 0) return false;

        // Filter non-chrome texts
        const btnTextSet = new Set(clickables.map(c => c.text).filter(Boolean));
        const optionBtns = clickables.filter(c => c.text && !/^(score|time|sound|mute|back|exit|\d+:\d+)$/i.test(c.text));
        const optStrings = optionBtns.map(c => c.text);
        const stemParts = texts
            .map(t => t.text)
            .filter(t => !btnTextSet.has(t) && !/^(score|điểm|time|0?\d:\d\d|\d+\/\d+)$/i.test(t));

        const qText = (stemParts.length ? stemParts : texts.map(t => t.text)).join(' ').trim();
        if (!qText) return false;

        const meta = await IOE.question?.solveQuestion(null, qText, optStrings);
        if (!meta?.answer) return false;

        if (optionBtns.length > 0) {
            const matched = matchCocosButton(optionBtns, meta.answer);
            if (matched && clickCreateJSObj(matched, canvas)) {
                IOE.toast(`⚡ [CreateJS] Chọn: ${matched.text || meta.answer}`, 1400);
                return true;
            }
        }
        typeCanvasString(String(meta.answer));
        return true;
    }

    /* ================= 5. UNIFIED CANVAS SOLVER ================= */
    function isHudChromeText(t) {
        const s = String(t || '').trim();
        return /^(score|điểm|time|timer|thời gian|\d{1,2}:\d{2}|câu\s*\d+(\/\d+)?|question\s*\d+(\/\d+)?|\d+\/\d+)$/i.test(s);
    }

    function isChromeControlButton(c) {
        const nl = (c?.name || '').toLowerCase();
        const t = (c?.text || '').trim().toLowerCase();
        if (!t && /(sound|audio|mute|music|speaker|close|exit|back|home|help|guide|setting|full|screen|replay|hint|scroll)/i.test(nl)) return true;
        if (/^(sound|mute|âm thanh|thoát|exit|back|quay lại|hướng dẫn|help|close|x|\?)$/i.test(t)) return true;
        return false;
    }

    async function fillCanvasAnswer(ansStr) {
        const clean = String(ansStr || '').trim();
        if (!clean) return false;
        const cocosScene = getCocosScene();
        if (cocosScene) {
            const { gamePlayComp, textComp, dienDoanVanComp, thiThuSceneComp, coc3UiQuestComp } = inspectIoeGameComponents(cocosScene);
            const cc = win.cc;

            // 1. DienDoanVan multi/single EditBox quick-fill
            if (dienDoanVanComp && Array.isArray(dienDoanVanComp.results) && dienDoanVanComp.results.length > 0) {
                const boxes = dienDoanVanComp.results.map(rNode => ({
                    node: rNode,
                    eb: findComp(rNode, cc?.EditBox, 'cc.EditBox') || (typeof rNode?.maxLength === 'number' ? rNode : null)
                })).filter(b => b.eb);
                if (boxes.length > 0) {
                    const lens = boxes.map(b => Number(b.eb.maxLength || 0));
                    const rawQ = String(dienDoanVanComp.questData || textComp?.questionModel?.questionDescription?.content || textComp?.questionModel?.questionContent?.content || '');
                    const parts = IOE.question?.splitMultiBlankString ? IOE.question.splitMultiBlankString(clean, boxes.length) : clean.split('|');
                    const vals = IOE.question?.alignMultiBlanks ? IOE.question.alignMultiBlanks(rawQ, parts, lens) : parts;
                    for (let i = 0; i < boxes.length; i++) {
                        populateCocosEditBox(boxes[i].node, boxes[i].eb, vals[i] ?? '');
                    }
                    if (textComp && typeof textComp.inputTxt === 'string') textComp.inputTxt = vals.join('');
                    const submitBtnComp = textComp?.buttons?.find?.(b => b.btnIdx === 6 && b.node && canTraverseNode(b.node));
                    if (submitBtnComp?.node) await clickCocosNode(submitBtnComp.node);
                    else if (typeof textComp?.onKeyEnterPress === 'function') textComp.onKeyEnterPress();
                    return true;
                }
            }

            // 2. Thi Thu Scene quick-fill
            if (thiThuSceneComp?.nQA?.active && !thiThuSceneComp.wait && !thiThuSceneComp.end) {
                if (thiThuSceneComp.nFill?.active && Array.isArray(thiThuSceneComp.arrEB)) {
                    const dataFill = Array.isArray(thiThuSceneComp.dataFill) ? thiThuSceneComp.dataFill : [];
                    const ebs = dataFill.length > 0 ? thiThuSceneComp.arrEB.slice(0, dataFill.length) : thiThuSceneComp.arrEB.filter(e => e && (!e.node || e.node.x < 1000));
                    const lens = ebs.map((eb, i) => Number(dataFill[i]?.length || eb.maxLength || 0));
                    const parts = IOE.question?.splitMultiBlankString ? IOE.question.splitMultiBlankString(clean, ebs.length) : clean.split('|');
                    const vals = IOE.question?.alignMultiBlanks ? IOE.question.alignMultiBlanks(thiThuSceneComp.txtQ?.string || '', parts, lens) : parts;
                    if (!Array.isArray(thiThuSceneComp.myAns) || thiThuSceneComp.myAns.length < ebs.length) thiThuSceneComp.myAns = new Array(ebs.length).fill('');
                    for (let i = 0; i < ebs.length; i++) {
                        if (ebs[i].index === undefined) ebs[i].index = i;
                        populateCocosEditBox(ebs[i].node, ebs[i], vals[i] ?? '');
                        if (typeof thiThuSceneComp.onEbChange === 'function') thiThuSceneComp.onEbChange(vals[i] ?? '', ebs[i]);
                        else thiThuSceneComp.myAns[i] = vals[i] ?? '';
                    }
                    thiThuSceneComp.onClickAnswerFill?.();
                    return true;
                }
                if (thiThuSceneComp.nABCD?.active && Array.isArray(thiThuSceneComp.arrBtnABCD)) {
                    const q = thiThuSceneComp.gameData?.question?.[thiThuSceneComp.t];
                    const opts = (q?.ans || []).map((a, idx) => ({ idx, raw: String(a.content || ''), text: stripOptPrefix(String(a.content || '')), btnNode: thiThuSceneComp.arrBtnABCD[idx] }));
                    const m = matchCocosButton(opts, clean);
                    if (m) {
                        const tgt = m.btnNode || { value: m.raw };
                        if (tgt.value === undefined) tgt.value = m.raw;
                        thiThuSceneComp.onClickABCD?.({ currentTarget: tgt });
                        return true;
                    }
                }
            }

            // 3. Cocos 3.x UIQuestionComponent quick-fill
            if (coc3UiQuestComp?.currentQuestion && Array.isArray(coc3UiQuestComp.currentQuestion.ans)) {
                const opts = coc3UiQuestComp.currentQuestion.ans.map((a, idx) => ({ idx, raw: String(a?.content || ''), text: stripOptPrefix(String(a?.content || '')) }));
                const m = matchCocosButton(opts, clean);
                if (m) {
                    coc3UiQuestComp.onSelectAnswer(m.raw, m.idx);
                    return true;
                }
            }

            const maxInput = Number(textComp?.questionModel?.questionContent?.maxInput || 0);
            if (typeof textComp?.inputTxt === 'string' && (maxInput > 0 || !textComp.buttons?.some(b => b?.btnIdx !== 6 && (b.btnTxt || b.btnContent)))) {
                const rawQ = String(textComp.questionModel?.questionContent?.content || '');
                const finalTyped = maxInput > 0
                    ? (IOE.question?.extractMissingLetters ? IOE.question.extractMissingLetters(rawQ, clean, maxInput) : clean.slice(0, maxInput))
                    : clean;
                textComp.inputTxt = finalTyped;
                try { textComp.updateQuestContent?.(); } catch (e) {}
                const submitBtnComp = textComp.buttons?.find?.(b => b.btnIdx === 6 && b.node && canTraverseNode(b.node));
                if (submitBtnComp?.node) await clickCocosNode(submitBtnComp.node);
                else if (typeof textComp.onKeyEnterPress === 'function') textComp.onKeyEnterPress();
                return true;
            }
            const clickables = findCocosClickables(cocosScene).filter(c => !isChromeControlButton(c));
            const matched = matchCocosButton(clickables, clean);
            if (matched) {
                await clickCocosNode(matched.node);
                return true;
            }
            if (cc?.EditBox) {
                let filledEb = false;
                (function fillEB(n) {
                    if (!n || !canTraverseNode(n)) return;
                    const eb = typeof n.getComponent === 'function' ? (n.getComponent(cc.EditBox) || n.getComponent('cc.EditBox')) : null;
                    if (eb) {
                        populateCocosEditBox(n, eb, clean);
                        filledEb = true;
                    }
                    const ch = (typeof n.getChildren === 'function' ? n.getChildren() : n.children) || [];
                    ch.forEach(fillEB);
                })(cocosScene);
                if (filledEb) return true;
            }
        }
        return typeCanvasString(clean);
    }

    let _canvasSolveBusy = false;
    let _canvasSolveStartedAt = 0;

    async function solveCanvasGame(forceRun = false) {
        if (!isLicensed()) return false;
        const lastHb = Math.max(_canvasSolveStartedAt, IOE.state?.lastPacingHeartbeat || 0);
        if (_canvasSolveBusy && (Date.now() - lastHb < 45000)) return false;
        _canvasSolveBusy = true;
        _canvasSolveStartedAt = Date.now();
        try {
        try { IOE.question?.scanCocosMemoryForAnswers?.(); } catch (e) {}

        const cocosScene = getCocosScene();
        if (cocosScene) {
            const clickables = findCocosClickables(cocosScene);
            const nonChromeClickables = clickables.filter(c => !isChromeControlButton(c));

            // Recover cleanly if a blocking validation or startup notice popup is shown on screen
            const modalTexts = extractCocosTexts(cocosScene).map(t => t.text).join(' ');
            const isBlockingNoticePopup =
                /(bạn chưa chọn hết|chọn hết các từ|vui lòng nhập đủ số ký tự|bạn cần điền hết các chỗ trống|bạn cần sắp xếp hết các câu trả lời)/i.test(modalTexts) ||
                (/(khuyến cáo|máy tính cá nhân|đảm bảo thị lực)/i.test(modalTexts) && !/(kết quả|tổng điểm|hết giờ|chúc mừng|đăng nhập lại)/i.test(modalTexts));
            if (isBlockingNoticePopup) {
                const okBtn = clickables.find(c =>
                    /^(ok|đồng ý|tiếp tục|đóng)$/i.test((c.text || '').trim()) ||
                    /^(btn[_-]?ok|btn[_-]?confirm|ok|confirm|btn[_-]?close|btncontinue)$/i.test((c.name || '').trim())
                );
                if (okBtn) {
                    await clickCocosNode(okBtn.node);
                    await IOE.delay?.(400);
                    return true;
                }
            }

            const {
                gamePlayComp,
                reorderComp,
                fixSentenceComp,
                matchComp,
                clozeComp,
                dienDoanVanComp,
                thiThuSceneComp,
                dialogueSortComp,
                coc3UiQuestComp,
                textComp,
                nextBtnComp,
                startBtnNode,
                startBtnComp
            } = inspectIoeGameComponents(cocosScene);

            // Auto-confirm "Bạn có chắc chắn muốn nộp bài không?" popup ONLY for completed Cloze exams (never incomplete exams)
            if (/bạn có chắc chắn muốn nộp bài không/i.test(modalTexts) && !/chưa trả lời hết/i.test(modalTexts) && gamePlayComp?.isAnswerAllQuest === true) {
                const confirmBtn = clickables.find(c => /^(nameSubmit|btn_confirm_submit)$/i.test((c.name || '').trim()));
                if (confirmBtn) {
                    await clickCocosNode(confirmBtn.node);
                    await IOE.delay?.(400);
                    return true;
                }
            }

            const hasActiveThiThu = !!(thiThuSceneComp?.nQA?.active && !thiThuSceneComp.end);
            const hasActiveDialogue = !!(dialogueSortComp && ((dialogueSortComp.nQA?.active && !dialogueSortComp.end) || dialogueSortComp.nMenu?.active));
            const hasActiveCoc3 = !!(coc3UiQuestComp?.currentQuestion && coc3UiQuestComp.nodeContainerQuestion?.active !== false && !coc3UiQuestComp.nodeBad?.active && !coc3UiQuestComp.nodeGood?.active && !coc3UiQuestComp.nodePerfect?.active);
            const hasActiveDdv = !!(dienDoanVanComp && Array.isArray(dienDoanVanComp.results) && dienDoanVanComp.results.length > 0 && (!dienDoanVanComp.node || canTraverseNode(dienDoanVanComp.node)) && (!textComp || textComp.canClick !== false));

            // Only auto-press OK / Start / StarGameButton if it's an intro/transition screen (no active question component)
            if (!reorderComp && !fixSentenceComp && !matchComp && !clozeComp && !hasActiveDdv && !hasActiveThiThu && !hasActiveDialogue && !hasActiveCoc3 && (!textComp || textComp.canClick === false)) {
                if (startBtnNode && canTraverseNode(startBtnNode)) {
                    await clickCocosNode(startBtnNode);
                    await IOE.delay?.(220);
                    if (startBtnComp && typeof startBtnComp.onStartGame === 'function' && canTraverseNode(startBtnNode)) {
                        try { startBtnComp.onStartGame(); } catch (e) {}
                    }
                    IOE.toast('🚀 Bắt đầu màn Cocos2d!', 1100);
                    await IOE.delay?.(500);
                    return true;
                }
                if (nonChromeClickables.length > 0 && nonChromeClickables.length <= 3) {
                    const hasOptNamedBtn = nonChromeClickables.some(c => /(opt|choice|ans|item|btn_?[a-d])/i.test(c.name || ''));
                    const hasQuestionStem = nonChromeClickables.length >= 2 && /[?]|_{2,}|\b(what|when|where|which|who|why|how|choose|select|complete|listen)\b/i.test(modalTexts);
                    if (!hasOptNamedBtn && !hasQuestionStem) {
                        for (const c of nonChromeClickables) {
                            const tl = c.text.toLowerCase();
                            if (/^(ok|start|play|bắt đầu|chơi ngay|vào chơi|làm bài|tiếp tục|tiếp theo|câu tiếp|câu tiếp theo|next|continue)$/.test(tl)) {
                                await clickCocosNode(c.node);
                                IOE.toast('🚀 Tiếp tục màn Cocos2d!', 1100);
                                await IOE.delay?.(700);
                                return true;
                            }
                        }
                    }
                }
            }

            // 0A. Dialogue / Vertical Sentence Sort ("lam-bai/game11")
            if (await solveCocosDialogueSort(cocosScene, forceRun)) return true;

            // 0B. Thi Thử / Official 200-question Exam ("lam-bai/thi-thu")
            if (await solveCocosThiThu(cocosScene, forceRun)) return true;

            // 0C. Cocos Creator 3.x UIQuestionComponent ("lam-bai/tau-vu-tru")
            if (await solveCocos3UIQuestion(cocosScene, forceRun)) return true;

            // 0D. DienDoanVan Multi/Single EditBox ("hanh-tinh-tim", "dao-kho-bau", "cuoc-dua-ky-thu")
            if (await solveCocosDienDoanVan(cocosScene, forceRun)) return true;

            // 1. Cloze Passage ("Lâu đài trên mây")
            if (await solveCocosClozePassage(cocosScene)) return true;

            // 1B. Matching Pairs ("Ghép Cặp" / Game12)
            if (await solveCocosMatchingPairs(cocosScene)) return true;

            // 1C. Image-Word Matching ("FixSentence")
            if (await solveCocosFixSentence(cocosScene, forceRun)) return true;

            // 2. Word Reordering ("Bạch tuộc thu ngọc" / Game11)
            if (await solveCocosWordReordering(cocosScene)) return true;

            // 3. Multiple Choice / True-False / Reading Comprehension / Fill-in-the-blank
            const { width: W, height: H } = getLogicalCanvasSize();
            if (textComp && textComp.canClick === false) {
                const nextNode = nextBtnComp?.node || nextBtnComp;
                if (nextNode && canTraverseNode(nextNode)) {
                    await clickCocosNode(nextNode);
                    await IOE.delay?.(500);
                    return true;
                }
                return false;
            }

            const cocosTexts = extractCocosTexts(cocosScene);
            if (cocosTexts.length > 0 || textComp) {
                const tabBtns = [];
                let separateSubmitNode = gamePlayComp?.btnSubmit?.node || gamePlayComp?.btnSubmit || null;
                let separateNextNode = nextBtnComp?.node || nextBtnComp || null;
                let optBtns = [];

                for (const c of clickables) {
                    if (c.worldX > W * 0.72 && c.worldY > H * 0.65) continue;
                    const t = (c.text || '').trim();
                    const nl = (c.name || '').toLowerCase();
                    if (!t) continue;
                    const isLikelyTab = /^\d{1,2}$/.test(t) && (c.worldY > H * 0.60 || c.worldY < H * 0.22 || /(apple|tab|quest|cau|num)/i.test(nl));
                    if (isLikelyTab) {
                        const num = parseInt(t, 10);
                        if (num >= 1 && num <= 20 && !tabBtns.some(x => x.num === num)) {
                            tabBtns.push({ num, node: c.node, worldX: c.worldX });
                        }
                        continue;
                    }
                    if (/^(nộp bài|trả lời|xác nhận|submit|answer)$/i.test(t) || /(submit|btnanswer)/.test(nl)) {
                        if (!separateSubmitNode) separateSubmitNode = c.node;
                        continue;
                    }
                    if (/^(tiếp tục|câu tiếp|câu tiếp theo|câu sau|next question|continue)$/i.test(t) || /(btnnext|nextbtn|continue)/i.test(nl)) {
                        if (!separateNextNode) separateNextNode = c.node;
                        continue;
                    }
                    if (isHudChromeText(t) || /^\d+\s+\d+$/.test(t) || /(skip|close|sound|back|reset|hint|scroll)/.test(nl)) continue;
                    if (/^(tiếp tục|bỏ qua|nghe lại|score)$/i.test(t)) continue;
                    // Only filter ambiguous English words ("next", "ok", "start") or numbers when node name indicates chrome, NOT an option button
                    const looksLikeOptNode = /(opt|choice|ans|item|btn_?[a-d0-4]|cau)/i.test(nl);
                    if (!looksLikeOptNode && (/^(next|ok|start)$/i.test(t) || (/(next|ok|start|timer|score)/i.test(nl) && /^\d+(\.\d+)?$/.test(t)))) {
                        if (/^next$/i.test(t) && !separateNextNode) separateNextNode = c.node;
                        continue;
                    }
                    optBtns.push({ ...c, rawText: getNodeRawText(c.node) || c.text });
                }
                tabBtns.sort((a, b) => a.num - b.num);

                const qModel = textComp?.questionModel;
                let optionImageUrls = [];
                if (textComp?.buttons?.length) {
                    const activeBtns = textComp.buttons.filter(b => b?.node && canTraverseNode(b.node) && b.btnIdx !== 6);
                    const ownPlainTexts = activeBtns.map(b => decodeHtml(String(b.btnTxt || b.btnContent || getNodeRawText(b.node) || '').replace(/<[^>]+>/g, '')).trim());
                    const hasRealNonTfText = ownPlainTexts.some(t => t && !/^(true|false|đúng|sai|yes|no|t|f)$/i.test(t));
                    const isTfButtons = qModel?.questionType === 1 || (
                        activeBtns.length === 2 &&
                        activeBtns.every(b => b.btnIdx === 0 || b.btnIdx === 1) &&
                        !hasRealNonTfText
                    );
                    const modelAnsArr = Array.isArray(qModel?.answearArr) ? qModel.answearArr : [];
                    const compBtns = activeBtns
                        .map((b, idx) => {
                            if (isTfButtons && (b.btnIdx === 0 || b.btnIdx === 1)) {
                                const tfTxt = b.btnIdx === 1 ? 'True' : 'False';
                                return { node: b.node, text: tfTxt, rawText: tfTxt, btnComp: b, name: b.node.name || '' };
                            }
                            // Read button's OWN text FIRST so shuffled textComp.buttons never click the wrong button!
                            const ownRaw = String(b.btnTxt || b.btnContent || getNodeRawText(b.node) || '').trim();
                            const ownPlain = decodeHtml(ownRaw.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
                            let matchedModelAns = null;
                            if (ownPlain && modelAnsArr.length > 0) {
                                const ownLower = stripOptPrefix(ownPlain).toLowerCase();
                                matchedModelAns = modelAnsArr.find(a =>
                                    a && !a.hasImage && a.content &&
                                    stripOptPrefix(decodeHtml(String(a.content).replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()).toLowerCase() === ownLower
                                ) || null;
                            }
                            const fallbackModelAns = !ownPlain ? modelAnsArr[idx] : null;
                            // Preserve <u> / <color> emphasis from matched answearArr entry when button's own text lacks markup
                            const rawOpt = String(
                                (matchedModelAns && /<(u|color)/i.test(String(matchedModelAns.content || '')) && !/<(u|color)/i.test(ownRaw) ? matchedModelAns.content : '') ||
                                ownRaw ||
                                (fallbackModelAns && !fallbackModelAns.hasImage && fallbackModelAns.content) ||
                                ''
                            ).trim();
                            let txt = decodeHtml(rawOpt.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
                            const imgUrl = String(b.btnUrl || (fallbackModelAns?.hasImage ? fallbackModelAns.content : '') || (matchedModelAns?.hasImage ? matchedModelAns.content : '') || '').trim();
                            if (imgUrl) {
                                optionImageUrls[idx] = imgUrl;
                                if (!txt) txt = `[Image: ${imgUrl.split('/').pop()}]`;
                            }
                            return { node: b.node, text: txt, rawText: rawOpt || txt, btnComp: b, name: b.node.name || '' };
                        })
                        .filter(b => b.text);
                    if (compBtns.length >= 2) optBtns = compBtns;
                    optionImageUrls = optionImageUrls.filter(Boolean);
                }

                const optSet = new Set(optBtns.map(b => b.text.trim()));
                const tabNumSet = new Set(tabBtns.map(t => String(t.num)));
                const stemTexts = [];
                for (const x of cocosTexts) {
                    if (x.worldX > W * 0.72 && x.worldY > H * 0.65) continue;
                    const t = x.text.trim();
                    if (!t || isHudChromeText(t) || optSet.has(t) || tabNumSet.has(t)) continue;
                    if (/^(id:|round:|score|submit|answer|\d+\s+\d+|\d+(\.\d+)?)$/i.test(t)) continue;
                    if (!stemTexts.includes(t)) stemTexts.push(t);
                }

                const descPart = qModel?.questionDescription;
                const contPart = qModel?.questionContent;
                const isUrlStr = (s) => /^https?:\/\//i.test(String(s || '').trim());
                const isAudioUrlStr = (s) => /\.(mp3|wav|ogg|m4a)(\?|$)/i.test(String(s || '').trim());
                const isImgUrlStr = (s) => /\.(png|jpe?g|gif|webp)(\?|$)/i.test(String(s || '').trim());
                const fmtEmph = IOE.question?.preserveEmphasisText || ((s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
                const modelText = [
                    (descPart && !descPart.hasAudio && !descPart.hasImage && !isUrlStr(descPart.content)) ? fmtEmph(descPart.content) : '',
                    (contPart && !contPart.hasAudio && !contPart.hasImage && !isUrlStr(contPart.content)) ? fmtEmph(contPart.content) : ''
                ].filter(Boolean).join('\n').trim();

                const qModelHasAudio = !!(descPart?.hasAudio || contPart?.hasAudio || isAudioUrlStr(descPart?.content) || isAudioUrlStr(contPart?.content) || qModel?.sound || qModel?.audioUrl);
                const qModelHasImage = !!(descPart?.hasImage || contPart?.hasImage || isImgUrlStr(descPart?.content) || isImgUrlStr(contPart?.content) || qModel?.imageUrl);
                let audioUrl = String(
                    ((descPart?.hasAudio || isAudioUrlStr(descPart?.content)) && descPart.content) ||
                    ((contPart?.hasAudio || isAudioUrlStr(contPart?.content)) && contPart.content) ||
                    qModel?.sound ||
                    qModel?.audioUrl ||
                    ((!qModel || qModelHasAudio) ? (textComp?.remoteSound || gamePlayComp?.remoteSound || '') : '')
                ).replace(/\.MP3$/i, '.mp3').trim();
                let imageUrl = String(
                    ((descPart?.hasImage || isImgUrlStr(descPart?.content)) && descPart.content) ||
                    ((contPart?.hasImage || isImgUrlStr(contPart?.content)) && contPart.content) ||
                    qModel?.imageUrl ||
                    ((!qModel || qModelHasImage) ? (textComp?.imageUrl || '') : '')
                ).trim();
                if (!imageUrl && (!qModel || qModelHasImage) && optionImageUrls.length === 0) {
                    imageUrl = extractSceneRemoteImageUrls(cocosScene)[0] || '';
                }

                const modelPlain = modelText.replace(/\[([^\]]+)\]/g, '$1');
                const longPassages = stemTexts.filter(t => t.length >= 60 && (!modelPlain || !modelPlain.includes(t)));
                const spriteClues = (!qModel && !imageUrl && optionImageUrls.length === 0) ? extractSceneSpriteClues(cocosScene) : [];
                let qPrompt = modelText
                    ? (longPassages.length ? `[Passage]: ${longPassages.join(' ')}\nQuestion: ${modelText}` : modelText)
                    : (stemTexts.join('\n').trim() || cocosTexts.map(x => x.text).join(' ').trim());
                if (spriteClues.length > 0) {
                    qPrompt += ` [Image hints: ${spriteClues.slice(0, 5).join(', ')}]`;
                }
                const qId = qModel?.questionId ?? null;
                if (!audioUrl && /(listen|nghe|audio|sound|recording)/i.test(qPrompt) && IOE.state.lastMediaAudioUrl && (Date.now() - (IOE.state.lastMediaAudioAt || 0) < 25000)) {
                    const audioFreshForQ = (!IOE.state.lastMediaAudioConsumedBy || (qId && IOE.state.lastMediaAudioConsumedBy === String(qId))) &&
                        ((IOE.state.lastMediaAudioAt || 0) >= ((IOE.state.questStartedAt || 0) - 2000));
                    if (audioFreshForQ) audioUrl = IOE.state.lastMediaAudioUrl;
                }
                const rawMaxInput = Number(contPart?.maxInput || 0);
                const maxInput = (rawMaxInput > 0 && rawMaxInput < 18) ? rawMaxInput : 0;

                const optStrings = optBtns.map(b => b.text);
                const mediaSig = `${audioUrl.slice(-36)}|${imageUrl.slice(-36)}|${optionImageUrls.join(',').slice(-48)}`;
                const qKey = String(qId || `${qPrompt.slice(0, 72)}#${qPrompt.slice(-48)}:${qPrompt.length}|${optStrings.join('/').slice(0, 64)}|${mediaSig}`);

                // Anti-double-click cooldown during transition animation for the same question
                const cooldownMs = IOE.pacing?.getCooldownMs?.() ?? (IOE.featureConfigs?.questionMode === 'turbo' ? 700 : 2200);
                if (!forceRun && IOE.state.lastAnsweredQuestKey === qKey && (Date.now() - (IOE.state.lastAnsweredAt || 0)) < cooldownMs) {
                    return false;
                }

                const isNewQuestion = (IOE.state.currentQuestKey !== qKey);
                if (isNewQuestion) {
                    IOE.state.currentQuestKey = qKey;
                    IOE.state.questStartedAt = Date.now();
                    // Brief live-page frame settle so we never solve a half-rendered transition frame
                    if (!forceRun && typeof location !== 'undefined' && /^https?:$/i.test(location.protocol || '')) {
                        await IOE.delay?.(IOE.featureConfigs?.questionMode === 'turbo' ? 70 : 140);
                        if (textComp && textComp.canClick === false) return false;
                        if (qModel && textComp?.questionModel && textComp.questionModel !== qModel && qId && textComp.questionModel.questionId !== qId) return false;
                    }
                }

                const displayOptions = optBtns.map(b => fmtEmph(b.rawText || b.text) || b.text);
                const autoWasOnCanvas = !!IOE.features?.autoAnswer;
                const isBlankTask = maxInput > 0 || (typeof textComp?.inputTxt === 'string' && optBtns.length === 0);
                const meta = await IOE.question?.solveQuestion(
                    qId,
                    qPrompt,
                    optStrings,
                    isBlankTask ? 'blank' : '',
                    { audioUrl, imageUrl, optionImageUrls, maxInput, displayOptions }
                );
                if (meta?.answer) {
                    const ansStr = String(meta.answer).trim();
                    if (IOE.pacing?.isHumanPacingActive?.()) {
                        await IOE.pacing.waitQuestionReadTime(longPassages.length ? 3400 : 2800, !!audioUrl);
                        const totalQ = Number(tabBtns.length || IOE.state?.totalExamQuestions || 10);
                        const curNum = Number(textComp?.currentQuestionNumber || (typeof gamePlayComp?.currentQuestIdx === 'number' ? gamePlayComp.currentQuestIdx + 1 : 0));
                        if (curNum > 0 && curNum >= totalQ && IOE.pacing?.waitUntilMinElapsed) {
                            await IOE.pacing.waitUntilMinElapsed(IOE.pacing.getMinExamSeconds(totalQ), audioUrl ? 'nghe kỹ bài cuối' : 'đọc kỹ câu cuối');
                        }
                    }

                    // CRITICAL: Re-verify Auto-Answer wasn't paused mid-solve and screen did NOT advance to a new question while solving/waiting!
                    if (!forceRun && autoWasOnCanvas && !IOE.features?.autoAnswer) return false;
                    if (textComp && textComp.canClick === false) return false;
                    if (qModel && textComp?.questionModel && textComp.questionModel !== qModel && qId && textComp.questionModel.questionId !== qId) {
                        return false;
                    }

                    // a0. Native IOE ContentComponent fill-in-the-blank (both fixed maxInput and unlimited inputTxt)
                    if (typeof textComp?.inputTxt === 'string' && (maxInput > 0 || optBtns.length === 0)) {
                        const finalTyped = maxInput > 0
                            ? (IOE.question?.extractMissingLetters ? IOE.question.extractMissingLetters(qPrompt, ansStr, maxInput) : ansStr.slice(0, maxInput))
                            : ansStr;
                        if (maxInput > 0 && finalTyped.length !== maxInput) {
                            IOE.toast(`⚠️ Độ dài đáp án (${finalTyped.length}/${maxInput}) chưa khớp — tạm dừng điền!`, 1800);
                            return false;
                        }
                        await typeInputTxtHuman(textComp, finalTyped);
                        // Ensure full answer finished typing and question didn't change mid-typing before Submit!
                        if (String(textComp.inputTxt || '') !== finalTyped) return false;
                        if (qModel && textComp?.questionModel && textComp.questionModel !== qModel && qId && textComp.questionModel.questionId !== qId) return false;
                        IOE.toast(maxInput > 0 ? `✍️ Đã điền đáp án (${finalTyped.length}/${maxInput}): ${finalTyped}` : `✍️ Đã điền đáp án: ${finalTyped}`, 1400);
                        const submitBtnComp = textComp.buttons?.find?.(b => b.btnIdx === 6 && b.node && canTraverseNode(b.node));
                        if (IOE.pacing?.waitFillStep) await IOE.pacing.waitFillStep('submit');
                        else await IOE.delay?.(220);
                        if (textComp.canClick === false) return false;
                        if (submitBtnComp?.node) {
                            await clickCocosNode(submitBtnComp.node);
                            await IOE.delay?.(80);
                            if (textComp.canClick !== false) {
                                if (typeof textComp.onButtonClick === 'function') textComp.onButtonClick({ target: submitBtnComp.node, currentTarget: submitBtnComp.node });
                                else if (typeof textComp.onKeyEnterPress === 'function') textComp.onKeyEnterPress();
                            }
                        } else if (typeof textComp.onKeyEnterPress === 'function') {
                            textComp.onKeyEnterPress();
                        } else if (separateSubmitNode) {
                            await clickCocosNode(separateSubmitNode);
                        }
                        IOE.state.lastAnsweredQuestKey = qKey;
                        IOE.state.lastAnsweredAt = Date.now();
                        if (audioUrl) IOE.state.lastMediaAudioConsumedBy = qKey;
                        return true;
                    }

                    // a. Check Cocos EditBox + visible DOM input overlay
                    const cc = win.cc;
                    if (cc && cc.EditBox) {
                        const editBoxes = [];
                        (function findEB(n) {
                            if (!n || !canTraverseNode(n)) return;
                            if (typeof n.getComponent === 'function') {
                                const eb = n.getComponent(cc.EditBox) || n.getComponent('cc.EditBox');
                                if (eb) editBoxes.push({ node: n, comp: eb });
                            }
                            const ch = (typeof n.getChildren === 'function' ? n.getChildren() : n.children) || [];
                            ch.forEach(findEB);
                        })(cocosScene);

                        if (editBoxes.length > 0) {
                            const finalEbAns = maxInput > 0 && IOE.question?.extractMissingLetters
                                ? IOE.question.extractMissingLetters(qPrompt, ansStr, maxInput)
                                : ansStr;
                            for (let eIdx = 0; eIdx < editBoxes.length; eIdx++) {
                                const eb = editBoxes[eIdx];
                                await populateCocosEditBoxHuman(eb.node, eb.comp, finalEbAns);
                                if (eIdx < editBoxes.length - 1) await IOE.pacing?.waitFillStep?.('blank');
                            }
                            IOE.toast(`✍️ Đã điền EditBox: ${finalEbAns}`, 1400);
                            const submitNode = gamePlayComp?.btnSubmit?.node || gamePlayComp?.btnSubmit ||
                                textComp?.buttons?.find?.(b => b.btnIdx === 6)?.node ||
                                separateNextNode ||
                                clickables.find(c => /(submit|answer|trả lời|nộp bài|xác nhận|ok|next)/i.test(c.text + ' ' + c.name))?.node;
                            if (submitNode) {
                                if (IOE.pacing?.waitFillStep) await IOE.pacing.waitFillStep('submit');
                                else await IOE.delay?.(250);
                                await clickCocosNode(submitNode);
                            }
                            IOE.state.lastAnsweredQuestKey = qKey;
                            IOE.state.lastAnsweredAt = Date.now();
                            return true;
                        }
                    }

                    // b. Click matched multiple-choice / True-False button cleanly (+ tab advance or separate Submit)
                    if (optBtns.length > 0) {
                        let matchedBtn = (optionImageUrls.length > 0 && typeof meta.index === 'number' && optBtns[meta.index])
                            ? optBtns[meta.index]
                            : matchCocosButton(optBtns, ansStr);
                        if (!matchedBtn && typeof meta.index === 'number' && optBtns[meta.index]) {
                            matchedBtn = optBtns[meta.index];
                        }
                        if (matchedBtn) {
                            await clickCocosNode(matchedBtn.node);
                            if (textComp && textComp.canClick !== false && matchedBtn.btnComp && typeof textComp.onButtonClick === 'function') {
                                await IOE.delay?.(80);
                                if (textComp.canClick !== false) {
                                    textComp.onButtonClick({ target: matchedBtn.node, currentTarget: matchedBtn.node });
                                }
                            }
                            IOE.state.lastAnsweredQuestKey = qKey;
                            IOE.state.lastAnsweredAt = Date.now();
                            IOE.toast(`⚡ [Cocos2d] Chọn: ${matchedBtn.text || ansStr}`, 1400);

                            const hasSeparateSubmit = separateSubmitNode && separateSubmitNode !== matchedBtn.node;
                            if (tabBtns.length >= 2) {
                                if (!IOE.state._visitedTabs) IOE.state._visitedTabs = new Set();
                                IOE.state._visitedTabs.add(qKey);
                                await IOE.delay?.(320);
                                const getStemSig = () => extractCocosTexts(cocosScene)
                                    .filter(x => !(x.worldX > W * 0.72 && x.worldY > H * 0.65))
                                    .map(x => x.text.trim())
                                    .filter(t => t && !isHudChromeText(t) && !optSet.has(t) && !tabNumSet.has(t) && !/^(id:|round:|score|submit|answer|\d+:\d+|\d+\s+\d+|\d+(\.\d+)?)$/i.test(t))
                                    .join('|');
                                const prevStemSig = stemTexts.filter(t => !/^\d+:\d+$/.test(t)).join('|');
                                if (getStemSig() === prevStemSig) {
                                    const nextTab = tabBtns.find((_, idx) => idx >= IOE.state._visitedTabs.size);
                                    if (nextTab) {
                                        await clickCocosNode(nextTab.node);
                                        await IOE.delay?.(260);
                                    } else if (hasSeparateSubmit) {
                                        if (IOE.pacing?.isHumanPacingActive?.() && IOE.pacing?.waitUntilMinElapsed) {
                                            await IOE.pacing.waitUntilMinElapsed(IOE.pacing.getMinExamSeconds(tabBtns.length), 'nộp bài Đọc hiểu');
                                        }
                                        await clickCocosNode(separateSubmitNode);
                                        IOE.state._visitedTabs.clear();
                                    }
                                }
                            } else if (hasSeparateSubmit && !textComp) {
                                await IOE.delay?.(IOE.pacing?.getSettleDelayMs?.() ?? 180);
                                await clickCocosNode(separateSubmitNode);
                            } else if (separateNextNode && separateNextNode !== matchedBtn.node && !textComp) {
                                await IOE.delay?.(IOE.pacing?.getSettleDelayMs?.() ?? 180);
                                await clickCocosNode(separateNextNode);
                            }
                            if (audioUrl) IOE.state.lastMediaAudioConsumedBy = qKey;
                            return true;
                        }
                        // NEVER fall through to blind keyboard Enter typing when MCQ buttons exist!
                        IOE.toast(`⚠️ Không khớp nút đáp án "${ansStr.slice(0, 28)}" — tạm dừng chọn!`, 1800);
                        return false;
                    }

                    // c. Keyboard/DOM typing fallback ONLY for true text-input scenes (no MCQ buttons)
                    if (optBtns.length === 0 && (isBlankTask || document.querySelector('input.cocosEditBox, textarea.cocosEditBox'))) {
                        typeCanvasString(ansStr);
                        IOE.state.lastAnsweredQuestKey = qKey;
                        IOE.state.lastAnsweredAt = Date.now();
                        if (audioUrl) IOE.state.lastMediaAudioConsumedBy = qKey;
                        return true;
                    }
                    return false;
                }
            }
        }

        // Fallback: CreateJS / Adobe Animate Canvas
        return await solveCreateJSGame();
        } finally {
            _canvasSolveBusy = false;
        }
    }

    function getSceneDiagnostics() {
        const sc = getCocosScene();
        const texts = sc ? extractCocosTexts(sc) : [];
        const clicks = sc ? findCocosClickables(sc) : [];
        const comps = sc ? inspectIoeGameComponents(sc) : {};
        return {
            ccPresent: !!win.cc,
            sceneFound: !!sc,
            sceneActive: sc?.active,
            sceneActiveInHierarchy: sc?.activeInHierarchy,
            canvasCount: document.querySelectorAll('canvas').length,
            cocosTextCount: texts.length,
            cocosClickableCount: clicks.length,
            detectedComps: {
                gamePlay: !!comps.gamePlayComp,
                reorder: !!comps.reorderComp,
                fixSentence: !!comps.fixSentenceComp,
                match: !!comps.matchComp,
                cloze: !!comps.clozeComp,
                dienDoanVan: !!comps.dienDoanVanComp,
                thiThu: !!comps.thiThuSceneComp,
                dialogueSort: !!comps.dialogueSortComp,
                coc3UiQuest: !!comps.coc3UiQuestComp,
                text: !!comps.textComp,
                startBtn: !!comps.startBtnNode
            },
            sampleTexts: texts.slice(0, 6).map(t => t.text),
            createJsRoot: !!(win.exportRoot || win.stage)
        };
    }

    IOE.canvas = {
        solveCanvasGame,
        solveCocosDienDoanVan,
        solveCocosDialogueSort,
        solveCocosFixSentence,
        solveCocosThiThu,
        solveCocos3UIQuestion,
        solveCocosClozePassage,
        solveCocosMatchingPairs,
        solveCocosWordReordering,
        solveCreateJSGame,
        fillCanvasAnswer,
        alignReorderBlocks,
        getCocosScene,
        canTraverseNode,
        isNodeVisible,
        getSceneDiagnostics,
        extractCocosTexts,
        extractSceneSpriteClues,
        findCocosClickables,
        matchCocosButton,
        clickCocosNode,
        typeCanvasString,
        typeIntoCanvas: typeCanvasString,
        populateCocosEditBoxHuman,
        typeInputTxtHuman,
        setDomInputValue
    };
})(typeof window !== 'undefined' ? window : globalThis);
