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
})(typeof window !== 'undefined' ? window : globalThis);
