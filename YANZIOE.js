/* YANZIOE VIP v1.3.10 */
(function() {
    const _w = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const _sym = Symbol.for('yanz.ioe.core');
    if (_w[_sym]) return;
    _w[_sym] = 1;
    const __yanz_scope = (typeof location === 'undefined' || !/^https?:$/i.test(location.protocol || ''))
        ? (typeof window !== 'undefined' ? window : globalThis) : {};
/* --- utils/utils.js --- */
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
})(__yanz_scope);


/* --- functions/licenseGate.js --- */
(function (global) {
    'use strict';
    const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const IOE = global.IOE || win.IOE;
    if (!IOE) return;

    const VERIFY_API = 'https://yanzbnshop.onrender.com/api/v1/keys/verify';
    const SHOP_URL = 'https://yanzbnshop.onrender.com/#shop-keys';
    const RESET_URL = 'https://yanzbnshop.onrender.com/#reset-hwid';
    const PK_HEX = '231c8e6a0dd5641a14153b363208e261b95367178f8154cdadeed73bd2a3ec2b';
    const KEY_STORAGE_KEY = 'YANZIOE_VIP_LICENSE_KEY';
    const SESSION_CACHE_KEY = 'YANZIOE_VIP_LICENSE_CACHE';
    const HWID_STORAGE_KEY = 'YANZIOE_VIP_HWID_FP';

    /* ================= 1. COMPACT SHA-512 + ED25519 (RFC 8032) ================= */
    const K512 = [
        0x428a2f98d728ae22n, 0x7137449123ef65cdn, 0xb5c0fbcfec4d3b2fn, 0xe9b5dba58189dbbcn,
        0x3956c25bf348b538n, 0x59f111f1b605d019n, 0x923f82a4af194f9bn, 0xab1c5ed5da6d8118n,
        0xd807aa98a3030242n, 0x12835b0145706fben, 0x243185be4ee4b28cn, 0x550c7dc3d5ffb4e2n,
        0x72be5d74f27b896fn, 0x80deb1fe3b1696b1n, 0x9bdc06a725c71235n, 0xc19bf174cf692694n,
        0xe49b69c19ef14ad2n, 0xefbe4786384f25e3n, 0x0fc19dc68b8cd5b5n, 0x240ca1cc77ac9c65n,
        0x2de92c6f592b0275n, 0x4a7484aa6ea6e483n, 0x5cb0a9dcbd41fbd4n, 0x76f988da831153b5n,
        0x983e5152ee66dfabn, 0xa831c66d2db43210n, 0xb00327c898fb213fn, 0xbf597fc7beef0ee4n,
        0xc6e00bf33da88fc2n, 0xd5a79147930aa725n, 0x06ca6351e003826fn, 0x142929670a0e6e70n,
        0x27b70a8546d22ffcn, 0x2e1b21385c26c926n, 0x4d2c6dfc5ac42aedn, 0x53380d139d95b3dfn,
        0x650a73548baf63den, 0x766a0abb3c77b2a8n, 0x81c2c92e47edaee6n, 0x92722c851482353bn,
        0xa2bfe8a14cf10364n, 0xa81a664bbc423001n, 0xc24b8b70d0f89791n, 0xc76c51a30654be30n,
        0xd192e819d6ef5218n, 0xd69906245565a910n, 0xf40e35855771202an, 0x106aa07032bbd1b8n,
        0x19a4c116b8d2d0c8n, 0x1e376c085141ab53n, 0x2748774cdf8eeb99n, 0x34b0bcb5e19b48a8n,
        0x391c0cb3c5c95a63n, 0x4ed8aa4ae3418acbn, 0x5b9cca4f7763e373n, 0x682e6ff3d6b2b8a3n,
        0x748f82ee5defb2fcn, 0x78a5636f43172f60n, 0x84c87814a1f0ab72n, 0x8cc702081a6439ecn,
        0x90befffa23631e28n, 0xa4506cebde82bde9n, 0xbef9a3f7b2c67915n, 0xc67178f2e372532bn,
        0xca273eceea26619cn, 0xd186b8c721c0c207n, 0xeada7dd6cde0eb1en, 0xf57d4f7fee6ed178n,
        0x06f067aa72176fban, 0x0a637dc5a2c898a6n, 0x113f9804bef90daen, 0x1b710b35131c471bn,
        0x28db77f523047d84n, 0x32caab7b40c72493n, 0x3c9ebe0a15c9bebcn, 0x431d67c49c100d4cn,
        0x4cc5d4becb3e42b6n, 0x597f299cfc657e2an, 0x5fcb6fab3ad6faecn, 0x6c44198c4a475817n
    ];
    const M64 = 0xffffffffffffffffn;
    const rotr64 = (x, n) => ((x >> BigInt(n)) | (x << BigInt(64 - n))) & M64;

    function sha512Bytes(inputBytes) {
        const len = inputBytes.length;
        const bitLen = BigInt(len) * 8n;
        const rem = (len + 1 + 16) % 128;
        const padZero = rem === 0 ? 0 : 128 - rem;
        const buf = new Uint8Array(len + 1 + padZero + 16);
        buf.set(inputBytes, 0);
        buf[len] = 0x80;
        let b = bitLen;
        for (let i = 0; i < 8; i++) {
            buf[buf.length - 1 - i] = Number(b & 0xffn);
            b >>= 8n;
        }
        let h0 = 0x6a09e667f3bcc908n, h1 = 0xbb67ae8584caa73bn, h2 = 0x3c6ef372fe94f82bn, h3 = 0xa54ff53a5f1d36f1n;
        let h4 = 0x510e527fade682d1n, h5 = 0x9b05688c2b3e6c1fn, h6 = 0x1f83d9abfb41bd6bn, h7 = 0x5be0cd19137e2179n;
        const W = new Array(80);
        for (let off = 0; off < buf.length; off += 128) {
            for (let i = 0; i < 16; i++) {
                let v = 0n;
                for (let j = 0; j < 8; j++) v = (v << 8n) | BigInt(buf[off + i * 8 + j]);
                W[i] = v;
            }
            for (let i = 16; i < 80; i++) {
                const s0 = rotr64(W[i - 15], 1) ^ rotr64(W[i - 15], 8) ^ (W[i - 15] >> 7n);
                const s1 = rotr64(W[i - 2], 19) ^ rotr64(W[i - 2], 61) ^ (W[i - 2] >> 6n);
                W[i] = (W[i - 16] + s0 + W[i - 7] + s1) & M64;
            }
            let a = h0, b0 = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
            for (let i = 0; i < 80; i++) {
                const S1 = rotr64(e, 14) ^ rotr64(e, 18) ^ rotr64(e, 41);
                const ch = (e & f) ^ ((~e & M64) & g);
                const t1 = (h + S1 + ch + K512[i] + W[i]) & M64;
                const S0 = rotr64(a, 28) ^ rotr64(a, 34) ^ rotr64(a, 39);
                const maj = (a & b0) ^ (a & c) ^ (b0 & c);
                const t2 = (S0 + maj) & M64;
                h = g; g = f; f = e; e = (d + t1) & M64;
                d = c; c = b0; b0 = a; a = (t1 + t2) & M64;
            }
            h0 = (h0 + a) & M64; h1 = (h1 + b0) & M64; h2 = (h2 + c) & M64; h3 = (h3 + d) & M64;
            h4 = (h4 + e) & M64; h5 = (h5 + f) & M64; h6 = (h6 + g) & M64; h7 = (h7 + h) & M64;
        }
        const out = new Uint8Array(64);
        const hs = [h0, h1, h2, h3, h4, h5, h6, h7];
        for (let i = 0; i < 8; i++) {
            let v = hs[i];
            for (let j = 7; j >= 0; j--) { out[i * 8 + j] = Number(v & 0xffn); v >>= 8n; }
        }
        return out;
    }

    const ED_Q = (1n << 255n) - 19n;
    const ED_L = (1n << 252n) + 27742317777372353535851937790883648493n;
    function modQ(a) { const r = a % ED_Q; return r >= 0n ? r : r + ED_Q; }
    function powMod(b, e, m) {
        let r = 1n;
        b = b % m;
        if (b < 0n) b += m;
        while (e > 0n) {
            if (e & 1n) r = (r * b) % m;
            b = (b * b) % m;
            e >>= 1n;
        }
        return r;
    }
    const ED_D = modQ(-121665n * powMod(121666n, ED_Q - 2n, ED_Q));
    const ED_I = powMod(2n, (ED_Q - 1n) >> 2n, ED_Q);
    function edRecoverX(y) {
        const y2 = modQ(y * y);
        const xx = modQ((y2 - 1n) * powMod(modQ(ED_D * y2 + 1n), ED_Q - 2n, ED_Q));
        let x = powMod(xx, (ED_Q + 3n) >> 3n, ED_Q);
        if (modQ(x * x - xx) !== 0n) x = modQ(x * ED_I);
        return (x & 1n) ? (ED_Q - x) : x;
    }
    const ED_By = modQ(4n * powMod(5n, ED_Q - 2n, ED_Q));
    const ED_G = [edRecoverX(ED_By), ED_By];

    function edAdd(P, Q) {
        const [x1, y1] = P, [x2, y2] = Q;
        const d = modQ(ED_D * x1 * x2 * y1 * y2);
        return [
            modQ((x1 * y2 + x2 * y1) * powMod(modQ(1n + d), ED_Q - 2n, ED_Q)),
            modQ((y1 * y2 + x1 * x2) * powMod(modQ(1n - d), ED_Q - 2n, ED_Q))
        ];
    }
    function edMul(P, e) {
        let R = [0n, 1n], T = P, k = e;
        while (k > 0n) {
            if (k & 1n) R = edAdd(R, T);
            T = edAdd(T, T);
            k >>= 1n;
        }
        return R;
    }
    function leBytesToBigInt(arr) {
        let r = 0n;
        for (let i = arr.length - 1; i >= 0; i--) r = (r << 8n) | BigInt(arr[i]);
        return r;
    }
    function decodeEdPoint(b32) {
        const xSign = (b32[31] >> 7) & 1;
        const cp = new Uint8Array(b32);
        cp[31] &= 0x7f;
        const y = leBytesToBigInt(cp);
        if (y >= ED_Q) return null;
        const y2 = modQ(y * y);
        const u = modQ(y2 - 1n);
        const v = modQ(ED_D * y2 + 1n);
        const xx = modQ(u * powMod(v, ED_Q - 2n, ED_Q));
        let x = powMod(xx, (ED_Q + 3n) >> 3n, ED_Q);
        if (modQ(x * x - xx) !== 0n) x = modQ(x * ED_I);
        if (modQ(x * x - xx) !== 0n) return null;
        if (x === 0n && xSign === 1) return null;
        if (Number(x & 1n) !== xSign) x = ED_Q - x;
        return [x, y];
    }
    function hexToBytes(hex) {
        if (!hex || typeof hex !== 'string' || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
        const u = new Uint8Array(hex.length / 2);
        for (let i = 0; i < u.length; i++) u[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
        return u;
    }
    const GATE_NONCE = randomHex(32);
    let sealedTicket = null;

    function sha512Hex(str) {
        const u = sha512Bytes(new TextEncoder().encode(String(str)));
        let out = '';
        for (let i = 0; i < u.length; i++) out += u[i].toString(16).padStart(2, '0');
        return out;
    }

    function parseExpiresMs(str) {
        const s = String(str || '').trim();
        if (!s || /vĩnh viễn|lifetime|forever|unlimited/i.test(s)) return Infinity;
        const iso = s.includes(' ') && !s.includes('T') ? s.replace(' ', 'T') : s;
        let t = Date.parse(iso);
        if (!Number.isFinite(t)) {
            const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
            if (m) t = Date.parse(`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}T23:59:59`);
        }
        return Number.isFinite(t) ? t : (Date.now() + 86400000);
    }

    function sealLicenseTicket(data) {
        const expMs = parseExpiresMs(data.expiresAt);
        if (expMs <= Date.now()) return false;
        const anchor = sha512Hex(PK_HEX + '|' + VERIFY_API).slice(0, 16);
        const proof = sha512Hex(`${GATE_NONCE}|${anchor}|${data.key}|${data.hwid}|${data.edSig}|${data.edTs}|${data.expiresAt}`);
        sealedTicket = { key: data.key, hwid: data.hwid, edSig: data.edSig, edTs: data.edTs, expiresAt: data.expiresAt, expMs, anchor, proof };
        return true;
    }

    function verifySeal(expectedAnchor = '93e7d590b85d867a', strictLive = false) {
        try {
            const liveAnchor = sha512Hex(PK_HEX + '|' + VERIFY_API).slice(0, 16);
            if (expectedAnchor && liveAnchor !== expectedAnchor) return false;
            if (sealedTicket && licenseState.licensed) {
                const expectProof = sha512Hex(`${GATE_NONCE}|${liveAnchor}|${sealedTicket.key}|${sealedTicket.hwid}|${sealedTicket.edSig}|${sealedTicket.edTs}|${sealedTicket.expiresAt}`);
                return checkMatch(expectProof, sealedTicket.proof) && sealedTicket.hwid === cachedHwid && sealedTicket.expMs > Date.now();
            }
            if (strictLive || (typeof location !== 'undefined' && /^https?:$/i.test(location.protocol || ''))) return false;
            return !!IOE.state?.licensed;
        } catch (e) {
            return false;
        }
    }
    function checkMatch(a, b) {
        if (!a || !b || a.length !== b.length) return false;
        let diff = 0;
        for (let i = 0; i < a.length; i++) diff |= (a.charCodeAt(i) ^ b.charCodeAt(i));
        return diff === 0;
    }

    function verifyEd25519(sigHex, msgStr, pkHex = PK_HEX) {
        try {
            const sig = hexToBytes(sigHex);
            const pk = hexToBytes(pkHex);
            if (!sig || sig.length !== 64 || !pk || pk.length !== 32) return false;
            const R = decodeEdPoint(sig.subarray(0, 32));
            const A = decodeEdPoint(pk);
            const S = leBytesToBigInt(sig.subarray(32, 64));
            if (!R || !A || S >= ED_L) return false;
            const msgBytes = new TextEncoder().encode(String(msgStr));
            const inp = new Uint8Array(32 + 32 + msgBytes.length);
            inp.set(sig.subarray(0, 32), 0);
            inp.set(pk, 32);
            inp.set(msgBytes, 64);
            const h = leBytesToBigInt(sha512Bytes(inp)) % ED_L;
            const left = edMul(ED_G, S);
            const right = edAdd(R, edMul(A, h));
            return left[0] === right[0] && left[1] === right[1];
        } catch (e) {
            return false;
        }
    }

    /* ================= 2. CROSS-ORIGIN STORAGE & HARDWARE HWID ================= */
    function idbRead(key) {
        return new Promise((resolve) => {
            try {
                if (typeof indexedDB === 'undefined' || typeof location === 'undefined' || !/^https?:$/i.test(location.protocol || '')) {
                    return resolve('');
                }
                let done = false;
                const finish = (val) => { if (!done) { done = true; resolve(val); } };
                setTimeout(() => finish(''), 350);
                const req = indexedDB.open('yanzioe_kv_v1', 1);
                req.onupgradeneeded = () => {
                    const db = req.result;
                    if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
                };
                req.onsuccess = () => {
                    try {
                        const db = req.result;
                        const tx = db.transaction('kv', 'readonly');
                        const g = tx.objectStore('kv').get(key);
                        g.onsuccess = () => { db.close(); finish(typeof g.result === 'string' ? g.result : ''); };
                        g.onerror = () => { db.close(); finish(''); };
                    } catch (e) { finish(''); }
                };
                req.onerror = () => finish('');
            } catch (e) { resolve(''); }
        });
    }

    function idbWrite(key, val) {
        try {
            if (typeof indexedDB === 'undefined' || typeof location === 'undefined' || !/^https?:$/i.test(location.protocol || '')) return;
            const req = indexedDB.open('yanzioe_kv_v1', 1);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
            };
            req.onsuccess = () => {
                try {
                    const db = req.result;
                    const tx = db.transaction('kv', 'readwrite');
                    if (val) tx.objectStore('kv').put(val, key);
                    else tx.objectStore('kv').delete(key);
                    tx.oncomplete = () => db.close();
                    tx.onerror = () => db.close();
                } catch (e) {}
            };
        } catch (e) {}
    }

    async function kvGet(key) {
        try {
            if (document.documentElement?.dataset?.ioeBridge === '1') {
                const res = await new Promise((resolve) => {
                    const id = 'ioesg_' + Math.random().toString(36).slice(2);
                    const tm = setTimeout(() => { window.removeEventListener('message', onMsg); resolve(null); }, 1200);
                    function onMsg(ev) {
                        if (ev.source !== window || ev.data?.type !== 'IOE_BRIDGE_STORAGE_RES' || ev.data?.id !== id) return;
                        clearTimeout(tm); window.removeEventListener('message', onMsg); resolve(ev.data.value ?? null);
                    }
                    window.addEventListener('message', onMsg);
                    window.postMessage({ type: 'IOE_BRIDGE_STORAGE_GET', id, key }, '*');
                });
                if (res) return res;
            }
        } catch (e) {}
        try {
            if (typeof GM_getValue === 'function') {
                const gmVal = GM_getValue(key, '');
                if (gmVal) return gmVal;
            }
        } catch (e) {}
        try { const ls = localStorage.getItem(key); if (ls) return ls; } catch (e) {}
        try { const ss = sessionStorage.getItem(key); if (ss) return ss; } catch (e) {}
        try {
            const wn = JSON.parse(window.name || '{}');
            if (wn && wn[key]) return wn[key];
        } catch (e) {}
        try {
            const m = new RegExp('(?:^|;\\s*)' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=([^;]+)').exec(document.cookie || '');
            if (m) return decodeURIComponent(m[1]);
        } catch (e) {}
        try {
            const idbVal = await idbRead(key);
            if (idbVal) return idbVal;
        } catch (e) {}
        return '';
    }

    async function kvSet(key, val) {
        const v = String(val || '');
        try {
            if (document.documentElement?.dataset?.ioeBridge === '1') {
                window.postMessage({ type: 'IOE_BRIDGE_STORAGE_SET', key, value: v }, '*');
            }
        } catch (e) {}
        try { if (typeof GM_setValue === 'function') GM_setValue(key, v); } catch (e) {}
        try {
            if (v) localStorage.setItem(key, v);
            else localStorage.removeItem(key);
        } catch (e) {}
        try {
            if (v) sessionStorage.setItem(key, v);
            else sessionStorage.removeItem(key);
        } catch (e) {}
        try {
            let wn = {};
            try { wn = JSON.parse(window.name || '{}'); } catch (e) {}
            if (v) wn[key] = v; else delete wn[key];
            window.name = JSON.stringify(wn);
        } catch (e) {}
        try {
            const hostParts = (location.hostname || '').split('.');
            const rootDom = hostParts.length >= 2 ? `; domain=.${hostParts.slice(-2).join('.')}` : '';
            if (v) document.cookie = `${key}=${encodeURIComponent(v)}; path=/${rootDom}; max-age=315360000; SameSite=Lax`;
            else document.cookie = `${key}=; path=/${rootDom}; max-age=0; SameSite=Lax`;
        } catch (e) {}
        try { idbWrite(key, v); } catch (e) {}
    }

    let cachedHwid = '';
    async function getHardwareHwid() {
        if (cachedHwid) return cachedHwid;
        let stored = await kvGet(HWID_STORAGE_KEY);
        if (stored && /^IOE-[0-9A-F]{20,32}$/.test(stored)) {
            cachedHwid = stored;
            return cachedHwid;
        }
        const parts = [
            navigator.platform || '',
            String(navigator.hardwareConcurrency || 0),
            String(navigator.deviceMemory || 0),
            `${screen?.width || 0}x${screen?.height || 0}x${screen?.colorDepth || 0}`,
            (Intl.DateTimeFormat().resolvedOptions().timeZone || '')
        ];
        try {
            const glC = document.createElement('canvas');
            const gl = glC.getContext('webgl') || glC.getContext('experimental-webgl');
            if (gl) {
                const dbg = gl.getExtension('WEBGL_debug_renderer_info');
                if (dbg) {
                    parts.push(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || '');
                    parts.push(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
                }
            }
        } catch (e) {}
        try {
            const c = document.createElement('canvas');
            c.width = 180; c.height = 30;
            const ctx = c.getContext('2d');
            if (ctx) {
                ctx.font = '14px sans-serif';
                ctx.fillText('YanzIOE_HW_v1.2', 4, 20);
                parts.push(c.toDataURL().slice(-48));
            }
        } catch (e) {}
        const digest = sha512Bytes(new TextEncoder().encode('IOEHW2|' + parts.join('|')));
        let hx = '';
        for (let i = 0; i < 14; i++) hx += digest[i].toString(16).padStart(2, '0').toUpperCase();
        cachedHwid = 'IOE-' + hx;
        await kvSet(HWID_STORAGE_KEY, cachedHwid);
        return cachedHwid;
    }

    function randomHex(byteLen = 16) {
        const u = new Uint8Array(byteLen);
        if (global.crypto?.getRandomValues) global.crypto.getRandomValues(u);
        else for (let i = 0; i < byteLen; i++) u[i] = Math.floor(Math.random() * 256);
        return Array.from(u, b => b.toString(16).padStart(2, '0')).join('');
    }

    /* ================= 3. LICENSE STATE & VERIFICATION ================= */
    const licenseState = {
        licensed: false,
        key: '',
        hwid: '',
        expiresAt: '',
        duration: '',
        daysLeft: 0,
        lastError: ''
    };

    async function verifyKeyRemote(rawKey) {
        const keyCode = String(rawKey || '').trim().toUpperCase();
        if (!keyCode) {
            licenseState.lastError = 'Vui lòng nhập mã Key YANZ-IOE-...';
            return { ok: false, error: licenseState.lastError };
        }
        const hwid = await getHardwareHwid();
        const nonce = randomHex(16);
        const body = JSON.stringify({ key: keyCode, hwid, game: 'yanz-ioe-vip', nonce });
        try {
            let res;
            if (IOE.net?.requestExternal) {
                res = await IOE.net.requestExternal(VERIFY_API, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body,
                    timeoutMs: 15000
                });
            } else {
                const fr = await fetch(VERIFY_API, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body
                });
                res = { ok: fr.ok, status: fr.status, text: await fr.text() };
            }
            if (!res || !res.text) {
                licenseState.lastError = 'Không kết nối được server bản quyền. Vui lòng thử lại!';
                return { ok: false, error: licenseState.lastError };
            }
            let j;
            try { j = JSON.parse(res.text); } catch (e) {
                licenseState.lastError = 'Server đang khởi động (Cold Start), vui lòng bấm Kích Hoạt lại sau vài giây!';
                return { ok: false, error: licenseState.lastError };
            }
            if (!j || !j.valid) {
                licenseState.licensed = false;
                licenseState.lastError = j?.error || 'Key không hợp lệ hoặc sai HWID!';
                if (j?.expired || j?.banned || res.status === 404 || res.status === 403) {
                    await kvSet(SESSION_CACHE_KEY, '');
                }
                return { ok: false, error: licenseState.lastError, hwidLocked: !!j?.hwid_locked };
            }

            const respKey = String(j.key || keyCode).trim().toUpperCase();
            const respHwid = String(j.hwid || hwid);
            const respExp = String(j.expires_at || 'Vĩnh Viễn (Lifetime)');
            const edSig = String(j.ed_sig || '');
            const edTs = String(j.ed_ts || '');
            const canonMsg = `YIOE1|${respKey}|${respHwid}|${nonce}|${edTs}|${respExp}`;
            if (!verifyEd25519(edSig, canonMsg) || !sealLicenseTicket({ key: respKey, hwid, edSig, edTs, expiresAt: respExp })) {
                sealedTicket = null;
                licenseState.licensed = false;
                licenseState.lastError = 'Chữ ký bảo mật Ed25519 từ server không khớp! Từ chối kích hoạt.';
                return { ok: false, error: licenseState.lastError };
            }

            licenseState.licensed = true;
            licenseState.key = respKey;
            licenseState.hwid = hwid;
            licenseState.expiresAt = respExp;
            licenseState.duration = String(j.duration || '');
            licenseState.daysLeft = Number(j.days_left ?? 0);
            licenseState.lastError = '';
            IOE.state.licensed = true;

            await kvSet(KEY_STORAGE_KEY, respKey);
            await kvSet(SESSION_CACHE_KEY, JSON.stringify({
                key: respKey,
                hwid,
                nonce,
                ed_ts: edTs,
                ed_sig: edSig,
                expires_at: respExp,
                duration: licenseState.duration,
                days_left: licenseState.daysLeft,
                cachedAt: Date.now()
            }));
            IOE.events.emit('licenseVerified', { ...licenseState });
            return { ok: true, state: { ...licenseState } };
        } catch (err) {
            licenseState.lastError = 'Lỗi kết nối: ' + (err?.message || String(err));
            return { ok: false, error: licenseState.lastError };
        }
    }

    async function clearKey() {
        sealedTicket = null;
        licenseState.licensed = false;
        licenseState.key = '';
        IOE.state.licensed = false;
        await kvSet(KEY_STORAGE_KEY, '');
        await kvSet(SESSION_CACHE_KEY, '');
        showLicenseModal('Đã xóa Key cũ. Vui lòng nhập Key mới!');
    }

    /* ================= 4. ACTIVATION GLASSMORPHISM MODAL ================= */
    const MODAL_ID = 'yanzioe-license-modal';

    function removeLicenseModal() {
        document.getElementById(MODAL_ID)?.remove();
    }

    async function showLicenseModal(statusText = '') {
        if (licenseState.licensed || win !== win.top) return;
        const hwid = await getHardwareHwid();
        IOE.onBodyReady(() => {
            if (licenseState.licensed) return;
            let wrap = document.getElementById(MODAL_ID);
            if (!wrap) {
                wrap = document.createElement('div');
                wrap.id = MODAL_ID;
                wrap.style.cssText = 'position:fixed;top:18px;right:18px;z-index:2147483647;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;width:335px;max-width:94vw;';
                wrap.innerHTML = `
                    <div style="background:rgba(15,23,42,0.97);backdrop-filter:blur(18px);border:1px solid rgba(56,189,248,0.55);border-radius:14px;box-shadow:0 16px 48px rgba(0,0,0,0.7);color:#f8fafc;overflow:hidden;">
                        <div style="padding:12px 15px;background:linear-gradient(135deg,rgba(2,132,199,0.28),rgba(99,102,241,0.22));border-bottom:1px solid rgba(56,189,248,0.28);display:flex;align-items:center;justify-content:space-between;">
                            <div style="display:flex;align-items:center;gap:8px;">
                                <span style="font-size:17px;">🔐</span>
                                <strong style="font-size:13.5px;color:#38bdf8;letter-spacing:0.4px;">YANZIOE VIP • BẢN QUYỀN</strong>
                            </div>
                            <span style="background:#0284c7;color:#fff;font-size:10px;padding:2px 6px;border-radius:5px;font-weight:800;">v${IOE.escHtml ? IOE.escHtml(IOE.version || '1.2.2') : (IOE.version || '1.2.2')}</span>
                        </div>
                        <div style="padding:14px 15px;">
                            <div style="font-size:11.5px;color:#cbd5e1;margin-bottom:8px;line-height:1.45;">
                                Nhập mã Key <strong style="color:#38bdf8;">YANZ-IOE-...</strong> đã mua tại <strong>YanzBn Shop</strong> để mở khóa công cụ tự giải đề &amp; Canvas trên IOE.vn.
                            </div>
                            <input id="yanzioe-lic-inp" type="text" placeholder="YANZ-IOE-XXXX-XXXX-XXXX" autocomplete="off" style="width:100%;box-sizing:border-box;background:rgba(2,6,23,0.75);border:1px solid rgba(56,189,248,0.45);border-radius:8px;color:#f8fafc;padding:9px 10px;font-size:12.5px;font-weight:700;letter-spacing:0.6px;outline:none;text-transform:uppercase;">
                            <div id="yanzioe-lic-status" style="display:none;margin-top:8px;padding:7px 9px;border-radius:6px;font-size:11px;line-height:1.4;word-break:break-word;"></div>
                            <div style="display:flex;gap:7px;margin-top:10px;">
                                <button id="yanzioe-lic-btn" type="button" style="flex:2;background:linear-gradient(135deg,#0284c7,#2563eb);color:#fff;border:none;border-radius:8px;padding:9px 10px;font-size:12px;font-weight:800;cursor:pointer;">🔓 Kích Hoạt Ngay</button>
                                <button id="yanzioe-lic-paste" type="button" style="flex:1;background:#1e293b;color:#cbd5e1;border:1px solid rgba(148,163,184,0.35);border-radius:8px;padding:9px 8px;font-size:11.5px;font-weight:700;cursor:pointer;">📋 Dán</button>
                            </div>
                            <div style="margin-top:10px;padding:7px 9px;background:rgba(30,41,59,0.75);border-radius:7px;display:flex;align-items:center;justify-content:space-between;gap:6px;">
                                <span style="font-size:10.5px;color:#94a3b8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">HWID: <strong id="yanzioe-lic-hwid" style="color:#e2e8f0;font-family:monospace;"></strong></span>
                                <button id="yanzioe-lic-cphwid" type="button" style="background:rgba(56,189,248,0.16);border:1px solid rgba(56,189,248,0.35);color:#38bdf8;border-radius:5px;padding:2px 7px;font-size:10px;font-weight:700;cursor:pointer;">Copy</button>
                            </div>
                            <div style="margin-top:9px;display:flex;justify-content:space-between;font-size:11px;">
                                <a href="${SHOP_URL}" target="_blank" rel="noopener" style="color:#38bdf8;text-decoration:none;font-weight:700;">🛒 Mua Key YanzBn</a>
                                <a href="${RESET_URL}" target="_blank" rel="noopener" style="color:#fbbf24;text-decoration:none;font-weight:700;">🔄 Đổi Máy (Reset HWID)</a>
                            </div>
                        </div>
                    </div>
                `;
                document.body.appendChild(wrap);

                const inp = document.getElementById('yanzioe-lic-inp');
                const btn = document.getElementById('yanzioe-lic-btn');
                const pst = document.getElementById('yanzioe-lic-paste');
                const cpBtn = document.getElementById('yanzioe-lic-cphwid');
                const setSt = (msg, isErr) => {
                    const stEl = document.getElementById('yanzioe-lic-status');
                    if (!stEl) return;
                    if (!msg) { stEl.style.display = 'none'; return; }
                    stEl.style.display = 'block';
                    stEl.style.background = isErr ? 'rgba(239,68,68,0.16)' : 'rgba(16,185,129,0.16)';
                    stEl.style.border = isErr ? '1px solid rgba(239,68,68,0.45)' : '1px solid rgba(16,185,129,0.45)';
                    stEl.style.color = isErr ? '#fca5a5' : '#6ee7b7';
                    stEl.textContent = msg;
                };

                const doActivate = async () => {
                    const k = (inp?.value || '').trim().toUpperCase();
                    if (!k) { setSt('Vui lòng nhập mã Key trước!', true); return; }
                    btn.disabled = true;
                    btn.textContent = '⏳ Đang xác thực...';
                    setSt('Đang kiểm tra bản quyền & HWID với YanzBn Shop...', false);
                    const r = await verifyKeyRemote(k);
                    btn.disabled = false;
                    btn.textContent = '🔓 Kích Hoạt Ngay';
                    if (r.ok) {
                        setSt(`✓ Kích hoạt thành công! Hạn: ${licenseState.expiresAt}`, false);
                        setTimeout(() => removeLicenseModal(), 550);
                    } else {
                        setSt(r.error || 'Kích hoạt thất bại!', true);
                    }
                };
                btn?.addEventListener('click', doActivate);
                inp?.addEventListener('keydown', (e) => { if (e.key === 'Enter') doActivate(); });
                pst?.addEventListener('click', async () => {
                    try {
                        const txt = await navigator.clipboard.readText();
                        if (txt && inp) inp.value = txt.trim().toUpperCase();
                    } catch (e) { setSt('Trình duyệt chặn đọc Clipboard, hãy bấm Ctrl+V vào ô nhập!', true); }
                });
                cpBtn?.addEventListener('click', async () => {
                    try { await navigator.clipboard.writeText(hwid); } catch (e) {}
                    IOE.toast('✓ Đã copy HWID: ' + hwid, 1500);
                });
            }

            const hwidEl = document.getElementById('yanzioe-lic-hwid');
            if (hwidEl) hwidEl.textContent = hwid;
            const stEl = document.getElementById('yanzioe-lic-status');
            if (stEl && statusText) {
                stEl.style.display = 'block';
                stEl.style.background = 'rgba(245,158,11,0.16)';
                stEl.style.border = '1px solid rgba(245,158,11,0.45)';
                stEl.style.color = '#fde68a';
                stEl.textContent = statusText;
            }
        });
    }

    async function bootstrapLicenseGate() {
        if (typeof location !== 'undefined' && location.protocol.startsWith('http')) {
            for (let i = 0; i < 10 && document.documentElement?.dataset?.ioeBridge !== '1'; i++) {
                await new Promise(r => setTimeout(r, 25));
            }
        }
        const hwid = await getHardwareHwid();
        licenseState.hwid = hwid;

        // 1. Validate short offline grace cache if signature YIOE1 intact (max 30 min)
        try {
            const rawCache = await kvGet(SESSION_CACHE_KEY);
            if (rawCache) {
                const c = JSON.parse(rawCache);
                const ageMs = Date.now() - Number(c.cachedAt || 0);
                const msg = `YIOE1|${c.key}|${c.hwid}|${c.nonce}|${c.ed_ts}|${c.expires_at}`;
                if (c.key && c.hwid === hwid && ageMs >= 0 && ageMs < 1800000 && verifyEd25519(c.ed_sig, msg) &&
                    sealLicenseTicket({ key: c.key, hwid, edSig: c.ed_sig, edTs: c.ed_ts, expiresAt: c.expires_at })) {
                    licenseState.licensed = true;
                    licenseState.key = c.key;
                    licenseState.expiresAt = c.expires_at;
                    licenseState.duration = c.duration || '';
                    licenseState.daysLeft = Number(c.days_left ?? 0);
                    IOE.state.licensed = true;
                    IOE.events.emit('licenseVerified', { ...licenseState });
                    // Background silent re-check to catch revocations/expirations
                    verifyKeyRemote(c.key).then(res => {
                        if (!res.ok) showLicenseModal(res.error);
                    });
                    return true;
                }
            }
        } catch (e) {}

        // 2. Try saved key from storage
        const savedKey = (await kvGet(KEY_STORAGE_KEY)).trim().toUpperCase();
        if (savedKey) {
            const res = await verifyKeyRemote(savedKey);
            if (res.ok) return true;
            await showLicenseModal(res.error);
            return false;
        }

        // 3. Prompt user cleanly
        await showLicenseModal();
        return false;
    }

    Object.defineProperty(IOE, 'kv', {
        value: Object.freeze({ get: kvGet, set: kvSet }),
        enumerable: true,
        writable: false,
        configurable: false
    });
    const licApi = Object.freeze({
        getState: () => ({ ...licenseState }),
        isLicensed: () => verifySeal('93e7d590b85d867a', false),
        verifySeal,
        getHardwareHwid,
        verifyKeyRemote,
        verifyEd25519,
        clearKey,
        showLicenseModal,
        bootstrap: bootstrapLicenseGate
    });
    Object.defineProperty(IOE, 'license', {
        value: licApi,
        enumerable: true,
        writable: false,
        configurable: false
    });
    if (typeof location === 'undefined' || !/^https?:$/i.test(location.protocol || '')) {
        win.YanzIOELicense = licApi;
    }

    bootstrapLicenseGate();
})(__yanz_scope);


/* --- functions/oneko.js --- */
(function (global) {
    'use strict';
    let nekoEl = null;
    let nekoX = 32, nekoY = 32, mouseX = 0, mouseY = 0, frameCount = 0;

    function initOneko() {
        if (nekoEl) return;
        nekoEl = document.createElement('div');
        nekoEl.id = 'yanz-oneko';
        nekoEl.style.cssText = 'width:32px;height:32px;position:fixed;pointer-events:none;z-index:9999998;image-rendering:pixelated;display:none;';
        nekoEl.innerHTML = '<span style="font-size:24px;">🐱</span>';
        document.body.appendChild(nekoEl);

        window.addEventListener('mousemove', (e) => {
            mouseX = e.clientX;
            mouseY = e.clientY;
        });

        function frame() {
            if (global.IOE?.features?.oneko && nekoEl) {
                nekoEl.style.display = 'block';
                const diffX = mouseX - nekoX;
                const diffY = mouseY - nekoY;
                const dist = Math.hypot(diffX, diffY);
                if (dist > 10) {
                    nekoX += (diffX / dist) * 4;
                    nekoY += (diffY / dist) * 4;
                }
                nekoEl.style.left = `${nekoX - 16}px`;
                nekoEl.style.top = `${nekoY - 16}px`;
            } else if (nekoEl) {
                nekoEl.style.display = 'none';
            }
            requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
    }

    if (global.IOE?.onBodyReady) {
        global.IOE.onBodyReady(initOneko);
    } else if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initOneko);
    } else {
        initOneko();
    }
})(__yanz_scope);


/* --- functions/questionSpoof.js --- */
(function (global) {
    'use strict';
    const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const IOE = global.IOE || win.IOE;
    if (!IOE) return;

    const origJsonParse = JSON.parse.bind(JSON);

    function checkLicensed() {
        return !!IOE.license?.verifySeal?.('93e7d590b85d867a');
    }

    const HTML_ENTITIES = {
        nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
        rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', ndash: '-', mdash: '-', hellip: '...'
    };

    function decodeHtmlEntities(raw) {
        if (!raw || typeof raw !== 'string') return '';
        return raw
            .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code) => {
                const lc = code.toLowerCase();
                if (HTML_ENTITIES[lc] !== undefined) return HTML_ENTITIES[lc];
                if (lc.startsWith('#x')) {
                    const n = parseInt(lc.slice(2), 16);
                    return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
                }
                if (lc.startsWith('#')) {
                    const n = parseInt(lc.slice(1), 10);
                    return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
                }
                return m;
            })
            .replace(/\u00A0/g, ' ')
            .replace(/[\u2018\u2019`]/g, "'")
            .replace(/[\u201C\u201D]/g, '"');
    }

    function preserveEmphasisText(raw) {
        if (!raw || typeof raw !== 'string') return '';
        const DEFAULT_WRAPPER_COLORS = /^(#?004885|#?ffffff|#?fff|#?000000|#?000|#?333333|#?333|#?222222|#?111111|white|black)$/i;
        let out = raw
            .replace(/<u\b[^>]*>([\s\S]*?)<\/u>/gi, '[$1]')
            .replace(/<span\b[^>]*style=["'][^"']*underline[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi, '[$1]');
        // Only bracket inline highlight <color=...> when it marks a short fragment inside a larger word/phrase (never whole-string wrapper color)
        out = out.replace(/<color=([^>]+)>([\s\S]*?)<\/c(?:olor)?>/gi, (m, col, inner, offset, fullStr) => {
            const cleanInner = String(inner || '').trim();
            const colorVal = String(col || '').trim();
            if (!cleanInner || cleanInner.includes('[') || DEFAULT_WRAPPER_COLORS.test(colorVal)) return cleanInner;
            const before = fullStr.slice(0, offset).replace(/<[^>]+>/g, '');
            const after = fullStr.slice(offset + m.length).replace(/<[^>]+>/g, '');
            const isInlineInsideWord = (/[a-zA-Z]$/.test(before) || /^[a-zA-Z]/.test(after));
            if (isInlineInsideWord && cleanInner.length >= 1 && cleanInner.length <= 5 && !/\s/.test(cleanInner)) {
                return `[${cleanInner}]`;
            }
            return cleanInner;
        });
        return decodeHtmlEntities(out.replace(/<[^>]+>/g, ' '))
            .replace(/\s+/g, ' ')
            .trim();
    }

    function annotateBlanksWithLengths(qText, blankLengths = []) {
        const text = decodeHtmlEntities(String(qText || ''));
        if (!text.includes('_')) return text;
        const hasExplicitArr = Array.isArray(blankLengths) && blankLengths.length > 0;
        let idx = 0;
        return text.replace(/_+/g, (run) => {
            const explicitLen = hasExplicitArr && idx < blankLengths.length ? Number(blankLengths[idx] || 0) : null;
            idx++;
            if (explicitLen !== null) {
                if (explicitLen > 0 && explicitLen < 18) {
                    return `${run}(${explicitLen} ${explicitLen === 1 ? 'char' : 'chars'})`;
                }
                return `${run}(blank ${idx}, any word length)`;
            }
            const len = run.length;
            return `${run}(${len} ${len === 1 ? 'char' : 'chars'})`;
        });
    }

    function extractMissingLetters(questionText, answerStr, maxInput = 0, fullWordHint = '') {
        const rawAns = decodeHtmlEntities(String(answerStr || '')).trim();
        const maxN = Number(maxInput || 0);
        if (!rawAns || maxN <= 0) return rawAns;

        const qClean = decodeHtmlEntities(String(questionText || '').replace(/<[^>]+>/g, ' '));
        const candidates = [];
        if (fullWordHint && String(fullWordHint).trim()) candidates.push(decodeHtmlEntities(String(fullWordHint)).trim());
        candidates.push(rawAns);

        // Locate partial word masks whose underscore count matches maxInput
        // Supports "sc__ol", "t_m_rrow", "b _ a u t _ f _ l", "sc _ _ ol", "e-m__l", "o'cl__k"
        const masks = [];
        const addMask = (rawToken) => {
            if (!rawToken || !rawToken.includes('_')) return;
            const compact = rawToken.replace(/\s+/g, '');
            const uCount = (compact.match(/_/g) || []).length;
            if (uCount === maxN && /[a-zA-Z]/.test(compact) && compact.length <= 24 && !masks.includes(compact)) {
                masks.push(compact);
            }
        };
        const singleCharSpacedRx = /\b([a-zA-Z_](?:\s+[a-zA-Z_]){2,})\b/g;
        let sm;
        while ((sm = singleCharSpacedRx.exec(qClean)) !== null) addMask(sm[1]);

        const hybridSpacedRx = /(?:^|[\s([{"'])([a-zA-Z'-]{1,6}\s+(?:_\s*)+(?:[a-zA-Z'-]{1,6})?|(?:_\s+)+[a-zA-Z'-]{1,6})(?=$|[\s.,!?;:)\]}"'])/g;
        let hm;
        while ((hm = hybridSpacedRx.exec(qClean)) !== null) addMask(hm[1]);

        const compactRx = /(?:^|[\s([{"'])([a-zA-Z'-]*_[a-zA-Z'_-]*)(?=$|[\s.,!?;:)\]}"'])/g;
        let cm;
        while ((cm = compactRx.exec(qClean)) !== null) addMask(cm[1]);

        // Try aligning full word candidates against each partial mask to extract exact missing letters
        for (const mask of masks) {
            const parts = mask.split(/(_+)/);
            const rxStr = '^' + parts.map(p => {
                if (!p) return '';
                if (/^_+$/.test(p)) return `([a-zA-Z'-]{${p.length}})`;
                return p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            }).join('') + '$';
            const rx = new RegExp(rxStr, 'i');
            for (const cand of candidates) {
                const wordsInCand = cand.split(/\s+/).map(w => w.replace(/[^a-zA-Z'-]/g, '')).filter(Boolean);
                const toCheck = [cand.replace(/[^a-zA-Z'-]/g, ''), ...wordsInCand];
                for (const w of toCheck) {
                    if (w.length !== mask.length) continue;
                    const m = rx.exec(w);
                    if (m) {
                        const extracted = m.slice(1).join('');
                        if (extracted.length === maxN) return extracted;
                    }
                }
            }
        }

        // Exact length check (NEVER blindly slice a wrong-length word into truncated garbage!)
        if (rawAns.length === maxN) return rawAns;
        const keepHyphen = rawAns.replace(/[^a-zA-Z0-9'-]/g, '');
        if (keepHyphen.length === maxN) return keepHyphen;
        const lettersOnly = rawAns.replace(/[^a-zA-Z0-9']/g, '');
        if (lettersOnly.length === maxN) return lettersOnly;
        return rawAns;
    }

    function alignMultiBlanks(questionText, rawBlanks, blankLengths, fullWords = []) {
        const lens = Array.isArray(blankLengths) ? blankLengths.map(n => Number(n || 0)) : [];
        if (lens.length === 0) return [];
        const qClean = decodeHtmlEntities(String(questionText || '').replace(/<[^>]+>/g, ' '));
        const tokens = [];
        const tokRx = /[a-zA-Z'-]*_[a-zA-Z'_-]*/g;
        let tm;
        while ((tm = tokRx.exec(qClean)) !== null) {
            const runs = tm[0].match(/_+/g) || [];
            const uCount = runs.reduce((a, b) => a + b.length, 0);
            if (uCount > 0) tokens.push({ token: tm[0], uCount, runLens: runs.map(r => r.length) });
        }

        // Map each blank index to its enclosing token & run offset (handles multi-run words like "d_ct_r" -> [1, 1])
        const blankTokenInfo = new Array(lens.length).fill(null);
        let bCursor = 0;
        for (const tk of tokens) {
            if (bCursor + tk.runLens.length <= lens.length &&
                tk.runLens.every((rl, k) => lens[bCursor + k] === rl)) {
                let charOff = 0;
                for (let k = 0; k < tk.runLens.length; k++) {
                    blankTokenInfo[bCursor + k] = { token: tk.token, uCount: tk.uCount, charOff, runLen: tk.runLens[k], multiRun: tk.runLens.length > 1 };
                    charOff += tk.runLens[k];
                }
                bCursor += tk.runLens.length;
            }
        }

        const out = [];
        for (let i = 0; i < lens.length; i++) {
            const need = (lens[i] > 0 && lens[i] < 18) ? lens[i] : 0;
            const cand = decodeHtmlEntities(String(rawBlanks[i] ?? '')).trim();
            const fw = decodeHtmlEntities(String(fullWords[i] ?? '')).trim();
            let val = cand;
            if (need > 0) {
                const info = blankTokenInfo[i];
                if (info && /[a-zA-Z]/.test(info.token)) {
                    if (info.multiRun) {
                        const extractedAll = extractMissingLetters(info.token, fw || cand, info.uCount, fw);
                        if (extractedAll.length === info.uCount && val.length !== need) {
                            val = extractedAll.slice(info.charOff, info.charOff + info.runLen);
                        }
                    } else {
                        val = extractMissingLetters(info.token, cand, need, fw);
                    }
                } else if (val.length !== need) {
                    const keepHyphen = val.replace(/[^a-zA-Z0-9'-]/g, '');
                    const lettersOnly = val.replace(/[^a-zA-Z0-9']/g, '');
                    if (keepHyphen.length === need) val = keepHyphen;
                    else if (lettersOnly.length === need) val = lettersOnly;
                    else if (fw && fw.length === need) val = fw;
                    else if (fw && fw.replace(/[^a-zA-Z0-9'-]/g, '').length === need) val = fw.replace(/[^a-zA-Z0-9'-]/g, '');
                    else if (fw && fw.replace(/[^a-zA-Z0-9']/g, '').length === need) val = fw.replace(/[^a-zA-Z0-9']/g, '');
                }
            }
            out.push(val);
        }
        return out;
    }

    function splitMultiBlankString(str, count) {
        const s = String(str || '').trim();
        if (!s) return [];
        if (s.includes('|')) return s.split('|').map(x => x.trim());
        if (count === 1) return [s];
        if (s.includes(',')) {
            const p = s.split(',').map(x => x.trim()).filter(Boolean);
            if (p.length === count) return p;
        }
        const words = s.split(/\s+/).filter(Boolean);
        if (words.length === count) return words;
        return [s];
    }

    /* ================= 1. ADAPTIVE MISTAKE MEMORY ================= */
    const adaptiveMistakes = new Map();
    const aiSolvedCache = new Map();

    function recordAdaptiveMistake(qId, failedAns) {
        if (!qId || !failedAns) return;
        let entry = adaptiveMistakes.get(qId);
        if (!entry) {
            entry = { qId, wrong: new Set() };
            adaptiveMistakes.set(qId, entry);
        }
        entry.wrong.add(String(failedAns).trim().toLowerCase());
        const qIdPrefix = `|id:${String(qId)}|`;
        for (const k of Array.from(aiSolvedCache.keys())) {
            if (k.includes(qIdPrefix)) aiSolvedCache.delete(k);
        }
    }

    function isAnswerWrong(qId, ans) {
        const entry = adaptiveMistakes.get(qId);
        if (!entry || !ans) return false;
        return entry.wrong.has(String(ans).trim().toLowerCase());
    }

    function getWrongAnswers(qId) {
        const entry = adaptiveMistakes.get(qId);
        return entry ? Array.from(entry.wrong) : [];
    }

    function isValidClozeWord(w) {
        if (!w || typeof w !== 'string') return false;
        const str = w.trim();
        if (str.length < 1 || str.length > 40) return false;
        if (/^[_.\\s-]+$/.test(str) || str.includes('______') || str.includes('...')) return false;
        if (/https?:\/\/|\.com|\.net|\.org|\.vn|\.br|\.py|\.az|\.co|\.kh|\.il|\.hu|\.jp|translate\./i.test(str)) return false;
        if (!/[a-zA-Z]/.test(str)) return false;
        return true;
    }

    function stripOptionPrefix(s, allowBareA = false) {
        let out = decodeHtmlEntities(String(s || '')).replace(/^[A-D]\s*[.:)\]]\s*/, '');
        if (allowBareA) out = out.replace(/^[A-D]\s+/, '');
        return out.trim();
    }

    function cleanOptionList(options = [], preserveRaw = false) {
        if (!Array.isArray(options)) return [];
        if (preserveRaw) return options.map(o => decodeHtmlEntities(String(o || '')).trim()).filter(Boolean);
        const hasPairedBareLabels = options.length >= 2 &&
            options.some(o => /^A\s+\S/.test(String(o || '').trim())) &&
            options.some(o => /^B\s+\S/.test(String(o || '').trim()));
        return options.map(o => stripOptionPrefix(o, hasPairedBareLabels)).filter(Boolean);
    }

    function normalizeKeyStr(s) {
        return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
    }

    /* ================= 2. 0MS INSTANT THINKING GENERATOR ================= */
    function generate0msThinking(qText, ans, tier = '') {
        const lower = String(qText || '').toLowerCase();
        const ansStr = String(ans || '');

        if (lower.includes('order') || lower.includes('reorder') || lower.includes('arrange') || lower.includes('sắp xếp')) {
            return [
                '🧠 [Tư duy 0ms - Cấu trúc câu tiếng Anh]:',
                '• Xác định chủ ngữ (Subject) và động từ chính (Main Verb) trong các thẻ từ.',
                '• Sắp xếp trật tự S + V + O + Adv theo chuẩn ngữ pháp tiếng Anh.',
                '• Kiểm tra liên từ và dấu câu kết thúc.',
                `➔ Kết quả sắp xếp: ${ansStr}`
            ].join('\n');
        }

        if (lower.includes('fill') || lower.includes('blank') || lower.includes('điền')) {
            return [
                '🧠 [Tư duy 0ms - Ngữ pháp & Điền khuyết]:',
                '• Phân tích thì của câu (Tense) và ngữ cảnh xung quanh vị trí trống.',
                '• Xác định từ loại cần điền (danh từ, động từ, tính từ hoặc giới từ đi kèm).',
                '• Đối chiếu biến đổi hình thái từ (V-ing, V-ed, số nhiều).',
                `➔ Từ cần điền: ${ansStr}`
            ].join('\n');
        }

        if (lower.includes('match') || lower.includes('nối') || lower.includes('cặp')) {
            return [
                '🧠 [Tư duy 0ms - Ghép cặp từ vựng & Nghĩa]:',
                '• Quét danh sách các thẻ từ vựng và ảnh/định nghĩa tương ứng.',
                '• Xác định cặp đồng nghĩa / trái nghĩa hoặc từ chỉ vật thể tương ứng.',
                `➔ Cặp ghép: ${ansStr}`
            ].join('\n');
        }

        return [
            '🧠 [Tư duy 0ms - Phân tích ngữ cảnh & Loại trừ]:',
            '• Đọc câu hỏi, xác định trọng tâm ngữ pháp hoặc nghĩa từ vựng.',
            '• Loại trừ các phương án sai thì, sai cấu trúc hoặc không hợp ngữ cảnh.',
            `➔ Đáp án (${tier || 'CAS'}): ${ansStr}`
        ].join('\n');
    }

    /* ================= 3. TIER 1: LOCAL ENGLISH CAS (0MS OFFLINE) ================= */
    const IRREGULAR_VERBS = {
        'go': 'went / gone', 'be': 'was, were / been', 'see': 'saw / seen',
        'do': 'did / done', 'have': 'had / had', 'eat': 'ate / eaten',
        'buy': 'bought / bought', 'take': 'took / taken', 'make': 'made / made',
        'write': 'wrote / written', 'read': 'read / read', 'speak': 'spoke / spoken',
        'come': 'came / come', 'give': 'gave / given', 'find': 'found / found',
        'know': 'knew / known', 'think': 'thought / thought', 'tell': 'told / told',
        'become': 'became / become', 'leave': 'left / left', 'feel': 'felt / felt',
        'put': 'put / put', 'bring': 'brought / brought', 'begin': 'began / begun',
        'keep': 'kept / kept', 'hold': 'held / held', 'stand': 'stood / stood',
        'hear': 'heard / heard', 'let': 'let / let', 'mean': 'meant / meant',
        'set': 'set / set', 'meet': 'met / met', 'run': 'ran / run',
        'pay': 'paid / paid', 'sit': 'sat / sat', 'win': 'won / won',
        'send': 'sent / sent', 'build': 'built / built', 'fall': 'fell / fallen',
        'cut': 'cut / cut', 'sell': 'sold / sold', 'break': 'broke / broken',
        'wear': 'wore / worn', 'choose': 'chose / chosen', 'fly': 'flew / flown',
        'draw': 'drew / drawn', 'drive': 'drove / driven', 'drink': 'drank / drunk',
        'sing': 'sang / sung', 'swim': 'swam / swum', 'teach': 'taught / taught',
        'catch': 'caught / caught', 'sleep': 'slept / slept', 'spend': 'spent / spent',
        'forget': 'forgot / forgotten', 'get': 'got / got'
    };

    const LETTER_BANK = [
        'apple', 'animals', 'afternoon', 'airport', 'airplane', 'always', 'amazing', 'answer', 'august', 'autumn',
        'banana', 'basketball', 'beautiful', 'because', 'bedroom', 'bicycle', 'birthday', 'blackboard', 'breakfast', 'brother', 'building',
        'calendar', 'camera', 'candle', 'cartoon', 'celebrate', 'children', 'chocolate', 'cinema', 'classroom', 'clothes', 'computer', 'country', 'crocodile',
        'daughter', 'december', 'delicious', 'dentist', 'dictionary', 'different', 'difficult', 'dinosaur', 'doctor', 'dolphin', 'drawing',
        'elephant', 'engineer', 'english', 'evening', 'everyday', 'everything', 'example', 'excellent', 'exciting', 'exercise', 'expensive',
        'family', 'fantastic', 'farmer', 'favorite', 'favourite', 'february', 'festival', 'flower', 'football', 'forest', 'friendly', 'fruit', 'furniture',
        'garden', 'giraffe', 'glasses', 'goodbye', 'grandfather', 'grandmother', 'grandparents', 'guitar',
        'halloween', 'hamburger', 'handwriting', 'happiness', 'healthy', 'helicopter', 'history', 'holiday', 'homework', 'hospital', 'hungry', 'husband',
        'icecream', 'important', 'internet', 'island', 'january', 'jacket', 'journalist', 'juice', 'july', 'june',
        'kangaroo', 'keyboard', 'kitchen', 'kitten', 'knowledge', 'language', 'lantern', 'library', 'listen', 'little', 'lizard', 'london',
        'magazine', 'march', 'market', 'mathematics', 'medicine', 'message', 'midnight', 'minute', 'mirror', 'monday', 'monkey', 'morning', 'mountain', 'museum', 'music',
        'natural', 'neighbor', 'neighbour', 'newspaper', 'night', 'notebook', 'november', 'number', 'nurse',
        'october', 'office', 'orange', 'orchestra', 'outside', 'painting', 'pancake', 'parents', 'parrot', 'party', 'passport', 'pencil', 'penguin', 'people', 'pepper', 'person', 'photograph', 'piano', 'picnic', 'picture', 'pineapple', 'playground', 'please', 'pocket', 'police', 'postcard', 'potato', 'practice', 'present', 'pretty', 'primary', 'princess', 'problem', 'project', 'pumpkin', 'pupil', 'purple',
        'quarter', 'question', 'quiet', 'rabbit', 'rainbow', 'raincoat', 'reading', 'remember', 'restaurant', 'river', 'robot', 'ruler',
        'sandwich', 'saturday', 'sausage', 'school', 'science', 'scissors', 'season', 'second', 'september', 'seventeen', 'shopping', 'shoulder', 'sister', 'skateboard', 'snowman', 'soccer', 'soldier', 'something', 'sometimes', 'song', 'special', 'spelling', 'spring', 'stadium', 'station', 'strawberry', 'street', 'student', 'subject', 'subway', 'summer', 'sunday', 'sunglasses', 'supermarket', 'surprise', 'sweater', 'swimming',
        'table', 'teacher', 'telephone', 'television', 'tennis', 'theater', 'theatre', 'thirsty', 'thursday', 'ticket', 'tiger', 'together', 'tomato', 'tomorrow', 'toothache', 'toothbrush', 'tourist', 'traffic', 'train', 'travel', 'treasure', 'triangle', 'trousers', 'tuesday', 'turtle',
        'umbrella', 'uncle', 'understand', 'uniform', 'university', 'usually', 'vacation', 'vegetable', 'vietnam', 'vietnamese', 'village', 'violin', 'visitor', 'volleyball',
        'waiter', 'walking', 'wallet', 'water', 'watermelon', 'weather', 'wednesday', 'weekend', 'welcome', 'window', 'winter', 'wonderful', 'writing',
        'yellow', 'yesterday', 'young', 'zebra'
    ];

    /* ================= 3B. DETERMINISTIC MOET/IOE PHONOLOGY ORACLE (-ed, -s/-es, CORE IPA) ================= */
    const ED_ID_ADJECTIVES = new Set([
        'naked', 'wicked', 'aged', 'learned', 'beloved', 'crooked', 'ragged', 'sacred',
        'rugged', 'blessed', 'dogged', 'wretched', 'legged', 'one-legged', 'two-legged',
        'four-legged', 'hatred', 'jagged', 'cursed', 'crabbed'
    ]);
    const ED_VOICED_SE_VERBS = new Set([
        'used', 'closed', 'raised', 'pleased', 'surprised', 'caused', 'paused', 'amused',
        'confused', 'refused', 'excused', 'accused', 'advised', 'realized', 'realised',
        'organized', 'organised', 'recognized', 'recognised', 'exercised', 'praised',
        'supposed', 'exposed', 'composed', 'proposed', 'opposed', 'bruised', 'cruised',
        'abused', 'infused', 'diffused', 'fused', 'mused', 'phased', 'phrased', 'teased',
        'eased', 'appeased', 'housed', 'aroused', 'browsed', 'drowsed', 'roused', 'disguised',
        'revised', 'devised', 'supervised', 'improvised', 'compromised', 'televised',
        'advertised', 'criticized', 'criticised', 'apologized', 'apologised', 'memorized',
        'memorised', 'summarized', 'summarised', 'emphasized', 'emphasised', 'specialized',
        'specialised', 'symbolized', 'symbolised', 'characterized', 'modernized', 'finalized',
        'visualized', 'localized', 'minimized', 'maximized', 'utilized', 'civilized',
        'colonized', 'harmonized', 'authorized', 'categorized', 'prioritized', 'subsidized',
        'poised', 'noised', 'cleansed', 'paused', 'disposed', 'imposed', 'enclosed', 'disclosed',
        'foreclosed', 'deposed', 'reposed', 'transposed', 'reused', 'misused', 'overused'
    ]);
    const ED_VOICELESS_GH = new Set(['laughed', 'coughed', 'roughed', 'toughed', 'soughed']);

    function classifyEdPronunciation(rawWord) {
        const w = String(rawWord || '').replace(/\[([^\]]+)\]/g, '$1').toLowerCase().replace(/[^a-z-]/g, '').trim();
        if (!w || !w.endsWith('ed') || w.length < 4) return null;
        if (ED_ID_ADJECTIVES.has(w)) return '/ɪd/';
        const stem = w.slice(0, -2);
        if (/(?:t|d)$/.test(stem)) return '/ɪd/';
        if (ED_VOICED_SE_VERBS.has(w)) return '/d/';
        if (ED_VOICELESS_GH.has(w)) return '/t/';
        if (/(?:p|k|f|s|sh|ch|x|ph|c)$/.test(stem)) return '/t/';
        // Silent-e stems like hoped, liked, danced, washed, watched, kissed, boxed, sniffed, stuffed
        if (w.endsWith('ced') || w.endsWith('sed')) {
            if (/(?:ssed|nced|rced|lced|ced|ased|esed|ised|osed|used|nsed|rsed|lsed|psed|tsed|ksed|msed)$/.test(w)) {
                if (w.endsWith('ced') || w.endsWith('ssed') || /(?:ased|ased|nsed|rsed|lsed|psed|tsed|ksed|msed)$/.test(w)) return '/t/';
                // Ambiguous V+sed (e.g. based=/t/ vs raised=/d/) — check common voiceless V+sed list
                if (/^(based|chased|erased|cased|laced|paced|raced|faced|placed|replaced|traced|graced|braced|spaced|embraced|cased|leased|released|ceased|deceased|increased|decreased|greased|creased|promi?sed|practised|practiced|missed|kissed|passed|crossed|dressed|pressed|guessed|stressed|expressed|impressed|discussed|focused|noticed|priced|sliced|diced|spiced|iced|voiced|rejoiced|balanced|danced|glanced|advanced|enhanced|financed|romanced|forced|divorced|sourced|enforced|pierced|sensed|tensed|condensed|dispensed|rinsed|lapsed|collapsed|eclipsed|nursed|pursed|cursed|reversed|immersed|rehearsed|dispersed|versed|pulsed|repulsed|expulsed|convulsed|compulsed)$/.test(w)) {
                    return '/t/';
                }
                return null; // defer genuinely ambiguous V+sed word to AI
            }
        }
        return '/d/';
    }

    const ES_AMBIGUOUS = new Set(['baths', 'paths', 'mouths', 'clothes', 'truths', 'youths', 'wreaths', 'oaths', 'sheaths', 'houses', 'blouses']);
    const ES_VOICELESS_GH_CH = new Set(['laughs', 'coughs', 'troughs', 'stomachs', 'monarchs', 'epochs', 'aches', 'headaches', 'toothaches', 'backaches', 'earaches', 'stomachaches', 'patriarchs', 'matriarchs', 'hierarchs', 'conchs']);

    function classifyEsPronunciation(rawWord) {
        const w = String(rawWord || '').replace(/\[([^\]]+)\]/g, '$1').toLowerCase().replace(/[^a-z-]/g, '').trim();
        if (!w || !w.endsWith('s') || w.length < 3 || ES_AMBIGUOUS.has(w)) return null;
        if (ES_VOICELESS_GH_CH.has(w)) return '/s/';
        if (/(?:ses|xes|zes|ches|shes|ges|ces)$/.test(w)) return '/ɪz/';
        const stem = w.slice(0, -1);
        if (/(?:p|pe|t|te|k|ke|f|fe|ph|phe)$/.test(stem)) return '/s/';
        if (/(?:ths)$/.test(w) && /^(months|deaths|births|earths|myths|widths|lengths|strengths|depths|healths|wealths|fourths|fifths|sixths|sevenths|eighths|ninths|tenths|breaths|cloths|moths|sloths|broths|froths|growths|booths|tooths)$/.test(w)) {
            return '/s/';
        }
        if (w.endsWith('ths')) return null;
        return '/z/';
    }

    // Verified MOET/IOE IPA reference for top pronunciation traps (grapheme -> { word: phoneme })
    const IOE_IPA_TABLE = {
        ch: {
            chair: '/tʃ/', cheap: '/tʃ/', check: '/tʃ/', cheese: '/tʃ/', chicken: '/tʃ/', child: '/tʃ/', children: '/tʃ/',
            china: '/tʃ/', chocolate: '/tʃ/', choice: '/tʃ/', choose: '/tʃ/', church: '/tʃ/', coach: '/tʃ/', each: '/tʃ/',
            kitchen: '/tʃ/', lunch: '/tʃ/', match: '/tʃ/', much: '/tʃ/', peach: '/tʃ/', picture: '/tʃ/', reach: '/tʃ/',
            rich: '/tʃ/', sandwich: '/tʃ/', search: '/tʃ/', speech: '/tʃ/', teach: '/tʃ/', teacher: '/tʃ/', touch: '/tʃ/',
            watch: '/tʃ/', which: '/tʃ/', bench: '/tʃ/', beach: '/tʃ/', branch: '/tʃ/', catch: '/tʃ/', change: '/tʃ/',
            channel: '/tʃ/', chapter: '/tʃ/', chat: '/tʃ/', cherry: '/tʃ/', chess: '/tʃ/', chest: '/tʃ/', chief: '/tʃ/',
            chimney: '/tʃ/', chip: '/tʃ/', chore: '/tʃ/', exchange: '/tʃ/', march: '/tʃ/', punch: '/tʃ/', research: '/tʃ/',
            ache: '/k/', anchor: '/k/', architect: '/k/', architecture: '/k/', archive: '/k/', chaos: '/k/', character: '/k/',
            chemical: '/k/', chemist: '/k/', chemistry: '/k/', choir: '/k/', chorus: '/k/', christ: '/k/', christian: '/k/',
            christmas: '/k/', chrome: '/k/', chronic: '/k/', echo: '/k/', epoch: '/k/', headache: '/k/', mechanic: '/k/',
            mechanical: '/k/', monarch: '/k/', orchestra: '/k/', psychology: '/k/', schedule: '/k/', scheme: '/k/', scholar: '/k/',
            scholarship: '/k/', school: '/k/', stomach: '/k/', stomachache: '/k/', technical: '/k/', technique: '/k/', technology: '/k/',
            toothache: '/k/', backache: '/k/', earache: '/k/',
            brochure: '/ʃ/', champagne: '/ʃ/', chef: '/ʃ/', chute: '/ʃ/', cliche: '/ʃ/', machine: '/ʃ/', machinery: '/ʃ/',
            mustache: '/ʃ/', moustache: '/ʃ/', parachute: '/ʃ/', chalet: '/ʃ/', chauffeur: '/ʃ/', chandelier: '/ʃ/',
            sandwich2: '/tʃ/'
        },
        ea: {
            bread: '/e/', breakfast: '/e/', breath: '/e/', dead: '/e/', deaf: '/e/', death: '/e/', dread: '/e/', feather: '/e/',
            head: '/e/', headache: '/e/', health: '/e/', healthy: '/e/', heaven: '/e/', heavy: '/e/', instead: '/e/', jealous: '/e/',
            leather: '/e/', measure: '/e/', meant: '/e/', peasant: '/e/', pheasant: '/e/', pleasant: '/e/', pleasure: '/e/',
            ready: '/e/', spread: '/e/', steady: '/e/', sweat: '/e/', sweater: '/e/', thread: '/e/', threat: '/e/', threaten: '/e/',
            tread: '/e/', treasure: '/e/', wealth: '/e/', wealthy: '/e/', weapon: '/e/', weather: '/e/', zealous: '/e/',
            beach: '/iː/', bean: '/iː/', beast: '/iː/', beat: '/iː/', cheap: '/iː/', cheat: '/iː/', clean: '/iː/', cream: '/iː/',
            deal: '/iː/', dream: '/iː/', each: '/iː/', eager: '/iː/', eagle: '/iː/', east: '/iː/', eastern: '/iː/', easy: '/iː/',
            eat: '/iː/', feast: '/iː/', feature: '/iː/', flea: '/iː/', freak: '/iː/', heal: '/iː/', heap: '/iː/', heat: '/iː/',
            jeans: '/iː/', lead: '/iː/', leaf: '/iː/', league: '/iː/', leak: '/iː/', lean: '/iː/', leap: '/iː/', leave: '/iː/',
            meal: '/iː/', mean: '/iː/', meaning: '/iː/', meat: '/iː/', neat: '/iː/', pea: '/iː/', peace: '/iː/', peaceful: '/iː/',
            peach: '/iː/', peak: '/iː/', peanut: '/iː/', please: '/iː/', pleased: '/iː/', preach: '/iː/', reach: '/iː/',
            read: '/iː/', reader: '/iː/', reading: '/iː/', reason: '/iː/', repeat: '/iː/', reveal: '/iː/', scream: '/iː/',
            sea: '/iː/', seafood: '/iː/', seal: '/iː/', seam: '/iː/', search: '/ɜː/', season: '/iː/', seat: '/iː/', speak: '/iː/',
            speaker: '/iː/', steam: '/iː/', steal: '/iː/', stream: '/iː/', tea: '/iː/', teach: '/iː/', teacher: '/iː/',
            team: '/iː/', treat: '/iː/', treatment: '/iː/', weak: '/iː/', wheat: '/iː/',
            break: '/eɪ/', great: '/eɪ/', steak: '/eɪ/',
            bear: '/eə/', pear: '/eə/', swear: '/eə/', wear: '/eə/',
            clear: '/ɪə/', dear: '/ɪə/', ear: '/ɪə/', fear: '/ɪə/', gear: '/ɪə/', hear: '/ɪə/', near: '/ɪə/', nearly: '/ɪə/', year: '/ɪə/',
            early: '/ɜː/', earn: '/ɜː/', earth: '/ɜː/', heard: '/ɜː/', learn: '/ɜː/', pearl: '/ɜː/', rehearse: '/ɜː/', research: '/ɜː/',
            heart: '/ɑː/', hearth: '/ɑː/',
            idea: '/ɪə/', real: '/ɪə/', really: '/ɪə/', theater: '/ɪə/', theatre: '/ɪə/'
        },
        oo: {
            blood: '/ʌ/', flood: '/ʌ/',
            door: '/ɔː/', floor: '/ɔː/', indoors: '/ɔː/', outdoors: '/ɔː/',
            book: '/ʊ/', brook: '/ʊ/', childhood: '/ʊ/', cook: '/ʊ/', cooker: '/ʊ/', cookie: '/ʊ/', foot: '/ʊ/', football: '/ʊ/',
            good: '/ʊ/', goodbye: '/ʊ/', hood: '/ʊ/', hook: '/ʊ/', look: '/ʊ/', neighborhood: '/ʊ/', neighbourhood: '/ʊ/',
            shook: '/ʊ/', stood: '/ʊ/', took: '/ʊ/', understood: '/ʊ/', wood: '/ʊ/', wooden: '/ʊ/', wool: '/ʊ/',
            afternoon: '/uː/', balloon: '/uː/', bamboo: '/uː/', bedroom: '/uː/', bloom: '/uː/', boom: '/uː/', boot: '/uː/',
            broom: '/uː/', cartoon: '/uː/', choose: '/uː/', classroom: '/uː/', cool: '/uː/', doom: '/uː/', food: '/uː/',
            fool: '/uː/', fooling: '/uː/', gloom: '/uː/', goose: '/uː/', groom: '/uː/', igloo: '/uː/', kangaroo: '/uː/',
            loop: '/uː/', loose: '/uː/', mood: '/uː/', moon: '/uː/', mushroom: '/uː/', noodle: '/uː/', noodles: '/uː/',
            noon: '/uː/', pool: '/uː/', proof: '/uː/', roof: '/uː/', room: '/uː/', root: '/uː/', school: '/uː/', scoop: '/uː/',
            scooter: '/uː/', shampoo: '/uː/', shoot: '/uː/', smooth: '/uː/', soon: '/uː/', spoon: '/uː/', stool: '/uː/',
            too: '/uː/', tool: '/uː/', tooth: '/uː/', toothache: '/uː/', toothbrush: '/uː/', troop: '/uː/', typhoon: '/uː/', zoo: '/uː/'
        },
        h: {
            heir: 'silent', honest: 'silent', honesty: 'silent', honor: 'silent', honour: 'silent', honorable: 'silent',
            honourable: 'silent', hour: 'silent', hourly: 'silent', exhaust: 'silent', exhausted: 'silent', exhausting: 'silent',
            exhibition: 'silent', exhibit: 'silent', vehicle: 'silent', ghost: 'silent', rhythm: 'silent', rhyme: 'silent',
            what: 'silent', when: 'silent', where: 'silent', which: 'silent', while: 'silent', white: 'silent', why: 'silent',
            whale: 'silent', wheel: 'silent', whisper: 'silent', whistle: 'silent',
            habit: '/h/', hair: '/h/', half: '/h/', hall: '/h/', hand: '/h/', happen: '/h/', happy: '/h/', hard: '/h/',
            hat: '/h/', hate: '/h/', have: '/h/', head: '/h/', health: '/h/', hear: '/h/', heart: '/h/', heat: '/h/',
            heavy: '/h/', height: '/h/', hello: '/h/', help: '/h/', here: '/h/', hero: '/h/', hide: '/h/', high: '/h/',
            hill: '/h/', history: '/h/', hobby: '/h/', hold: '/h/', hole: '/h/', holiday: '/h/', home: '/h/', homework: '/h/',
            honey: '/h/', hope: '/h/', horse: '/h/', hospital: '/h/', hot: '/h/', hotel: '/h/', house: '/h/', how: '/h/',
            however: '/h/', huge: '/h/', human: '/h/', humid: '/h/', humor: '/h/', humour: '/h/', hundred: '/h/', hungry: '/h/',
            hunt: '/h/', hurry: '/h/', hurt: '/h/', husband: '/h/', who: '/h/', whom: '/h/', whose: '/h/', whole: '/h/'
        },
        th: {
            that: '/ð/', the: '/ð/', their: '/ð/', them: '/ð/', themselves: '/ð/', then: '/ð/', there: '/ð/', therefore: '/ð/',
            these: '/ð/', they: '/ð/', this: '/ð/', those: '/ð/', though: '/ð/', although: '/ð/', thus: '/ð/',
            brother: '/ð/', father: '/ð/', feather: '/ð/', further: '/ð/', gather: '/ð/', leather: '/ð/', mother: '/ð/',
            neither: '/ð/', other: '/ð/', another: '/ð/', rather: '/ð/', together: '/ð/', weather: '/ð/', whether: '/ð/',
            bother: '/ð/', breathe: '/ð/', bathe: '/ð/', clothe: '/ð/', clothes: '/ð/', northern: '/ð/', southern: '/ð/',
            smooth: '/ð/', rhythm: '/ð/', worthy: '/ð/', with: '/ð/', without: '/ð/', within: '/ð/',
            thank: '/θ/', thanks: '/θ/', theater: '/θ/', theatre: '/θ/', theft: '/θ/', theme: '/θ/', theory: '/θ/', therapy: '/θ/',
            thick: '/θ/', thief: '/θ/', thin: '/θ/', thing: '/θ/', think: '/θ/', third: '/θ/', thirst: '/θ/', thirsty: '/θ/',
            thirteen: '/θ/', thirty: '/θ/', thorn: '/θ/', thorough: '/θ/', thought: '/θ/', thousand: '/θ/', thread: '/θ/',
            threat: '/θ/', three: '/θ/', thrill: '/θ/', throat: '/θ/', throne: '/θ/', through: '/θ/', throughout: '/θ/',
            throw: '/θ/', thumb: '/θ/', thunder: '/θ/', thursday: '/θ/',
            anything: '/θ/', author: '/θ/', bath: '/θ/', bathroom: '/θ/', birth: '/θ/', birthday: '/θ/', both: '/θ/', breath: '/θ/',
            cloth: '/θ/', death: '/θ/', earth: '/θ/', everything: '/θ/', faith: '/θ/', fifth: '/θ/', fourth: '/θ/', growth: '/θ/',
            health: '/θ/', healthy: '/θ/', marathon: '/θ/', math: '/θ/', maths: '/θ/', method: '/θ/', month: '/θ/', mouth: '/θ/',
            myth: '/θ/', north: '/θ/', nothing: '/θ/', path: '/θ/', something: '/θ/', south: '/θ/', strength: '/θ/', teeth: '/θ/',
            tooth: '/θ/', truth: '/θ/', wealth: '/θ/', width: '/θ/', worth: '/θ/', youth: '/θ/'
        }
    };

    function extractUnderlinedGrapheme(displayOpt) {
        const m = /\[([a-zA-Z]{1,4})\]/.exec(String(displayOpt || ''));
        return m ? m[1].toLowerCase() : '';
    }

    function solveDeterministicPronunciation(qText, options = [], displayOptions = []) {
        if (!Array.isArray(options) || options.length < 3 || options.length > 5) return null;
        const cleanOpts = cleanOptionList(options);
        const dispOpts = (Array.isArray(displayOptions) && displayOptions.length === options.length)
            ? cleanOptionList(displayOptions)
            : cleanOpts;
        const combined = `${qText} ${dispOpts.join(' ')}`;
        const hasBracket = dispOpts.some(o => /\[[a-zA-Z]{1,4}\]/.test(o));
        const isPronQ = hasBracket || /(pronounced differently|different sound|underlined part.*pronounc|phát âm khác)/i.test(qText);
        if (!isPronQ) return null;

        const graphemes = dispOpts.map(extractUnderlinedGrapheme);
        const plainWords = cleanOpts.map(o => o.replace(/\[([^\]]+)\]/g, '$1').trim());
        // Require single-word options for deterministic phonology
        if (!plainWords.every(w => /^[a-zA-Z-]+$/.test(w))) return null;

        const findUniqueOdd = (phones, label) => {
            if (phones.some(p => !p)) return null;
            const counts = new Map();
            phones.forEach(p => counts.set(p, (counts.get(p) || 0) + 1));
            if (counts.size !== 2) return null;
            let oddPhone = null;
            for (const [ph, cnt] of counts.entries()) {
                if (cnt === 1) oddPhone = ph;
            }
            if (!oddPhone) return null;
            const oddIdx = phones.indexOf(oddPhone);
            if (oddIdx < 0) return null;
            return {
                answer: cleanOpts[oddIdx],
                index: oddIdx,
                tier: `Tier 1 (${label} 0ms)`,
                reason: plainWords.map((w, i) => `${String.fromCharCode(65 + i)}. ${w} (${phones[i]})`).join(', ')
            };
        };

        // 1. Deterministic -ed suffix
        const isEdQ = plainWords.every(w => w.toLowerCase().endsWith('ed')) &&
            (!hasBracket || graphemes.every(g => g === 'ed' || g === 'd'));
        if (isEdQ) {
            const res = findUniqueOdd(plainWords.map(classifyEdPronunciation), 'Deterministic -ed IPA');
            if (res) return res;
        }

        // 2. Deterministic -s/-es suffix
        const isEsQ = plainWords.every(w => w.toLowerCase().endsWith('s')) &&
            ((hasBracket && graphemes.every(g => g === 's' || g === 'es')) || (!hasBracket && /final\s+-?s|ending\s+-?s/i.test(combined)));
        if (isEsQ) {
            const res = findUniqueOdd(plainWords.map(classifyEsPronunciation), 'Deterministic -s/-es IPA');
            if (res) return res;
        }

        // 3. Verified IOE grapheme IPA table (ch, ea, oo, h, th)
        if (hasBracket && graphemes.every(g => g && g === graphemes[0])) {
            const gKey = graphemes[0];
            const dict = IOE_IPA_TABLE[gKey];
            if (dict) {
                const phones = plainWords.map(w => dict[w.toLowerCase()] || null);
                const res = findUniqueOdd(phones, `Verified [${gKey}] IPA`);
                if (res) return res;
            }
        }
        return null;
    }

    function getVerifiedPhoneticsHints(displayOptions = []) {
        if (!Array.isArray(displayOptions) || displayOptions.length < 2) return '';
        const hints = [];
        displayOptions.forEach((d, idx) => {
            const g = extractUnderlinedGrapheme(d);
            const plain = String(d || '').replace(/\[([^\]]+)\]/g, '$1').trim().toLowerCase();
            if (!plain || !/^[a-z-]+$/.test(plain)) return;
            let ph = null;
            if ((g === 'ed' || g === 'd') && plain.endsWith('ed')) ph = classifyEdPronunciation(plain);
            else if ((g === 's' || g === 'es') && plain.endsWith('s')) ph = classifyEsPronunciation(plain);
            else if (g && IOE_IPA_TABLE[g]?.[plain]) ph = IOE_IPA_TABLE[g][plain];
            if (ph) hints.push(`${String.fromCharCode(65 + idx)}. ${plain} [${g}] = ${ph}`);
        });
        return hints.length ? `\nVERIFIED IPA REFERENCE FACTS (100% accurate, trust these): ${hints.join('; ')}` : '';
    }

    function solveLocalEnglish(qText, options = [], mediaOpts = null) {
        if (!qText) return null;

        // 0. Deterministic Phonology (-ed, -s/-es, verified MOET/IOE IPA table)
        if (!IOE.state?._enableVerifyForTest && !IOE.state?._enableTieBreakForTest && Array.isArray(options) && options.length >= 3) {
            const pronHit = solveDeterministicPronunciation(qText, options, mediaOpts?.displayOptions);
            if (pronHit) return pronHit;
        }

        // 1. Irregular verb lookup
        for (const [v, p] of Object.entries(IRREGULAR_VERBS)) {
            const verbRx = new RegExp(`past\\s+(tense|participle)\\s+of\\s+['"]?${v}['"]?`, 'i');
            const vm = verbRx.exec(qText);
            if (vm) {
                if (Array.isArray(options) && options.length > 0) {
                    const [pastSimple, pastPart] = p.split('/').map(s => s.trim());
                    const targetPool = vm[1].toLowerCase() === 'participle'
                        ? pastPart.split(',').map(s => s.trim().toLowerCase())
                        : pastSimple.split(',').map(s => s.trim().toLowerCase());
                    const matched = options.find(o => targetPool.includes(stripOptionPrefix(o).toLowerCase()));
                    if (matched) return { answer: stripOptionPrefix(matched), tier: 'Tier 1 (Local CAS 0ms)' };
                }
                return { answer: p, tier: 'Tier 1 (Local CAS 0ms)' };
            }
        }

        // 2. Simple arithmetic/number questions inside English UI
        const mathMatch = /(?:what is|equals?|=)\s*(\d+)\s*([+\-*x×÷/])\s*(\d+)/i.exec(qText);
        if (mathMatch) {
            const a = parseInt(mathMatch[1], 10), op = mathMatch[2], b = parseInt(mathMatch[3], 10);
            let res = null;
            if (op === '+') res = a + b;
            else if (op === '-') res = a - b;
            else if (op === '*' || op === 'x' || op === '×') res = a * b;
            else if ((op === '/' || op === '÷') && b !== 0) res = Math.round((a / b) * 100) / 100;
            if (res !== null) return { answer: String(res), tier: 'Tier 1 (Local CAS 0ms)' };
        }

        // Never blindly guess hidden-letter puzzles when Audio/Image media OR an AI API key is available (defer to AI with full context)
        if (mediaOpts?.audioUrl || mediaOpts?.imageUrl || (IOE.featureConfigs?.apiKey || '').trim()) return null;

        // 3. Partial hidden-letter puzzle (only if unambiguous single match in LETTER_BANK)
        const spacedMask = /(?:\b[a-zA-Z_](?:\s+[a-zA-Z_]){2,}\b)/.exec(qText);
        if (spacedMask && spacedMask[0].includes('_')) {
            const pat = spacedMask[0].replace(/\s+/g, '').toLowerCase();
            if (pat.includes('_') && /[a-z]/.test(pat) && pat.length >= 4) {
                const rx = new RegExp('^' + pat.replace(/_/g, '[a-z]') + '$');
                const cands = LETTER_BANK.filter(w => w.length === pat.length && rx.test(w));
                if (cands.length === 1) {
                    const ans = mediaOpts?.maxInput > 0 ? extractMissingLetters(qText, cands[0], mediaOpts.maxInput, cands[0]) : cands[0];
                    return { answer: ans, tier: 'Tier 1 (Word Pattern 0ms)' };
                }
            }
        }
        const compactMask = /\b([a-zA-Z]*_[a-zA-Z_]*)\b/.exec(qText);
        if (compactMask && compactMask[1].length >= 4 && compactMask[1].length <= 16) {
            const pat = compactMask[1].toLowerCase();
            if (/^[a-z_]+$/.test(pat) && /[a-z]/.test(pat) && pat.includes('_')) {
                const rx = new RegExp('^' + pat.replace(/_/g, '[a-z]') + '$');
                const cands = LETTER_BANK.filter(w => w.length === pat.length && rx.test(w));
                if (cands.length === 1 && (!options.length || options.some(o => stripOptionPrefix(o).toLowerCase() === cands[0]))) {
                    const ans = mediaOpts?.maxInput > 0 ? extractMissingLetters(qText, cands[0], mediaOpts.maxInput, cands[0]) : cands[0];
                    return { answer: ans, tier: 'Tier 1 (Word Pattern 0ms)' };
                }
            }
        }

        return null;
    }

    /* ================= 4. TIER 2: AI SOLVER (AUTO-DISCOVERING GEMINI / GROQ / OPENROUTER) ================= */
    let lastAiError = '';
    const discoveredModelsCache = new Map();
    const deadModelsSet = new Set();
    const modelRateLimitedUntil = new Map();
    let lastGlobalRateLimitAt = 0;
    const mediaBase64Cache = new Map();
    const audioTranscriptCache = new Map();

    function deadModelKey(provider, apiKey, model) {
        return `${provider}:${String(apiKey || '').slice(0, 10)}:${model}`;
    }

    function markModelRateLimited(provider, apiKey, model, cooldownMs = 20000) {
        if (!provider || !model) return;
        const now = Date.now();
        lastGlobalRateLimitAt = now;
        modelRateLimitedUntil.set(deadModelKey(provider, apiKey, model), now + cooldownMs);
    }

    function isModelCoolingDown(provider, apiKey, model) {
        const until = modelRateLimitedUntil.get(deadModelKey(provider, apiKey, model)) || 0;
        return until > Date.now();
    }

    function orderModelsByCooldown(provider, apiKey, models) {
        const fresh = [];
        const cooled = [];
        const now = Date.now();
        for (const m of models) {
            const until = modelRateLimitedUntil.get(deadModelKey(provider, apiKey, m)) || 0;
            if (until > now) cooled.push({ m, until });
            else fresh.push(m);
        }
        cooled.sort((a, b) => a.until - b.until);
        return [...fresh, ...cooled.map(x => x.m)];
    }

    function markModelDead(provider, apiKey, model, cacheKey = '') {
        if (!provider || !model) return;
        deadModelsSet.add(deadModelKey(provider, apiKey, model));
        if (cacheKey) {
            const c = discoveredModelsCache.get(cacheKey);
            if (c && Array.isArray(c.models)) {
                c.models = c.models.filter(m => m !== model);
            }
        }
    }

    function stripReasoningTags(txt) {
        return String(txt || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    }

    function promoteWorkingModel(cacheKey, workingModel, list) {
        if (!cacheKey || !workingModel) return;
        const rest = (list || []).filter(x => x !== workingModel);
        discoveredModelsCache.set(cacheKey, { ts: Date.now(), models: [workingModel, ...rest] });
    }

    async function extRequestJson(endpoint, method = 'POST', headers = {}, payloadObj = null, timeoutMs = 18000) {
        if (IOE.state) IOE.state.lastPacingHeartbeat = Date.now();
        const reqExt = IOE.net?.requestExternal;
        const bodyStr = (method === 'GET' || payloadObj === null) ? undefined : JSON.stringify(payloadObj);
        if (reqExt) {
            const res = await reqExt(endpoint, { method, headers, body: bodyStr, timeoutMs });
            if (IOE.state) IOE.state.lastPacingHeartbeat = Date.now();
            return res;
        }
        const ctrl = new AbortController();
        const tm = IOE.timers?.setTimeout ? IOE.timers.setTimeout(() => ctrl.abort(), timeoutMs) : setTimeout(() => ctrl.abort(), timeoutMs);
        try {
            const init = { method, headers, signal: ctrl.signal };
            if (bodyStr !== undefined) init.body = bodyStr;
            const res = await fetch(endpoint, init);
            return { ok: res.ok, status: res.status, text: await res.text() };
        } finally {
            if (IOE.state) IOE.state.lastPacingHeartbeat = Date.now();
            if (IOE.timers?.clearTimeout) IOE.timers.clearTimeout(tm); else clearTimeout(tm);
        }
    }

    async function discoverLiveModels(provider, apiKey, forceRefresh = false) {
        const cacheKey = `${provider}:${String(apiKey || '').slice(0, 10)}`;
        const cached = discoveredModelsCache.get(cacheKey);
        if (!forceRefresh && cached && (Date.now() - cached.ts < 600000)) {
            const aliveCached = cached.models.filter(m => !deadModelsSet.has(deadModelKey(provider, apiKey, m)));
            if (aliveCached.length > 0) return aliveCached;
        }

        let found = [];
        try {
            if (provider === 'gemini') {
                const r = await extRequestJson(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`, 'GET', {}, null, 8000);
                if (r?.ok && r.text) {
                    const j = origJsonParse(r.text);
                    found = (j.models || [])
                        .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
                        .map(m => String(m.name || '').replace(/^models\//, ''))
                        .filter(n => /flash|pro/i.test(n) && !/(tts|live|image|audio|embedding|vision|thinking|aqa|bison|gecko)/i.test(n))
                        .sort((a, b) => b.localeCompare(a))
                        .slice(0, 12);
                }
            } else if (provider === 'groq') {
                const r = await extRequestJson('https://api.groq.com/openai/v1/models', 'GET', { 'Authorization': `Bearer ${apiKey}` }, null, 8000);
                if (r?.ok && r.text) {
                    const j = origJsonParse(r.text);
                    const allIds = (j.data || [])
                        .filter(m => m && m.active !== false)
                        .map(m => String(m.id || ''))
                        .filter(id => id && !/(whisper|tts|guard|safeguard|orpheus|embed|playai|moderation|prompt-guard|audio)/i.test(id));
                    const prio = (id) => (
                        /^llama-3\.3-70b/i.test(id) ? 0 :
                        /gpt-oss-120b/i.test(id) ? 1 :
                        /qwen3-32b|qwen|kimi/i.test(id) ? 2 :
                        /llama-4-scout|gpt-oss-20b|llama-4/i.test(id) ? 3 : 4
                    );
                    found = allIds.sort((a, b) => prio(a) - prio(b)).slice(0, 18);
                }
            } else if (provider === 'openrouter') {
                const r = await extRequestJson('https://openrouter.ai/api/v1/models', 'GET', {}, null, 8000);
                if (r?.ok && r.text) {
                    const j = origJsonParse(r.text);
                    found = (j.data || [])
                        .map(m => String(m.id || ''))
                        .filter(id => id.endsWith(':free') && !/(embed|whisper|tts)/i.test(id))
                        .slice(0, 14);
                }
            } else if (provider === 'cerebras' || provider === 'deepseek' || provider === 'nvidia') {
                const mUrl = provider === 'cerebras'
                    ? 'https://api.cerebras.ai/v1/models'
                    : (provider === 'deepseek' ? 'https://api.deepseek.com/v1/models' : 'https://integrate.api.nvidia.com/v1/models');
                const r = await extRequestJson(mUrl, 'GET', { 'Authorization': `Bearer ${apiKey}` }, null, 8000);
                if (r?.ok && r.text) {
                    const j = origJsonParse(r.text);
                    found = (j.data || [])
                        .map(m => String(m.id || ''))
                        .filter(id => id && !/(embed|whisper|tts|guard|audio)/i.test(id))
                        .slice(0, 12);
                }
            }
        } catch (e) {}

        found = found.filter(m => !deadModelsSet.has(deadModelKey(provider, apiKey, m)));
        if (found.length > 0) {
            discoveredModelsCache.set(cacheKey, { ts: Date.now(), models: found });
        }
        return found;
    }

    const IOE_SYSTEM_INSTRUCTION = [
        'You are a #1 National Vietnamese IOE (Internet Olympiads of English) Gold Medalist & Cambridge C2 Proficiency examiner.',
        'Accuracy is your ONLY priority. Never guess hastily; verify grammar, phonology, collocation, tense, and exact spelling every time.',
        'KEY PHONOLOGY RULES (British RP / General American used in Vietnamese MOET/IOE exams):',
        '- Final -ed: /ɪd/ after /t,d/ (plus adjectives naked, wicked, aged, learned, beloved, crooked, ragged, sacred); /t/ after voiceless /p,k,f,s,ʃ,tʃ,θ/; /d/ after all other voiced sounds.',
        '- Final -s/-es: /ɪz/ after sibilants /s,z,ʃ,ʒ,tʃ,dʒ/; /s/ after voiceless /p,t,k,f,θ/; /z/ after all other voiced sounds.',
        '- Word stress: suffixes -tion/-sion/-ic/-ial/-ity/-graphy/-logy/-meter stress the syllable immediately BEFORE the suffix; -ee/-eer/-ese/-ique/-esque/-oon take stress ON the suffix; 2-syllable nouns/adjectives usually stress 1st, 2-syllable verbs usually stress 2nd.',
        '- Watch negation words (NOT, EXCEPT, INCORRECT, FALSE, OPPOSITE/ANTONYM vs CLOSEST/SYNONYM) and exact character counts on blanks.',
        '- Always output ONLY valid raw JSON matching the requested schema.'
    ].join('\n');

    let lastUsedModelName = '';

    function resolveGeminiThinkingBudget(aiOpts = {}) {
        if (typeof aiOpts?.thinkingBudget === 'number' && Number.isFinite(aiOpts.thinkingBudget)) {
            return Math.max(0, Math.round(aiOpts.thinkingBudget));
        }
        const cfg = IOE.featureConfigs || {};
        const qMode = cfg.questionMode || 'stealth';
        if (qMode === 'turbo') return 256;
        if (aiOpts?.isHardQuestion || aiOpts?.isTieBreaker) {
            if (qMode === 'fast' || cfg.speedPreset === 'fast') return 1024;
            return 2048;
        }
        if (qMode === 'fast' || cfg.speedPreset === 'fast' || Number(cfg.solveDelayMs ?? 1800) <= 1000) {
            return 512;
        }
        return 1024;
    }

    async function callGeminiApi(apiKey, prompt, expectJson = true, inlineParts = [], aiOpts = {}) {
        const cacheKey = `gemini:${String(apiKey || '').slice(0, 10)}`;
        const initialModels = discoveredModelsCache.get(cacheKey)?.models || [
            'gemini-2.5-flash',
            'gemini-2.5-flash-lite',
            'gemini-2.0-flash',
            'gemini-2.0-flash-lite'
        ];

        const contentParts = [{ text: prompt }, ...(Array.isArray(inlineParts) ? inlineParts : [])];
        const targetThinkingBudget = resolveGeminiThinkingBudget(aiOpts);
        const baseOutTokens = Math.max(512, Number(aiOpts?.maxOutputTokens || 1024));

        async function tryList(models) {
            let authFatal = false;
            const ordered = orderModelsByCooldown('gemini', apiKey, models);
            for (const m of ordered) {
                let useThinkingBudget = /gemini-2\.5|gemini-3/i.test(m);
                let wantJson = expectJson;
                let useSysInst = true;
                for (let pass = 0; pass < 3; pass++) {
                    try {
                        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(apiKey)}`;
                        const outTokens = (useThinkingBudget && targetThinkingBudget > 0)
                            ? Math.max(baseOutTokens, targetThinkingBudget + 1024)
                            : baseOutTokens;
                        const genCfg = { temperature: 0, maxOutputTokens: outTokens };
                        if (wantJson) genCfg.responseMimeType = 'application/json';
                        if (useThinkingBudget) genCfg.thinkingConfig = { thinkingBudget: targetThinkingBudget };
                        const reqBody = {
                            contents: [{ parts: contentParts }],
                            generationConfig: genCfg
                        };
                        if (useSysInst) {
                            reqBody.systemInstruction = { parts: [{ text: IOE_SYSTEM_INSTRUCTION }] };
                        }
                        const r = await extRequestJson(endpoint, 'POST', { 'Content-Type': 'application/json' }, reqBody, 22000);

                        if (r && r.ok && r.text) {
                            const j = origJsonParse(r.text);
                            const parts = j?.candidates?.[0]?.content?.parts || [];
                            const nonThought = parts.filter(p => !p.thought && typeof p.text === 'string').map(p => p.text).join('').trim();
                            const txt = nonThought || parts.map(p => p.text || '').join('').trim();
                            if (txt) {
                                lastAiError = '';
                                lastUsedModelName = m;
                                // Only promote primary models (never permanently demote gemini-2.5-flash to lite after a transient 429!)
                                if (!/lite/i.test(m) || !models.some(x => /gemini-2\.5-flash$/i.test(x))) {
                                    promoteWorkingModel(cacheKey, m, models);
                                }
                                return { txt: stripReasoningTags(txt) };
                            }
                        } else if (r) {
                            lastAiError = `Gemini ${m}: HTTP ${r.status} ${(r.text || r.error || '').slice(0, 140)}`;
                            if (r.status === 429 || r.status === 503) {
                                markModelRateLimited('gemini', apiKey, m, 18000);
                                break;
                            }
                            if (r.status === 400 && (useThinkingBudget || wantJson || useSysInst) && /thinkingConfig|responseMimeType|systemInstruction|json/i.test(r.text || '')) {
                                if (/systemInstruction/i.test(r.text || '')) useSysInst = false;
                                if (/thinkingConfig/i.test(r.text || '')) useThinkingBudget = false;
                                if (/responseMimeType|json/i.test(r.text || '')) wantJson = false;
                                continue;
                            }
                            if (r.status === 404) {
                                markModelDead('gemini', apiKey, m, cacheKey);
                                break;
                            }
                            if (r.status === 401 || r.status === 403 || (r.status === 400 && /API key/i.test(r.text || ''))) {
                                authFatal = true;
                                break;
                            }
                        }
                    } catch (e) {
                        lastAiError = `Gemini ${m}: ${e?.message || e}`;
                    }
                    break;
                }
                if (authFatal) break;
            }
            return { txt: null, authFatal };
        }

        const first = await tryList(initialModels.filter(m => !deadModelsSet.has(deadModelKey('gemini', apiKey, m))));
        if (first.txt) return first.txt;
        if (!first.authFatal) {
            const live = await discoverLiveModels('gemini', apiKey, true);
            const unseen = live.filter(m => !initialModels.includes(m) && !deadModelsSet.has(deadModelKey('gemini', apiKey, m)));
            if (unseen.length > 0) {
                const retry = await tryList(unseen);
                if (retry.txt) return retry.txt;
            }
        }
        return null;
    }

    async function callOpenAiCompat(endpoint, apiKey, defaultModels, prompt, useJsonFormat = true, providerTag = 'groq', imageDataUrls = [], aiOpts = {}) {
        const hasImages = Array.isArray(imageDataUrls) && imageDataUrls.length > 0;
        const cacheKey = `${providerTag}${hasImages ? ':vl' : ''}:${String(apiKey || '').slice(0, 10)}`;
        const rawInitial = discoveredModelsCache.get(cacheKey)?.models || defaultModels;
        let initialModels = rawInitial.filter(m => !deadModelsSet.has(deadModelKey(providerTag, apiKey, m)));
        if (initialModels.length === 0) {
            initialModels = await discoverLiveModels(providerTag, apiKey, true);
            if (initialModels.length === 0) initialModels = defaultModels.slice();
        }

        const triedModels = new Set();
        let sawRateLimit = false;
        let bestErr = '';
        const baseMaxTokens = Math.max(512, Number(aiOpts?.maxOutputTokens || 768));

        // Optional cross-model rotation for parallel Pass 2 (e.g. Pass 1 = llama-3.3-70b, Pass 2 = gpt-oss-120b)
        const preferIdx = Number(aiOpts?.preferModelIndex || 0);
        if (preferIdx > 0 && initialModels.length > 1) {
            const rot = preferIdx % initialModels.length;
            initialModels = [...initialModels.slice(rot), ...initialModels.slice(0, rot)];
        }

        async function tryList(models) {
            let authFatal = false;
            const ordered = orderModelsByCooldown(providerTag, apiKey, models);
            for (const model of ordered) {
                if (triedModels.has(model) || deadModelsSet.has(deadModelKey(providerTag, apiKey, model))) continue;
                triedModels.add(model);
                const isReasoningModel = /gpt-oss|deepseek-r1|qwen3/i.test(model);
                const supportsReasonEffort = providerTag === 'groq' && /gpt-oss/i.test(model);
                let useReasonEffort = supportsReasonEffort;
                let wantJson = useJsonFormat && !/gemma|free|compound/i.test(model);
                let useSys = !/gemma/i.test(model);
                let useImgs = hasImages;
                for (let pass = 0; pass < 4; pass++) {
                    try {
                        const msgContent = useImgs
                            ? [{ type: 'text', text: prompt }, ...imageDataUrls.map(u => ({ type: 'image_url', image_url: { url: u } }))]
                            : prompt;
                        const msgs = useSys
                            ? [{ role: 'system', content: IOE_SYSTEM_INSTRUCTION }, { role: 'user', content: msgContent }]
                            : [{ role: 'user', content: msgContent }];
                        const bodyObj = {
                            model,
                            messages: msgs,
                            temperature: 0,
                            max_tokens: isReasoningModel ? Math.max(baseMaxTokens, 2048) : baseMaxTokens
                        };
                        if (wantJson) bodyObj.response_format = { type: 'json_object' };
                        if (useReasonEffort) {
                            bodyObj.reasoning_effort = (aiOpts?.isTieBreaker || aiOpts?.isHardQuestion) ? 'medium' : 'low';
                        }
                        const r = await extRequestJson(endpoint, 'POST', {
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${apiKey}`
                        }, bodyObj, 22000);

                        if (r && r.ok && r.text) {
                            const j = origJsonParse(r.text);
                            const msgObj = j?.choices?.[0]?.message || {};
                            const txt = stripReasoningTags(msgObj.content || msgObj.reasoning || '');
                            if (txt) {
                                lastAiError = '';
                                lastUsedModelName = model;
                                // Never permanently demote flagship models behind smaller 17B/20B/8B fallbacks!
                                const isWeakFallback = /8b|instant|free$|scout|gpt-oss-20b/i.test(model);
                                const hasFlagship = models.some(x => /llama-3\.3-70b|gpt-oss-120b|deepseek|qwen-3-235b/i.test(x));
                                if (!preferIdx && (!isWeakFallback || !hasFlagship)) {
                                    promoteWorkingModel(cacheKey, model, models);
                                }
                                return { txt };
                            }
                        } else if (r) {
                            const rawErrTxt = String(r.text || r.error || '');
                            const errMsg = `${model}: HTTP ${r.status} ${rawErrTxt.slice(0, 140)}`;
                            const isDeadModel = r.status === 404 || (r.status === 400 && /decommissioned|does not exist|model_not_found|no longer supported|not found/i.test(rawErrTxt));
                            if (isDeadModel) {
                                markModelDead(providerTag, apiKey, model, cacheKey);
                                if (!bestErr) bestErr = errMsg;
                                break;
                            }
                            if (r.status === 429 || r.status === 503) {
                                sawRateLimit = true;
                                bestErr = errMsg;
                                // Instant 0ms failover to next fast model + 20s cooldown on rate-limited model
                                markModelRateLimited(providerTag, apiKey, model, 20000);
                                break;
                            }
                            if (r.status === 400) {
                                // Groq json_validate_failed often embeds the generated JSON inside error.failed_generation
                                if (/failed_generation/i.test(rawErrTxt)) {
                                    try {
                                        const ej = origJsonParse(rawErrTxt);
                                        const fg = stripReasoningTags(ej?.error?.failed_generation || '');
                                        if (fg && fg.includes('{') && fg.includes('}')) {
                                            lastAiError = '';
                                            lastUsedModelName = model;
                                            return { txt: fg };
                                        }
                                    } catch (e) {}
                                }
                                if (useReasonEffort && /reasoning_effort/i.test(rawErrTxt)) {
                                    useReasonEffort = false;
                                    continue;
                                }
                                if (useImgs && /vision|image|multimodal|content must be a string|not support/i.test(rawErrTxt)) {
                                    useImgs = false;
                                    continue;
                                }
                                if (wantJson && /response_format|json|json_validate_failed|failed_generation|unsupported|reasoning/i.test(rawErrTxt)) {
                                    wantJson = false;
                                    continue;
                                }
                                if (useSys && /system|developer/i.test(rawErrTxt)) {
                                    useSys = false;
                                    continue;
                                }
                            }
                            bestErr = errMsg;
                            if (r.status === 401 || r.status === 403) { authFatal = true; break; }
                        }
                    } catch (e) {
                        bestErr = `${model}: ${e?.message || e}`;
                    }
                    break;
                }
                if (authFatal) break;
            }
            return { txt: null, authFatal };
        }

        const first = await tryList(initialModels);
        if (first.txt) return first.txt;
        if (!first.authFatal) {
            const live = await discoverLiveModels(providerTag, apiKey, true);
            const unseen = live.filter(m => !triedModels.has(m) && !deadModelsSet.has(deadModelKey(providerTag, apiKey, m)));
            if (unseen.length > 0) {
                const retry = await tryList(unseen);
                if (retry.txt) return retry.txt;
            }
        }
        lastAiError = sawRateLimit
            ? `Hết lượt gọi ${providerTag.toUpperCase()} tạm thời (HTTP 429) — chờ vài giây hoặc bật chế độ Chậm+`
            : (bestErr || lastAiError);
        return null;
    }

    function detectProvider(apiKey) {
        const k = String(apiKey || '').trim();
        const cfg = IOE.featureConfigs?.aiProvider;
        if (k.startsWith('AIza')) return 'gemini';
        if (k.startsWith('gsk_')) return 'groq';
        if (k.startsWith('sk-or-')) return 'openrouter';
        if (k.startsWith('csk-')) return 'cerebras';
        if (k.startsWith('nvapi-')) return 'nvidia';
        if (k.startsWith('sk-')) return 'deepseek';
        return cfg || 'gemini';
    }

    function resolveAbsoluteMediaUrl(url) {
        const raw = String(url || '').trim();
        if (!raw) return '';
        if (/^data:/i.test(raw)) return raw;
        try {
            if (/^https?:\/\//i.test(raw)) return raw;
            if (typeof location !== 'undefined' && /^https?:/i.test(location.protocol || '')) {
                return new URL(raw, location.href).href;
            }
        } catch (e) {}
        return raw;
    }

    function inferMimeFromUrl(url, rawContentType = '', fallback = 'application/octet-stream') {
        const ct = String(rawContentType || '').split(';')[0].trim().toLowerCase();
        if (ct && !/^(application\/octet-stream|binary\/octet-stream|text\/plain|text\/html)$/.test(ct)) {
            return ct;
        }
        const u = String(url || '').toLowerCase();
        if (/\.mp3(\?|$)/.test(u)) return 'audio/mpeg';
        if (/\.wav(\?|$)/.test(u)) return 'audio/wav';
        if (/\.ogg(\?|$)/.test(u)) return 'audio/ogg';
        if (/\.m4a(\?|$)/.test(u)) return 'audio/mp4';
        if (/\.png(\?|$)/.test(u)) return 'image/png';
        if (/\.jpe?g(\?|$)/.test(u)) return 'image/jpeg';
        if (/\.webp(\?|$)/.test(u)) return 'image/webp';
        if (/\.gif(\?|$)/.test(u)) return 'image/gif';
        return fallback;
    }

    function inspectMediaMagicBytes(b64) {
        try {
            const head = atob(String(b64 || '').slice(0, 64));
            if (!head) return { valid: false, mime: '' };
            const lower = head.trim().toLowerCase();
            if (lower.startsWith('<!doctype') || lower.startsWith('<html') || lower.startsWith('<head') || lower.startsWith('<?xml') ||
                lower.startsWith('{"error') || lower.startsWith('{"status":4') || lower.startsWith('404 not found') || lower.startsWith('access denied')) {
                return { valid: false, mime: '' };
            }
            const b0 = head.charCodeAt(0), b1 = head.charCodeAt(1), b2 = head.charCodeAt(2), b3 = head.charCodeAt(3);
            if (b0 === 0x89 && b1 === 0x50 && b2 === 0x4E && b3 === 0x47) return { valid: true, mime: 'image/png' };
            if (b0 === 0xFF && b1 === 0xD8 && b2 === 0xFF) return { valid: true, mime: 'image/jpeg' };
            if (head.startsWith('GIF8')) return { valid: true, mime: 'image/gif' };
            if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return { valid: true, mime: 'image/webp' };
            if (head.startsWith('RIFF') && head.slice(8, 12) === 'WAVE') return { valid: true, mime: 'audio/wav' };
            if (head.startsWith('ID3') || (b0 === 0xFF && (b1 & 0xE0) === 0xE0)) return { valid: true, mime: 'audio/mpeg' };
            if (head.startsWith('OggS')) return { valid: true, mime: 'audio/ogg' };
            if (head.slice(4, 8) === 'ftyp') return { valid: true, mime: 'audio/mp4' };
            return { valid: true, mime: '' };
        } catch (e) {
            return { valid: true, mime: '' };
        }
    }

    async function fetchMediaBase64(url) {
        const absUrl = resolveAbsoluteMediaUrl(url);
        if (!absUrl || !IOE.net?.requestExternal) return null;
        if (mediaBase64Cache.has(absUrl)) return mediaBase64Cache.get(absUrl);

        const tryUrls = [absUrl];
        if (/^http:\/\//i.test(absUrl)) {
            tryUrls.push(absUrl.replace(/^http:\/\//i, 'https://'));
        }
        if (/\.mp3(\?|$)/i.test(absUrl)) {
            const swapped = /\.mp3(\?|$)/.test(absUrl)
                ? absUrl.replace(/\.mp3(\?|$)/, '.MP3$1')
                : absUrl.replace(/\.MP3(\?|$)/, '.mp3$1');
            if (swapped !== absUrl) tryUrls.push(swapped);
        }

        for (const u of tryUrls) {
            try {
                const r = await IOE.net.requestExternal(u, { method: 'GET', responseType: 'base64', timeoutMs: 14000 });
                if (r?.ok && r.base64) {
                    const magic = inspectMediaMagicBytes(r.base64);
                    if (!magic.valid) continue;
                    const out = { base64: r.base64, contentType: magic.mime || inferMimeFromUrl(u, r.contentType || '', '') };
                    if (mediaBase64Cache.size >= 24) {
                        const firstK = mediaBase64Cache.keys().next().value;
                        mediaBase64Cache.delete(firstK);
                    }
                    mediaBase64Cache.set(absUrl, out);
                    return out;
                }
            } catch (e) {}
        }
        return null;
    }

    async function transcribeAudioWithGroq(apiKey, audioBase64, whisperPrompt = '', cacheUrl = '') {
        if (!audioBase64 || !IOE.net?.requestExternal) return '';
        const cacheKey = cacheUrl ? resolveAbsoluteMediaUrl(cacheUrl) : '';
        if (cacheKey && audioTranscriptCache.has(cacheKey)) {
            return audioTranscriptCache.get(cacheKey);
        }
        const cleanHint = String(whisperPrompt || '').replace(/\s+/g, ' ').trim().slice(0, 220);
        // Prioritize highest-accuracy whisper-large-v3 (cached per URL so repeated audio is 0ms); fallback turbo
        for (const wModel of ['whisper-large-v3', 'whisper-large-v3-turbo']) {
            try {
                const r = await IOE.net.requestExternal('https://api.groq.com/openai/v1/audio/transcriptions', {
                    method: 'POST',
                    headers: { 'Authorization': `Bearer ${apiKey}` },
                    multipartAudioBase64: audioBase64,
                    whisperModel: wModel,
                    whisperPrompt: cleanHint,
                    timeoutMs: 16000
                });
                if (r?.ok && r.text) {
                    const j = origJsonParse(r.text);
                    const tr = String(j?.text || '').trim();
                    if (tr) {
                        if (cacheKey) {
                            if (audioTranscriptCache.size >= 32) {
                                audioTranscriptCache.delete(audioTranscriptCache.keys().next().value);
                            }
                            audioTranscriptCache.set(cacheKey, tr);
                        }
                        return tr;
                    }
                }
            } catch (e) {}
        }
        return '';
    }

    async function callAiRaw(prompt, inlineParts = [], imageDataUrls = [], aiOpts = {}) {
        const apiKey = (IOE.featureConfigs?.apiKey || '').trim();
        if (!apiKey) { lastAiError = 'Chưa nhập API Key'; return null; }
        const provider = detectProvider(apiKey);
        if (provider === 'gemini') {
            return await callGeminiApi(apiKey, prompt, true, inlineParts, aiOpts);
        }
        if (provider === 'groq') {
            const hasImgs = Array.isArray(imageDataUrls) && imageDataUrls.length > 0;
            // Top-tier accuracy + speed: llama-3.3-70b (~0.35s) + gpt-oss-120b (reasoning_effort=low ~0.9s) + qwen3-32b; 17B scout only for vision/fallback
            const groqModels = hasImgs
                ? ['meta-llama/llama-4-scout-17b-16e-instruct', 'openai/gpt-oss-120b', 'llama-3.3-70b-versatile']
                : ['llama-3.3-70b-versatile', 'openai/gpt-oss-120b', 'qwen/qwen3-32b', 'meta-llama/llama-4-scout-17b-16e-instruct', 'openai/gpt-oss-20b'];
            return await callOpenAiCompat('https://api.groq.com/openai/v1/chat/completions', apiKey, groqModels, prompt, true, 'groq', imageDataUrls, aiOpts);
        }
        if (provider === 'deepseek') {
            return await callOpenAiCompat('https://api.deepseek.com/v1/chat/completions', apiKey, ['deepseek-chat', 'deepseek-reasoner'], prompt, true, 'deepseek', imageDataUrls, aiOpts);
        }
        if (provider === 'cerebras') {
            return await callOpenAiCompat('https://api.cerebras.ai/v1/chat/completions', apiKey, ['llama-3.3-70b', 'qwen-3-235b-a22b-instruct-2507'], prompt, true, 'cerebras', imageDataUrls, aiOpts);
        }
        if (provider === 'nvidia') {
            return await callOpenAiCompat('https://integrate.api.nvidia.com/v1/chat/completions', apiKey, ['meta/llama-3.3-70b-instruct', 'deepseek-ai/deepseek-r1'], prompt, true, 'nvidia', imageDataUrls, aiOpts);
        }
        return await callOpenAiCompat('https://openrouter.ai/api/v1/chat/completions', apiKey, [
            'meta-llama/llama-3.3-70b-instruct:free',
            'qwen/qwen3-235b-a22b:free',
            'google/gemma-3-27b-it:free',
            'deepseek/deepseek-r1:free',
            'openrouter/free'
        ], prompt, true, 'openrouter', imageDataUrls, aiOpts);
    }

    function resolveOptionAnswer(rawAns, options = [], chosenIndex = null) {
        let ans = decodeHtmlEntities(String(rawAns || '')).trim();
        if (!Array.isArray(options) || options.length === 0) return ans;
        const cleanOpts = cleanOptionList(options);
        const normOpt = (s) => decodeHtmlEntities(String(s || '')).replace(/\[([^\]]+)\]/g, '$1').replace(/\s+/g, ' ').trim().toLowerCase();
        const normNoDot = (s) => normOpt(s).replace(/[.!?;:,]+$/, '').trim();
        // Handle True/False normalization when options are explicitly True & False
        if (cleanOpts.length === 2 && cleanOpts.some(o => /^true$/i.test(o)) && cleanOpts.some(o => /^false$/i.test(o))) {
            const lo = ans.toLowerCase();
            if (/^(true|đúng|yes|1|t)$/i.test(lo) || (cleanOpts[0].toLowerCase() === 'true' && /^a\.?$/i.test(lo)) || (cleanOpts[1].toLowerCase() === 'true' && /^b\.?$/i.test(lo))) {
                return cleanOpts.find(o => /^true$/i.test(o)) || 'True';
            }
            if (/^(false|sai|no|0|f)$/i.test(lo) || (cleanOpts[0].toLowerCase() === 'false' && /^a\.?$/i.test(lo)) || (cleanOpts[1].toLowerCase() === 'false' && /^b\.?$/i.test(lo))) {
                return cleanOpts.find(o => /^false$/i.test(o)) || 'False';
            }
            if (typeof chosenIndex === 'number' && chosenIndex >= 0 && chosenIndex < cleanOpts.length) {
                return cleanOpts[chosenIndex];
            }
        }
        // 1. Exact option match BEFORE A/B/C/D letter mapping (prevents English article "a" from mapping to Option A!)
        const strippedAns = stripOptionPrefix(ans);
        const exactMatch = cleanOpts.find(o => normOpt(o) === normOpt(strippedAns));
        if (exactMatch) return exactMatch;
        // 2. Match ignoring trailing punctuation differences ("went." vs "went")
        const noDotAns = normNoDot(strippedAns);
        if (noDotAns) {
            const noDotMatch = cleanOpts.find(o => normNoDot(o) === noDotAns);
            if (noDotMatch) return noDotMatch;
        }
        // 3. Explicit valid 0-based index returned by AI (strongly preferred when AI returns index alongside paraphrase or image label)
        if (typeof chosenIndex === 'number' && Number.isInteger(chosenIndex) && chosenIndex >= 0 && chosenIndex < cleanOpts.length) {
            return cleanOpts[chosenIndex];
        }
        // 4. Single option letter "A", "B", "C", "D" or "A."
        const mLet = /^([A-Da-d])\.?$/.exec(ans);
        if (mLet) {
            const idx = mLet[1].toUpperCase().charCodeAt(0) - 65;
            if (cleanOpts[idx]) return cleanOpts[idx];
        }
        return ans;
    }

    function extractJsonPayload(raw) {
        const cleaned = stripReasoningTags(raw).replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
        try {
            const direct = origJsonParse(cleaned);
            if (direct && typeof direct === 'object') return direct;
        } catch (e) {}
        const firstBrace = cleaned.indexOf('{');
        const lastBrace = cleaned.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
            try {
                const sliced = origJsonParse(cleaned.slice(firstBrace, lastBrace + 1));
                if (sliced && typeof sliced === 'object') return sliced;
            } catch (e) {}
        }
        return null;
    }

    async function solveWithAi(qId, qText, options = [], taskHint = '', mediaOpts = null) {
        const apiKey = (IOE.featureConfigs?.apiKey || '').trim();
        if (!apiKey) return null;
        const provider = detectProvider(apiKey);
        qText = decodeHtmlEntities(String(qText || '')).trim();

        const wrongList = getWrongAnswers(qId);
        const wrongNote = wrongList.length ? `\nKnown WRONG options (NEVER pick these): ${wrongList.join(', ')}` : '';
        const displayOpts = (Array.isArray(mediaOpts?.displayOptions) && mediaOpts.displayOptions.length === options.length)
            ? mediaOpts.displayOptions
            : options;
        const preserveRaw = (taskHint === 'reorder' || taskHint === 'pairs');
        const cleanOpts = cleanOptionList(options || [], preserveRaw);
        const promptOpts = cleanOptionList(displayOpts || [], preserveRaw);
        const optsText = promptOpts.length
            ? `\nOptions:\n${promptOpts.map((o, i) => `${i} (${String.fromCharCode(65 + i)}). ${o}`).join('\n')}`
            : '';

        const inlineParts = [];
        const imageDataUrls = [];
        let audioTranscriptNote = '';
        let audioAttachedForGemini = false;
        let audioReady = false;

        // Fetch audio (+ Groq Whisper), main image, and option images concurrently to cut media wait time
        const whisperPrompt = `${qText} ${promptOpts.join(', ')}`.replace(/\s+/g, ' ').trim().slice(0, 220);
        const audioTask = mediaOpts?.audioUrl ? (async () => {
            let media = await fetchMediaBase64(mediaOpts.audioUrl);
            if (!media?.base64) {
                await IOE.delay?.(160);
                media = await fetchMediaBase64(mediaOpts.audioUrl);
            }
            if (!media?.base64) return { ready: false };
            if (provider === 'gemini') {
                return { ready: true, geminiPart: { inlineData: { mimeType: media.contentType || 'audio/mpeg', data: media.base64 } } };
            }
            if (provider === 'groq') {
                let tr = await transcribeAudioWithGroq(apiKey, media.base64, whisperPrompt, mediaOpts.audioUrl);
                if (!tr) {
                    await IOE.delay?.(160);
                    tr = await transcribeAudioWithGroq(apiKey, media.base64, whisperPrompt, mediaOpts.audioUrl);
                }
                if (tr) return { ready: true, transcript: tr };
            }
            return { ready: false };
        })() : Promise.resolve(null);

        const mainImgTask = mediaOpts?.imageUrl ? (async () => {
            let img = await fetchMediaBase64(mediaOpts.imageUrl);
            if (!img?.base64) {
                await IOE.delay?.(150);
                img = await fetchMediaBase64(mediaOpts.imageUrl);
            }
            return img?.base64 ? img : null;
        })() : Promise.resolve(null);

        const optImgsTask = (Array.isArray(mediaOpts?.optionImageUrls) && mediaOpts.optionImageUrls.length > 0)
            ? Promise.all(mediaOpts.optionImageUrls.slice(0, 4).map(u => u ? fetchMediaBase64(u) : null))
            : Promise.resolve([]);

        const [audioRes, mainImgRes, optImgsRes] = await Promise.all([audioTask, mainImgTask, optImgsTask]);

        if (mediaOpts?.audioUrl) {
            if (audioRes?.geminiPart) {
                inlineParts.push(audioRes.geminiPart);
                audioAttachedForGemini = true;
                audioReady = true;
            } else if (audioRes?.transcript) {
                audioTranscriptNote = `\nListening Audio Transcript: "${audioRes.transcript}"`;
                audioReady = true;
            }
            // Do NOT blindly guess pure listening questions if audio could not be fetched or transcribed
            if (!audioReady) {
                const plainStem = qText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
                const isPureListening = /(listen|nghe|audio|recording|speaker|conversation|dialogue)/i.test(plainStem) && plainStem.length < 180;
                if (isPureListening && !mediaOpts?.imageUrl && (!mediaOpts?.optionImageUrls || mediaOpts.optionImageUrls.length === 0)) {
                    lastAiError = provider === 'gemini' || provider === 'groq'
                        ? 'Không tải/nghe được file âm thanh câu nghe (bỏ qua để tránh đoán mò)'
                        : `Provider ${provider} không hỗ trợ nghe audio trực tiếp (hãy dùng Gemini hoặc Groq key)`;
                    return null;
                }
            }
        }
        if (mainImgRes?.base64) {
            const mime = mainImgRes.contentType || 'image/jpeg';
            if (provider === 'gemini') {
                inlineParts.push({ inlineData: { mimeType: mime, data: mainImgRes.base64 } });
            } else {
                imageDataUrls.push(`data:${mime};base64,${mainImgRes.base64}`);
            }
        }
        if (Array.isArray(optImgsRes) && optImgsRes.length > 0) {
            optImgsRes.forEach((img, idx) => {
                if (img?.base64) {
                    const mime = img.contentType || 'image/jpeg';
                    if (provider === 'gemini') {
                        inlineParts.push({ inlineData: { mimeType: mime, data: img.base64 } });
                    } else {
                        imageDataUrls.push(`data:${mime};base64,${img.base64}`);
                    }
                    audioTranscriptNote += `\n[Option ${idx} (${String.fromCharCode(65 + idx)}: ${cleanOpts[idx] || idx + 1}) image attached]`;
                }
            });
        }

        const isTrueFalse = cleanOpts.length === 2 && cleanOpts.some(o => /^true$/i.test(o)) && cleanOpts.some(o => /^false$/i.test(o));
        const combinedTxt = `${qText} ${promptOpts.join(' ')}`;
        const hasUnderlinedBracket = /\[[a-zA-Z]{1,6}\]/.test(combinedTxt);
        const isPronunciationQ = hasUnderlinedBracket || /(pronounced differently|different sound|underlined part.*pronounc|phát âm khác)/i.test(qText);
        const isStressQ = /(stress pattern|stressed differently|primary stress|main stress|trọng âm)/i.test(qText);
        const isOppositeQ = /\b(OPPOSITE|antonym|trái nghĩa)\b/i.test(qText);
        const isClosestQ = /\b(CLOSEST|synonym|đồng nghĩa|same meaning)\b/i.test(qText);
        const isOddOneOutQ = /(odd one out|different from the others|khác loại)/i.test(qText);
        const isErrorIdQ = /(needs? correction|incorrect part|mistake|error in the|underlined part.*incorrect|tìm lỗi sai)/i.test(qText);

        const categoryHints = [];
        if (audioAttachedForGemini) {
            categoryHints.push('LISTENING AUDIO ATTACHED: Listen to the ENTIRE audio recording carefully. In "transcript", transcribe the spoken English word-for-word BEFORE reasoning or choosing the answer.');
        }
        if (isPronunciationQ) {
            categoryHints.push('PRONUNCIATION: Square brackets like [ch] or [ed] mark the UNDERLINED letters. In "reason", write the exact IPA phoneme of the underlined part for EVERY option (e.g. A:/tʃ/, B:/k/, C:/tʃ/, D:/tʃ/) BEFORE choosing the unique different sound.');
            const ipaFacts = getVerifiedPhoneticsHints(promptOpts);
            if (ipaFacts) categoryHints.push(ipaFacts.trim());
        }
        if (isStressQ) {
            categoryHints.push('WORD STRESS: In "reason", break EVERY option into syllables and mark its primary stress position (1st/2nd/3rd syllable, e.g. A: \'ta-ble (1), B: po-\'lice (2)) BEFORE choosing the word with a different stress pattern.');
        }
        if (isOppositeQ) {
            categoryHints.push('OPPOSITE MEANING (ANTONYM): You MUST pick the ANTONYM (opposite meaning), NOT a synonym!');
        } else if (isClosestQ) {
            categoryHints.push('CLOSEST MEANING (SYNONYM): You MUST pick the SYNONYM (closest meaning), NOT an antonym!');
        }
        if (isOddOneOutQ) {
            categoryHints.push('ODD ONE OUT: In "reason", classify the exact part of speech / semantic group of ALL 4 options BEFORE choosing the one that does not belong.');
        }
        if (isErrorIdQ) {
            categoryHints.push('ERROR IDENTIFICATION: Inspect EVERY underlined part carefully for subject-verb agreement, tense, preposition, article, word form, or parallel structure, and state the correction in "reason".');
        }
        const emphasisHint = categoryHints.length ? ('\n' + categoryHints.join('\n')) : '';
        const trField = audioAttachedForGemini ? '"transcript": "verbatim spoken audio", ' : '';

        let instruction = '';
        const isTrapQuestion = isPronunciationQ || isStressQ || isErrorIdQ || isOppositeQ;
        const isHardQuestion = isTrapQuestion || isOddOneOutQ || taskHint === 'multiblank' || taskHint === 'reorder' || qText.length >= 200;
        const reasonSpec = (isPronunciationQ || isStressQ || isErrorIdQ || isOddOneOutQ)
            ? 'exact IPA/stress/grammar rule verification for every option'
            : 'concise step-by-step grammar, spelling & context verification';
        let jsonSpec = `{${trField}"reason": "${reasonSpec}", "answer": "..."}`;
        const rawBlankLens = Array.isArray(mediaOpts?.blankLengths) ? mediaOpts.blankLengths.map(n => Number(n || 0)) : [];
        const blankLens = rawBlankLens.map(n => (n > 0 && n < 18) ? n : 0);
        const fixedMaxInput = (Number(mediaOpts?.maxInput || 0) > 0 && Number(mediaOpts?.maxInput || 0) < 18) ? Number(mediaOpts.maxInput) : 0;
        let promptQText = qText;
        if (taskHint === 'multiblank' && blankLens.length > 0) {
            promptQText = annotateBlanksWithLengths(qText, blankLens);
            const hasFixedAny = blankLens.some(n => n > 0);
            const specLines = blankLens.map((n, i) => n > 0
                ? `- Blank ${i + 1}: EXACTLY ${n} character(s)`
                : `- Blank ${i + 1}: natural word/phrase (any valid length)`).join('\n');
            instruction = `Task: Fill ALL ${blankLens.length} blank(s) marked by underscores ("_") in this Vietnamese IOE English sentence rewrite / fill-in-the-blank question with 100% accuracy.${emphasisHint}\n${hasFixedAny ? 'STRICT CHARACTER LENGTH REQUIREMENTS:' : 'BLANK SPECIFICATIONS:'}\n${specLines}\nRules:\n- For fixed-length blanks, count EVERY SINGLE LETTER (including apostrophes/hyphens if any) in "reason" (e.g. l-a-s-t = 4, t-a-l-k-e-d = 6). Each fixed-length entry in "blanks" MUST match its exact character length.\n- If underscores appear INSIDE a partial word (e.g. sc__(2 chars)ol), put the complete word in "fullWords" ("school") and ONLY the missing letters in "blanks" ("ho").\n- If a blank is a whole word (e.g. ____(4 chars)), put that exact word in "blanks".\n- Match natural English capitalization (capital at sentence start / proper nouns, lowercase mid-sentence).\n- Provide "answer" as the blanks joined by "|".`;
            jsonSpec = `{${trField}"reason": "grammar/rewrite verification + exact letter count per blank", "fullWords": ["word1", "word2"], "blanks": ["w1", "w2"], "answer": "w1|w2"}`;
        } else if (taskHint === 'reorder') {
            instruction = `Task: Reorder ALL ${cleanOpts.length} numbered word/phrase/dialogue blocks below into ONE 100% grammatically natural English sentence or dialogue.${emphasisHint}\nNumbered blocks:\n${cleanOpts.map((b, i) => `${i}: ${b}`).join('\n')}\nRules:\n- You MUST use EVERY index from 0 to ${cleanOpts.length - 1} EXACTLY ONCE.\n- Do NOT add, drop, split, or paraphrase any word.\n- Check English word order carefully: Statement (S + Adv + V + O + Manner + Place + Time), Question (WH + aux + S + V?), Exclamation (What a/an + adj + N! / How + adj + S + V!).\n- For dialogue turns (e.g. A:/B:), follow natural question->answer conversational flow.\n- Capitalized block goes first; punctuation block (., ?, !) goes at the end.\n- In "reason", verify the assembled sentence word-by-word and confirm "order" has length ${cleanOpts.length}.`;
            jsonSpec = `{${trField}"reason": "word-by-word syntax check & verification", "order": [0, 1, ...], "answer": "full exact sentence"}`;
        } else if (taskHint === 'pairs') {
            instruction = `Task: Match ALL ${cleanOpts.length} numbered cards below into ${Math.floor(cleanOpts.length / 2)} exact pairs.${emphasisHint}\nCards:\n${cleanOpts.map((c, i) => `${i}: ${c}`).join('\n')}\nRules: Every index 0..${cleanOpts.length - 1} must appear once. Return both index pairs and exact card text pairs.`;
            jsonSpec = `{${trField}"reason": "brief matching check", "pairs": [[0, 3], [1, 2]], "answer": [["cardA", "cardB"], ...]}`;
        } else if (taskHint === 'blank' && fixedMaxInput > 0) {
            promptQText = annotateBlanksWithLengths(qText, [fixedMaxInput]);
            instruction = `Task: Fill the missing letter(s) represented by underscores ("_") in this Vietnamese IOE English question.${emphasisHint}\nRequired character length: EXACTLY ${fixedMaxInput} character(s).\n- First determine the complete English word ("fullWord") from sentence/audio/image context and verify its exact spelling and letter count in "reason".\n- If the whole word is underscores (e.g. _____(${fixedMaxInput} chars)), "answer" is the full ${fixedMaxInput}-letter word.\n- If partial letters are already given (e.g. sc__(2 chars)ol or t_(1 char)m_(1 char)rrow), "answer" MUST contain ONLY the ${fixedMaxInput} missing letter(s) in exact left-to-right order.`;
            jsonSpec = `{${trField}"reason": "context & letter-by-letter count", "fullWord": "complete word", "answer": "exact ${fixedMaxInput} chars"}`;
        } else if (isTrueFalse) {
            instruction = `Task: Decide whether the statement is True or False based strictly on the Listening Audio, Audio Transcript, Image, or Passage provided.${emphasisHint}\nRules:\n- Check negations, numbers, names, dates, and synonyms carefully in "reason" BEFORE answering.\n- "answer" MUST be strictly "True" or "False". NEVER repeat the statement sentence.`;
            jsonSpec = `{${trField}"reason": "exact evidence from audio/passage/image", "answer": "True"}`;
        } else if (cleanOpts.length > 0) {
            instruction = `You are a national-level Vietnamese Olympic English (IOE) champion solving this multiple-choice question with 100% accuracy.${emphasisHint}\nAnalyze EVERY option carefully in "reason" BEFORE selecting the single best answer.\nReturn the exact 0-based "index" AND exact verbatim option text in "answer" (without A./B./C./D. prefix).`;
            jsonSpec = `{${trField}"reason": "${reasonSpec}", "index": 0, "answer": "exact option text"}`;
        } else {
            instruction = `Solve this Vietnamese Olympic English (IOE) question with 100% accuracy.${emphasisHint}\nIf fill in the blank, return ONLY the missing word or phrase (do NOT repeat the full sentence).\nIf word reordering, return ONLY the full reordered English sentence.`;
        }

        const prompt = `${instruction}\nReturn ONLY valid raw JSON matching ${jsonSpec} with NO markdown fences.\nQuestion: ${promptQText}${audioTranscriptNote}${optsText}${wrongNote}`;
        const aiCallOpts = {
            isHardQuestion,
            maxOutputTokens: (taskHint === 'multiblank' || taskHint === 'reorder' || taskHint === 'pairs') ? 1280 : 768
        };
        // Cross-model parallel Pass 2 runs simultaneously on Model #2 (e.g. gpt-oss-120b alongside llama-3.3-70b) for fast 2-model consensus
        const pass2CallOpts = { ...aiCallOpts, preferModelIndex: 1 };
        const judgeCallOpts = { isHardQuestion: true, isTieBreaker: true, preferModelIndex: 1, maxOutputTokens: 1024 };

        const isLiveHttp = (typeof location !== 'undefined' && /^https?:$/i.test(location.protocol || ''));
        const isTestForcedVerify = (IOE.state?._enableVerifyForTest === true || IOE.state?._enableTieBreakForTest === true);
        const isTestEnsemble = IOE.state?._enableParallelEnsembleForTest === true;
        const qMode = IOE.featureConfigs?.questionMode || 'stealth';
        const vMode = IOE.featureConfigs?.verifyMode || '';
        const speedPreset = IOE.featureConfigs?.speedPreset || '';
        const cfgSolveMs = Number(IOE.featureConfigs?.solveDelayMs ?? IOE.featureConfigs?.autoDelay ?? 1800);
        // Full parallel 2-pass consensus on safe/ultra_safe; on fast, verify all hard/blank/listening questions; turbo = 1 pass
        const shouldDoubleCheck = isTestForcedVerify || isTestEnsemble || (
            isLiveHttp &&
            qMode !== 'turbo' &&
            vMode !== 'off' &&
            (
                qMode === 'fast' || speedPreset === 'fast' || vMode === 'traps' || (speedPreset === 'custom' && cfgSolveMs <= 1000)
                    ? (isHardQuestion || taskHint === 'blank' || !!mediaOpts?.audioUrl)
                    : true
            )
        );
        const canTieBreak = isLiveHttp || IOE.state?._enableTieBreakForTest === true || isTestEnsemble;
        // Fire Blind Pass 2 concurrently with Pass 1 on a DIFFERENT flagship model when no recent 429 (1x wall-clock time, 2x cross-model accuracy!)
        const canParallelPass2 = (isLiveHttp || isTestEnsemble) && !isTestForcedVerify && shouldDoubleCheck && (Date.now() - lastGlobalRateLimitAt > 30000);
        const prebuiltBlindPrompt = !canParallelPass2 ? '' : (
            taskHint === 'multiblank' && blankLens.length > 0
                ? `${prompt}\n\nINDEPENDENT VERIFICATION: Solve this question completely from scratch using a fresh grammatical analysis. Verify tense, rewrite equivalence, spelling, AND exact character length of every blank. Return raw JSON.`
                : taskHint === 'reorder'
                    ? `${prompt}\n\nINDEPENDENT VERIFICATION: Reorder all blocks completely from scratch. Independently verify English syntax, word order, auxiliaries, prepositions, capitalization, and punctuation. Return raw JSON.`
                    : (taskHint === 'blank' && fixedMaxInput > 0)
                        ? `${prompt}\n\nINDEPENDENT VERIFICATION: Solve this missing-letter question completely from scratch. Check spelling, plural/singular, tense, audio/image clue, and exact ${fixedMaxInput}-character length. Return raw JSON.`
                        : (cleanOpts.length >= 2 && taskHint !== 'pairs')
                            ? `${prompt}\n\nINDEPENDENT VERIFICATION: Solve this question completely from scratch without assumptions! Re-check every option for traps: IPA pronunciation, primary stress, NOT/EXCEPT/OPPOSITE vs CLOSEST, tense/agreement, audio/image details. Return raw JSON.`
                            : ''
        );

        try {
            let raw = null;
            let parallelPass2Raw = null;
            if (prebuiltBlindPrompt) {
                [raw, parallelPass2Raw] = await Promise.all([
                    callAiRaw(prompt, inlineParts, imageDataUrls, aiCallOpts),
                    callAiRaw(prebuiltBlindPrompt, inlineParts, imageDataUrls, pass2CallOpts)
                ]);
            } else {
                raw = await callAiRaw(prompt, inlineParts, imageDataUrls, aiCallOpts);
            }
            if (!raw && parallelPass2Raw) {
                raw = parallelPass2Raw;
                parallelPass2Raw = null;
            }
            if (!raw) return null;
            let parsed = extractJsonPayload(raw);
            // Guard against truncated/broken JSON responses — NEVER auto-fill partial reasoning text!
            if (!parsed && /[{"]|\breason\b|\banswer\b/i.test(raw)) {
                const retryRaw = await callAiRaw(`${prompt}\n\nIMPORTANT: Your previous response was truncated/invalid JSON. Keep "reason" concise (under 15 words) and output COMPLETE valid raw JSON.`, inlineParts, imageDataUrls, aiCallOpts);
                if (retryRaw) {
                    const retryParsed = extractJsonPayload(retryRaw);
                    if (retryParsed) {
                        raw = retryRaw;
                        parsed = retryParsed;
                    }
                }
                if (!parsed) {
                    lastAiError = 'AI phản hồi chưa trọn vẹn (tạm dừng điền để tránh sai)';
                    return null;
                }
            }
            let extracted = '';
            let aiReason = '';
            let aiOrder = null;
            let aiPairs = null;
            let aiIndex = null;
            let aiFullWord = '';
            let aiBlanks = null;
            let aiFullWords = null;

            if (parsed) {
                aiReason = typeof parsed.reason === 'string' ? parsed.reason.trim() : '';
                if (typeof parsed.index === 'number' && Number.isInteger(parsed.index)) aiIndex = parsed.index;
                if (typeof parsed.fullWord === 'string') aiFullWord = parsed.fullWord.trim();
                if (Array.isArray(parsed.order)) aiOrder = parsed.order;
                if (Array.isArray(parsed.pairs)) aiPairs = parsed.pairs;
                if (Array.isArray(parsed.blanks)) aiBlanks = parsed.blanks;
                if (Array.isArray(parsed.fullWords)) aiFullWords = parsed.fullWords;
                const v = parsed.answer;
                extracted = Array.isArray(v) ? JSON.stringify(v) : String(v || '').trim();
            }
            if (!extracted && !parsed) {
                const fallbackClean = stripReasoningTags(raw).replace(/```json|```/gi, '').replace(/^[\s"'{}]+|[\s"'{}]+$/g, '').trim();
                if (fallbackClean && fallbackClean.length <= 140 && !/[\r\n].*[\r\n]/.test(fallbackClean) && !/["']\s*:\s*/.test(fallbackClean)) {
                    extracted = fallbackClean;
                }
            }
            if (!extracted && aiIndex === null && !aiBlanks && !aiOrder && !aiPairs) {
                lastAiError = 'AI chưa trả về đáp án hợp lệ (tạm dừng điền)';
                return null;
            }

            if (taskHint === 'multiblank' && blankLens.length > 0) {
                const checkBadBlanks = (arr) => blankLens
                    .map((len, i) => (!String(arr[i] || '').trim() || (len > 0 && String(arr[i] || '').length !== len)) ? i : -1)
                    .filter(i => i >= 0);

                let rawArr = Array.isArray(aiBlanks) && aiBlanks.length === blankLens.length
                    ? aiBlanks
                    : splitMultiBlankString(extracted, blankLens.length);
                let aligned = alignMultiBlanks(qText, rawArr, blankLens, Array.isArray(aiFullWords) ? aiFullWords : []);
                let badIndices = checkBadBlanks(aligned);

                // Up to 2 automatic length self-correction retries if any blank has wrong character count
                for (let attempt = 0; attempt < 2 && badIndices.length > 0; attempt++) {
                    const feedback = badIndices.map(i => blankLens[i] > 0
                        ? `Blank ${i + 1} MUST be EXACTLY ${blankLens[i]} chars (you gave "${aligned[i] || ''}" which has ${String(aligned[i] || '').length} chars)`
                        : `Blank ${i + 1} cannot be empty`).join('; ');
                    const retryPrompt = `${prompt}\n\nCORRECTION REQUIRED (Attempt ${attempt + 1}): Your previous blanks ${JSON.stringify(aligned)} failed validation: ${feedback}.\nSpell out each letter and count carefully so every blank matches its exact character length, then return corrected raw JSON.`;
                    const retryRaw = await callAiRaw(retryPrompt, inlineParts, imageDataUrls, aiCallOpts);
                    if (!retryRaw) break;
                    const rp = extractJsonPayload(retryRaw);
                    const rArr = Array.isArray(rp?.blanks) && rp.blanks.length === blankLens.length
                        ? rp.blanks
                        : splitMultiBlankString(rp?.answer || retryRaw, blankLens.length);
                    const rAligned = alignMultiBlanks(qText, rArr, blankLens, Array.isArray(rp?.fullWords) ? rp.fullWords : []);
                    const rBadIndices = checkBadBlanks(rAligned);
                    if (rBadIndices.length < badIndices.length) {
                        aligned = rAligned;
                        badIndices = rBadIndices;
                        if (rp?.reason) aiReason = rp.reason;
                    }
                }
                // Blind Pass 2 + Pass 3 Tie-Breaker Judge when all char lengths match
                if (shouldDoubleCheck && badIndices.length === 0) {
                    const vPrompt = `${prompt}\n\nINDEPENDENT VERIFICATION: Solve this question completely from scratch using a fresh grammatical analysis. Verify tense, rewrite equivalence, spelling, AND exact character length of every blank. Return raw JSON.`;
                    const vRaw = parallelPass2Raw || await callAiRaw(vPrompt, inlineParts, imageDataUrls, pass2CallOpts);
                    const vp = vRaw ? extractJsonPayload(vRaw) : null;
                    if (vp) {
                        const vArr = Array.isArray(vp.blanks) && vp.blanks.length === blankLens.length
                            ? vp.blanks
                            : splitMultiBlankString(vp.answer || '', blankLens.length);
                        const vAligned = alignMultiBlanks(qText, vArr, blankLens, Array.isArray(vp.fullWords) ? vp.fullWords : []);
                        const vBad = checkBadBlanks(vAligned);
                        if (vBad.length === 0 && vAligned.length === blankLens.length) {
                            const same = vAligned.join('|').toLowerCase() === aligned.join('|').toLowerCase();
                            if (!same && canTieBreak) {
                                const jPrompt = `${prompt}\n\nTIE-BREAKER JUDGE: Two independent solvers disagreed.\n- Solver A: ${JSON.stringify(aligned)} (reason: "${aiReason.slice(0, 180)}")\n- Solver B: ${JSON.stringify(vAligned)} (reason: "${String(vp.reason || '').slice(0, 180)}")\nDecide strictly by English grammar, exact rewrite meaning, and exact character lengths. Return the single 100% correct raw JSON.`;
                                const jRaw = await callAiRaw(jPrompt, inlineParts, imageDataUrls, judgeCallOpts);
                                const jp = jRaw ? extractJsonPayload(jRaw) : null;
                                if (jp) {
                                    const jArr = Array.isArray(jp.blanks) && jp.blanks.length === blankLens.length
                                        ? jp.blanks
                                        : splitMultiBlankString(jp.answer || '', blankLens.length);
                                    const jAligned = alignMultiBlanks(qText, jArr, blankLens, Array.isArray(jp.fullWords) ? jp.fullWords : []);
                                    if (checkBadBlanks(jAligned).length === 0) {
                                        aligned = jAligned;
                                        if (typeof jp.reason === 'string' && jp.reason.trim()) aiReason = jp.reason.trim();
                                    }
                                }
                            } else if (!same) {
                                aligned = vAligned;
                                if (typeof vp.reason === 'string' && vp.reason.trim()) aiReason = vp.reason.trim();
                            }
                        }
                    }
                }
                if (badIndices.length > 0) {
                    lastAiError = `Chưa đủ hoặc sai độ dài ô trống (#${badIndices.map(i => i + 1).join(', #')}) — tạm dừng điền`;
                    return null;
                }
                return { answer: aligned.join('|'), blanks: aligned, reason: aiReason };
            }

            if (taskHint === 'reorder') {
                const validateOrder = (ord) => {
                    if (!Array.isArray(ord) || ord.length !== cleanOpts.length) return null;
                    const nums = ord.map(Number);
                    const uniq = new Set(nums);
                    if (uniq.size === cleanOpts.length && [...uniq].every(n => Number.isInteger(n) && n >= 0 && n < cleanOpts.length)) {
                        return nums;
                    }
                    return null;
                };
                const buildOrderSent = (ord) => ord.map(i => cleanOpts[i]).join(' ').replace(/\s+([.,!?;:])/g, '$1');

                let finalOrder = validateOrder(aiOrder);
                let finalSent = finalOrder ? buildOrderSent(finalOrder) : extracted;
                if (shouldDoubleCheck && finalSent) {
                    const vPrompt = `${prompt}\n\nINDEPENDENT VERIFICATION: Reorder all blocks completely from scratch. Independently verify English syntax, word order, auxiliaries, prepositions, capitalization, and punctuation. Return raw JSON.`;
                    const vRaw = parallelPass2Raw || await callAiRaw(vPrompt, inlineParts, imageDataUrls, aiCallOpts);
                    const vp = vRaw ? extractJsonPayload(vRaw) : null;
                    if (vp) {
                        const vOrder = validateOrder(vp.order);
                        const vSent = vOrder ? buildOrderSent(vOrder) : (typeof vp.answer === 'string' ? vp.answer.trim() : '');
                        if (vSent) {
                            const same = vSent.toLowerCase().replace(/\s+/g, ' ') === finalSent.toLowerCase().replace(/\s+/g, ' ');
                            if (!same && canTieBreak) {
                                const jPrompt = `${prompt}\n\nTIE-BREAKER JUDGE: Two independent solvers produced different word orders:\n- Solver A: "${finalSent}" (order=${JSON.stringify(finalOrder)}, reason="${aiReason.slice(0, 160)}")\n- Solver B: "${vSent}" (order=${JSON.stringify(vOrder)}, reason="${String(vp.reason || '').slice(0, 160)}")\nChoose the 100% grammatically natural English sentence/dialogue and return raw JSON.`;
                                const jRaw = await callAiRaw(jPrompt, inlineParts, imageDataUrls, judgeCallOpts);
                                const jp = jRaw ? extractJsonPayload(jRaw) : null;
                                if (jp) {
                                    const jOrder = validateOrder(jp.order);
                                    if (jOrder) {
                                        finalOrder = jOrder;
                                        finalSent = buildOrderSent(jOrder);
                                        if (jp.reason) aiReason = jp.reason;
                                    } else if (typeof jp.answer === 'string' && jp.answer.trim() && !finalOrder) {
                                        finalSent = jp.answer.trim();
                                        if (jp.reason) aiReason = jp.reason;
                                    }
                                }
                            } else if (!same) {
                                if (vOrder) { finalOrder = vOrder; finalSent = vSent; }
                                else if (!finalOrder) finalSent = vSent;
                                if (vp.reason) aiReason = vp.reason;
                            }
                        }
                    }
                }
                return { answer: finalSent, order: finalOrder, reason: aiReason };
            }

            if (taskHint === 'pairs') {
                if (Array.isArray(aiPairs) && aiPairs.length > 0 && Array.isArray(aiPairs[0]) && typeof aiPairs[0][0] === 'number') {
                    const textPairs = aiPairs
                        .filter(p => Array.isArray(p) && p.length >= 2 && cleanOpts[p[0]] && cleanOpts[p[1]])
                        .map(p => [cleanOpts[p[0]], cleanOpts[p[1]]]);
                    if (textPairs.length > 0) {
                        return { answer: JSON.stringify(textPairs), pairs: aiPairs, reason: aiReason };
                    }
                }
                return { answer: extracted, pairs: aiPairs, reason: aiReason };
            }

            if (taskHint === 'blank' && fixedMaxInput > 0) {
                let fixedBlank = extractMissingLetters(qText, extracted, fixedMaxInput, aiFullWord);
                for (let attempt = 0; attempt < 2 && fixedBlank.length !== fixedMaxInput; attempt++) {
                    const retryPrompt = `${prompt}\n\nCORRECTION REQUIRED (Attempt ${attempt + 1}): Your previous answer "${extracted}" (fullWord="${aiFullWord}") yielded "${fixedBlank}" (${fixedBlank.length} chars) instead of EXACTLY ${fixedMaxInput} missing character(s). Count every letter carefully and return corrected raw JSON.`;
                    const retryRaw = await callAiRaw(retryPrompt, inlineParts, imageDataUrls, aiCallOpts);
                    if (!retryRaw) break;
                    const rp = extractJsonPayload(retryRaw);
                    const rAns = String(rp?.answer || '').trim();
                    const rFw = String(rp?.fullWord || '').trim();
                    const rFixed = extractMissingLetters(qText, rAns, fixedMaxInput, rFw);
                    if (rFixed.length === fixedMaxInput) {
                        fixedBlank = rFixed;
                        if (rFw) aiFullWord = rFw;
                        if (rp?.reason) aiReason = rp.reason;
                        break;
                    }
                }
                if (shouldDoubleCheck && fixedBlank.length === fixedMaxInput) {
                    const vPrompt = `${prompt}\n\nINDEPENDENT VERIFICATION: Solve this missing-letter question completely from scratch. Check spelling, plural/singular, tense, audio/image clue, and exact ${fixedMaxInput}-character length. Return raw JSON.`;
                    const vRaw = parallelPass2Raw || await callAiRaw(vPrompt, inlineParts, imageDataUrls, pass2CallOpts);
                    const vp = vRaw ? extractJsonPayload(vRaw) : null;
                    if (vp) {
                        const vAns = String(vp.answer || '').trim();
                        const vFw = String(vp.fullWord || '').trim();
                        const vFixed = extractMissingLetters(qText, vAns, fixedMaxInput, vFw);
                        if (vFixed.length === fixedMaxInput) {
                            const same = vFixed.toLowerCase() === fixedBlank.toLowerCase();
                            if (!same && canTieBreak) {
                                const jPrompt = `${prompt}\n\nTIE-BREAKER JUDGE: Two solvers disagreed on the ${fixedMaxInput}-char blank:\n- Solver A: "${fixedBlank}" (fullWord="${aiFullWord}", reason="${aiReason.slice(0, 160)}")\n- Solver B: "${vFixed}" (fullWord="${vFw}", reason="${String(vp.reason || '').slice(0, 160)}")\nVerify spelling, context, audio/image, and exact ${fixedMaxInput}-char length, then return the single 100% correct raw JSON.`;
                                const jRaw = await callAiRaw(jPrompt, inlineParts, imageDataUrls, judgeCallOpts);
                                const jp = jRaw ? extractJsonPayload(jRaw) : null;
                                if (jp) {
                                    const jFixed = extractMissingLetters(qText, String(jp.answer || '').trim(), fixedMaxInput, String(jp.fullWord || '').trim());
                                    if (jFixed.length === fixedMaxInput) {
                                        fixedBlank = jFixed;
                                        if (typeof jp.reason === 'string' && jp.reason.trim()) aiReason = jp.reason.trim();
                                    }
                                }
                            } else if (!same) {
                                fixedBlank = vFixed;
                                if (typeof vp.reason === 'string' && vp.reason.trim()) aiReason = vp.reason.trim();
                            }
                        }
                    }
                }
                if (fixedBlank.length !== fixedMaxInput) {
                    lastAiError = `Độ dài đáp án điền từ không khớp (${fixedBlank.length}/${fixedMaxInput} ký tự)`;
                    return null;
                }
                return { answer: fixedBlank, reason: aiReason };
            }

            const syncOptIndex = (ansStr, fallbackIdx) => {
                const normA = decodeHtmlEntities(String(ansStr || '')).replace(/\[([^\]]+)\]/g, '$1').replace(/[.!?;:,]+$/, '').replace(/\s+/g, ' ').trim().toLowerCase();
                const found = cleanOpts.findIndex(o => decodeHtmlEntities(o).replace(/\[([^\]]+)\]/g, '$1').replace(/[.!?;:,]+$/, '').replace(/\s+/g, ' ').trim().toLowerCase() === normA);
                return found >= 0 ? found : fallbackIdx;
            };
            let finalAns = resolveOptionAnswer(extracted, cleanOpts, aiIndex);
            aiIndex = syncOptIndex(finalAns, aiIndex);
            // Reject unmatched garbage on MCQ/TrueFalse so we NEVER click or type a bogus string
            if (cleanOpts.length >= 2) {
                const matchedIdx = syncOptIndex(finalAns, null);
                if (matchedIdx === null || matchedIdx < 0 || matchedIdx >= cleanOpts.length) {
                    lastAiError = `AI trả đáp án không khớp lựa chọn ("${String(finalAns || '').slice(0, 32)}") — tạm dừng chọn`;
                    return null;
                }
                aiIndex = matchedIdx;
                finalAns = cleanOpts[matchedIdx];
            }
            // Blind Pass 2 + Pass 3 Tie-Breaker Judge on MC/TrueFalse/Pronunciation/Stress/Error-ID questions
            if (shouldDoubleCheck && cleanOpts.length >= 2 && finalAns) {
                const vPrompt = `${prompt}\n\nINDEPENDENT VERIFICATION: Solve this question completely from scratch without assumptions! Re-check every option for traps: IPA pronunciation, primary stress, NOT/EXCEPT/OPPOSITE vs CLOSEST, tense/agreement, audio/image details. Return raw JSON.`;
                const vRaw = parallelPass2Raw || await callAiRaw(vPrompt, inlineParts, imageDataUrls, aiCallOpts);
                const vp = vRaw ? extractJsonPayload(vRaw) : null;
                if (vp) {
                    const hasVIdx = (typeof vp.index === 'number' && Number.isInteger(vp.index) && vp.index >= 0 && vp.index < cleanOpts.length);
                    const vRawAns = Array.isArray(vp.answer) ? JSON.stringify(vp.answer) : String(vp.answer || '').trim();
                    if (vRawAns || hasVIdx) {
                        const vResolved = resolveOptionAnswer(vRawAns || (hasVIdx ? cleanOpts[vp.index] : finalAns), cleanOpts, hasVIdx ? vp.index : null);
                        const vIdx = syncOptIndex(vResolved, hasVIdx ? vp.index : aiIndex);
                        const vReason = typeof vp.reason === 'string' ? vp.reason.trim() : '';
                        const sameChoice = (vResolved.toLowerCase() === finalAns.toLowerCase()) || (aiIndex !== null && vIdx !== null && aiIndex === vIdx);
                        if (!sameChoice && canTieBreak) {
                            const jPrompt = `${prompt}\n\nTIE-BREAKER JUDGE: Two independent experts disagreed on this IOE question.\n- Expert A chose index=${aiIndex}, answer="${finalAns}" (reasoning: "${aiReason.slice(0, 220)}")\n- Expert B chose index=${vIdx}, answer="${vResolved}" (reasoning: "${vReason.slice(0, 220)}")\nCarefully verify EVERY rule (IPA, word stress, grammar, collocation, audio/image evidence) and determine which answer is 100% correct. Return ONLY raw JSON with the winning "index" and "answer".`;
                            const jRaw = await callAiRaw(jPrompt, inlineParts, imageDataUrls, judgeCallOpts);
                            const jp = jRaw ? extractJsonPayload(jRaw) : null;
                            if (jp) {
                                const hasJIdx = (typeof jp.index === 'number' && Number.isInteger(jp.index) && jp.index >= 0 && jp.index < cleanOpts.length);
                                const jRawAns = Array.isArray(jp.answer) ? JSON.stringify(jp.answer) : String(jp.answer || '').trim();
                                const jResolved = resolveOptionAnswer(jRawAns || (hasJIdx ? cleanOpts[jp.index] : vResolved), cleanOpts, hasJIdx ? jp.index : null);
                                if (jResolved) {
                                    finalAns = jResolved;
                                    aiIndex = syncOptIndex(finalAns, hasJIdx ? jp.index : vIdx);
                                }
                                if (typeof jp.reason === 'string' && jp.reason.trim()) aiReason = jp.reason.trim();
                            }
                        } else if (!sameChoice && vResolved) {
                            finalAns = vResolved;
                            aiIndex = vIdx;
                            if (vReason) aiReason = vReason;
                        }
                    }
                }
            }
            return { answer: finalAns, index: aiIndex, reason: aiReason };
        } catch (err) {
            lastAiError = err?.message || String(err);
            return null;
        }
    }

    async function testAiKey() {
        const apiKey = (IOE.featureConfigs?.apiKey || '').trim();
        if (!apiKey) return { ok: false, error: 'Chưa nhập API Key!' };
        const raw = await callAiRaw('Reply ONLY JSON: {"answer":"OK"}');
        if (raw && raw.toUpperCase().includes('OK')) {
            return { ok: true, provider: detectProvider(apiKey) };
        }
        return { ok: false, error: lastAiError || 'Không nhận được phản hồi hợp lệ từ API AI.' };
    }

    /* ================= 4B. CLOZE PASSAGE KNOWLEDGE & SOLVER ================= */
    const CLOZE_KNOWLEDGE_BANK = [
        {
            keywords: ['vietnam is becoming', 'different nations', 'cuisines', 'japan, korea, and italy', 'hanoi and ho chi minh city', 'offices in vietnam', 'open to learning'],
            words: {
                "1": "multicultural",
                "2": "from",
                "3": "set up",
                "4": "foreign",
                "5": "explore",
                "6": "cultural",
                "7": "appreciation",
                "8": "respect",
                "9": "conflict",
                "10": "lonely",
                "11": "citizenship"
            }
        },
        {
            keywords: ['gia long', 'nguyen dynasty', 'nguyen phuc anh', 'pigneau de', 'rival leaders', 'rival groups', 'first emperor'],
            words: {
                "1": "first",
                "2": "as",
                "3": "southern",
                "4": "In spite of",
                "5": "encounter",
                "6": "as",
                "7": "target",
                "8": "wipe out",
                "9": "of",
                "10": "hands"
            }
        }
    ];

    const COMMON_COLLOCATIONS = [
        { pattern: /(?:the|was the)\s+(?:\(\d+\)|_{2,}|\.{3,})\s+emperor/i, word: 'first' },
        { pattern: /born\s+(?:\(\d+\)|_{2,}|\.{3,})\s+Nguyen/i, word: 'as' },
        { pattern: /ruled over\s+(?:\(\d+\)|_{2,}|\.{3,})\s+Vietnam/i, word: 'southern' },
        { pattern: /(?:\(\d+\)|_{2,}|\.{3,})\s+being born into/i, word: 'In spite of' },
        { pattern: /had to\s+(?:\(\d+\)|_{2,}|\.{3,})\s+many difficulties/i, word: 'encounter' },
        { pattern: /became the\s+(?:\(\d+\)|_{2,}|\.{3,})\s+of rival groups/i, word: 'target' },
        { pattern: /attempted to\s+(?:\(\d+\)|_{2,}|\.{3,})\s+the/i, word: 'wipe out' },
        { pattern: /at the\s+(?:\(\d+\)|_{2,}|\.{3,})\s+of the rival leaders/i, word: 'hands' },
        { pattern: /spirit\s+of\s+global\s+(?:\(\d+\)|_{2,}|\.{3,})/i, word: 'citizenship' },
        { pattern: /global\s+(?:\(\d+\)|_{2,}|\.{3,})/i, word: 'citizenship' },
        { pattern: /depend(?:s|ed|ing)?\s+(?:\(\d+\)|_{2,}|\.{3,})/i, word: 'on' },
        { pattern: /rel(?:y|ies|ied|ying)\s+(?:\(\d+\)|_{2,}|\.{3,})/i, word: 'on' },
        { pattern: /interested\s+(?:\(\d+\)|_{2,}|\.{3,})/i, word: 'in' },
        { pattern: /good\s+(?:\(\d+\)|_{2,}|\.{3,})(?!\s+(?:for|to|health|body|you|us|them|him|her|environment|people)\b)/i, word: 'at' },
        { pattern: /look forward\s+(?:\(\d+\)|_{2,}|\.{3,})/i, word: 'to' },
        { pattern: /take care\s+(?:\(\d+\)|_{2,}|\.{3,})/i, word: 'of' },
        { pattern: /keen\s+(?:\(\d+\)|_{2,}|\.{3,})/i, word: 'on' },
        { pattern: /fond\s+(?:\(\d+\)|_{2,}|\.{3,})/i, word: 'of' },
        { pattern: /proud\s+(?:\(\d+\)|_{2,}|\.{3,})/i, word: 'of' },
        { pattern: /responsible\s+(?:\(\d+\)|_{2,}|\.{3,})/i, word: 'for' },
        { pattern: /capable\s+(?:\(\d+\)|_{2,}|\.{3,})/i, word: 'of' }
    ];

    function matchClozeOption(word, options) {
        if (!word) return '';
        const clean = decodeHtmlEntities(String(word)).trim();
        if (!Array.isArray(options) || options.length === 0) return clean;
        const cleanOpts = cleanOptionList(options);
        const normOpt = (s) => decodeHtmlEntities(String(s || '')).replace(/\s+/g, ' ').trim().toLowerCase();
        const normNoDot = (s) => normOpt(s).replace(/[.!?;:,]+$/, '').trim();
        // 1. Exact option match BEFORE letter mapping (protects article "a"!)
        const stripped = stripOptionPrefix(clean);
        const exact = cleanOpts.find(o => normOpt(o) === normOpt(stripped));
        if (exact) return exact;
        const noDot = normNoDot(stripped);
        if (noDot) {
            const dotHit = cleanOpts.find(o => normNoDot(o) === noDot);
            if (dotHit) return dotHit;
        }
        // 2. Single letter A/B/C/D
        if (/^[A-Da-d]\.?$/.test(clean)) {
            const idx = clean[0].toUpperCase().charCodeAt(0) - 65;
            if (cleanOpts[idx]) return cleanOpts[idx];
        }
        // 3. Word-boundary match only (NEVER unanchored .includes() like "in" -> "into")
        const escRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (stripped.length >= 2) {
            const wbHits = cleanOpts.filter(o => {
                const ol = normOpt(o);
                if (ol.length < 2) return false;
                return new RegExp(`(?:^|\\b)${escRx(ol)}(?:\\b|$)`, 'i').test(normOpt(stripped));
            });
            if (wbHits.length === 1) return wbHits[0];
        }
        return stripped;
    }

    async function solveClozeWithAi(passageText, rows = []) {
        const apiKey = (IOE.featureConfigs?.apiKey || '').trim();
        if (!apiKey) return null;

        async function queryRows(targetRows) {
            const rowsFormatted = targetRows.map(r => {
                const cleanedRow = cleanOptionList(r.options || []);
                const optsStr = cleanedRow.length
                    ? cleanedRow.map((o, idx) => `${String.fromCharCode(65 + idx)}. ${o}`).join(' | ')
                    : '(fill in the exact missing word)';
                return `Blank (${r.index || r.rowNumber}): ${optsStr}`;
            }).filter(Boolean).join('\n');

            const prompt = `You are a national-level English Olympiad teacher solving a Vietnamese IOE Cloze Test with 100% accuracy.\nPassage:\n${passageText}\n\n${rowsFormatted ? `Candidate choices:\n${rowsFormatted}\n` : ''}Rules:\n- Read the ENTIRE passage first. For EVERY numbered blank, verify grammar, tense, subject-verb agreement, collocations, prepositions, and sentence meaning in "reason" BEFORE picking the answer.\n- When candidate choices are listed, choose ONLY from the listed choices verbatim (no A./B./C./D. prefix).\nReturn ONLY raw JSON matching {"reason":"brief per-blank check","answers":{"1":"word1","2":"word2"}}.`;

            try {
                const raw = await callAiRaw(prompt, [], [], { isHardQuestion: true, maxOutputTokens: 2048 });
                if (!raw) return {};
                const parsed = extractJsonPayload(raw);
                if (!parsed) return {};
                const ansMap = (parsed.answers && typeof parsed.answers === 'object' && !Array.isArray(parsed.answers)) ? parsed.answers : parsed;
                const result = {};
                for (const [k, v] of Object.entries(ansMap)) {
                    if (!/^\d+$/.test(String(k).trim())) continue;
                    const r = targetRows.find(row => String(row.index || row.rowNumber) === String(k).trim());
                    const matched = matchClozeOption(v, r?.options || []);
                    if (isValidClozeWord(matched)) result[String(k).trim()] = matched;
                }
                return result;
            } catch (e) {
                return {};
            }
        }

        const firstPass = await queryRows(rows);
        if (rows.length > 0) {
            const missingRows = rows.filter(r => !firstPass[String(r.index || r.rowNumber)]);
            if (missingRows.length > 0 && missingRows.length < rows.length) {
                const retryPass = await queryRows(missingRows);
                Object.assign(firstPass, retryPass);
            }
            const skipClozeAudit = IOE.featureConfigs?.questionMode === 'turbo' || IOE.featureConfigs?.verifyMode === 'off';
            const shouldVerifyCloze = !skipClozeAudit &&
                ((typeof location !== 'undefined' && /^https?:$/i.test(location.protocol || '')) || IOE.state?._enableVerifyForTest === true);
            if (shouldVerifyCloze && Object.keys(firstPass).length > 0) {
                const rowsFmt = rows.map(r => {
                    const k = String(r.index || r.rowNumber);
                    const cleanedRow = cleanOptionList(r.options || []);
                    const optsStr = cleanedRow.length ? cleanedRow.map((o, idx) => `${String.fromCharCode(65 + idx)}. ${o}`).join(' | ') : '(free text)';
                    return `Blank (${k}) [draft="${firstPass[k] || ''}"]: ${optsStr}`;
                }).join('\n');
                const vPrompt = `You are reviewing a completed Vietnamese IOE Cloze Test for 100% accuracy.\nPassage:\n${passageText}\n\nDraft answers and choices:\n${rowsFmt}\n\nCarefully audit EVERY blank in full passage context for tense, subject-verb agreement, preposition/collocation, part of speech, and logical meaning. Fix any flawed blank; keep correct ones unchanged. Choose verbatim from listed choices.\nReturn ONLY raw JSON matching {"reason":"audit summary","answers":{"1":"word1","2":"word2"}}.`;
                try {
                    const vRaw = await callAiRaw(vPrompt, [], [], { isHardQuestion: true, maxOutputTokens: 2048 });
                    const vp = vRaw ? extractJsonPayload(vRaw) : null;
                    const ansMap = (vp?.answers && typeof vp.answers === 'object' && !Array.isArray(vp.answers)) ? vp.answers : vp;
                    if (ansMap && typeof ansMap === 'object') {
                        for (const [k, v] of Object.entries(ansMap)) {
                            if (!/^\d+$/.test(String(k).trim())) continue;
                            const r = rows.find(row => String(row.index || row.rowNumber) === String(k).trim());
                            const matched = matchClozeOption(v, r?.options || []);
                            if (isValidClozeWord(matched)) firstPass[String(k).trim()] = matched;
                        }
                    }
                } catch (e) {}
            }
        }
        return Object.keys(firstPass).length > 0 ? firstPass : null;
    }

    function extractBlankWindow(passageText, blankNum) {
        const rx = new RegExp(`\\(\\s*${blankNum}\\s*\\)`, 'g');
        const m = rx.exec(passageText);
        if (!m) return '';
        const start = Math.max(0, m.index - 45);
        const end = Math.min(passageText.length, m.index + m[0].length + 45);
        return passageText.slice(start, end);
    }

    async function solveClozePassage(passageText, rows = []) {
        if (!checkLicensed()) return null;
        if (!passageText) return null;
        passageText = decodeHtmlEntities(String(passageText));
        const normPassage = passageText.toLowerCase();

        const passageSnippet = normPassage.replace(/<[^>]+>/g, ' ').replace(/[^a-z0-9]/g, '').slice(0, 28);
        if (IOE.state._lastClozeSnippet && IOE.state._lastClozeSnippet !== passageSnippet) {
            IOE.state.clozeAnswers = {};
        }
        IOE.state._lastClozeSnippet = passageSnippet;

        try { scanCocosMemoryForAnswers(); } catch (e) {}

        const outAnswers = {};
        const detectedBlanks = [...passageText.matchAll(/\(\s*(\d{1,2})\s*\)/g)].map(m => parseInt(m[1], 10));
        const expectedBlankCount = rows.length > 0
            ? rows.length
            : (detectedBlanks.length > 0 ? Math.max(...detectedBlanks) : 6);

        // 1. Tier 0 captured system Cloze answers
        const validSystemAnswers = {};
        if (IOE.state.clozeAnswers) {
            for (const [k, v] of Object.entries(IOE.state.clozeAnswers)) {
                if (isValidClozeWord(v)) validSystemAnswers[k] = String(v).trim();
            }
        }

        if (Object.keys(validSystemAnswers).length >= expectedBlankCount) {
            if (rows.length === 0) {
                Object.assign(outAnswers, validSystemAnswers);
            } else {
                for (const r of rows) {
                    const idxStr = String(r.index || r.rowNumber);
                    if (validSystemAnswers[idxStr]) outAnswers[idxStr] = matchClozeOption(validSystemAnswers[idxStr], r.options || []);
                }
            }
            if (Object.keys(outAnswers).length >= expectedBlankCount) {
                const validEntries = Object.entries(outAnswers)
                    .filter(([, v]) => isValidClozeWord(v))
                    .sort((a, b) => parseInt(a[0], 10) - parseInt(b[0], 10));
                if (validEntries.length > 0) {
                    const detailedAnswers = validEntries.map(([k, v]) => `• Câu ${k}: ${v}`).join('\n');
                    const compactAnswers = validEntries.map(([k, v]) => `Câu ${k}: ${v}`).join('  |  ');
                    IOE.events?.emit('questionSolved', {
                        qId: 'cloze_passage',
                        qText: `[Đoạn văn điền từ - ${validEntries.length} câu hỏi]\n${passageText.slice(0, 100)}...`,
                        answer: compactAnswers,
                        tier: 'Tier 0 (Hệ Thống IOE - Key Gốc)',
                        thinking: `🔓 [Key Gốc Hệ Thống]: Bắt được ${validEntries.length} đáp án từ bộ nhớ IOE.\n${detailedAnswers}`
                    });
                    return outAnswers;
                }
            }
        }

        // 2. Tier 1: Verified bank (require >= 2 distinct keywords AND every matched word must exist in row.options when choices are provided)
        for (const entry of CLOZE_KNOWLEDGE_BANK) {
            const matches = entry.keywords.filter(k => normPassage.includes(k.toLowerCase()));
            if (matches.length >= 2) {
                const sourceDict = entry.words || {};
                const candidateOut = {};
                let bankMismatch = false;
                if (rows.length === 0) {
                    Object.assign(candidateOut, sourceDict);
                } else {
                    for (const r of rows) {
                        const idxStr = String(r.index || r.rowNumber);
                        if (!sourceDict[idxStr]) continue;
                        if (Array.isArray(r.options) && r.options.length > 0) {
                            const cleanRowOpts = cleanOptionList(r.options);
                            const bankW = String(sourceDict[idxStr]).trim().toLowerCase();
                            const matchedRowOpt = cleanRowOpts.find(o => o.toLowerCase() === bankW);
                            if (matchedRowOpt) {
                                candidateOut[idxStr] = matchedRowOpt;
                            } else {
                                bankMismatch = true;
                                break;
                            }
                        } else {
                            candidateOut[idxStr] = sourceDict[idxStr];
                        }
                    }
                }
                if (bankMismatch) continue;

                Object.assign(outAnswers, candidateOut);
                if (!IOE.state.clozeAnswers) IOE.state.clozeAnswers = {};
                Object.assign(IOE.state.clozeAnswers, candidateOut);

                const validEntries = Object.entries(outAnswers)
                    .filter(([, v]) => isValidClozeWord(v))
                    .sort((a, b) => parseInt(a[0], 10) - parseInt(b[0], 10));
                if (validEntries.length > 0) {
                    const detailedAnswers = validEntries.map(([k, v]) => `• Câu ${k}: ${v}`).join('\n');
                    const compactAnswers = validEntries.map(([k, v]) => `Câu ${k}: ${v}`).join('  |  ');
                    IOE.events?.emit('questionSolved', {
                        qId: 'cloze_passage',
                        qText: `[Đoạn văn điền từ - ${validEntries.length} câu hỏi]\n${passageText.slice(0, 100)}...`,
                        answer: compactAnswers,
                        tier: 'Tier 0 (Ngân hàng đề IOE chuẩn)',
                        thinking: `📖 [Đoạn văn Cloze Test]: Khớp chuẩn ${validEntries.length} vị trí.\n${detailedAnswers}`
                    });
                    return outAnswers;
                }
            }
        }

        // 3. Collocation CAS Matching (offline fallback only when no AI API key is configured, so AI always reads full passage context)
        if (!(IOE.featureConfigs?.apiKey || '').trim()) {
            for (const row of rows) {
                const rowIdx = String(row.index || row.rowNumber || '');
                if (!rowIdx || outAnswers[rowIdx]) continue;
                const localWin = extractBlankWindow(passageText, rowIdx);
                if (!localWin) continue;
                const opts = (row.options || []).map(o => stripOptionPrefix(o));
                for (const col of COMMON_COLLOCATIONS) {
                    const scopedSrc = col.pattern.source.replace(/\\\(\\d\+\\\)/g, `\\(\\s*${rowIdx}\\s*\\)`);
                    const scopedRx = new RegExp(scopedSrc, 'i');
                    if (scopedRx.test(localWin)) {
                        const matchedOpt = opts.find(o => o.toLowerCase() === col.word.toLowerCase());
                        if (matchedOpt) { outAnswers[rowIdx] = matchedOpt; break; }
                    }
                }
            }
        }

        if (rows.length > 0 && Object.keys(outAnswers).length >= rows.length) {
            const validEntries = Object.entries(outAnswers)
                .filter(([, v]) => isValidClozeWord(v))
                .sort((a, b) => parseInt(a[0], 10) - parseInt(b[0], 10));
            if (validEntries.length > 0) {
                IOE.events?.emit('questionSolved', {
                    qId: 'cloze_passage_collocation',
                    qText: `[Đoạn văn điền từ - ${validEntries.length} câu hỏi]\n${passageText.slice(0, 100)}...`,
                    answer: validEntries.map(([k, v]) => `Câu ${k}: ${v}`).join('  |  '),
                    tier: 'Tier 1 (Collocation CAS)',
                    thinking: validEntries.map(([k, v]) => `• Câu ${k}: ${v}`).join('\n')
                });
                return outAnswers;
            }
        }

        // 4. AI Solver (fills all remaining blanks)
        const pendingRows = rows.length > 0 ? rows.filter(r => !outAnswers[String(r.index || r.rowNumber)]) : rows;
        const aiResult = await solveClozeWithAi(passageText, pendingRows.length > 0 ? pendingRows : rows);
        if (aiResult && typeof aiResult === 'object') {
            for (const [k, v] of Object.entries(aiResult)) {
                if (!outAnswers[k] && isValidClozeWord(v)) outAnswers[k] = v;
            }
            const validEntries = Object.entries(outAnswers)
                .filter(([, v]) => isValidClozeWord(v))
                .sort((a, b) => parseInt(a[0], 10) - parseInt(b[0], 10));
            if (validEntries.length > 0) {
                IOE.events?.emit('questionSolved', {
                    qId: 'cloze_passage_ai',
                    qText: `[Đoạn văn điền từ - ${validEntries.length} câu hỏi]\n${passageText.slice(0, 100)}...`,
                    answer: validEntries.map(([k, v]) => `Câu ${k}: ${v}`).join('  |  '),
                    tier: 'Tier 2 (AI Cloze)',
                    thinking: `📖 [AI Cloze Solver]:\n${validEntries.map(([k, v]) => `• Câu ${k}: ${v}`).join('\n')}`
                });
                return outAnswers;
            }
        }

        return outAnswers;
    }

    /* ================= 5. SOLVE ORCHESTRATOR ================= */
    const GENERIC_PROMPT_RX = /^(choose the (best|correct|right|suitable|incorrect|wrong) (answer|option|word|sentence|picture|letter|part|phrase)|choose (the )?(word|one) whose (underlined|italic|bold) part (is )?pronounced differently.*|choose (the )?(word|one) (with a |that has a )?different stress.*|choose the odd one out.*|odd one out.*|find the (mistake|error|incorrect|different|word).*|fill in the blank.*|listen and (choose|answer|tick|write|complete|circle|match|number|select).*|read and (choose|answer|tick|complete|decide|select).*|look (at the picture )?and (choose|answer|write|complete|read|match).*|true or false.*|decide (whether|if).*true or false.*|rearrange.*|reorder.*|arrange the words.*|put the words in (the )?correct order.*|match the pairs.*|complete the (word|sentence|dialogue|passage).*|select the (best|correct) (answer|option|word).*)$/i;

    function tokenizeForBag(s) {
        return decodeHtmlEntities(String(s || '')).toLowerCase()
            .replace(/[\u2018\u2019`]/g, "'")
            .replace(/[^a-z0-9'\s]/g, ' ')
            .split(/\s+/)
            .filter(Boolean)
            .sort()
            .join('|');
    }

    function findTier0ReorderMatch(words = []) {
        if (!Array.isArray(words) || words.length < 2) return null;
        const targetBag = tokenizeForBag(words.join(' '));
        if (!targetBag || targetBag.length < 4) return null;
        for (const [, v] of IOE.state.correctAnswers.entries()) {
            if (typeof v !== 'string' || v.length < 4) continue;
            if (tokenizeForBag(v) === targetBag) return v;
        }
        return null;
    }

    async function solveQuestion(qId, qText, options = [], taskHint = '', mediaOpts = null) {
        if (!checkLicensed()) {
            IOE.license?.showLicenseModal?.('Vui lòng kích hoạt Key YANZ-IOE trước khi giải bài!');
            return null;
        }
        if (!qText && !qId) return null;
        qText = decodeHtmlEntities(String(qText || '')).trim();

        // Tier 0: Lookup in packet/RAM ground truth (orderTrue chunks -> ID -> exact non-generic stem -> strict high-overlap substring -> reorder word-bag)
        if (taskHint === 'reorder' && IOE.state.reorderChunkMap) {
            let exactChunks = (qId && IOE.state.reorderChunkMap.get(String(qId))) || null;
            if (!exactChunks && Array.isArray(options) && options.length >= 2) {
                exactChunks = IOE.state.reorderChunkMap.get(tokenizeForBag(options.join(' '))) || null;
            }
            if (Array.isArray(exactChunks) && exactChunks.length >= 2) {
                const joinedOrder = exactChunks.join(' ').replace(/\s+([.,!?;:])/g, '$1').trim();
                if (joinedOrder && !isAnswerWrong(qId, joinedOrder)) {
                    const thinking = generate0msThinking(qText, joinedOrder, 'Tier 0 (orderTrue 0ms)');
                    const meta = { qId, qText, answer: joinedOrder, chunks: exactChunks.slice(), tier: 'Tier 0 (orderTrue 0ms)', thinking };
                    IOE.state.solvedMeta.set(qId || normKey(qText), meta);
                    IOE.events.emit('questionSolved', meta);
                    return meta;
                }
            }
        }
        let tier0Ans = null;
        let tier0MatchedById = false;
        if (qId && IOE.state.correctAnswers.has(String(qId))) {
            tier0Ans = IOE.state.correctAnswers.get(String(qId));
            tier0MatchedById = true;
        } else if (taskHint === 'reorder' && Array.isArray(options) && options.length >= 2) {
            tier0Ans = findTier0ReorderMatch(options);
        }
        if (!tier0Ans && qText) {
            const normStem = normalizeKeyStr(qText);
            if (!GENERIC_PROMPT_RX.test(normStem)) {
                if (IOE.state.correctAnswers.has(normStem)) {
                    tier0Ans = IOE.state.correctAnswers.get(normStem);
                } else if (normStem.length >= 16) {
                    for (const [k, v] of IOE.state.correctAnswers.entries()) {
                        if (k.length >= 16 && !GENERIC_PROMPT_RX.test(k) && (normStem.includes(k) || k.includes(normStem))) {
                            const ratio = Math.min(k.length, normStem.length) / Math.max(k.length, normStem.length);
                            if (ratio >= 0.78) {
                                tier0Ans = v;
                                break;
                            }
                        }
                    }
                }
            }
        }

        // Anti-poisoning validation for stem-matched Tier 0 hits on MCQ
        if (tier0Ans && !tier0MatchedById && Array.isArray(options) && options.length >= 2 &&
            taskHint !== 'reorder' && taskHint !== 'pairs' && taskHint !== 'multiblank') {
            const rawT0 = String(tier0Ans).trim();
            const cleanOptsT0 = cleanOptionList(options);
            const normT0 = (s) => decodeHtmlEntities(String(s || '')).replace(/\[([^\]]+)\]/g, '$1').replace(/[.!?;:,]+$/, '').replace(/\s+/g, ' ').trim().toLowerCase();
            // Reject bare letter A/B/C/D or index digit on stem match (options may be shuffled!)
            const isBareLetterOrIdx = /^[A-Da-d0-3]\.?$/.test(rawT0) && !cleanOptsT0.some(o => normT0(o) === normT0(rawT0));
            const resolvedT0 = resolveOptionAnswer(rawT0, cleanOptsT0);
            const inOpts = cleanOptsT0.some(o => normT0(o) === normT0(resolvedT0));
            if (isBareLetterOrIdx || !inOpts) {
                tier0Ans = null;
            }
        }

        if (tier0Ans && !isAnswerWrong(qId, tier0Ans)) {
            let resolved = (taskHint === 'reorder' || taskHint === 'multiblank') ? decodeHtmlEntities(String(tier0Ans)).trim() : resolveOptionAnswer(tier0Ans, options);
            let blanks = null;
            if (taskHint === 'multiblank' && Array.isArray(mediaOpts?.blankLengths) && mediaOpts.blankLengths.length > 0) {
                blanks = alignMultiBlanks(qText, splitMultiBlankString(resolved, mediaOpts.blankLengths.length), mediaOpts.blankLengths);
                resolved = blanks.join('|');
            } else if (taskHint === 'blank' && mediaOpts?.maxInput > 0 && mediaOpts.maxInput < 18) {
                resolved = extractMissingLetters(qText, resolved, mediaOpts.maxInput, resolved);
            }
            const thinking = generate0msThinking(qText, resolved, 'Tier 0 (Key Gốc)');
            const meta = { qId, qText, answer: resolved, blanks, tier: 'Tier 0 (Key Gốc)', thinking };
            IOE.state.solvedMeta.set(qId || normKey(qText), meta);
            IOE.events.emit('questionSolved', meta);
            return meta;
        }

        // Tier 1: Local English CAS
        if (taskHint !== 'reorder' && taskHint !== 'pairs' && taskHint !== 'multiblank') {
            const cas = solveLocalEnglish(qText, options, mediaOpts);
            if (cas && !isAnswerWrong(qId, cas.answer)) {
                const resolved = resolveOptionAnswer(cas.answer, options);
                const thinking = generate0msThinking(qText, resolved, cas.tier);
                const meta = { qId, qText, answer: resolved, tier: cas.tier, thinking };
                IOE.state.solvedMeta.set(qId || normKey(qText), meta);
                IOE.events.emit('questionSolved', meta);
                return meta;
            }
        }

        // Tier 2: AI Solver (with instant session cache hit for retries & background lookahead prefetch!)
        const apiKey = (IOE.featureConfigs?.apiKey || '').trim();
        if (!apiKey) {
            IOE.toast('⚠️ Chưa nhập API Key AI trong mục Tùy chỉnh (chỉ chạy Tier 0/CAS)', 2400);
            return null;
        }

        const aiCacheKey = makeAiCacheKey(apiKey, qId, qText, options, taskHint, mediaOpts);
        const allowCache = !mediaOpts?.bypassCache && !IOE.state?._enableVerifyForTest && !IOE.state?._enableTieBreakForTest;
        if (allowCache && aiSolvedCache.has(aiCacheKey)) {
            const cachedMeta = aiSolvedCache.get(aiCacheKey);
            if (cachedMeta?.answer && !isAnswerWrong(qId, cachedMeta.answer)) {
                IOE.state.solvedMeta.set(qId || normKey(qText), cachedMeta);
                IOE.events.emit('questionSolved', cachedMeta);
                return cachedMeta;
            }
        }

        IOE.toast('🔍 Đang giải câu hỏi...', 900);
        const aiObj = await solveWithAi(qId, qText, options, taskHint, mediaOpts);
        const aiAns = aiObj?.answer || '';
        if (aiAns && !isAnswerWrong(qId, aiAns)) {
            const thinking = aiObj.reason
                ? `🧠 [AI Phân Tích]:\n• ${aiObj.reason}\n➔ Đáp án: ${aiAns}`
                : generate0msThinking(qText, aiAns, 'Tier 2 (AI)');
            const meta = {
                qId,
                qText,
                answer: aiAns,
                blanks: aiObj.blanks || null,
                order: aiObj.order || null,
                pairs: aiObj.pairs || null,
                index: typeof aiObj.index === 'number' ? aiObj.index : null,
                tier: lastUsedModelName ? `Tier 2 (${lastUsedModelName})` : 'Tier 2 (AI)',
                thinking
            };
            const canCacheReorder = taskHint !== 'reorder' || !Array.isArray(options) || options.length === 0 ||
                (Array.isArray(aiObj.order) && aiObj.order.length === options.length) ||
                tokenizeForBag(aiAns) === tokenizeForBag(options.join(' '));
            if (canCacheReorder) storeAiCache(aiCacheKey, meta);
            IOE.appendLog?.(`[AI ${lastUsedModelName || 'model'}] "${String(qText).slice(0, 48)}" -> "${aiAns}"`);
            IOE.state.solvedMeta.set(qId || normKey(qText), meta);
            IOE.events.emit('questionSolved', meta);
            return meta;
        } else if (lastAiError) {
            IOE.appendLog?.(`❌ Lỗi AI: ${lastAiError}`);
            const now = Date.now();
            if (!IOE.state._lastAiToastAt || (now - IOE.state._lastAiToastAt) > 6000) {
                IOE.state._lastAiToastAt = now;
                IOE.toast(`⚠️ AI lỗi: ${lastAiError.slice(0, 75)}`, 2800);
            }
        }

        return null;
    }

    function makeAiCacheKey(apiKey, qId, qText, options = [], taskHint = '', mediaOpts = null) {
        const prov = detectProvider(apiKey);
        const optSig = Array.isArray(options) ? options.map(o => String(o || '').trim()).join('|').slice(0, 120) : '';
        const mediaSig = `${String(mediaOpts?.audioUrl || '').slice(-40)}|${String(mediaOpts?.imageUrl || '').slice(-40)}|${Array.isArray(mediaOpts?.optionImageUrls) ? mediaOpts.optionImageUrls.join(',').slice(-60) : ''}`;
        const lenSig = `${Number(mediaOpts?.maxInput || 0)}:${Array.isArray(mediaOpts?.blankLengths) ? mediaOpts.blankLengths.join(',') : ''}`;
        return `${prov}|id:${String(qId ?? '')}|${taskHint}|${normKey(qText)}|${optSig}|${mediaSig}|${lenSig}`;
    }

    function storeAiCache(key, meta) {
        if (!key || !meta?.answer) return;
        if (aiSolvedCache.size >= 120) {
            aiSolvedCache.delete(aiSolvedCache.keys().next().value);
        }
        aiSolvedCache.set(key, meta);
    }

    let _prefetchInFlight = false;
    async function prefetchQuestion(qId, qText, options = [], taskHint = '', mediaOpts = null) {
        if (_prefetchInFlight || !checkLicensed()) return false;
        if (Date.now() - lastGlobalRateLimitAt < 30000) return false;
        const apiKey = (IOE.featureConfigs?.apiKey || '').trim();
        if (!apiKey) return false;
        const cleanQ = decodeHtmlEntities(String(qText || '')).trim();
        if (!cleanQ && !qId) return false;
        // Skip if already solvable at 0ms from Tier 0 or AI cache
        if (qId && IOE.state.correctAnswers.has(String(qId))) return false;
        const cacheKey = makeAiCacheKey(apiKey, qId, cleanQ, options, taskHint, mediaOpts);
        if (aiSolvedCache.has(cacheKey)) return true;

        _prefetchInFlight = true;
        try {
            const aiObj = await solveWithAi(qId, cleanQ, options, taskHint, mediaOpts);
            const aiAns = aiObj?.answer || '';
            const canCachePrefetch = taskHint !== 'reorder' || !Array.isArray(options) || options.length === 0 ||
                (Array.isArray(aiObj.order) && aiObj.order.length === options.length) ||
                tokenizeForBag(aiAns) === tokenizeForBag(options.join(' '));
            if (aiAns && !isAnswerWrong(qId, aiAns) && canCachePrefetch) {
                const thinking = aiObj.reason
                    ? `🧠 [AI Pre-Solve 0ms]:\n• ${aiObj.reason}\n➔ Đáp án: ${aiAns}`
                    : generate0msThinking(cleanQ, aiAns, 'Tier 2 (Pre-Solve)');
                storeAiCache(cacheKey, {
                    qId,
                    qText: cleanQ,
                    answer: aiAns,
                    blanks: aiObj.blanks || null,
                    order: aiObj.order || null,
                    pairs: aiObj.pairs || null,
                    index: typeof aiObj.index === 'number' ? aiObj.index : null,
                    tier: lastUsedModelName ? `Tier 2 (${lastUsedModelName} • Pre-Solve)` : 'Tier 2 (Pre-Solve)',
                    thinking
                });
                return true;
            }
            return false;
        } catch (e) {
            return false;
        } finally {
            _prefetchInFlight = false;
        }
    }

    function clearAiCache() {
        aiSolvedCache.clear();
        audioTranscriptCache.clear();
        modelRateLimitedUntil.clear();
        lastGlobalRateLimitAt = 0;
    }

    function normKey(s) {
        return normalizeKeyStr(s).slice(0, 60);
    }

    /* ================= 6. UNIVERSAL PACKET SNIFFER & COCOS RAM EXTRACTOR ================= */
    function tryDecodeBase64Json(val) {
        if (typeof val !== 'string' || val.length < 16 || val.length > 500000) return null;
        const t = val.trim();
        if (t.startsWith('{') || t.startsWith('[')) {
            try { return origJsonParse(t); } catch (e) { return null; }
        }
        if (/^(?:eyJ|W3s)[A-Za-z0-9+/=_-]+$/.test(t)) {
            try {
                const norm = t.replace(/-/g, '+').replace(/_/g, '/');
                const bin = atob(norm);
                const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
                const txt = new TextDecoder().decode(bytes);
                return origJsonParse(txt);
            } catch (e) { return null; }
        }
        return null;
    }

    function extractAnswerString(val) {
        if (val === undefined || val === null) return '';
        if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') return String(val);
        if (Array.isArray(val)) {
            const parts = val.map(x => extractAnswerString(x)).filter(Boolean);
            return parts.join(' ').trim();
        }
        if (typeof val === 'object') {
            const inner = val.tans ?? val.Tans ?? val.content ?? val.Content ?? val.text ?? val.ans ?? val.value;
            return inner !== undefined ? extractAnswerString(inner) : '';
        }
        return '';
    }

    function isLikelyDistractorOption(qObj) {
        if (!qObj || typeof qObj !== 'object') return false;
        if (qObj.isTrue === false || qObj.IsTrue === false || qObj.isCorrect === false || qObj.IsCorrect === false || qObj.isRight === false) return true;
        if (qObj.questIdx !== undefined && qObj.tans === undefined && qObj.Tans === undefined && !qObj.isTrue) return true;
        return false;
    }

    function isInternalOrLlmPayload(obj) {
        if (!obj || typeof obj !== 'object') return false;
        if (obj.ed_sig || (obj.savedAt && obj.features) || Array.isArray(obj.candidates) || (Array.isArray(obj.choices) && obj.choices[0]?.message)) return true;
        return false;
    }

    function isPlaceholderAns(s) {
        const t = String(s || '').trim();
        if (!t) return true;
        if (/^[_\*.\s|-]+$/.test(t)) return true;
        if (/^(null|undefined|nan)$/i.test(t)) return true;
        if (/\[object\s+/i.test(t) || t.includes('translate.')) return true;
        return false;
    }

    function storeQuestionAnswer(qObj, fallbackId, insideOptionsArray = false) {
        if (!qObj || typeof qObj !== 'object' || isLikelyDistractorOption(qObj) || isInternalOrLlmPayload(qObj)) return false;
        // Never treat submitted player answer records ({ questId, point, ans }) as ground-truth keys!
        if (qObj.questId !== undefined && typeof qObj.ans === 'string' && qObj.tans === undefined && qObj.Tans === undefined && !qObj.isTrue && !qObj.IsTrue) {
            return false;
        }
        let hit = false;
        const id = qObj.questionId ?? qObj.QuestionId ?? qObj.id ?? qObj.Id ?? qObj.questId ?? fallbackId;
        const contentRaw = qObj.content ?? qObj.Content ?? qObj.questionContent?.content ?? qObj.QuestionText ?? qObj.question ?? qObj.title ?? '';
        const contentClean = typeof contentRaw === 'string' ? contentRaw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '';

        let rawAns = qObj.tans ?? qObj.Tans ?? qObj.trueAns ?? qObj.TrueAns ?? qObj.trueAnswer ?? qObj.TrueAnswer ?? qObj.correctAnswer ?? qObj.CorrectAnswer ?? qObj.DapAn ?? qObj.RightAnswer;
        const hasExplicitTruthFlag = (qObj.isTrue === true || qObj.IsTrue === true || qObj.true === 1 || qObj.True === 1 || qObj.isCorrect === true || qObj.IsCorrect === true || qObj.isRight === true);
        if ((rawAns === undefined || rawAns === null || rawAns === '') && !insideOptionsArray &&
            (hasExplicitTruthFlag || contentClean.length >= 6) &&
            (typeof qObj.answer === 'string' || typeof qObj.Answer === 'string' || Array.isArray(qObj.answer))) {
            rawAns = qObj.answer ?? qObj.Answer;
        }
        let strAns = extractAnswerString(rawAns);

        const optArr = qObj.ans ?? qObj.Ans ?? qObj.answearArr ?? qObj.options ?? qObj.Options ?? qObj.listAnswer ?? qObj.ListAnswer ?? qObj.answers ?? qObj.Answers;
        if (Array.isArray(optArr) && optArr.length > 0) {
            if (strAns && /^\d+$/.test(strAns.trim())) {
                const nIdx = parseInt(strAns.trim(), 10);
                const byId = optArr.find(o => o && typeof o === 'object' && Number(o.id ?? o.Id ?? o.position ?? o.Order) === nIdx);
                const chosen = byId || optArr[nIdx] || optArr[nIdx - 1];
                const txt = extractAnswerString(chosen);
                if (!isPlaceholderAns(txt)) strAns = txt.trim();
            }
            if (isPlaceholderAns(strAns)) {
                const trueOpt = optArr.find(o => o && typeof o === 'object' && (o.isTrue === true || o.IsTrue === true || o.true === 1 || o.True === 1 || o.isCorrect === true || o.IsCorrect === true || o.isRight === true));
                const txt = extractAnswerString(trueOpt);
                if (!isPlaceholderAns(txt)) strAns = txt.trim();
            }
            // Live IOE game/getinfo (type: 5 word-reordering, e.g. bach-tuoc-thu-ngoc) embeds exact server ground truth in ans[].orderTrue (0..N-1 or 1..N)!
            if (isPlaceholderAns(strAns) && optArr.length >= 2) {
                const withOrder = optArr.map(o => {
                    if (!o || typeof o !== 'object') return null;
                    const rawOrd = o.orderTrue ?? o.OrderTrue;
                    const ordNum = (rawOrd !== undefined && rawOrd !== null && rawOrd !== '') ? Number(rawOrd) : NaN;
                    const txt = extractAnswerString(o);
                    return (Number.isInteger(ordNum) && ordNum >= 0 && !isPlaceholderAns(txt))
                        ? { ord: ordNum, txt: decodeHtmlEntities(txt.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim() }
                        : null;
                }).filter(Boolean);
                if (withOrder.length === optArr.length) {
                    const uniqOrds = new Set(withOrder.map(x => x.ord));
                    if (uniqOrds.size === optArr.length) {
                        withOrder.sort((a, b) => a.ord - b.ord);
                        const sortedChunks = withOrder.map(x => x.txt);
                        strAns = sortedChunks.join(' ');
                        if (!IOE.state.reorderChunkMap) IOE.state.reorderChunkMap = new Map();
                        if (id !== undefined && id !== null && String(id) !== '') {
                            IOE.state.reorderChunkMap.set(String(id), sortedChunks);
                        }
                        const chunkBag = tokenizeForBag(strAns);
                        if (chunkBag && chunkBag.length >= 4) {
                            IOE.state.reorderChunkMap.set(chunkBag, sortedChunks);
                        }
                    }
                }
            }
        }

        if (strAns) {
            const ansClean = decodeHtmlEntities(strAns.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
            if (!isPlaceholderAns(ansClean)) {
                if (id !== undefined && id !== null && String(id) !== '') {
                    IOE.state.correctAnswers.set(String(id), ansClean);
                    hit = true;
                }
                const normCont = normalizeKeyStr(decodeHtmlEntities(contentClean));
                if (contentClean.length >= 4 && !GENERIC_PROMPT_RX.test(normCont)) {
                    IOE.state.correctAnswers.set(normCont, ansClean);
                    hit = true;
                }
            }
        }
        return hit;
    }

    function parsePacket(data) {
        if (!data) return false;
        if (typeof data === 'string') {
            const dec = tryDecodeBase64Json(data);
            if (!dec) return false;
            data = dec;
        }
        if (typeof data !== 'object' || isInternalOrLlmPayload(data)) return false;
        if (!IOE.state.clozeAnswers) IOE.state.clozeAnswers = {};

        let foundCount = 0;
        const visited = new WeakSet();

        function traverse(obj, depth = 0) {
            if (!obj || typeof obj !== 'object' || depth > 8) return;
            if (visited.has(obj) || isInternalOrLlmPayload(obj)) return;
            visited.add(obj);

            if (typeof obj.timeAuto === 'number' && obj.timeAuto > 0) {
                IOE.state.serverTimeAuto = obj.timeAuto;
            }
            if (obj.examKey && typeof obj.examKey === 'string' && obj.examKey !== IOE.state.currentExamKey) {
                IOE.state.currentExamKey = obj.examKey;
                IOE.state._visitedTabs = new Set();
                IOE.state._visitedTabNums = new Set();
                const doingSec = Number(obj.timeDoing || 0);
                IOE.state.examStartedAt = Date.now() - (doingSec > 0 ? doingSec * 1000 : 0);
            }
            const qListRef = obj.question || obj.questionArr;
            if (Array.isArray(qListRef) && qListRef.length > 0) {
                IOE.state.totalExamQuestions = qListRef.length;
            }

            if (storeQuestionAnswer(obj, undefined, false)) foundCount++;

            // Explicit Cloze-style answear/ans arrays with positions (skip submitted player records with questId/examKey!)
            for (const key of ['answear', 'ans', 'Ans']) {
                const arr = obj[key];
                if (Array.isArray(arr) && arr.length > 0) {
                    arr.forEach((a, idx) => {
                        if (a && typeof a === 'object') {
                            if (storeQuestionAnswer(a, idx + 1, true)) foundCount++;
                            if (a.questId !== undefined && !a.tans && !a.Tans && !a.isTrue && !a.IsTrue) return;
                            const pos = String(a.position || a.Order || (idx + 1));
                            const val = a.tans || a.Tans || (a.isTrue || a.IsTrue || a.isCorrect ? (a.content || a.ans) : null);
                            if (val && isValidClozeWord(String(val)) && !isPlaceholderAns(val) && parseInt(pos, 10) <= 15) {
                                IOE.state.clozeAnswers[pos] = String(val).trim();
                                foundCount++;
                            }
                        }
                    });
                }
            }

            // Question lists
            for (const qKey of ['question', 'questionArr', 'listQuestion', 'Questions', 'questions']) {
                const qArr = obj[qKey];
                if (Array.isArray(qArr)) {
                    qArr.forEach((q, idx) => {
                        if (storeQuestionAnswer(q, idx + 1, false)) foundCount++;
                    });
                }
            }

            if (Array.isArray(obj)) {
                for (let i = 0; i < obj.length && i < 200; i++) traverse(obj[i], depth + 1);
            } else {
                for (const k of Object.keys(obj)) {
                    if (k === 'window' || k === 'document' || k === 'global' || k === 'self' || k === '_parent' || k === 'parent') continue;
                    const v = obj[k];
                    if (typeof v === 'string' && (v.startsWith('eyJ') || v.startsWith('W3s') || v.startsWith('{'))) {
                        const sub = tryDecodeBase64Json(v);
                        if (sub) traverse(sub, depth + 1);
                    } else if (v && typeof v === 'object') {
                        traverse(v, depth + 1);
                    }
                }
            }
        }

        traverse(data, 0);
        if (foundCount > 0) {
            IOE.state.packetHits = (IOE.state.packetHits || 0) + 1;
            IOE.events.emit('packetCaptured', { hits: IOE.state.packetHits, answers: IOE.state.correctAnswers.size });
        }
        return foundCount > 0;
    }

    function recordAudioUrlIfMedia(u) {
        try {
            const s = String(u || '').trim();
            if (/\.(mp3|wav|ogg|m4a)(\?|$)/i.test(s) && !/(sfx|click|correct|wrong|bgm|music|effect|applause|fail|win|button|hover|pop)/i.test(s)) {
                const absU = resolveAbsoluteMediaUrl(s);
                if (absU !== IOE.state.lastMediaAudioUrl) {
                    IOE.state.lastMediaAudioConsumedBy = null;
                }
                IOE.state.lastMediaAudioUrl = absU;
                IOE.state.lastMediaAudioAt = Date.now();
            }
        } catch (e) {}
    }

    if (!win.__YANZIOE_NET_HOOKED__) {
        win.__YANZIOE_NET_HOOKED__ = true;

        try {
            const rawJsonParse = JSON.parse;
            JSON.parse = function (...args) {
                const res = rawJsonParse.apply(this, args);
                try {
                    if (res && typeof res === 'object' && !isInternalOrLlmPayload(res)) parsePacket(res);
                } catch (e) {}
                return res;
            };
        } catch (e) {}

        try {
            const originalFetch = win.fetch;
            if (typeof originalFetch === 'function') {
                win.fetch = async function (...args) {
                    try { recordAudioUrlIfMedia(typeof args[0] === 'string' ? args[0] : args[0]?.url); } catch (e) {}
                    const res = await originalFetch.apply(this, args);
                    try {
                        const clone = res.clone();
                        clone.text().then(t => parsePacket(t)).catch(() => {});
                    } catch (e) {}
                    return res;
                };
            }
        } catch (e) {}

        try {
            const origOpen = XMLHttpRequest.prototype.open;
            const origSend = XMLHttpRequest.prototype.send;
            XMLHttpRequest.prototype.open = function (m, url, ...rest) {
                this._ioeUrl = url;
                recordAudioUrlIfMedia(url);
                return origOpen.apply(this, [m, url, ...rest]);
            };
            XMLHttpRequest.prototype.send = function (...args) {
                this.addEventListener('load', function () {
                    try {
                        if (!this.responseType || this.responseType === 'text') {
                            if (this.responseText) parsePacket(this.responseText);
                        } else if (this.responseType === 'json') {
                            if (this.response) parsePacket(this.response);
                        }
                    } catch (e) {}
                });
                return origSend.apply(this, args);
            };
        } catch (e) {}

        try {
            if (win.Response?.prototype?.json) {
                const origRespJson = win.Response.prototype.json;
                win.Response.prototype.json = async function () {
                    const data = await origRespJson.apply(this, arguments);
                    try { if (data && typeof data === 'object' && !isInternalOrLlmPayload(data)) parsePacket(data); } catch (e) {}
                    return data;
                };
            }
        } catch (e) {}

        try {
            const mediaProto = win.HTMLMediaElement?.prototype;
            const srcDesc = mediaProto && Object.getOwnPropertyDescriptor(mediaProto, 'src');
            if (srcDesc && typeof srcDesc.set === 'function') {
                Object.defineProperty(mediaProto, 'src', {
                    configurable: true,
                    enumerable: srcDesc.enumerable,
                    get: srcDesc.get,
                    set(val) {
                        recordAudioUrlIfMedia(val);
                        return srcDesc.set.call(this, val);
                    }
                });
            }
        } catch (e) {}
    }

    function bypassIOESystemAnswers() {
        let extracted = false;
        if (!IOE.state.clozeAnswers) IOE.state.clozeAnswers = {};

        // 1. Cocos __require Modules
        try {
            if (typeof win.__require === 'function') {
                for (const modName of ['ClientData', 'AppModel', 'GameData', 'ExamModel', 'GameManager', 'DataManager', 'QuestModel']) {
                    try {
                        const m = win.__require(modName);
                        const rootObj = m?.default || m;
                        if (rootObj) {
                            if (parsePacket(rootObj)) extracted = true;
                            const appModel = rootObj.AppModel || rootObj;
                            if (appModel?.timeAuto > 0) IOE.state.serverTimeAuto = Number(appModel.timeAuto);
                            if (appModel?.timeClientMiliSec > 0 && appModel?.game?.examKey !== IOE.state.currentExamKey) {
                                IOE.state.examStartedAt = Number(appModel.timeClientMiliSec);
                                if (appModel?.game?.examKey) IOE.state.currentExamKey = appModel.game.examKey;
                            }
                            if (appModel?.game && parsePacket(appModel.game)) extracted = true;
                        }
                    } catch (e) {}
                }
            }
        } catch (e) {}

        // 2. Scan Running Cocos Scene node components deeply
        try {
            const cc = win.cc;
            if (cc && cc.director) {
                const scene = (typeof cc.director.getRunningScene === 'function' ? cc.director.getRunningScene() : (typeof cc.director.getScene === 'function' ? cc.director.getScene() : null));
                if (scene) {
                    const seenNodes = new WeakSet();
                    function inspectNode(node, depth = 0) {
                        if (!node || depth > 14 || seenNodes.has(node)) return;
                        seenNodes.add(node);
                        const comps = node._components || [];
                        for (const comp of comps) {
                            if (!comp) continue;
                            for (const fld of ['questionModel', 'curQuestion', 'currentQuestion', 'examData', 'question', 'data', 'info', 'gameData', 'model']) {
                                if (comp[fld] && parsePacket(comp[fld])) extracted = true;
                            }
                            for (const listFld of ['listQuestion', 'listQuest', 'questionArr', 'arrQuest']) {
                                if (Array.isArray(comp[listFld]) && parsePacket(comp[listFld])) extracted = true;
                            }
                            if (comp.data && comp.data !== comp && parsePacket(comp.data)) extracted = true;
                        }
                        const children = (typeof node.getChildren === 'function' ? node.getChildren() : node.children) || [];
                        for (const ch of children) inspectNode(ch, depth + 1);
                    }
                    inspectNode(scene, 0);
                }
            }
        } catch (e) {}

        // 3. Global variables
        for (const gk of ['gameData', 'examData', 'exam', 'quizData', 'IOE_DATA', 'currentExam']) {
            try {
                if (win[gk] && parsePacket(win[gk])) extracted = true;
            } catch (e) {}
        }

        return extracted;
    }

    function scanCocosMemoryForAnswers() {
        return bypassIOESystemAnswers();
    }

    IOE.CLOZE_KNOWLEDGE_BANK = CLOZE_KNOWLEDGE_BANK;
    IOE.isValidClozeWord = isValidClozeWord;

    IOE.question = {
        solveQuestion,
        prefetchQuestion,
        clearAiCache,
        solveClozePassage,
        scanCocosMemoryForAnswers,
        bypassIOESystemAnswers,
        parsePacket,
        testAiKey,
        generate0msThinking,
        decodeHtmlEntities,
        preserveEmphasisText,
        annotateBlanksWithLengths,
        inferMimeFromUrl,
        inspectMediaMagicBytes,
        fetchMediaBase64,
        extractMissingLetters,
        alignMultiBlanks,
        splitMultiBlankString,
        matchClozeOption,
        solveDeterministicPronunciation,
        classifyEdPronunciation,
        classifyEsPronunciation,
        findTier0ReorderMatch,
        recordAdaptiveMistake,
        isAnswerWrong,
        getWrongAnswers
    };
})(__yanz_scope);


/* --- functions/canvasEngine.js --- */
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
})(__yanz_scope);


/* --- functions/answerRevealer.js --- */
(function (global) {
    'use strict';
    const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const IOE = win.IOE || global.IOE;
    if (!IOE) return;

    const HUD_ID = 'yanzioe-revealer-hud';

    function copyToClipboard(text) {
        if (navigator.clipboard?.writeText) {
            return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
        }
        return Promise.resolve(fallbackCopy(text));
    }

    function fallbackCopy(text) {
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none;';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
        } catch (e) {}
    }

    function ensureHud() {
        let hud = document.getElementById(HUD_ID);
        if (!hud && document.body) {
            hud = document.createElement('div');
            hud.id = HUD_ID;
            hud.style.cssText = `
                position: fixed;
                bottom: 12px;
                left: 16px;
                transform: none;
                z-index: 2147483645;
                background: rgba(15, 23, 42, 0.94);
                backdrop-filter: blur(10px);
                border: 1px solid rgba(56, 189, 248, 0.45);
                border-radius: 8px;
                padding: 6px 12px;
                box-shadow: 0 8px 30px rgba(0, 0, 0, 0.5);
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
                font-size: 12px;
                color: #f8fafc;
                min-width: 280px;
                max-width: min(90vw, 750px);
                max-height: 54px;
                overflow: hidden;
                display: none;
                flex-direction: column;
                gap: 6px;
                transition: max-height 0.25s ease;
            `;
            document.body.appendChild(hud);
        }
        return hud;
    }

    function renderReveal(meta) {
        if (!meta || !IOE.license?.verifySeal?.('93e7d590b85d867a') || !IOE.features?.showAnswers || IOE.features?.streamMode) {
            const hud = document.getElementById(HUD_ID);
            if (hud) hud.style.display = 'none';
            return;
        }

        const hud = ensureHud();
        if (!hud) return;

        const safeTier = IOE.escHtml(meta.tier || 'AI');
        const safeAns = IOE.escHtml(meta.answer || '');
        const safeThink = IOE.escHtml(meta.thinking || '');

        hud.style.display = 'flex';
        hud.style.maxHeight = '54px';
        hud.style.overflow = 'hidden';
        hud.innerHTML = `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:nowrap;width:100%;">
                <div style="display:flex;align-items:center;gap:6px;min-width:0;max-width:calc(100% - 215px);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer;" id="yanzioe-copy-area" title="Nhấn để sao chép">
                    <span style="background:#0284c7;color:#fff;padding:2px 7px;border-radius:5px;font-size:10.5px;font-weight:700;flex-shrink:0;">${safeTier}</span>
                    <span style="color:#f8fafc;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><strong>Đáp Án:</strong> ${safeAns}</span>
                </div>
                <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                    <button type="button" id="yanzioe-fill-btn" style="background:#38bdf8;color:#082f49;border:none;border-radius:5px;padding:3px 9px;font-weight:700;cursor:pointer;font-size:11.5px;">Fill</button>
                    <button type="button" id="yanzioe-copy-btn" style="background:#1e293b;color:#e2e8f0;border:1px solid rgba(56,189,248,0.45);border-radius:5px;padding:3px 8px;font-weight:700;cursor:pointer;font-size:11.5px;">Sao chép</button>
                    ${safeThink ? '<button type="button" id="yanzioe-think-btn" style="background:#4f46e5;color:#ffffff;border:none;border-radius:5px;padding:3px 8px;font-weight:700;cursor:pointer;font-size:11.5px;display:inline-flex;align-items:center;gap:3px;" title="Xem tư duy AI (0ms)">🧠 Suy nghĩ (0ms)</button>' : ''}
                </div>
            </div>
            ${safeThink ? `<div id="yanzioe-think-panel" style="display:none;width:100%;margin-top:4px;padding:8px 10px;background:rgba(15,23,42,0.92);border:1px solid rgba(99,102,241,0.45);border-radius:6px;font-size:11.5px;line-height:1.5;color:#e2e8f0;white-space:pre-wrap;word-break:break-word;max-height:160px;overflow-y:auto;">${safeThink}</div>` : ''}
        `;

        document.getElementById('yanzioe-fill-btn')?.addEventListener('click', async () => {
            const okDom = IOE.auto?.fillAnswer ? IOE.auto.fillAnswer(meta.answer, null, meta) : false;
            if (!okDom) {
                const okCanvas = IOE.canvas?.fillCanvasAnswer ? await IOE.canvas.fillCanvasAnswer(meta.answer) : false;
                if (!okCanvas && IOE.canvas?.typeIntoCanvas) {
                    IOE.canvas.typeIntoCanvas(meta.answer);
                }
                try {
                    document.querySelectorAll('iframe').forEach(f => {
                        try { f.contentWindow?.postMessage({ type: 'YANZIOE_CMD', action: 'FILL_ANSWER', answer: meta.answer }, '*'); } catch (e) {}
                    });
                } catch (e) {}
            }
        });

        const copyAction = () => {
            copyToClipboard(meta.answer || '').then(() => {
                IOE.toast('✓ Đã chép đáp án!', 1200);
            });
        };

        document.getElementById('yanzioe-copy-btn')?.addEventListener('click', copyAction);
        document.getElementById('yanzioe-copy-area')?.addEventListener('click', copyAction);

        const thinkBtn = document.getElementById('yanzioe-think-btn');
        const thinkPanel = document.getElementById('yanzioe-think-panel');
        if (thinkBtn && thinkPanel) {
            thinkBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const isOpen = thinkPanel.style.display !== 'none';
                thinkPanel.style.display = isOpen ? 'none' : 'block';
                thinkBtn.style.background = isOpen ? '#4f46e5' : '#4338ca';
                hud.style.maxHeight = isOpen ? '54px' : '240px';
                hud.style.overflow = isOpen ? 'hidden' : 'visible';
            });
        }
    }

    IOE.events.on('questionSolved', renderReveal);
    IOE.revealer = { renderReveal };
})(__yanz_scope);


/* --- functions/autoAnswer.js --- */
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
})(__yanz_scope);


/* --- visuals/mainMenu.js --- */
(function (global) {
    'use strict';
    const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const IOE = win.IOE || global.IOE;
    if (!IOE) return;

    const nativeSetInterval = IOE.timers?.setInterval || win.setInterval.bind(win);
    let isMenuVisible = true;
    const STORAGE_KEY = 'YANZIOE_CONFIG_VIP_V1';

    function loadSavedConfig() {
        let bestKey = '';
        try {
            const candidates = [
                IOE.featureConfigs?.apiKey,
                localStorage.getItem('IOE_API_KEY'),
                localStorage.getItem('YANZIOE_API_KEY'),
                (function () { try { return sessionStorage.getItem('IOE_API_KEY') || sessionStorage.getItem('YANZIOE_API_KEY'); } catch (e) { return ''; } })(),
                (function () { try { const wn = JSON.parse(window.name || '{}'); return wn.IOE_API_KEY || wn.apiKey || ''; } catch (e) { return ''; } })(),
                (function () { const m = /IOE_API_KEY=([^;]+)/.exec(document.cookie || ''); return m ? decodeURIComponent(m[1]) : ''; })(),
                (typeof GM_getValue === 'function' ? GM_getValue('IOE_API_KEY') : '')
            ];
            for (const c of candidates) {
                if (c && typeof c === 'string' && c.trim().length > 5) {
                    bestKey = c.trim();
                    break;
                }
            }

            const raw = localStorage.getItem(STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed.features) Object.assign(IOE.features, parsed.features);
                if (parsed.configs) {
                    const savedApiKey = parsed.configs.apiKey;
                    delete parsed.configs.apiKey;
                    Object.assign(IOE.featureConfigs, parsed.configs);
                    if (savedApiKey && savedApiKey.trim().length > 5 && !bestKey) bestKey = savedApiKey.trim();
                }
                // Upgrade legacy sluggish default (2800ms / 95ms) to crisp v1.3.9 safe preset without touching custom configs
                if (IOE.featureConfigs.speedPreset === 'safe' &&
                    Number(IOE.featureConfigs.solveDelayMs) === 2800 &&
                    Number(IOE.featureConfigs.fillDelayMs) === 95) {
                    IOE.pacing?.applySpeedPreset?.('safe');
                }
            }
        } catch (e) {}

        if (bestKey) IOE.featureConfigs.apiKey = bestKey;
    }

    function isTopFrame() {
        try { return win === win.top; } catch (e) { return false; }
    }

    function broadcastToFrames(msg) {
        try {
            const iframes = document.querySelectorAll('iframe');
            for (const f of iframes) {
                try { f.contentWindow?.postMessage(msg, '*'); } catch (e) {}
            }
        } catch (e) {}
    }

    async function loadSavedConfigAsync() {
        try {
            if (!IOE.kv?.get) return;
            if (typeof location !== 'undefined' && /^https?:$/i.test(location.protocol || '')) {
                for (let i = 0; i < 16 && document.documentElement?.dataset?.ioeBridge !== '1'; i++) {
                    await new Promise(r => (IOE.timers?.setTimeout || setTimeout)(r, 25));
                }
            }
            const rawCfg = await IOE.kv.get(STORAGE_KEY);
            if (rawCfg) {
                const parsed = JSON.parse(rawCfg);
                if (parsed.features) Object.assign(IOE.features, parsed.features);
                if (parsed.configs) {
                    const k = (parsed.configs.apiKey || '').trim();
                    delete parsed.configs.apiKey;
                    Object.assign(IOE.featureConfigs, parsed.configs);
                    if (k && k.length > 5 && !(IOE.featureConfigs.apiKey || '').trim()) {
                        IOE.featureConfigs.apiKey = k;
                    }
                    if (IOE.featureConfigs.speedPreset === 'safe' &&
                        Number(IOE.featureConfigs.solveDelayMs) === 2800 &&
                        Number(IOE.featureConfigs.fillDelayMs) === 95) {
                        IOE.pacing?.applySpeedPreset?.('safe');
                    }
                }
            }
            if (!(IOE.featureConfigs.apiKey || '').trim()) {
                const kvKey = (await IOE.kv.get('IOE_API_KEY') || '').trim();
                if (kvKey.length > 5) IOE.featureConfigs.apiKey = kvKey;
            }
            const keyInp = document.getElementById('yanz-inp-key');
            if (keyInp && IOE.featureConfigs.apiKey) keyInp.value = IOE.featureConfigs.apiKey;
            if (typeof syncUIWithStateRef === 'function') syncUIWithStateRef();
            if (isTopFrame()) {
                broadcastToFrames({ type: 'YANZIOE_CMD', action: 'SYNC_CFG', features: { ...IOE.features }, featureConfigs: { ...IOE.featureConfigs } });
            }
        } catch (e) {}
    }
    let syncUIWithStateRef = null;

    function saveAllConfigs() {
        try {
            const key = (IOE.featureConfigs.apiKey || '').trim();
            const payload = {
                features: IOE.features,
                configs: { ...IOE.featureConfigs, apiKey: key },
                savedAt: Date.now()
            };
            const payloadStr = JSON.stringify(payload);
            try { localStorage.setItem(STORAGE_KEY, payloadStr); } catch (e) {}
            IOE.kv?.set?.(STORAGE_KEY, payloadStr);
            if (key) {
                try { localStorage.setItem('IOE_API_KEY', key); } catch (e) {}
                try { localStorage.setItem('YANZIOE_API_KEY', key); } catch (e) {}
                IOE.kv?.set?.('IOE_API_KEY', key);
                try { sessionStorage.setItem('IOE_API_KEY', key); } catch (e) {}
                try {
                    let wn = {}; try { wn = JSON.parse(window.name || '{}'); } catch (e) {}
                    wn.IOE_API_KEY = key; window.name = JSON.stringify(wn);
                } catch (e) {}
                try {
                    const hostParts = (location.hostname || '').split('.');
                    const rootDom = hostParts.length >= 2 ? `; domain=.${hostParts.slice(-2).join('.')}` : '';
                    document.cookie = `IOE_API_KEY=${encodeURIComponent(key)}; path=/${rootDom}; max-age=315360000; SameSite=Lax`;
                } catch (e) {}
                if (typeof GM_setValue === 'function') { try { GM_setValue('IOE_API_KEY', key); } catch (e) {} }
            }
            broadcastToFrames({ type: 'YANZIOE_CMD', action: 'SYNC_CFG', features: { ...IOE.features }, featureConfigs: { ...IOE.featureConfigs } });
        } catch (e) {}
    }

    loadSavedConfig();
    loadSavedConfigAsync();
    IOE.onBodyReady(() => {
        if (!(IOE.featureConfigs.apiKey || '').trim()) loadSavedConfigAsync();
    });

    if (!win.__YANZIOE_FRAME_RELAY__) {
        win.__YANZIOE_FRAME_RELAY__ = true;
        win.addEventListener('message', async (ev) => {
            const d = ev?.data;
            if (!d || typeof d !== 'object') return;
            if (d.type === 'YANZIOE_CMD') {
                if (d.action === 'SYNC_CFG') {
                    if (d.features) Object.assign(IOE.features, d.features);
                    if (d.featureConfigs) Object.assign(IOE.featureConfigs, d.featureConfigs);
                    broadcastToFrames(d);
                } else if (d.action === 'REQ_CFG' && isTopFrame()) {
                    broadcastToFrames({ type: 'YANZIOE_CMD', action: 'SYNC_CFG', features: { ...IOE.features }, featureConfigs: { ...IOE.featureConfigs } });
                } else if (d.action === 'LICENSE_REFRESH') {
                    broadcastToFrames(d);
                    if (!isTopFrame()) await IOE.license?.bootstrap?.();
                } else if (d.action === 'FILL_ANSWER' && d.answer) {
                    broadcastToFrames(d);
                    if (!isTopFrame()) {
                        const okDom = IOE.auto?.fillAnswer ? IOE.auto.fillAnswer(d.answer) : false;
                        if (!okDom && IOE.canvas?.fillCanvasAnswer) await IOE.canvas.fillCanvasAnswer(d.answer);
                    }
                } else if (d.action === 'STEP_ONCE') {
                    broadcastToFrames(d);
                    if (!isTopFrame()) await IOE.auto?.stepOnce?.(true);
                } else if (d.action === 'DEBUG_SCAN') {
                    broadcastToFrames(d);
                    if (!isTopFrame()) {
                        const diag = IOE.canvas?.getSceneDiagnostics ? IOE.canvas.getSceneDiagnostics() : {};
                        const domP = IOE.auto?.extractGenericDomQuestion ? IOE.auto.extractGenericDomQuestion()?.qText?.slice(0, 60) : '';
                        try {
                            win.top.postMessage({
                                type: 'YANZIOE_TELEMETRY',
                                event: 'debug',
                                payload: { href: location.href, ...diag, domPreview: domP || '', pkt: IOE.state.packetHits || 0, keys: IOE.state.correctAnswers.size }
                            }, '*');
                        } catch (e) {}
                    }
                }
            } else if (d.type === 'YANZIOE_TELEMETRY' && isTopFrame()) {
                if (d.event === 'questionSolved' && d.meta) {
                    IOE.state.lastEngine = d.meta.tier || IOE.state.lastEngine;
                    IOE.events?.emit?.('questionSolved', d.meta);
                } else if (d.event === 'debug' && d.payload) {
                    IOE.appendLog?.(`[IFRAME Debug] ${JSON.stringify(d.payload)}`);
                }
            }
        });
        IOE.events.on('questionSolved', (meta) => {
            if (!isTopFrame() && meta) {
                try { win.top.postMessage({ type: 'YANZIOE_TELEMETRY', event: 'questionSolved', meta }, '*'); } catch (e) {}
            }
        });
        if (!isTopFrame()) {
            const reqCfgFromTop = () => {
                try { win.top.postMessage({ type: 'YANZIOE_CMD', action: 'REQ_CFG' }, '*'); } catch (e) {}
            };
            reqCfgFromTop();
            IOE.timers?.setTimeout?.(reqCfgFromTop, 1500);
        }
    }

    function createMainMenu() {
        if (!isTopFrame()) return;
        if (!IOE.license?.verifySeal?.('93e7d590b85d867a')) return;
        if (document.getElementById('yanzioe-root') || !document.body) return;

        const root = document.createElement('div');
        root.id = 'yanzioe-root';
        root.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483647;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;pointer-events:auto;user-select:none;';

        const licState = IOE.license?.getState?.() || {};

        root.innerHTML = `
            <style>
                @keyframes ioeRgb {
                    0% { color: #38bdf8; text-shadow: 0 0 10px rgba(56,189,248,0.7); }
                    33% { color: #818cf8; text-shadow: 0 0 10px rgba(129,140,248,0.7); }
                    66% { color: #c084fc; text-shadow: 0 0 10px rgba(192,132,252,0.7); }
                    100% { color: #38bdf8; text-shadow: 0 0 10px rgba(56,189,248,0.7); }
                }
                .yanz-rgb-text { animation: ioeRgb 4s linear infinite; }
                .yanz-tab-btn {
                    flex: 1; padding: 7px 0; background: transparent; border: none; border-bottom: 2px solid transparent;
                    color: #94a3b8; font-size: 11px; font-weight: 700; cursor: pointer; transition: all 0.2s ease; text-align: center;
                }
                .yanz-tab-btn.active { color: #38bdf8; border-bottom: 2px solid #38bdf8; background: rgba(56,189,248,0.08); }
                .yanz-tab-btn:hover { color: #f8fafc; }
                .yanz-toggle-row {
                    display: flex; align-items: center; justify-content: space-between;
                    padding: 6px 0; border-bottom: 1px solid rgba(51,65,85,0.4);
                    font-size: 11.5px; color: #e2e8f0; cursor: pointer;
                }
                .yanz-toggle-row input { cursor: pointer; accent-color: #38bdf8; width: 14px; height: 14px; }
                .yanz-input {
                    width: 100%; box-sizing: border-box; background: rgba(15,23,42,0.8);
                    border: 1px solid rgba(56,189,248,0.3); border-radius: 6px;
                    color: #f8fafc; padding: 6px 8px; font-size: 11px; outline: none; margin-top: 4px;
                }
                .yanz-input:focus { border-color: #38bdf8; box-shadow: 0 0 8px rgba(56,189,248,0.3); }
                .yanz-btn {
                    background: linear-gradient(135deg, #0284c7, #2563eb); color: #fff;
                    border: none; border-radius: 6px; padding: 7px 0; font-weight: 700; font-size: 11.5px;
                    cursor: pointer; transition: all 0.2s; box-shadow: 0 2px 10px rgba(2,132,199,0.35);
                    width: 100%; text-align: center;
                }
                .yanz-btn:hover { filter: brightness(1.15); }
                .yanz-preset-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; margin: 6px 0 4px; }
                .yanz-preset-btn {
                    background: rgba(30,41,59,0.85); border: 1px solid rgba(71,85,105,0.6); color: #cbd5e1;
                    border-radius: 5px; padding: 4px 2px; font-size: 9.8px; font-weight: 700; cursor: pointer;
                    transition: all 0.15s ease; text-align: center;
                }
                .yanz-preset-btn:hover { border-color: #38bdf8; color: #f8fafc; }
                .yanz-preset-btn.active {
                    background: rgba(2,132,199,0.32); border-color: #38bdf8; color: #38bdf8;
                    box-shadow: 0 0 8px rgba(56,189,248,0.28);
                }
            </style>

            <div id="yanzioe-panel" style="width:320px;max-height:88vh;overflow-y:auto;background:rgba(15,23,42,0.96);backdrop-filter:blur(16px);border:1px solid rgba(56,189,248,0.45);border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,0.65);color:#f8fafc;">
                <div id="yanzioe-drag-handle" style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:rgba(30,41,59,0.9);border-bottom:1px solid rgba(56,189,248,0.25);cursor:move;">
                    <div style="display:flex;align-items:center;gap:7px;">
                        <span style="font-size:16px;">🌐</span>
                        <strong class="yanz-rgb-text" style="font-size:13.5px;letter-spacing:0.5px;">YANZIOE VIP</strong>
                        <span style="background:linear-gradient(135deg,#0284c7,#3b82f6);color:#fff;font-size:9px;padding:1.5px 5px;border-radius:4px;font-weight:800;">v${IOE.escHtml(IOE.version || '1.2.2')}</span>
                    </div>
                    <div style="display:flex;align-items:center;gap:5px;">
                        <button id="yanzioe-collapse-btn" style="background:rgba(51,65,85,0.7);border:1px solid rgba(148,163,184,0.3);color:#cbd5e1;cursor:pointer;font-size:10px;padding:2px 7px;border-radius:4px;font-weight:700;">Thu nhỏ ▲</button>
                        <button id="yanzioe-close-btn" style="background:transparent;border:none;color:#94a3b8;cursor:pointer;font-size:14px;padding:0 3px;font-weight:700;">✕</button>
                    </div>
                </div>

                <div id="yanzioe-tabs" style="display:flex;background:rgba(15,23,42,0.9);border-bottom:1px solid rgba(51,65,85,0.6);">
                    <button class="yanz-tab-btn active" data-tab="features">⚡ Tính năng</button>
                    <button class="yanz-tab-btn" data-tab="settings">🎯 Tùy chỉnh</button>
                    <button class="yanz-tab-btn" data-tab="status">📊 Trạng thái</button>
                    <button class="yanz-tab-btn" data-tab="answers">🧠 Đáp án</button>
                    <button class="yanz-tab-btn" data-tab="dev">🛠 Logs</button>
                </div>

                <!-- Tab 1: Tính năng -->
                <div id="yanz-tab-features" class="yanz-tab-content" style="padding:12px 14px;">
                    <button id="yanzioe-solve-btn" class="yanz-btn" style="margin-bottom:10px;font-size:12px;padding:8px 0;">
                        ⚡ GIẢI BÀI NGAY LẬP TỨC (Alt+S)
                    </button>

                    <label class="yanz-toggle-row">
                        <span>Tự động giải &amp; Điền (Alt+A)</span>
                        <input type="checkbox" id="yanz-chk-auto" ${IOE.features.autoAnswer ? 'checked' : ''}>
                    </label>
                    <label class="yanz-toggle-row">
                        <span>Hiển thị HUD đáp án nổi (Revealer)</span>
                        <input type="checkbox" id="yanz-chk-show" ${IOE.features.showAnswers ? 'checked' : ''}>
                    </label>
                    <label class="yanz-toggle-row">
                        <span>Quét Cocos2d / CreateJS Canvas</span>
                        <input type="checkbox" id="yanz-chk-canvas" ${IOE.features.canvasMode ? 'checked' : ''}>
                    </label>
                    <label class="yanz-toggle-row">
                        <span>Đóng băng đồng hồ đếm (Freeze Time)</span>
                        <input type="checkbox" id="yanz-chk-freeze" ${IOE.features.freezeTimer ? 'checked' : ''}>
                    </label>
                    <label class="yanz-toggle-row">
                        <span>🛡️ Chống quét tốc độ (Human Delay)</span>
                        <input type="checkbox" id="yanz-chk-pacing" ${IOE.features.humanPacing !== false ? 'checked' : ''}>
                    </label>
                    <div style="padding:5px 0;border-bottom:1px solid rgba(51,65,85,0.4);">
                        <div style="display:flex;justify-content:space-between;font-size:10.5px;color:#94a3b8;">
                            <span>⚡ Tốc độ giải / điền nhanh:</span>
                            <strong id="yanz-preset-badge" style="color:#38bdf8;">Chuẩn chống quét</strong>
                        </div>
                        <div class="yanz-preset-row" id="yanz-preset-bar">
                            <button type="button" class="yanz-preset-btn" data-preset="ultra_safe">🛡️ Chậm+</button>
                            <button type="button" class="yanz-preset-btn" data-preset="safe">🕵️ Chuẩn</button>
                            <button type="button" class="yanz-preset-btn" data-preset="fast">🚀 Nhanh</button>
                            <button type="button" class="yanz-preset-btn" data-preset="turbo">⚡ Turbo</button>
                        </div>
                    </div>
                    <label class="yanz-toggle-row">
                        <span>Mèo cưng Oneko dạo bước</span>
                        <input type="checkbox" id="yanz-chk-oneko" ${IOE.features.oneko ? 'checked' : ''}>
                    </label>
                    <label class="yanz-toggle-row" style="border-bottom:none;">
                        <span>Stream Mode (Ẩn toàn bộ tool)</span>
                        <input type="checkbox" id="yanz-chk-stream" ${IOE.features.streamMode ? 'checked' : ''}>
                    </label>

                    <div style="margin-top:8px;padding:6px 8px;background:rgba(16,185,129,0.1);border:1px solid rgba(16,185,129,0.3);border-radius:6px;font-size:10.5px;display:flex;justify-content:space-between;align-items:center;">
                        <span style="color:#6ee7b7;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">🔑 Hạn: ${IOE.escHtml(licState.expiresAt || 'Active')}</span>
                        <button id="yanz-btn-switch-key" type="button" style="background:rgba(245,158,11,0.2);border:1px solid rgba(245,158,11,0.45);color:#fde68a;border-radius:4px;padding:2px 6px;font-size:10px;cursor:pointer;font-weight:700;">Đổi Key</button>
                    </div>
                </div>

                <!-- Tab 2: Tùy chỉnh -->
                <div id="yanz-tab-settings" class="yanz-tab-content" style="display:none;padding:12px 14px;">
                    <div style="font-size:11px;color:#94a3b8;margin-bottom:3px;">Nhà cung cấp AI giải bài:</div>
                    <select id="yanz-sel-provider" class="yanz-input" style="cursor:pointer;padding:5px;">
                        <option value="gemini" ${(!IOE.featureConfigs?.aiProvider || IOE.featureConfigs?.aiProvider === 'gemini') ? 'selected' : ''}>🌟 Google Gemini 2.5 Flash (Chuẩn &amp; Free)</option>
                        <option value="groq" ${IOE.featureConfigs?.aiProvider === 'groq' ? 'selected' : ''}>⚡ Groq (Llama 3.3 / Whisper Audio)</option>
                        <option value="openrouter" ${IOE.featureConfigs?.aiProvider === 'openrouter' ? 'selected' : ''}>🚀 OpenRouter (Auto Free Models)</option>
                        <option value="deepseek" ${IOE.featureConfigs?.aiProvider === 'deepseek' ? 'selected' : ''}>🧠 DeepSeek (sk-...)</option>
                        <option value="cerebras" ${IOE.featureConfigs?.aiProvider === 'cerebras' ? 'selected' : ''}>🔥 Cerebras (csk-...)</option>
                        <option value="nvidia" ${IOE.featureConfigs?.aiProvider === 'nvidia' ? 'selected' : ''}>💚 NVIDIA NIM (nvapi-...)</option>
                    </select>

                    <div style="font-size:11px;color:#94a3b8;margin-top:8px;margin-bottom:3px;">API Key (AIzaSy... / gsk_... / sk-or-...):</div>
                    <input type="password" id="yanz-inp-key" class="yanz-input" placeholder="Dán API Key AI của bạn..." value="${IOE.escHtml(IOE.featureConfigs?.apiKey || '')}">
                    <div style="display:flex;gap:6px;margin-top:6px;">
                        <button id="yanz-btn-save-key" class="yanz-btn" style="flex:1;padding:5px 0;background:#0369a1;">💾 Lưu Key</button>
                        <button id="yanz-btn-test-key" class="yanz-btn" style="flex:1;padding:5px 0;background:#4f46e5;">🔌 Test Key AI</button>
                    </div>
                    <div id="yanz-ai-test-msg" style="font-size:10.5px;margin-top:5px;color:#94a3b8;"></div>

                    <div style="margin-top:9px;padding:7px 8px;background:rgba(30,41,59,0.55);border:1px solid rgba(56,189,248,0.22);border-radius:7px;">
                        <div style="font-size:10.8px;color:#cbd5e1;font-weight:700;margin-bottom:4px;">🎛️ Chỉnh tốc độ giải &amp; điền chống quét</div>
                        <div class="yanz-preset-row" id="yanz-preset-bar-settings">
                            <button type="button" class="yanz-preset-btn" data-preset="ultra_safe">🛡️ Chậm+</button>
                            <button type="button" class="yanz-preset-btn" data-preset="safe">🕵️ Chuẩn</button>
                            <button type="button" class="yanz-preset-btn" data-preset="fast">🚀 Nhanh</button>
                            <button type="button" class="yanz-preset-btn" data-preset="turbo">⚡ Turbo</button>
                        </div>

                        <div style="font-size:10.8px;color:#94a3b8;margin-top:7px;margin-bottom:2px;display:flex;justify-content:space-between;">
                            <span>⏱ Tốc độ giải (chờ/câu):</span>
                            <strong id="yanz-delay-val" style="color:#38bdf8;">${((IOE.featureConfigs?.solveDelayMs ?? IOE.featureConfigs?.autoDelay ?? 1800) / 1000).toFixed(1)}s</strong>
                        </div>
                        <input type="range" id="yanz-rng-delay" min="100" max="10000" step="100" value="${IOE.featureConfigs?.solveDelayMs ?? IOE.featureConfigs?.autoDelay ?? 1800}" style="width:100%;accent-color:#38bdf8;cursor:pointer;">
                        <div style="display:flex;justify-content:space-between;font-size:9.3px;color:#64748b;margin-top:-2px;">
                            <span>Nhanh (0.1s)</span><span id="yanz-solve-desc" style="color:#7dd3fc;">Chuẩn chống quét</span><span>Chậm (10s)</span>
                        </div>

                        <div style="font-size:10.8px;color:#94a3b8;margin-top:8px;margin-bottom:2px;display:flex;justify-content:space-between;">
                            <span>⌨️ Tốc độ điền / gõ phím:</span>
                            <strong id="yanz-fill-val" style="color:#4ade80;">${Number(IOE.featureConfigs?.fillDelayMs ?? 55)}ms</strong>
                        </div>
                        <input type="range" id="yanz-rng-fill" min="0" max="350" step="5" value="${Number(IOE.featureConfigs?.fillDelayMs ?? 55)}" style="width:100%;accent-color:#4ade80;cursor:pointer;">
                        <div style="display:flex;justify-content:space-between;font-size:9.3px;color:#64748b;margin-top:-2px;">
                            <span>Tức thì (0ms)</span><span id="yanz-fill-desc" style="color:#86efac;">Gõ tự nhiên</span><span>Chậm (350ms)</span>
                        </div>
                    </div>

                    <div style="font-size:11px;color:#94a3b8;margin-top:8px;margin-bottom:3px;">Chế độ hoạt động:</div>
                    <select id="yanz-sel-mode" class="yanz-input" style="cursor:pointer;padding:5px;">
                        <option value="stealth" ${IOE.featureConfigs?.questionMode === 'stealth' ? 'selected' : ''}>🕵️ Stealth (Kiểm câu khó + Chống quét)</option>
                        <option value="fast" ${IOE.featureConfigs?.questionMode === 'fast' ? 'selected' : ''}>🚀 Nhanh (1 lượt AI + Kiểm câu bẫy)</option>
                        <option value="turbo" ${IOE.featureConfigs?.questionMode === 'turbo' ? 'selected' : ''}>⚡ Turbo (1 lượt + Điền tức thì)</option>
                    </select>
                </div>

                <!-- Tab 3: Trạng thái -->
                <div id="yanz-tab-status" class="yanz-tab-content" style="display:none;padding:12px 14px;font-size:11.5px;">
                    <div style="background:rgba(30,41,59,0.7);padding:8px 10px;border-radius:6px;border:1px solid rgba(56,189,248,0.25);margin-bottom:8px;">
                        <div style="display:flex;justify-content:space-between;margin-bottom:4px;">
                            <span style="color:#94a3b8;">Động cơ nhận diện:</span>
                            <strong id="yanz-stat-engine" style="color:#38bdf8;">${IOE.escHtml(IOE.state.lastEngine || 'Đang quét')}</strong>
                        </div>
                        <div style="display:flex;justify-content:space-between;margin-bottom:4px;">
                            <span style="color:#94a3b8;">Đã giải / Bộ nhớ:</span>
                            <strong id="yanz-stat-total-q" style="color:#38bdf8;">0 câu</strong>
                        </div>
                        <div style="display:flex;justify-content:space-between;margin-bottom:4px;">
                            <span style="color:#94a3b8;">Tiến độ Cloze:</span>
                            <strong id="yanz-stat-progress" style="color:#4ade80;">Sẵn sàng</strong>
                        </div>
                        <div style="display:flex;justify-content:space-between;margin-bottom:4px;">
                            <span style="color:#94a3b8;">Gói tin / Key gốc:</span>
                            <strong id="yanz-stat-packet" style="color:#4ade80;">0 gói (0 key)</strong>
                        </div>
                        <div style="display:flex;justify-content:space-between;">
                            <span style="color:#94a3b8;">Mã Key VIP:</span>
                            <strong id="yanz-stat-license" style="color:#38bdf8;font-family:monospace;font-size:10.5px;">${IOE.escHtml(licState.key || 'N/A')}</strong>
                        </div>
                    </div>
                    <div style="font-size:10.5px;color:#94a3b8;text-align:center;">
                        Phím tắt: <strong>Alt+H</strong> (Ẩn/Hiện) • <strong>Alt+A</strong> (Auto) • <strong>Alt+S</strong> (Giải ngay)
                    </div>
                </div>

                <!-- Tab 4: Đáp án -->
                <div id="yanz-tab-answers" class="yanz-tab-content" style="display:none;padding:12px 14px;">
                    <div style="font-size:11px;color:#94a3b8;margin-bottom:4px;">Câu hỏi phát hiện:</div>
                    <div id="yanz-ans-question" style="background:rgba(30,41,59,0.7);padding:7px 10px;border-radius:6px;font-size:11px;color:#e2e8f0;max-height:60px;overflow-y:auto;border:1px solid rgba(51,65,85,0.7);">
                        Chưa có câu hỏi được quét.
                    </div>
                    <div style="font-size:11px;color:#94a3b8;margin-top:8px;margin-bottom:4px;">Đáp án giải được:</div>
                    <div id="yanz-ans-result" style="background:rgba(2,132,199,0.15);border:1px solid #0284c7;padding:7px 10px;border-radius:6px;font-size:12px;font-weight:700;color:#38bdf8;white-space:pre-wrap;max-height:90px;overflow-y:auto;">
                        ---
                    </div>
                    <div style="font-size:11px;color:#94a3b8;margin-top:8px;margin-bottom:4px;">🧠 Tư duy ngôn ngữ 0ms:</div>
                    <div id="yanz-ans-thinking" style="background:rgba(15,23,42,0.9);padding:7px 10px;border-radius:6px;font-size:10.5px;color:#cbd5e1;line-height:1.45;white-space:pre-wrap;max-height:90px;overflow-y:auto;border:1px solid rgba(51,65,85,0.7);">
                        Sẵn sàng phân tích câu hỏi &amp; đáp án.
                    </div>
                </div>

                <!-- Tab 5: Logs -->
                <div id="yanz-tab-dev" class="yanz-tab-content" style="display:none;padding:12px 14px;">
                    <div id="yanz-log-box" style="background:#090d16;border:1px solid rgba(51,65,85,0.8);border-radius:6px;padding:6px 8px;font-family:monospace;font-size:10.5px;color:#38bdf8;height:120px;overflow-y:auto;white-space:pre-wrap;text-align:left;word-break:break-word;">[YANZIOE] Khởi động hệ thống v${IOE.escHtml(IOE.version || '1.2.3')} (Licensed).</div>
                    <div style="display:flex;gap:5px;margin-top:6px;">
                        <button id="yanz-btn-clear-log" style="flex:1;background:rgba(51,65,85,0.6);border:none;color:#cbd5e1;padding:5px 0;border-radius:4px;font-size:10px;cursor:pointer;">Xóa Logs</button>
                        <button id="yanz-btn-debug" style="flex:1;background:#4f46e5;border:none;color:#fff;padding:5px 0;border-radius:4px;font-size:10px;cursor:pointer;font-weight:700;">🔍 Soi trang</button>
                        <button id="yanz-btn-scan-again" style="flex:1;background:#0369a1;border:none;color:#fff;padding:5px 0;border-radius:4px;font-size:10px;cursor:pointer;font-weight:700;">Quét lại Scene</button>
                    </div>
                </div>
            </div>

            <div id="yanzioe-pill" style="display:none;background:rgba(15,23,42,0.95);backdrop-filter:blur(12px);border:1px solid rgba(56,189,248,0.6);border-radius:20px;padding:6px 14px;box-shadow:0 8px 24px rgba(0,0,0,0.5);cursor:pointer;color:#38bdf8;font-size:12px;font-weight:800;animation:ioeRgb 4s linear infinite;">
                🌐 YANZIOE v${IOE.escHtml(IOE.version || '1.2.2')}
            </div>
        `;

        document.body.appendChild(root);

        function refreshStatusStats() {
            const eng = document.getElementById('yanz-stat-engine');
            const tot = document.getElementById('yanz-stat-total-q');
            const pkt = document.getElementById('yanz-stat-packet');
            const licEl = document.getElementById('yanz-stat-license');
            if (eng) eng.innerText = IOE.state.lastEngine || 'Đang quét';
            if (tot) tot.innerText = `${IOE.state.solvedMeta.size} câu`;
            if (pkt) pkt.innerText = `${IOE.state.packetHits || 0} gói (${IOE.state.correctAnswers.size} key)`;
            const st = IOE.license?.getState?.();
            if (licEl && st?.key) licEl.innerText = st.key;
        }
        refreshStatusStats();

        function describeSolveSpeed(ms) {
            if (ms <= 700) return 'Siêu nhanh';
            if (ms <= 1600) return 'Nhanh vừa';
            if (ms <= 3800) return 'Chuẩn chống quét';
            return 'Chậm siêu an toàn';
        }
        function describeFillSpeed(ms) {
            if (ms <= 0) return 'Điền tức thì';
            if (ms <= 55) return 'Gõ nhanh';
            if (ms <= 130) return 'Gõ tự nhiên';
            return 'Gõ chậm chống quét';
        }

        function syncUIWithState() {
            const mapChk = [
                ['yanz-chk-auto', 'autoAnswer'],
                ['yanz-chk-show', 'showAnswers'],
                ['yanz-chk-canvas', 'canvasMode'],
                ['yanz-chk-freeze', 'freezeTimer'],
                ['yanz-chk-pacing', 'humanPacing'],
                ['yanz-chk-oneko', 'oneko'],
                ['yanz-chk-stream', 'streamMode']
            ];
            for (const [id, prop] of mapChk) {
                const el = document.getElementById(id);
                if (el) el.checked = !!IOE.features[prop];
            }
            const keyInp = document.getElementById('yanz-inp-key');
            if (keyInp) keyInp.value = IOE.featureConfigs.apiKey || '';
            const selProv = document.getElementById('yanz-sel-provider');
            if (selProv && IOE.featureConfigs.aiProvider) selProv.value = IOE.featureConfigs.aiProvider;
            const selMode = document.getElementById('yanz-sel-mode');
            if (selMode && IOE.featureConfigs.questionMode) selMode.value = IOE.featureConfigs.questionMode;

            const solveMs = Number(IOE.featureConfigs.solveDelayMs ?? IOE.featureConfigs.autoDelay ?? 2800);
            const rngDelay = document.getElementById('yanz-rng-delay');
            const delayVal = document.getElementById('yanz-delay-val');
            const solveDesc = document.getElementById('yanz-solve-desc');
            if (rngDelay) rngDelay.value = solveMs;
            if (delayVal) delayVal.innerText = `${(solveMs / 1000).toFixed(1)}s`;
            if (solveDesc) solveDesc.innerText = describeSolveSpeed(solveMs);

            const fillMs = Number(IOE.featureConfigs.fillDelayMs ?? 95);
            const rngFill = document.getElementById('yanz-rng-fill');
            const fillVal = document.getElementById('yanz-fill-val');
            const fillDesc = document.getElementById('yanz-fill-desc');
            if (rngFill) rngFill.value = fillMs;
            if (fillVal) fillVal.innerText = fillMs <= 0 ? '0ms' : `${fillMs}ms/kt`;
            if (fillDesc) fillDesc.innerText = describeFillSpeed(fillMs);

            const curPreset = IOE.featureConfigs.speedPreset || (IOE.featureConfigs.questionMode === 'turbo' ? 'turbo' : 'custom');
            const badge = document.getElementById('yanz-preset-badge');
            const pInfo = IOE.pacing?.SPEED_PRESETS?.[curPreset];
            if (badge) badge.innerText = pInfo ? pInfo.label : `${(solveMs / 1000).toFixed(1)}s / ${fillMs}ms`;
            root.querySelectorAll('.yanz-preset-btn').forEach(btn => {
                btn.classList.toggle('active', btn.dataset.preset === curPreset);
            });
        }
        syncUIWithStateRef = syncUIWithState;
        syncUIWithState();

        const tabs = root.querySelectorAll('.yanz-tab-btn');
        tabs.forEach(tab => {
            tab.addEventListener('click', () => {
                tabs.forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
                root.querySelectorAll('.yanz-tab-content').forEach(c => { c.style.display = 'none'; });
                const showContent = root.querySelector(`#yanz-tab-${tab.dataset.tab}`);
                if (showContent) showContent.style.display = 'block';
                refreshStatusStats();
            });
        });

        const panel = document.getElementById('yanzioe-panel');
        const pill = document.getElementById('yanzioe-pill');
        const dragHandle = document.getElementById('yanzioe-drag-handle');
        let isDragging = false, startX = 0, startY = 0, initialLeft = 0, initialTop = 0;

        dragHandle?.addEventListener('mousedown', (e) => {
            if (e.target.tagName === 'BUTTON') return;
            isDragging = true;
            startX = e.clientX; startY = e.clientY;
            const rect = root.getBoundingClientRect();
            initialLeft = rect.left; initialTop = rect.top;
            root.style.right = 'auto';
            root.style.left = `${initialLeft}px`;
            root.style.top = `${initialTop}px`;
        });
        win.addEventListener('mousemove', (e) => {
            if (!isDragging) return;
            root.style.left = `${Math.max(0, initialLeft + (e.clientX - startX))}px`;
            root.style.top = `${Math.max(0, initialTop + (e.clientY - startY))}px`;
        });
        win.addEventListener('mouseup', () => { isDragging = false; });

        document.getElementById('yanzioe-collapse-btn')?.addEventListener('click', () => {
            panel.style.display = 'none'; pill.style.display = 'block';
        });
        pill?.addEventListener('click', () => {
            panel.style.display = 'block'; pill.style.display = 'none';
        });
        document.getElementById('yanzioe-close-btn')?.addEventListener('click', () => {
            root.style.display = 'none'; isMenuVisible = false;
        });

        function appendLog(msg) {
            const box = document.getElementById('yanz-log-box');
            if (box) {
                const line = document.createElement('div');
                line.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
                box.appendChild(line);
                box.scrollTop = box.scrollHeight;
            }
        }
        IOE.appendLog = appendLog;

        IOE.updateQuizSummary = function (total, filled) {
            const totalEl = document.getElementById('yanz-stat-total-q');
            const progEl = document.getElementById('yanz-stat-progress');
            if (totalEl) totalEl.innerText = `${total} câu`;
            if (progEl) {
                const pct = total > 0 ? Math.round((filled / total) * 100) : 0;
                progEl.innerText = `${filled}/${total} (${pct}%)`;
            }
        };

        document.getElementById('yanz-btn-switch-key')?.addEventListener('click', () => {
            root.remove();
            IOE.license?.clearKey?.();
        });

        document.getElementById('yanzioe-solve-btn')?.addEventListener('click', async () => {
            appendLog('Quét & giải bài hiện tại...');
            broadcastToFrames({ type: 'YANZIOE_CMD', action: 'STEP_ONCE' });
            if (IOE.auto?.stepOnce) await IOE.auto.stepOnce(true);
            refreshStatusStats();
        });

        const keyInpEl = document.getElementById('yanz-inp-key');
        const saveKeyFn = () => {
            IOE.featureConfigs.apiKey = (keyInpEl?.value || '').trim();
            saveAllConfigs();
        };
        keyInpEl?.addEventListener('input', saveKeyFn);
        keyInpEl?.addEventListener('change', () => { saveKeyFn(); IOE.toast('💾 Đã lưu API Key!', 1100); });
        keyInpEl?.addEventListener('blur', saveKeyFn);

        document.getElementById('yanz-btn-save-key')?.addEventListener('click', () => {
            saveKeyFn();
            IOE.toast('💾 Đã lưu cấu hình AI!', 1200);
        });

        document.getElementById('yanz-btn-test-key')?.addEventListener('click', async () => {
            saveKeyFn();
            const msgEl = document.getElementById('yanz-ai-test-msg');
            if (msgEl) { msgEl.style.color = '#38bdf8'; msgEl.textContent = '⏳ Đang kiểm tra kết nối API Key...'; }
            const r = await IOE.question?.testAiKey?.();
            if (msgEl) {
                if (r?.ok) {
                    msgEl.style.color = '#4ade80';
                    msgEl.textContent = `✓ Kết nối ${r.provider?.toUpperCase()} thành công!`;
                } else {
                    msgEl.style.color = '#fca5a5';
                    msgEl.textContent = `✕ ${r?.error || 'Key không hợp lệ hoặc hết quota'}`;
                }
            }
        });

        document.getElementById('yanz-sel-provider')?.addEventListener('change', (e) => {
            IOE.featureConfigs.aiProvider = e.target.value; saveAllConfigs();
        });
        document.getElementById('yanz-sel-mode')?.addEventListener('change', (e) => {
            const mode = e.target.value;
            IOE.featureConfigs.questionMode = mode;
            if (mode === 'turbo') {
                IOE.pacing?.applySpeedPreset?.('turbo');
            } else if (mode === 'fast') {
                IOE.pacing?.applySpeedPreset?.('fast');
            } else if (IOE.featureConfigs.speedPreset === 'turbo' || IOE.featureConfigs.speedPreset === 'fast') {
                IOE.pacing?.applySpeedPreset?.('safe');
            }
            syncUIWithState();
            saveAllConfigs();
            const msg = mode === 'turbo'
                ? '⚡ Chế độ Turbo (1 lượt + Điền tức thì)'
                : (mode === 'fast' ? '🚀 Chế độ Nhanh (1 lượt AI + Kiểm câu bẫy)' : '🕵️ Chế độ Stealth (Kiểm câu khó + Chống quét)');
            IOE.toast(msg, 1200);
        });
        document.getElementById('yanz-rng-delay')?.addEventListener('input', (e) => {
            const v = parseInt(e.target.value, 10);
            IOE.featureConfigs.solveDelayMs = v;
            IOE.featureConfigs.autoDelay = v;
            IOE.featureConfigs.speedPreset = 'custom';
            syncUIWithState();
            saveAllConfigs();
        });
        document.getElementById('yanz-rng-fill')?.addEventListener('input', (e) => {
            const v = parseInt(e.target.value, 10);
            IOE.featureConfigs.fillDelayMs = v;
            IOE.featureConfigs.speedPreset = 'custom';
            syncUIWithState();
            saveAllConfigs();
        });
        root.querySelectorAll('.yanz-preset-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const preset = btn.dataset.preset;
                const applied = IOE.pacing?.applySpeedPreset?.(preset);
                if (applied) {
                    syncUIWithState();
                    saveAllConfigs();
                    IOE.toast(`🎛️ ${applied.label}: giải ${(applied.solveDelayMs / 1000).toFixed(1)}s • điền ${applied.fillDelayMs}ms`, 1400);
                }
            });
        });

        document.getElementById('yanz-chk-auto')?.addEventListener('change', (e) => {
            IOE.features.autoAnswer = e.target.checked; saveAllConfigs();
            IOE.toast(e.target.checked ? '⚡ Auto-Answer: BẬT' : '⏹ Auto-Answer: TẮT', 1100);
        });
        document.getElementById('yanz-chk-canvas')?.addEventListener('change', (e) => {
            IOE.features.canvasMode = e.target.checked; saveAllConfigs();
        });
        document.getElementById('yanz-chk-show')?.addEventListener('change', (e) => {
            IOE.features.showAnswers = e.target.checked; saveAllConfigs();
        });
        document.getElementById('yanz-chk-freeze')?.addEventListener('change', (e) => {
            IOE.features.freezeTimer = e.target.checked; saveAllConfigs();
            IOE.toast(e.target.checked ? '❄️ Đóng băng giờ: BẬT' : '⏱ Đóng băng giờ: TẮT', 1100);
        });
        document.getElementById('yanz-chk-pacing')?.addEventListener('change', (e) => {
            IOE.features.humanPacing = e.target.checked; saveAllConfigs();
            IOE.toast(e.target.checked ? '🛡️ Chống quét tốc độ: BẬT' : '⚡ Tắt delay tự nhiên (cẩn thận bị quét)', 1400);
        });
        document.getElementById('yanz-chk-oneko')?.addEventListener('change', (e) => {
            IOE.features.oneko = e.target.checked; saveAllConfigs();
            IOE.oneko?.toggle?.(e.target.checked);
        });
        document.getElementById('yanz-chk-stream')?.addEventListener('change', (e) => {
            IOE.features.streamMode = e.target.checked; saveAllConfigs();
            root.style.display = e.target.checked ? 'none' : 'block';
            const hud = document.getElementById('yanzioe-revealer-hud');
            if (hud) hud.style.display = e.target.checked ? 'none' : 'flex';
        });

        document.getElementById('yanz-btn-clear-log')?.addEventListener('click', () => {
            const box = document.getElementById('yanz-log-box');
            if (box) box.innerHTML = '';
        });
        document.getElementById('yanz-btn-debug')?.addEventListener('click', () => {
            const diag = IOE.canvas?.getSceneDiagnostics ? IOE.canvas.getSceneDiagnostics() : {};
            const domP = IOE.auto?.extractGenericDomQuestion ? IOE.auto.extractGenericDomQuestion()?.qText?.slice(0, 60) : '';
            appendLog(`[TOP Debug] ${JSON.stringify({ ...diag, iframes: document.querySelectorAll('iframe').length, pkt: IOE.state.packetHits || 0, keys: IOE.state.correctAnswers.size, domPreview: domP || '', href: location.href })}`);
            broadcastToFrames({ type: 'YANZIOE_CMD', action: 'DEBUG_SCAN' });
        });
        document.getElementById('yanz-btn-scan-again')?.addEventListener('click', async () => {
            appendLog('Đang quét lại Cocos2d/CreateJS/DOM...');
            broadcastToFrames({ type: 'YANZIOE_CMD', action: 'STEP_ONCE' });
            if (IOE.auto?.stepOnce) await IOE.auto.stepOnce(true);
            refreshStatusStats();
        });

        IOE.events.on('questionSolved', (meta) => {
            const qEl = document.getElementById('yanz-ans-question');
            const aEl = document.getElementById('yanz-ans-result');
            const tEl = document.getElementById('yanz-ans-thinking');
            if (qEl && (meta.qText || meta.qId)) qEl.innerText = meta.qText || meta.qId;
            if (aEl && meta.answer) aEl.innerText = meta.answer;
            if (tEl && meta.thinking) tEl.innerText = meta.thinking;
            refreshStatusStats();
        });
        IOE.events.on('packetCaptured', refreshStatusStats);
        nativeSetInterval(refreshStatusStats, 2500);

        if (!win.__YANZIOE_HOTKEYS__) {
            win.__YANZIOE_HOTKEYS__ = true;
            win.addEventListener('keydown', (e) => {
                if (!e.altKey) return;
                if (e.code === 'KeyH') {
                    e.preventDefault();
                    const rEl = document.getElementById('yanzioe-root');
                    if (rEl) {
                        isMenuVisible = rEl.style.display === 'none';
                        rEl.style.display = isMenuVisible ? 'block' : 'none';
                    }
                } else if (e.code === 'KeyA') {
                    e.preventDefault();
                    IOE.features.autoAnswer = !IOE.features.autoAnswer;
                    saveAllConfigs();
                    const chk = document.getElementById('yanz-chk-auto');
                    if (chk) chk.checked = IOE.features.autoAnswer;
                    IOE.toast(IOE.features.autoAnswer ? '⚡ Auto-Answer: BẬT (Alt+A)' : '⏹ Auto-Answer: TẮT (Alt+A)', 1200);
                } else if (e.code === 'KeyS') {
                    e.preventDefault();
                    broadcastToFrames({ type: 'YANZIOE_CMD', action: 'STEP_ONCE' });
                    IOE.auto?.stepOnce?.(true);
                }
            });
        }
    }

    IOE.events.on('licenseVerified', () => {
        if (!(IOE.featureConfigs.apiKey || '').trim()) loadSavedConfigAsync();
        if (isTopFrame()) {
            broadcastToFrames({ type: 'YANZIOE_CMD', action: 'LICENSE_REFRESH' });
            broadcastToFrames({ type: 'YANZIOE_CMD', action: 'SYNC_CFG', features: { ...IOE.features }, featureConfigs: { ...IOE.featureConfigs } });
        }
        IOE.onBodyReady(createMainMenu);
    });
    if (IOE.license?.verifySeal?.('93e7d590b85d867a')) {
        IOE.onBodyReady(createMainMenu);
    }
})(__yanz_scope);

})();
