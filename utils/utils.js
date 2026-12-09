(function (global) {
    'use strict';
    const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

    /* Authorized host enforcement on live web origins (allows file:// local harness) */
    if (typeof location !== 'undefined' && /^https?:$/i.test(location.protocol || '') &&
        !/(^|\.)(ioe\.vn|ioe\.edu\.vn|go\.vn|vtc\.vn|vtconline\.vn|goplay\.vn)$/i.test(location.hostname || '')) {
        return;
    }

    /* Capture pristine native timers & fetch before page scripts alter them */
    const isLiveOrigin = (typeof location !== 'undefined' && /^https?:$/i.test(location.protocol || ''));
    const nativeFetch = typeof win.fetch === 'function' ? win.fetch.bind(win) : null;
    const nativeSetInterval = win.setInterval.bind(win);
    const nativeClearInterval = win.clearInterval.bind(win);
    const nativeSetTimeout = win.setTimeout.bind(win);
    const nativeClearTimeout = win.clearTimeout.bind(win);

    class EventEmitter {
        constructor() { this._events = {}; }
        on(e, fn) { (this._events[e] = this._events[e] || []).push(fn); return () => this.off(e, fn); }
        off(e, fn) { if (!this._events[e]) return; this._events[e] = this._events[e].filter(f => f !== fn); }
        emit(e, ...args) { (this._events[e] || []).forEach(fn => { try { fn(...args); } catch (err) { console.error(err); } }); }
    }

    const events = new EventEmitter();

    function onBodyReady(fn) {
        if (document.body) { fn(); return; }
        const obs = new MutationObserver(() => {
            if (document.body) {
                obs.disconnect();
                fn();
            }
        });
        obs.observe(document.documentElement || document, { childList: true, subtree: true });
    }

    let lastToastMsg = '';
    let lastToastTime = 0;

    function toast(msg, duration = 2200) {
        const now = Date.now();
        if (msg === lastToastMsg && (now - lastToastTime) < 2500) {
            return;
        }
        lastToastMsg = msg;
        lastToastTime = now;

        onBodyReady(() => {
            let box = document.getElementById('ioe-toast-box');
            if (!box) {
                box = document.createElement('div');
                box.id = 'ioe-toast-box';
                box.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:2147483647;display:flex;flex-direction:column;gap:8px;pointer-events:none;';
                document.body.appendChild(box);
            }
            const el = document.createElement('div');
            el.style.cssText = 'background:rgba(15,23,42,0.94);backdrop-filter:blur(8px);border:1px solid #38bdf8;color:#f8fafc;padding:8px 14px;border-radius:8px;font-size:12.5px;font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-weight:600;box-shadow:0 4px 16px rgba(0,0,0,0.45);transition:opacity 0.25s ease;';
            el.innerText = msg;
            box.appendChild(el);
            nativeSetTimeout(() => {
                el.style.opacity = '0';
                nativeSetTimeout(() => el.remove(), 260);
            }, duration);
        });
    }

    function delay(ms) {
        return new Promise(r => nativeSetTimeout(r, ms));
    }

    function escHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function bytesToBase64(bytes) {
        let bin = '';
        for (let i = 0; i < bytes.length; i += 8192) {
            bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
        }
        return btoa(bin);
    }

    function buildWhisperFormData(multipartAudioBase64, whisperModel, whisperPrompt = '') {
        const binStr = atob(multipartAudioBase64);
        const bytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
        const fd = new FormData();
        fd.append('file', new Blob([bytes], { type: 'audio/mpeg' }), 'question.mp3');
        fd.append('model', whisperModel || 'whisper-large-v3-turbo');
        fd.append('language', 'en');
        if (whisperPrompt) fd.append('prompt', String(whisperPrompt).slice(0, 220));
        return fd;
    }

    function parseResponseHeader(rawHeaders, name) {
        if (!rawHeaders || typeof rawHeaders !== 'string') return '';
        const rx = new RegExp(`^${name}\\s*:\\s*(.+)$`, 'im');
        const m = rx.exec(rawHeaders);
        return m ? m[1].trim() : '';
    }

    async function requestExternal(url, options = {}) {
        const { method = 'GET', headers = {}, body = undefined, timeoutMs = 18000, responseType = 'text', multipartAudioBase64 = '', whisperModel = '', whisperPrompt = '' } = options;

        // Channel 1: Extension MV3 Background Bridge (zero CSP/CORS restrictions)
        if (document.documentElement?.dataset?.ioeBridge === '1') {
            const bridgeRes = await new Promise((resolve) => {
                const id = 'ioeb_' + Math.random().toString(36).slice(2) + Date.now();
                const timer = nativeSetTimeout(() => {
                    window.removeEventListener('message', onMsg);
                    resolve(null);
                }, timeoutMs);
                function onMsg(ev) {
                    if (ev.source !== window || ev.data?.type !== 'IOE_BRIDGE_FETCH_RES' || ev.data?.id !== id) return;
                    nativeClearTimeout(timer);
                    window.removeEventListener('message', onMsg);
                    resolve(ev.data.payload);
                }
                window.addEventListener('message', onMsg);
                window.postMessage({
                    type: 'IOE_BRIDGE_FETCH_REQ',
                    id,
                    payload: { url, method, headers, body, responseType, multipartAudioBase64, whisperModel, whisperPrompt }
                }, '*');
            });
            if (bridgeRes) {
                return bridgeRes;
            }
        }

        // Channel 2: Tampermonkey / Violentmonkey GM_xmlhttpRequest (zero CSP/CORS restrictions)
        const gmXhr = typeof global.GM_xmlhttpRequest === 'function'
            ? global.GM_xmlhttpRequest
            : (typeof win.GM_xmlhttpRequest === 'function' ? win.GM_xmlhttpRequest : null);
        if (gmXhr) {
            return await new Promise((resolve) => {
                const cleanHeaders = { ...headers };
                let gmData = body;
                let gmMethod = method;
                if (multipartAudioBase64) {
                    gmData = buildWhisperFormData(multipartAudioBase64, whisperModel, whisperPrompt);
                    gmMethod = 'POST';
                    delete cleanHeaders['Content-Type'];
                }
                gmXhr({
                    method: gmMethod,
                    url,
                    headers: cleanHeaders,
                    data: gmData,
                    timeout: timeoutMs,
                    responseType: responseType === 'base64' ? 'arraybuffer' : 'text',
                    onload(r) {
                        const ok = r.status >= 200 && r.status < 300;
                        const contentType = parseResponseHeader(r.responseHeaders, 'content-type');
                        if (responseType === 'base64') {
                            let b64 = '';
                            try {
                                if (r.response instanceof ArrayBuffer) {
                                    b64 = bytesToBase64(new Uint8Array(r.response));
                                } else if (r.response && r.response.buffer instanceof ArrayBuffer) {
                                    b64 = bytesToBase64(new Uint8Array(r.response.buffer));
                                }
                            } catch (e) {}
                            resolve({ ok: ok && !!b64, status: r.status, text: '', base64: b64, contentType: contentType || 'application/octet-stream' });
                        } else {
                            resolve({ ok, status: r.status, text: r.responseText || '', base64: '', contentType });
                        }
                    },
                    onerror(e) { resolve({ ok: false, status: 0, error: e?.statusText || 'GM_xhr error' }); },
                    ontimeout() { resolve({ ok: false, status: 0, error: 'GM_xhr timeout' }); }
                });
            });
        }

        // Channel 3: Native fetch fallback
        const ctrl = new AbortController();
        const tm = nativeSetTimeout(() => ctrl.abort(), timeoutMs);
        try {
            const cleanHeaders = { ...headers };
            let fetchBody = body;
            let fetchMethod = method;
            if (multipartAudioBase64) {
                fetchBody = buildWhisperFormData(multipartAudioBase64, whisperModel, whisperPrompt);
                fetchMethod = 'POST';
                delete cleanHeaders['Content-Type'];
            }
            const r = await ((isLiveOrigin && nativeFetch) ? nativeFetch : fetch)(url, { method: fetchMethod, headers: cleanHeaders, body: fetchBody, signal: ctrl.signal });
            const contentType = r.headers?.get?.('content-type') || '';
            if (responseType === 'base64' && typeof r.arrayBuffer === 'function') {
                const buf = await r.arrayBuffer();
                return { ok: r.ok, status: r.status, text: '', base64: bytesToBase64(new Uint8Array(buf)), contentType: contentType || 'audio/mpeg' };
            }
            let text = '';
            if (typeof r.text === 'function') text = await r.text();
            else if (typeof r.json === 'function') text = JSON.stringify(await r.json());
            return { ok: r.ok, status: r.status, text, base64: '', contentType };
        } catch (err) {
            return { ok: false, status: 0, error: err?.message || String(err) };
        } finally {
            nativeClearTimeout(tm);
        }
    }

    if (document.documentElement) {
        document.documentElement.dataset.ioeMainLoaded = '1';
    }

    const SPEED_PRESETS = {
        ultra_safe: { solveDelayMs: 5000, fillDelayMs: 165, questionMode: 'stealth', verifyMode: 'strict', humanPacing: true,  label: 'Siêu chống quét' },
        safe:       { solveDelayMs: 1800, fillDelayMs: 55,  questionMode: 'stealth', verifyMode: 'smart',  humanPacing: true,  label: 'Chuẩn chống quét' },
        fast:       { solveDelayMs: 650,  fillDelayMs: 20,  questionMode: 'fast',    verifyMode: 'traps',  humanPacing: true,  label: 'Nhanh vừa' },
        turbo:      { solveDelayMs: 200,  fillDelayMs: 0,   questionMode: 'turbo',   verifyMode: 'off',    humanPacing: false, label: 'Siêu tốc Turbo' }
    };

    function humanJitter(baseMs, spread = 0.30) {
        const b = Math.max(0, Number(baseMs || 0));
        if (b <= 0) return 0;
        // Triangular distribution clusters naturally around human median instead of robotic flat uniform noise
        const tri = (Math.random() + Math.random()) / 2; // 0..1 centered at 0.5
        const factor = (1 - spread) + (tri * 2 * spread);
        return Math.max(0, b * factor);
    }

    function applySpeedPreset(presetName) {
        const p = SPEED_PRESETS[presetName];
        if (!p) return null;
        ioeState.featureConfigs.speedPreset = presetName;
        ioeState.featureConfigs.solveDelayMs = p.solveDelayMs;
        ioeState.featureConfigs.autoDelay = p.solveDelayMs;
        ioeState.featureConfigs.fillDelayMs = p.fillDelayMs;
        ioeState.featureConfigs.questionMode = p.questionMode;
        ioeState.featureConfigs.verifyMode = p.verifyMode || 'smart';
        ioeState.features.humanPacing = p.humanPacing;
        return p;
    }

    function isHumanPacingActive() {
        if (ioeState.state?._forcePacingForTest) return true;
        if (ioeState.features?.humanPacing === false) return false;
        if (ioeState.featureConfigs?.questionMode === 'turbo') return false;
        try {
            if (typeof location !== 'undefined' && !String(location.protocol || '').startsWith('http')) return false;
        } catch (e) {}
        return true;
    }

    function getConfiguredSolveMs() {
        const cfg = ioeState.featureConfigs || {};
        const raw = Number(cfg.solveDelayMs ?? cfg.autoDelay ?? 1800);
        return Math.max(100, Math.min(12000, Number.isFinite(raw) ? raw : 1800));
    }

    function getConfiguredFillMs() {
        const cfg = ioeState.featureConfigs || {};
        const raw = Number(cfg.fillDelayMs ?? 55);
        return Math.max(0, Math.min(450, Number.isFinite(raw) ? raw : 55));
    }

    function getSolveDelayMs(hasAudio = false, isLongPassage = false) {
        const cfg = ioeState.featureConfigs || {};
        const base = getConfiguredSolveMs();
        if (cfg.questionMode === 'turbo') {
            return Math.max(100, Math.min(base, 300));
        }
        if (ioeState.features?.humanPacing === false) {
            return Math.max(120, base);
        }
        let target = base;
        if (hasAudio) target = Math.min(target + Math.min(Math.round(base * 0.40), 950), 5000);
        if (isLongPassage) target = Math.min(target + Math.min(Math.round(base * 0.25), 600), 12000);
        return Math.max(150, Math.round(humanJitter(target, 0.22)));
    }

    function getFillCharDelayMs() {
        const fillMs = getConfiguredFillMs();
        if (fillMs <= 0) return 0;
        if (!isHumanPacingActive() && !ioeState.state?._forceFillDelayForTest) return 0;
        return Math.max(6, Math.round(humanJitter(fillMs, 0.30)));
    }

    function getFillActionDelayMs(kind = 'click') {
        const pacingOn = isHumanPacingActive() || !!ioeState.state?._forceFillDelayForTest;
        const fillMs = getConfiguredFillMs();
        if (!pacingOn || fillMs <= 0) {
            if (kind === 'char') return 0;
            if (kind === 'blank') return 25;
            if (kind === 'tile') return 45;
            if (kind === 'row') return 40;
            if (kind === 'pair') return 65;
            if (kind === 'submit') return 65;
            return 45;
        }
        if (kind === 'char') return getFillCharDelayMs();
        if (kind === 'blank') return Math.round(humanJitter(Math.max(75, fillMs * 2.2), 0.25));
        if (kind === 'tile') return Math.round(humanJitter(Math.max(85, fillMs * 2.4), 0.25));
        if (kind === 'row') return Math.round(humanJitter(Math.max(85, fillMs * 2.4), 0.25));
        if (kind === 'pair') return Math.round(humanJitter(Math.max(140, fillMs * 3.4), 0.25));
        if (kind === 'submit') return Math.round(humanJitter(Math.max(90, fillMs * 1.8), 0.22));
        return Math.round(humanJitter(Math.max(70, fillMs * 1.6), 0.22));
    }

    async function waitFillStep(kind = 'click') {
        const ms = getFillActionDelayMs(kind);
        if (ms <= 0) return 0;
        ioeState.state.lastPacingHeartbeat = Date.now();
        await delay(ms);
        return ms;
    }

    function getPollIntervalMs() {
        if (ioeState.featureConfigs?.questionMode === 'turbo') return 150;
        const base = getConfiguredSolveMs();
        return Math.max(220, Math.min(850, Math.round(base * 0.28)));
    }

    function getSettleDelayMs() {
        if (ioeState.featureConfigs?.questionMode === 'turbo') return 90;
        const base = getConfiguredSolveMs();
        return Math.max(160, Math.min(750, Math.round(base * 0.20)));
    }

    function getCooldownMs() {
        if (ioeState.featureConfigs?.questionMode === 'turbo') return 300;
        const base = getConfiguredSolveMs();
        return Math.max(500, Math.min(1800, Math.round(base * 0.45)));
    }

    function getMinExamSeconds(totalItems = 10) {
        let srv = Number(ioeState.state?.serverTimeAuto || 0);
        try {
            if (!srv && typeof win.__require === 'function') {
                const cd = win.__require('ClientData');
                const am = cd?.default?.AppModel || cd?.AppModel;
                if (am?.timeAuto > 0) srv = Number(am.timeAuto);
            }
        } catch (e) {}
        const n = Math.max(1, Number(totalItems || 10));
        const solveMs = getConfiguredSolveMs();
        if (solveMs <= 1000) {
            const fastFloor = Math.min(Math.max(12, Math.round(n * 1.4)), 45);
            return Math.max(srv > 0 ? (srv + 3) : 0, fastFloor);
        }
        const perQSec = Math.max(3.4, Math.min(7.0, (solveMs / 1000) * 1.4));
        const defaultFloor = Math.min(Math.max(34, Math.round(n * perQSec)), 120);
        return Math.max(srv > 0 ? (srv + 5) : 0, defaultFloor);
    }

    async function waitUntilMinElapsed(targetMinSec, label = 'tránh quét tốc độ') {
        if (!isHumanPacingActive()) return 0;
        const started = Number(ioeState.state?.examStartedAt || Date.now());
        let slept = 0;
        while (isHumanPacingActive()) {
            const elapsedSec = (Date.now() - started) / 1000;
            const remain = Math.ceil(targetMinSec - elapsedSec);
            if (remain <= 0) break;
            ioeState.state.lastPacingHeartbeat = Date.now();
            if (slept === 0 || remain % 4 === 0) {
                toast(`🛡️ Chờ thời gian ${label} tự nhiên (còn ${remain}s)...`, 3200);
            }
            const step = Math.min(1000, remain * 1000);
            await delay(step);
            slept += step;
            if (slept > 140000) break;
        }
        return slept;
    }

    async function waitQuestionReadTime(minMs = 2600, hasAudio = false) {
        if (!isHumanPacingActive()) return 0;
        const target = getSolveDelayMs(hasAudio, minMs >= 3200);
        const started = Number(ioeState.state?.questStartedAt || Date.now());
        let remain = Math.min(Math.max(0, target - (Date.now() - started)), 12000);
        if (remain <= 0) return 0;
        let waited = 0;
        while (remain > 0 && isHumanPacingActive()) {
            ioeState.state.lastPacingHeartbeat = Date.now();
            const chunk = Math.min(500, remain);
            await delay(chunk);
            waited += chunk;
            remain -= chunk;
        }
        return waited;
    }

    let _devHarnessLicensed = false;
    const ioeState = {
        version: '1.3.10',
        events,
        toast,
        delay,
        escHtml,
        onBodyReady,
        pacing: {
            SPEED_PRESETS,
            applySpeedPreset,
            humanJitter,
            isHumanPacingActive,
            getSolveDelayMs,
            getFillCharDelayMs,
            getFillActionDelayMs,
            waitFillStep,
            getPollIntervalMs,
            getSettleDelayMs,
            getCooldownMs,
            getMinExamSeconds,
            waitUntilMinElapsed,
            waitQuestionReadTime
        },
        timers: {
            setInterval: nativeSetInterval,
            clearInterval: nativeClearInterval,
            setTimeout: nativeSetTimeout,
            clearTimeout: nativeClearTimeout
        },
        net: { requestExternal, nativeFetch },
        state: {
            isSolving: false,
            currentQuestionId: null,
            packetHits: 0,
            lastEngine: 'Đang quét...',
            examStartedAt: Date.now(),
            serverTimeAuto: 0,
            totalExamQuestions: 10,
            currentExamKey: '',
            currentQuestKey: '',
            questStartedAt: Date.now(),
            lastPacingHeartbeat: 0,
            lastAnsweredQuestKey: '',
            lastAnsweredAt: 0,
            lastMediaAudioUrl: '',
            lastMediaAudioAt: 0,
            questions: new Map(),
            solvedMeta: new Map(),
            correctAnswers: new Map(),
            reorderChunkMap: new Map(),
            clozeAnswers: {}
        },
        features: {
            autoAnswer: true,
            showAnswers: true,
            canvasMode: true,
            humanPacing: true,
            streamMode: false,
            oneko: false,
            rgbLogo: true,
            freezeTimer: true
        },
        featureConfigs: {
            apiKey: (function () {
                try {
                    if (typeof localStorage !== 'undefined') {
                        return localStorage.getItem('IOE_API_KEY') || localStorage.getItem('YANZIOE_API_KEY') || '';
                    }
                } catch (e) {}
                return '';
            })(),
            aiProvider: 'gemini',
            autoDelay: 1800,
            solveDelayMs: 1800,
            fillDelayMs: 55,
            speedPreset: 'safe',
            questionMode: 'stealth',
            verifyMode: 'smart'
        }
    };

    Object.defineProperty(ioeState.state, 'licensed', {
        enumerable: true,
        configurable: false,
        get() {
            if (!isLiveOrigin && _devHarnessLicensed) return true;
            return !!ioeState.license?.verifySeal?.('93e7d590b85d867a', true);
        },
        set(v) {
            if (!isLiveOrigin) _devHarnessLicensed = !!v;
        }
    });

    global.IOE = ioeState;
    if (!isLiveOrigin) {
        win.IOE = ioeState;
    }
})(typeof window !== 'undefined' ? window : globalThis);
