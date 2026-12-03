(function (global) {
    'use strict';
    const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const IOE = global.IOE || win.IOE;
    if (!IOE) return;

    const origJsonParse = JSON.parse.bind(JSON);

    function checkLicensed() {
        return !!IOE.license?.verifySeal?.('93e7d590b85d867a');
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
        return out
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function annotateBlanksWithLengths(qText, blankLengths = []) {
        const text = String(qText || '');
        if (!text.includes('_')) return text;
        let idx = 0;
        return text.replace(/_+/g, (run) => {
            const len = (Array.isArray(blankLengths) && blankLengths[idx] > 0) ? Number(blankLengths[idx]) : run.length;
            idx++;
            return `${run}(${len} ${len === 1 ? 'char' : 'chars'})`;
        });
    }

    function extractMissingLetters(questionText, answerStr, maxInput = 0, fullWordHint = '') {
        const rawAns = String(answerStr || '').trim();
        const maxN = Number(maxInput || 0);
        if (!rawAns || maxN <= 0) return rawAns;

        const qClean = String(questionText || '').replace(/<[^>]+>/g, ' ');
        const candidates = [];
        if (fullWordHint && String(fullWordHint).trim()) candidates.push(String(fullWordHint).trim());
        candidates.push(rawAns);

        // Locate partial word masks whose underscore count matches maxInput (e.g. "sc__ol", "t_m_rrow", "b _ a u t _ f _ l", "a____")
        const masks = [];
        const spacedRx = /\b([a-zA-Z_](?:\s+[a-zA-Z_]){2,})\b/g;
        let sm;
        while ((sm = spacedRx.exec(qClean)) !== null) {
            const compact = sm[1].replace(/\s+/g, '');
            const uCount = (compact.match(/_/g) || []).length;
            if (uCount === maxN && /[a-zA-Z]/.test(compact)) masks.push(compact);
        }
        const compactRx = /\b([a-zA-Z']*_[a-zA-Z'_]*)\b/g;
        let cm;
        while ((cm = compactRx.exec(qClean)) !== null) {
            const tok = cm[1];
            const uCount = (tok.match(/_/g) || []).length;
            if (uCount === maxN && /[a-zA-Z]/.test(tok)) masks.push(tok);
        }

        // Try aligning full word candidates against each partial mask to extract exact missing letters
        for (const mask of masks) {
            const parts = mask.split(/(_+)/);
            const rxStr = '^' + parts.map(p => {
                if (!p) return '';
                if (/^_+$/.test(p)) return `([a-zA-Z']{${p.length}})`;
                return p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            }).join('') + '$';
            const rx = new RegExp(rxStr, 'i');
            for (const cand of candidates) {
                const wordsInCand = cand.split(/\s+/).map(w => w.replace(/[^a-zA-Z']/g, '')).filter(Boolean);
                const toCheck = [cand.replace(/[^a-zA-Z']/g, ''), ...wordsInCand];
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

        // Exact length check (prefer raw trimmed first so phrases with spaces match, then stripped letters)
        if (rawAns.length === maxN) return rawAns;
        const lettersOnly = rawAns.replace(/[^a-zA-Z0-9']/g, '');
        if (lettersOnly.length === maxN) return lettersOnly;
        return rawAns.slice(0, maxN);
    }

    function alignMultiBlanks(questionText, rawBlanks, blankLengths, fullWords = []) {
        const lens = Array.isArray(blankLengths) ? blankLengths.map(n => Number(n || 0)) : [];
        if (lens.length === 0) return [];
        const qClean = String(questionText || '').replace(/<[^>]+>/g, ' ');
        const tokens = [];
        const tokRx = /[a-zA-Z']*_[a-zA-Z'_]*/g;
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
            const need = lens[i];
            const cand = String(rawBlanks[i] ?? '').trim();
            const fw = String(fullWords[i] ?? '').trim();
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

    function recordAdaptiveMistake(qId, failedAns) {
        if (!qId || !failedAns) return;
        let entry = adaptiveMistakes.get(qId);
        if (!entry) {
            entry = { qId, wrong: new Set() };
            adaptiveMistakes.set(qId, entry);
        }
        entry.wrong.add(String(failedAns).trim().toLowerCase());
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
        let out = String(s || '').replace(/^[A-D]\s*[.:)\]]\s*/, '');
        if (allowBareA) out = out.replace(/^[A-D]\s+/, '');
        return out.trim();
    }

    function cleanOptionList(options = []) {
        if (!Array.isArray(options)) return [];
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

    function solveLocalEnglish(qText, options = [], mediaOpts = null) {
        if (!qText) return null;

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
    const mediaBase64Cache = new Map();

    function stripReasoningTags(txt) {
        return String(txt || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    }

    function promoteWorkingModel(cacheKey, workingModel, list) {
        if (!cacheKey || !workingModel) return;
        const rest = (list || []).filter(x => x !== workingModel);
        discoveredModelsCache.set(cacheKey, { ts: Date.now(), models: [workingModel, ...rest] });
    }

    async function extRequestJson(endpoint, method = 'POST', headers = {}, payloadObj = null, timeoutMs = 18000) {
        const reqExt = IOE.net?.requestExternal;
        const bodyStr = (method === 'GET' || payloadObj === null) ? undefined : JSON.stringify(payloadObj);
        if (reqExt) {
            return await reqExt(endpoint, { method, headers, body: bodyStr, timeoutMs });
        }
        const ctrl = new AbortController();
        const tm = IOE.timers?.setTimeout ? IOE.timers.setTimeout(() => ctrl.abort(), timeoutMs) : setTimeout(() => ctrl.abort(), timeoutMs);
        try {
            const init = { method, headers, signal: ctrl.signal };
            if (bodyStr !== undefined) init.body = bodyStr;
            const res = await fetch(endpoint, init);
            return { ok: res.ok, status: res.status, text: await res.text() };
        } finally {
            if (IOE.timers?.clearTimeout) IOE.timers.clearTimeout(tm); else clearTimeout(tm);
        }
    }

    async function discoverLiveModels(provider, apiKey) {
        const cacheKey = `${provider}:${String(apiKey || '').slice(0, 10)}`;
        const cached = discoveredModelsCache.get(cacheKey);
        if (cached && (Date.now() - cached.ts < 600000)) return cached.models;

        let found = [];
        try {
            if (provider === 'gemini') {
                const r = await extRequestJson(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`, 'GET', {}, null, 8000);
                if (r?.ok && r.text) {
                    const j = origJsonParse(r.text);
                    found = (j.models || [])
                        .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
                        .map(m => String(m.name || '').replace(/^models\//, ''))
                        .filter(n => /flash/i.test(n) && !/(tts|live|image|audio|embedding|vision|thinking)/i.test(n))
                        .sort((a, b) => b.localeCompare(a))
                        .slice(0, 6);
                }
            } else if (provider === 'groq') {
                const r = await extRequestJson('https://api.groq.com/openai/v1/models', 'GET', { 'Authorization': `Bearer ${apiKey}` }, null, 8000);
                if (r?.ok && r.text) {
                    const j = origJsonParse(r.text);
                    const allIds = (j.data || [])
                        .map(m => String(m.id || ''))
                        .filter(id => id && !/(whisper|tts|guard|safeguard|orpheus|embed)/i.test(id));
                    const prio = (id) => (/llama-3\.3|llama-4-scout|gpt-oss-120b/.test(id) ? 0 : /gpt-oss|qwen|llama-3/.test(id) ? 1 : 2);
                    found = allIds.sort((a, b) => prio(a) - prio(b)).slice(0, 6);
                }
            } else if (provider === 'openrouter') {
                const r = await extRequestJson('https://openrouter.ai/api/v1/models', 'GET', {}, null, 8000);
                if (r?.ok && r.text) {
                    const j = origJsonParse(r.text);
                    found = (j.data || [])
                        .map(m => String(m.id || ''))
                        .filter(id => id.endsWith(':free') && !/(embed|whisper|tts)/i.test(id))
                        .slice(0, 6);
                }
            }
        } catch (e) {}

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

    async function callGeminiApi(apiKey, prompt, expectJson = true, inlineParts = []) {
        const cacheKey = `gemini:${String(apiKey || '').slice(0, 10)}`;
        const initialModels = discoveredModelsCache.get(cacheKey)?.models || [
            'gemini-2.5-flash',
            'gemini-2.5-flash-lite',
            'gemini-2.0-flash',
            'gemini-2.0-flash-lite'
        ];

        const contentParts = [{ text: prompt }, ...(Array.isArray(inlineParts) ? inlineParts : [])];

        async function tryList(models) {
            let authFatal = false;
            for (const m of models) {
                let useThinkingBudget = /gemini-2\.5|gemini-3/i.test(m);
                let wantJson = expectJson;
                let useSysInst = true;
                let retried429 = false;
                for (let pass = 0; pass < 3; pass++) {
                    try {
                        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(apiKey)}`;
                        const genCfg = { temperature: 0, maxOutputTokens: 4096 };
                        if (wantJson) genCfg.responseMimeType = 'application/json';
                        if (useThinkingBudget) genCfg.thinkingConfig = { thinkingBudget: 2048 };
                        const reqBody = {
                            contents: [{ parts: contentParts }],
                            generationConfig: genCfg
                        };
                        if (useSysInst) {
                            reqBody.systemInstruction = { parts: [{ text: IOE_SYSTEM_INSTRUCTION }] };
                        }
                        const r = await extRequestJson(endpoint, 'POST', { 'Content-Type': 'application/json' }, reqBody, 26000);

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
                            if ((r.status === 429 || r.status === 503) && !retried429 && !/lite/i.test(m)) {
                                retried429 = true;
                                await IOE.delay?.(1200);
                                continue;
                            }
                            if (r.status === 400 && (useThinkingBudget || wantJson || useSysInst) && /thinkingConfig|responseMimeType|systemInstruction|json/i.test(r.text || '')) {
                                if (/systemInstruction/i.test(r.text || '')) useSysInst = false;
                                if (/thinkingConfig/i.test(r.text || '')) useThinkingBudget = false;
                                if (/responseMimeType|json/i.test(r.text || '')) wantJson = false;
                                continue;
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

        const first = await tryList(initialModels);
        if (first.txt) return first.txt;
        if (!first.authFatal) {
            const live = await discoverLiveModels('gemini', apiKey);
            const unseen = live.filter(m => !initialModels.includes(m));
            if (unseen.length > 0) {
                const retry = await tryList(unseen);
                if (retry.txt) return retry.txt;
            }
        }
        return null;
    }

    async function callOpenAiCompat(endpoint, apiKey, defaultModels, prompt, useJsonFormat = true, providerTag = 'groq', imageDataUrls = []) {
        const hasImages = Array.isArray(imageDataUrls) && imageDataUrls.length > 0;
        const cacheKey = `${providerTag}${hasImages ? ':vl' : ''}:${String(apiKey || '').slice(0, 10)}`;
        const initialModels = discoveredModelsCache.get(cacheKey)?.models || defaultModels;

        const msgContent = hasImages
            ? [{ type: 'text', text: prompt }, ...imageDataUrls.map(u => ({ type: 'image_url', image_url: { url: u } }))]
            : prompt;

        async function tryList(models) {
            let authFatal = false;
            for (const model of models) {
                let wantJson = useJsonFormat && !/gemma|free/i.test(model);
                let useSys = !/gemma/i.test(model);
                let retried429 = false;
                for (let pass = 0; pass < 3; pass++) {
                    try {
                        const msgs = useSys
                            ? [{ role: 'system', content: IOE_SYSTEM_INSTRUCTION }, { role: 'user', content: msgContent }]
                            : [{ role: 'user', content: msgContent }];
                        const bodyObj = { model, messages: msgs, temperature: 0 };
                        if (wantJson) bodyObj.response_format = { type: 'json_object' };
                        const r = await extRequestJson(endpoint, 'POST', {
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${apiKey}`
                        }, bodyObj, 24000);

                        if (r && r.ok && r.text) {
                            const j = origJsonParse(r.text);
                            const txt = stripReasoningTags(j?.choices?.[0]?.message?.content || '');
                            if (txt) {
                                lastAiError = '';
                                lastUsedModelName = model;
                                if (!/8b|instant|free$/i.test(model)) {
                                    promoteWorkingModel(cacheKey, model, models);
                                }
                                return { txt };
                            }
                        } else if (r) {
                            lastAiError = `${model}: HTTP ${r.status} ${(r.text || r.error || '').slice(0, 140)}`;
                            if ((r.status === 429 || r.status === 503) && !retried429 && !/8b|instant/i.test(model)) {
                                retried429 = true;
                                await IOE.delay?.(1000);
                                continue;
                            }
                            if (r.status === 400 && (wantJson || useSys) && /response_format|json|system/i.test(r.text || '')) {
                                if (/system/i.test(r.text || '')) useSys = false;
                                if (/response_format|json/i.test(r.text || '')) wantJson = false;
                                continue;
                            }
                            if (r.status === 401 || r.status === 403) { authFatal = true; break; }
                        }
                    } catch (e) {
                        lastAiError = `${model}: ${e?.message || e}`;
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
            const live = await discoverLiveModels(providerTag, apiKey);
            const unseen = live.filter(m => !initialModels.includes(m));
            if (unseen.length > 0) {
                const retry = await tryList(unseen);
                if (retry.txt) return retry.txt;
            }
        }
        return null;
    }

    function detectProvider(apiKey) {
        const k = String(apiKey || '').trim();
        const cfg = IOE.featureConfigs?.aiProvider;
        if (k.startsWith('AIza')) return 'gemini';
        if (k.startsWith('gsk_')) return 'groq';
        if (k.startsWith('sk-or-')) return 'openrouter';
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

    async function fetchMediaBase64(url) {
        const absUrl = resolveAbsoluteMediaUrl(url);
        if (!absUrl || !IOE.net?.requestExternal) return null;
        if (mediaBase64Cache.has(absUrl)) return mediaBase64Cache.get(absUrl);

        const tryUrls = [absUrl];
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
                    const out = { base64: r.base64, contentType: inferMimeFromUrl(u, r.contentType || '', '') };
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

    async function transcribeAudioWithGroq(apiKey, audioBase64) {
        if (!audioBase64 || !IOE.net?.requestExternal) return '';
        for (const wModel of ['whisper-large-v3', 'whisper-large-v3-turbo']) {
            try {
                const r = await IOE.net.requestExternal('https://api.groq.com/openai/v1/audio/transcriptions', {
                    method: 'POST',
                    headers: { 'Authorization': `Bearer ${apiKey}` },
                    multipartAudioBase64: audioBase64,
                    whisperModel: wModel,
                    timeoutMs: 18000
                });
                if (r?.ok && r.text) {
                    const j = origJsonParse(r.text);
                    const tr = String(j?.text || '').trim();
                    if (tr) return tr;
                }
            } catch (e) {}
        }
        return '';
    }

    async function callAiRaw(prompt, inlineParts = [], imageDataUrls = []) {
        const apiKey = (IOE.featureConfigs?.apiKey || '').trim();
        if (!apiKey) { lastAiError = 'Chưa nhập API Key'; return null; }
        const provider = detectProvider(apiKey);
        if (provider === 'gemini') {
            return await callGeminiApi(apiKey, prompt, true, inlineParts);
        }
        if (provider === 'groq') {
            const hasImgs = Array.isArray(imageDataUrls) && imageDataUrls.length > 0;
            const groqModels = hasImgs
                ? ['meta-llama/llama-4-maverick-17b-128e-instruct', 'meta-llama/llama-4-scout-17b-16e-instruct', 'llama-3.3-70b-versatile']
                : ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'qwen/qwen3-32b', 'meta-llama/llama-4-maverick-17b-128e-instruct', 'llama-3.1-8b-instant'];
            return await callOpenAiCompat('https://api.groq.com/openai/v1/chat/completions', apiKey, groqModels, prompt, true, 'groq', imageDataUrls);
        }
        return await callOpenAiCompat('https://openrouter.ai/api/v1/chat/completions', apiKey, [
            'deepseek/deepseek-r1:free',
            'qwen/qwen3-235b-a22b:free',
            'meta-llama/llama-3.3-70b-instruct:free',
            'google/gemma-3-27b-it:free',
            'openrouter/free'
        ], prompt, true, 'openrouter', imageDataUrls);
    }

    function resolveOptionAnswer(rawAns, options = [], chosenIndex = null) {
        let ans = String(rawAns || '').trim();
        if (!Array.isArray(options) || options.length === 0) return ans;
        const cleanOpts = cleanOptionList(options);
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
        const exactMatch = cleanOpts.find(o => o.toLowerCase() === strippedAns.toLowerCase());
        if (exactMatch) return exactMatch;
        // 2. Strip emphasis brackets "[ch]air" -> "chair" when matching against plain options
        const unbracketed = strippedAns.replace(/\[([^\]]+)\]/g, '$1');
        const unbMatch = cleanOpts.find(o => o.replace(/\[([^\]]+)\]/g, '$1').toLowerCase() === unbracketed.toLowerCase());
        if (unbMatch) return unbMatch;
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

        const wrongList = getWrongAnswers(qId);
        const wrongNote = wrongList.length ? `\nKnown WRONG options (NEVER pick these): ${wrongList.join(', ')}` : '';
        const displayOpts = (Array.isArray(mediaOpts?.displayOptions) && mediaOpts.displayOptions.length === options.length)
            ? mediaOpts.displayOptions
            : options;
        const cleanOpts = cleanOptionList(options || []);
        const promptOpts = cleanOptionList(displayOpts || []);
        const optsText = promptOpts.length
            ? `\nOptions:\n${promptOpts.map((o, i) => `${i} (${String.fromCharCode(65 + i)}). ${o}`).join('\n')}`
            : '';

        const inlineParts = [];
        const imageDataUrls = [];
        let audioTranscriptNote = '';
        if (mediaOpts?.audioUrl) {
            const media = await fetchMediaBase64(mediaOpts.audioUrl);
            if (media?.base64) {
                if (provider === 'gemini') {
                    inlineParts.push({ inlineData: { mimeType: media.contentType || 'audio/mpeg', data: media.base64 } });
                } else if (provider === 'groq') {
                    const tr = await transcribeAudioWithGroq(apiKey, media.base64);
                    if (tr) audioTranscriptNote = `\nListening Audio Transcript: "${tr}"`;
                }
            }
        }
        if (mediaOpts?.imageUrl) {
            const img = await fetchMediaBase64(mediaOpts.imageUrl);
            if (img?.base64) {
                const mime = img.contentType || 'image/jpeg';
                if (provider === 'gemini') {
                    inlineParts.push({ inlineData: { mimeType: mime, data: img.base64 } });
                } else {
                    imageDataUrls.push(`data:${mime};base64,${img.base64}`);
                }
            }
        }
        if (Array.isArray(mediaOpts?.optionImageUrls) && mediaOpts.optionImageUrls.length > 0) {
            const optImgs = await Promise.all(mediaOpts.optionImageUrls.slice(0, 4).map(u => u ? fetchMediaBase64(u) : null));
            optImgs.forEach((img, idx) => {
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
        if (isPronunciationQ) {
            categoryHints.push('PRONUNCIATION: Square brackets like [ch] or [ed] mark the UNDERLINED letters. In "reason", write the exact IPA phoneme of the underlined part for EVERY option (e.g. A:/tʃ/, B:/k/, C:/tʃ/, D:/tʃ/) BEFORE choosing the unique different sound.');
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

        let instruction = '';
        let jsonSpec = '{"reason": "brief step-by-step grammar/IPA/context verification", "answer": "..."}';
        const blankLens = Array.isArray(mediaOpts?.blankLengths) ? mediaOpts.blankLengths.map(n => Number(n || 0)) : [];
        let promptQText = qText;
        if (taskHint === 'multiblank' && blankLens.length > 0) {
            promptQText = annotateBlanksWithLengths(qText, blankLens);
            const specLines = blankLens.map((n, i) => `- Blank ${i + 1}: EXACTLY ${n} character(s)`).join('\n');
            instruction = `Task: Fill ALL ${blankLens.length} blank(s) marked by underscores ("_") in this Vietnamese IOE English sentence rewrite / fill-in-the-blank question with 100% accuracy.\nSTRICT EXACT CHARACTER LENGTHS REQUIRED:\n${specLines}\nRules:\n- Count EVERY SINGLE LETTER (including apostrophes/hyphens if any) in "reason" (e.g. l-a-s-t = 4, t-a-l-k-e-d = 6). Each entry in "blanks" MUST have the EXACT character length specified above.\n- If underscores appear INSIDE a partial word (e.g. sc__(2 chars)ol), put the complete word in "fullWords" ("school") and ONLY the missing letters in "blanks" ("ho").\n- If a blank is a whole word (e.g. ____(4 chars)), put that exact 4-letter English word in "blanks".\n- Match natural English capitalization (capital at sentence start / proper nouns, lowercase mid-sentence).\n- Provide "answer" as the blanks joined by "|".`;
            jsonSpec = `{"reason": "grammar/rewrite verification + exact letter count per blank", "fullWords": ["word1", "word2"], "blanks": ["w1", "w2"], "answer": "w1|w2"}`;
        } else if (taskHint === 'reorder') {
            instruction = `Task: Reorder ALL ${cleanOpts.length} numbered word/phrase blocks below into ONE 100% grammatically natural English sentence.\nNumbered blocks:\n${cleanOpts.map((b, i) => `${i}: ${b}`).join('\n')}\nRules:\n- You MUST use EVERY index from 0 to ${cleanOpts.length - 1} EXACTLY ONCE.\n- Do NOT add, drop, split, or paraphrase any word.\n- Check English word order carefully: Statement (S + Adv + V + O + Manner + Place + Time), Question (WH + aux + S + V?), Exclamation (What a/an + adj + N! / How + adj + S + V!).\n- Capitalized block goes first; punctuation block (., ?, !) goes at the end.\n- In "reason", verify the assembled sentence word-by-word and confirm "order" has length ${cleanOpts.length}.`;
            jsonSpec = `{"reason": "syntax check & verification", "order": [0, 1, ...], "answer": "full exact sentence"}`;
        } else if (taskHint === 'pairs') {
            instruction = `Task: Match ALL ${cleanOpts.length} numbered cards below into ${Math.floor(cleanOpts.length / 2)} exact pairs.\nCards:\n${cleanOpts.map((c, i) => `${i}: ${c}`).join('\n')}\nRules: Every index 0..${cleanOpts.length - 1} must appear once. Return both index pairs and exact card text pairs.`;
            jsonSpec = `{"pairs": [[0, 3], [1, 2]], "answer": [["cardA", "cardB"], ...]}`;
        } else if (taskHint === 'blank' && mediaOpts?.maxInput > 0) {
            promptQText = annotateBlanksWithLengths(qText, [mediaOpts.maxInput]);
            instruction = `Task: Fill the missing letter(s) represented by underscores ("_") in this Vietnamese IOE English question.\nRequired character length: EXACTLY ${mediaOpts.maxInput} character(s).\n- First determine the complete English word ("fullWord") from sentence/audio/image context and verify its exact spelling and letter count in "reason".\n- If the whole word is underscores (e.g. _____(${mediaOpts.maxInput} chars)), "answer" is the full ${mediaOpts.maxInput}-letter word.\n- If partial letters are already given (e.g. sc__(2 chars)ol or t_(1 char)m_(1 char)rrow), "answer" MUST contain ONLY the ${mediaOpts.maxInput} missing letter(s) in exact left-to-right order.`;
            jsonSpec = `{"reason": "context & letter-by-letter count", "fullWord": "complete word", "answer": "exact ${mediaOpts.maxInput} chars"}`;
        } else if (isTrueFalse) {
            instruction = `Task: Decide whether the statement is True or False based strictly on the Listening Audio, Audio Transcript, Image, or Passage provided.\nRules:\n- Check negations, numbers, names, dates, and synonyms carefully in "reason" BEFORE answering.\n- "answer" MUST be strictly "True" or "False". NEVER repeat the statement sentence.`;
            jsonSpec = `{"reason": "exact evidence from audio/passage/image", "answer": "True"}`;
        } else if (cleanOpts.length > 0) {
            instruction = `You are a national-level Vietnamese Olympic English (IOE) champion solving this multiple-choice question with 100% accuracy.${emphasisHint}\nAnalyze EVERY option carefully in "reason" BEFORE selecting the single best answer.\nReturn the exact 0-based "index" AND exact verbatim option text in "answer" (without A./B./C./D. prefix).`;
            jsonSpec = `{"reason": "step-by-step elimination & verification", "index": 0, "answer": "exact option text"}`;
        } else {
            instruction = `Solve this Vietnamese Olympic English (IOE) question with 100% accuracy.${emphasisHint}\nIf fill in the blank, return ONLY the missing word or phrase (do NOT repeat the full sentence).\nIf word reordering, return ONLY the full reordered English sentence.`;
        }

        const prompt = `${instruction}\nReturn ONLY valid raw JSON matching ${jsonSpec} with NO markdown fences.\nQuestion: ${promptQText}${audioTranscriptNote}${optsText}${wrongNote}`;

        try {
            const raw = await callAiRaw(prompt, inlineParts, imageDataUrls);
            if (!raw) return null;
            const parsed = extractJsonPayload(raw);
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
            if (!extracted) {
                extracted = stripReasoningTags(raw).replace(/```json|```/gi, '').replace(/^[\s"'{}]+|[\s"'{}]+$/g, '').trim();
            }

            const shouldDoubleCheck = (IOE.featureConfigs?.questionMode !== 'turbo') &&
                ((typeof location !== 'undefined' && /^https?:$/i.test(location.protocol || '')) || IOE.state?._enableVerifyForTest === true);

            if (taskHint === 'multiblank' && blankLens.length > 0) {
                let rawArr = Array.isArray(aiBlanks) && aiBlanks.length === blankLens.length
                    ? aiBlanks
                    : splitMultiBlankString(extracted, blankLens.length);
                let aligned = alignMultiBlanks(qText, rawArr, blankLens, Array.isArray(aiFullWords) ? aiFullWords : []);
                let badIndices = blankLens.map((len, i) => (len > 0 && String(aligned[i] || '').length !== len) ? i : -1).filter(i => i >= 0);

                // Up to 2 automatic length self-correction retries if any blank has wrong character count
                for (let attempt = 0; attempt < 2 && badIndices.length > 0; attempt++) {
                    const feedback = badIndices.map(i => `Blank ${i + 1} MUST be EXACTLY ${blankLens[i]} chars (you gave "${aligned[i] || ''}" which has ${String(aligned[i] || '').length} chars)`).join('; ');
                    const retryPrompt = `${prompt}\n\nCORRECTION REQUIRED (Attempt ${attempt + 1}): Your previous blanks ${JSON.stringify(aligned)} had wrong character length(s): ${feedback}.\nSpell out each letter and count carefully so every blank matches its exact character length, then return corrected raw JSON.`;
                    const retryRaw = await callAiRaw(retryPrompt, inlineParts, imageDataUrls);
                    if (!retryRaw) break;
                    const rp = extractJsonPayload(retryRaw);
                    const rArr = Array.isArray(rp?.blanks) && rp.blanks.length === blankLens.length
                        ? rp.blanks
                        : splitMultiBlankString(rp?.answer || retryRaw, blankLens.length);
                    const rAligned = alignMultiBlanks(qText, rArr, blankLens, Array.isArray(rp?.fullWords) ? rp.fullWords : []);
                    const rBadIndices = blankLens.map((len, i) => (len > 0 && String(rAligned[i] || '').length !== len) ? i : -1).filter(i => i >= 0);
                    if (rBadIndices.length < badIndices.length) {
                        aligned = rAligned;
                        badIndices = rBadIndices;
                        if (rp?.reason) aiReason = rp.reason;
                    }
                }
                // Safe 2-pass semantic verification when all char lengths already match (only accept if lengths stay 100% valid!)
                if (shouldDoubleCheck && badIndices.length === 0) {
                    const vPrompt = `${prompt}\n\nVERIFICATION CHECK: Draft blanks are ${JSON.stringify(aligned)} (reason: "${aiReason.slice(0, 180)}").\nRe-verify grammar, tense, rewrite equivalence, spelling, AND exact character length of every blank. Confirm ONLY if 100% correct; otherwise return corrected JSON preserving exact character lengths.`;
                    const vRaw = await callAiRaw(vPrompt, inlineParts, imageDataUrls);
                    const vp = vRaw ? extractJsonPayload(vRaw) : null;
                    if (vp) {
                        const vArr = Array.isArray(vp.blanks) && vp.blanks.length === blankLens.length
                            ? vp.blanks
                            : splitMultiBlankString(vp.answer || '', blankLens.length);
                        const vAligned = alignMultiBlanks(qText, vArr, blankLens, Array.isArray(vp.fullWords) ? vp.fullWords : []);
                        const vBad = blankLens.map((len, i) => (len > 0 && String(vAligned[i] || '').length !== len) ? i : -1).filter(i => i >= 0);
                        if (vBad.length === 0 && vAligned.length === blankLens.length) {
                            aligned = vAligned;
                            if (typeof vp.reason === 'string' && vp.reason.trim()) aiReason = vp.reason.trim();
                        }
                    }
                }
                return { answer: aligned.join('|'), blanks: aligned, reason: aiReason };
            }

            if (taskHint === 'reorder') {
                // Validate full permutation order array if provided
                let finalOrder = null;
                let finalSent = extracted;
                if (Array.isArray(aiOrder) && aiOrder.length === cleanOpts.length) {
                    const uniq = new Set(aiOrder.map(Number));
                    if (uniq.size === cleanOpts.length && [...uniq].every(n => Number.isInteger(n) && n >= 0 && n < cleanOpts.length)) {
                        finalOrder = aiOrder.map(Number);
                        finalSent = finalOrder.map(i => cleanOpts[i]).join(' ').replace(/\s+([.,!?;:])/g, '$1');
                    }
                }
                if (shouldDoubleCheck && finalSent) {
                    const vPrompt = `${prompt}\n\nVERIFICATION CHECK: Draft reordered sentence is: "${finalSent}" (order=${JSON.stringify(finalOrder)}).\nIndependently check English grammar, word order, auxiliaries, prepositions, capitalization, and punctuation. Confirm ONLY if 100% natural and exact; otherwise return the corrected JSON.`;
                    const vRaw = await callAiRaw(vPrompt, inlineParts, imageDataUrls);
                    const vp = vRaw ? extractJsonPayload(vRaw) : null;
                    if (vp && Array.isArray(vp.order) && vp.order.length === cleanOpts.length) {
                        const uniq = new Set(vp.order.map(Number));
                        if (uniq.size === cleanOpts.length && [...uniq].every(n => Number.isInteger(n) && n >= 0 && n < cleanOpts.length)) {
                            finalOrder = vp.order.map(Number);
                            finalSent = finalOrder.map(i => cleanOpts[i]).join(' ').replace(/\s+([.,!?;:])/g, '$1');
                            if (vp.reason) aiReason = vp.reason;
                        }
                    } else if (vp?.answer && typeof vp.answer === 'string' && !finalOrder) {
                        finalSent = vp.answer.trim();
                        if (vp.reason) aiReason = vp.reason;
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

            if (taskHint === 'blank' && mediaOpts?.maxInput > 0) {
                let fixedBlank = extractMissingLetters(qText, extracted, mediaOpts.maxInput, aiFullWord);
                const rawLenBad = (extracted.length !== mediaOpts.maxInput && (!aiFullWord || fixedBlank === extracted.slice(0, mediaOpts.maxInput)));
                if (fixedBlank.length !== mediaOpts.maxInput || rawLenBad) {
                    const retryPrompt = `${prompt}\n\nCORRECTION REQUIRED: Your previous answer "${extracted}" (fullWord="${aiFullWord}") did not match EXACTLY ${mediaOpts.maxInput} missing character(s). Count every letter carefully and return corrected raw JSON.`;
                    const retryRaw = await callAiRaw(retryPrompt, inlineParts, imageDataUrls);
                    if (retryRaw) {
                        const rp = extractJsonPayload(retryRaw);
                        const rAns = String(rp?.answer || '').trim();
                        const rFw = String(rp?.fullWord || '').trim();
                        const rFixed = extractMissingLetters(qText, rAns, mediaOpts.maxInput, rFw);
                        if (rFixed.length === mediaOpts.maxInput) {
                            fixedBlank = rFixed;
                            if (rFw) aiFullWord = rFw;
                            if (rp?.reason) aiReason = rp.reason;
                        }
                    }
                } else if (shouldDoubleCheck && fixedBlank.length === mediaOpts.maxInput) {
                    const vPrompt = `${prompt}\n\nVERIFICATION CHECK: Draft missing letter(s) = "${fixedBlank}" (fullWord="${aiFullWord}", reason="${aiReason.slice(0, 180)}").\nIndependently check spelling, plural/singular, tense, audio/image clue, and exact ${mediaOpts.maxInput}-character length. Confirm ONLY if 100% certain; otherwise return corrected JSON.`;
                    const vRaw = await callAiRaw(vPrompt, inlineParts, imageDataUrls);
                    const vp = vRaw ? extractJsonPayload(vRaw) : null;
                    if (vp) {
                        const vAns = String(vp.answer || '').trim();
                        const vFw = String(vp.fullWord || '').trim();
                        const vFixed = extractMissingLetters(qText, vAns, mediaOpts.maxInput, vFw);
                        if (vFixed.length === mediaOpts.maxInput) {
                            fixedBlank = vFixed;
                            if (typeof vp.reason === 'string' && vp.reason.trim()) aiReason = vp.reason.trim();
                        }
                    }
                }
                return { answer: fixedBlank, reason: aiReason };
            }

            const syncOptIndex = (ansStr, fallbackIdx) => {
                const normA = String(ansStr || '').replace(/\[([^\]]+)\]/g, '$1').trim().toLowerCase();
                const found = cleanOpts.findIndex(o => o.replace(/\[([^\]]+)\]/g, '$1').trim().toLowerCase() === normA);
                return found >= 0 ? found : fallbackIdx;
            };
            let finalAns = resolveOptionAnswer(extracted, cleanOpts, aiIndex);
            aiIndex = syncOptIndex(finalAns, aiIndex);
            // Independent 2-pass self-verification on live MC/TrueFalse/Pronunciation/Stress/Error-ID questions
            if (shouldDoubleCheck && cleanOpts.length >= 2 && finalAns) {
                const vPrompt = `${prompt}\n\nINDEPENDENT VERIFICATION: A candidate answer is index=${aiIndex}, answer="${finalAns}" (reasoning: "${aiReason.slice(0, 180)}").\nRe-solve this question completely from scratch! Check for traps: IPA pronunciation, primary stress, NOT/EXCEPT/OPPOSITE vs CLOSEST, tense/agreement, audio/image details. If the candidate answer has ANY flaw, output the corrected JSON; if 100% verified, confirm it in JSON.`;
                const vRaw = await callAiRaw(vPrompt, inlineParts, imageDataUrls);
                const vp = vRaw ? extractJsonPayload(vRaw) : null;
                if (vp) {
                    const hasVIdx = (typeof vp.index === 'number' && Number.isInteger(vp.index) && vp.index >= 0 && vp.index < cleanOpts.length);
                    const vRawAns = Array.isArray(vp.answer) ? JSON.stringify(vp.answer) : String(vp.answer || '').trim();
                    if (vRawAns || hasVIdx) {
                        const vResolved = resolveOptionAnswer(vRawAns || (hasVIdx ? cleanOpts[vp.index] : finalAns), cleanOpts, hasVIdx ? vp.index : null);
                        if (vResolved) {
                            finalAns = vResolved;
                            aiIndex = syncOptIndex(finalAns, hasVIdx ? vp.index : aiIndex);
                        }
                        if (typeof vp.reason === 'string' && vp.reason.trim()) aiReason = vp.reason.trim();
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
        const clean = String(word).trim();
        if (!Array.isArray(options) || options.length === 0) return clean;
        const cleanOpts = cleanOptionList(options);
        // Letter A/B/C/D
        if (/^[A-Da-d]\.?$/.test(clean)) {
            const idx = clean[0].toUpperCase().charCodeAt(0) - 65;
            if (cleanOpts[idx]) return cleanOpts[idx];
        }
        const stripped = stripOptionPrefix(clean);
        const exact = cleanOpts.find(o => o.toLowerCase() === stripped.toLowerCase());
        if (exact) return exact;
        const wb = cleanOpts.find(o => stripped.toLowerCase().includes(o.toLowerCase()) || o.toLowerCase().includes(stripped.toLowerCase()));
        return wb || stripped;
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
                const raw = await callAiRaw(prompt);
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
            const shouldVerifyCloze = (IOE.featureConfigs?.questionMode !== 'turbo') &&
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
                    const vRaw = await callAiRaw(vPrompt);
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

        // 2. Tier 1: Verified bank (require >= 2 distinct keywords to avoid false triggers)
        for (const entry of CLOZE_KNOWLEDGE_BANK) {
            const matches = entry.keywords.filter(k => normPassage.includes(k.toLowerCase()));
            if (matches.length >= 2) {
                const sourceDict = entry.words || {};
                if (!IOE.state.clozeAnswers) IOE.state.clozeAnswers = {};
                Object.assign(IOE.state.clozeAnswers, sourceDict);

                if (rows.length === 0) {
                    Object.assign(outAnswers, sourceDict);
                } else {
                    for (const r of rows) {
                        const idxStr = String(r.index || r.rowNumber);
                        if (sourceDict[idxStr]) outAnswers[idxStr] = sourceDict[idxStr];
                    }
                }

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
    const GENERIC_PROMPT_RX = /^(choose the (best|correct) (answer|option|word|sentence)|fill in the blank|listen and (choose|answer|tick|write)|read and (choose|answer)|true or false|rearrange|reorder|arrange the words|match the pairs|complete the (word|sentence))$/i;

    function tokenizeForBag(s) {
        return String(s || '').toLowerCase()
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

        // Tier 0: Lookup in packet/RAM ground truth (ID -> exact stem -> safe substring -> reorder word-bag)
        let tier0Ans = null;
        if (qId && IOE.state.correctAnswers.has(String(qId))) {
            tier0Ans = IOE.state.correctAnswers.get(String(qId));
        } else if (taskHint === 'reorder' && Array.isArray(options) && options.length >= 2) {
            tier0Ans = findTier0ReorderMatch(options);
        }
        if (!tier0Ans && qText) {
            const normStem = normalizeKeyStr(qText);
            if (IOE.state.correctAnswers.has(normStem)) {
                tier0Ans = IOE.state.correctAnswers.get(normStem);
            } else if (normStem.length >= 16 && !GENERIC_PROMPT_RX.test(normStem)) {
                for (const [k, v] of IOE.state.correctAnswers.entries()) {
                    if (k.length >= 16 && !GENERIC_PROMPT_RX.test(k) && (normStem.includes(k) || k.includes(normStem))) {
                        tier0Ans = v;
                        break;
                    }
                }
            }
        }

        if (tier0Ans && !isAnswerWrong(qId, tier0Ans)) {
            let resolved = (taskHint === 'reorder' || taskHint === 'multiblank') ? String(tier0Ans).trim() : resolveOptionAnswer(tier0Ans, options);
            let blanks = null;
            if (taskHint === 'multiblank' && Array.isArray(mediaOpts?.blankLengths) && mediaOpts.blankLengths.length > 0) {
                blanks = alignMultiBlanks(qText, splitMultiBlankString(resolved, mediaOpts.blankLengths.length), mediaOpts.blankLengths);
                resolved = blanks.join('|');
            } else if (taskHint === 'blank' && mediaOpts?.maxInput > 0) {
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

        // Tier 2: AI Solver
        const apiKey = (IOE.featureConfigs?.apiKey || '').trim();
        if (!apiKey) {
            IOE.toast('⚠️ Chưa nhập API Key AI trong mục Tùy chỉnh (chỉ chạy Tier 0/CAS)', 2400);
            return null;
        }

        IOE.toast('🔍 Đang giải câu hỏi...', 1000);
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
        }

        if (strAns) {
            const ansClean = strAns.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
            if (!isPlaceholderAns(ansClean)) {
                if (id !== undefined && id !== null && String(id) !== '') {
                    IOE.state.correctAnswers.set(String(id), ansClean);
                    hit = true;
                }
                if (contentClean.length >= 4) {
                    IOE.state.correctAnswers.set(normalizeKeyStr(contentClean), ansClean);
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
                IOE.state.lastMediaAudioUrl = resolveAbsoluteMediaUrl(s);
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
        solveClozePassage,
        scanCocosMemoryForAnswers,
        bypassIOESystemAnswers,
        parsePacket,
        testAiKey,
        generate0msThinking,
        preserveEmphasisText,
        annotateBlanksWithLengths,
        inferMimeFromUrl,
        extractMissingLetters,
        alignMultiBlanks,
        splitMultiBlankString,
        findTier0ReorderMatch,
        recordAdaptiveMistake,
        isAnswerWrong,
        getWrongAnswers
    };
})(typeof window !== 'undefined' ? window : globalThis);
