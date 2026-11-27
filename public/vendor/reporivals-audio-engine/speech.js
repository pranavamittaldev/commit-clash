// Vendored from github.com/anmxlarxra1/reporivals-audio-engine (src/audio-engine/speech.ts),
// commit 4ff558b5219c7da403eb60f78d20bfebdc05af8c, converted from TypeScript with node:module stripTypeScriptTypes.
// Not modified otherwise. See ./SOURCE.md.
const PRIORITY = {
    low: 0,
    normal: 1,
    high: 2,
    critical: 3
};
const STALE_MS = {
    low: 3500,
    normal: 6000,
    high: 15000,
    critical: 30000
};
const MAX_QUEUE = 4;
export const DEFAULT_PROFILES = {
    announcer: {
        rate: 1.0,
        pitch: 1.08,
        volume: 1
    },
    warriorA: {
        rate: 1.06,
        pitch: 1.22,
        volume: 1
    },
    warriorB: {
        rate: 0.94,
        pitch: 0.9,
        volume: 1
    }
};
const PREFERRED = {
    announcer: [
        "Evan",
        "Nathan",
        "Tom",
        "Daniel",
        "Aaron",
        "Microsoft Andrew",
        "Microsoft Guy",
        "Microsoft Davis",
        "Google UK English Male",
        "Alex"
    ],
    warriorA: [
        "Ava",
        "Zoe",
        "Samantha",
        "Allison",
        "Microsoft Ana",
        "Microsoft Jenny",
        "Microsoft Aria",
        "Google US English",
        "Susan"
    ],
    warriorB: [
        "Oliver",
        "Arthur",
        "Malcolm",
        "Lee",
        "Rishi",
        "Microsoft Christopher",
        "Microsoft Ryan",
        "Microsoft Brian",
        "Google UK English Male",
        "Karen",
        "Moira"
    ]
};
const NOVELTY = /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|good news|hysterical|jester|junior|kathy|organ|pipe organ|princess|ralph|fred|superstar|trinoids|whisper|wobble|zarvox|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley)\b/i;
function quality(v) {
    const n = v.name.toLowerCase();
    let q = 0;
    if (n.includes("premium")) q += 40;
    else if (n.includes("enhanced")) q += 30;
    if (n.includes("natural") || n.includes("neural") || n.includes("online")) q += 30;
    if (n.startsWith("google")) q += 12;
    if (/^en[-_](us|gb|au|ie|ca)/i.test(v.lang)) q += 4;
    return q;
}
function synth() {
    try {
        const s = globalThis.speechSynthesis;
        return s && typeof globalThis.SpeechSynthesisUtterance === "function" ? s : null;
    } catch  {
        return null;
    }
}
export class SpeechManager {
    profiles = {
        announcer: {
            ...DEFAULT_PROFILES.announcer
        },
        warriorA: {
            ...DEFAULT_PROFILES.warriorA
        },
        warriorB: {
            ...DEFAULT_PROFILES.warriorB
        }
    };
    volume = 1;
    onSpeakingChange;
    onLog;
    queue = [];
    current = null;
    nextId = 1;
    voices = [];
    assigned = {};
    watchdog = null;
    startTimer = null;
    listening = false;
    handleVoices = ()=>this.loadVoices();
    get supported() {
        return synth() !== null;
    }
    get speaking() {
        return this.current !== null;
    }
    get queueLength() {
        return this.queue.length;
    }
    init() {
        const s = synth();
        if (!s) return;
        this.loadVoices();
        if (!this.listening) {
            try {
                s.addEventListener?.("voiceschanged", this.handleVoices);
                this.listening = true;
            } catch  {}
        }
    }
    getVoices() {
        return this.voices;
    }
    setVoice(speaker, voiceName) {
        this.profiles[speaker].voiceName = voiceName;
        delete this.assigned[speaker];
    }
    setProfile(speaker, profile) {
        this.profiles[speaker] = {
            ...this.profiles[speaker],
            ...profile
        };
        if ("voiceName" in profile || "lang" in profile) delete this.assigned[speaker];
    }
    getAssignedVoice(speaker) {
        return this.pickVoice(speaker)?.name ?? null;
    }
    speak(text, opts = {}) {
        const clean = String(text ?? "").trim();
        if (!clean) return false;
        const s = synth();
        if (!s) {
            this.onLog?.(`[speech unsupported] ${clean}`);
            return false;
        }
        if (this.volume <= 0) return false;
        const priorityName = opts.priority ?? "normal";
        const item = {
            id: this.nextId++,
            text: clean,
            opts,
            priority: PRIORITY[priorityName],
            priorityName,
            queuedAt: Date.now()
        };
        const interrupt = opts.interrupt === true || priorityName === "critical" || this.current !== null && item.priority >= PRIORITY.high && item.priority > this.current.priority;
        if (interrupt) {
            this.queue = this.queue.filter((q)=>q.priority > item.priority && opts.interrupt !== true);
            this.cancelCurrent();
        }
        const idx = this.queue.findIndex((q)=>q.priority < item.priority);
        if (idx === -1) this.queue.push(item);
        else this.queue.splice(idx, 0, item);
        while(this.queue.length > MAX_QUEUE){
            let worst = 0;
            for(let i = 1; i < this.queue.length; i++){
                if (this.queue[i].priority < this.queue[worst].priority) worst = i;
            }
            this.queue.splice(worst, 1);
        }
        this.pump(interrupt ? 60 : 0);
        return true;
    }
    cancel() {
        this.queue = [];
        this.cancelCurrent();
    }
    dispose() {
        this.cancel();
        const s = synth();
        if (s && this.listening) {
            try {
                s.removeEventListener?.("voiceschanged", this.handleVoices);
            } catch  {}
        }
        this.listening = false;
    }
    loadVoices() {
        const s = synth();
        if (!s) return;
        try {
            this.voices = s.getVoices() ?? [];
        } catch  {
            this.voices = [];
        }
        this.assigned = {};
    }
    pickVoice(speaker) {
        if (speaker in this.assigned) return this.assigned[speaker] ?? null;
        if (!this.voices.length) this.loadVoices();
        const voices = this.voices;
        if (!voices.length) return null;
        const profile = this.profiles[speaker];
        const lang = (profile.lang ?? "en").toLowerCase();
        const english = voices.filter((v)=>v.lang?.toLowerCase().startsWith(lang));
        const pool = english.length ? english : voices;
        const find = (name)=>pool.find((v)=>v.name.toLowerCase().includes(name.toLowerCase()));
        let voice;
        if (profile.voiceName) voice = voices.find((v)=>v.name === profile.voiceName) ?? find(profile.voiceName);
        if (!voice) {
            const order = [
                "announcer",
                "warriorA",
                "warriorB"
            ];
            for (const other of order.slice(0, order.indexOf(speaker)))if (!(other in this.assigned)) this.pickVoice(other);
            const taken = new Set(Object.keys(this.assigned).map((k)=>this.assigned[k]?.name).filter(Boolean));
            const prefs = PREFERRED[speaker].map((x)=>x.toLowerCase());
            const candidates = pool.filter((v)=>!NOVELTY.test(v.name) && !taken.has(v.name));
            let best = -Infinity;
            for (const v of candidates){
                const name = v.name.toLowerCase();
                const idx = prefs.findIndex((p)=>name === p || name.startsWith(p + " ") || name.includes(p));
                const score = idx >= 0 ? quality(v) + 30 - idx : quality(v) / 2;
                if (score > best) {
                    best = score;
                    voice = v;
                }
            }
            if (!voice) voice = pool.find((v)=>!NOVELTY.test(v.name)) ?? pool[order.indexOf(speaker) % pool.length];
        }
        this.assigned[speaker] = voice ?? null;
        return voice ?? null;
    }
    cancelCurrent() {
        this.clearTimers();
        const wasSpeaking = this.current !== null;
        this.current = null;
        const s = synth();
        try {
            s?.cancel();
        } catch  {}
        if (wasSpeaking && this.queue.length === 0) this.onSpeakingChange?.(false);
    }
    clearTimers() {
        if (this.watchdog) clearTimeout(this.watchdog);
        if (this.startTimer) clearTimeout(this.startTimer);
        this.watchdog = null;
        this.startTimer = null;
    }
    pump(delay = 0) {
        if (this.current || this.startTimer) return;
        if (delay > 0) {
            this.startTimer = setTimeout(()=>{
                this.startTimer = null;
                this.pump();
            }, delay);
            return;
        }
        const s = synth();
        if (!s) return;
        let item;
        const now = Date.now();
        while(item = this.queue.shift()){
            if (now - item.queuedAt <= STALE_MS[item.priorityName]) break;
            this.onLog?.(`[speech skipped: outdated] ${item.text}`);
        }
        if (!item) {
            this.onSpeakingChange?.(false);
            return;
        }
        const speaker = item.opts.speaker ?? "announcer";
        const profile = this.profiles[speaker] ?? this.profiles.announcer;
        const Utter = globalThis.SpeechSynthesisUtterance;
        const u = new Utter(item.text);
        const voice = item.opts.voiceName ? this.voices.find((v)=>v.name.toLowerCase().includes(item.opts.voiceName.toLowerCase())) ?? null : this.pickVoice(speaker);
        if (voice) {
            u.voice = voice;
            u.lang = voice.lang;
        }
        const jitter = ()=>1 + (Math.random() - 0.5) * 0.04;
        u.rate = clamp(item.opts.rate ?? profile.rate * jitter(), 0.1, 3);
        u.pitch = clamp(item.opts.pitch ?? profile.pitch * jitter(), 0, 2);
        u.volume = clamp((item.opts.volume ?? profile.volume) * this.volume, 0, 1);
        const active = item;
        this.current = active;
        const done = ()=>{
            if (this.current !== active) return;
            this.clearTimers();
            this.current = null;
            this.pump();
        };
        u.onend = done;
        u.onerror = done;
        const est = 2500 + item.text.length * 110 / u.rate;
        this.watchdog = setTimeout(()=>{
            if (this.current === active) {
                this.onLog?.("[speech watchdog] forcing next line");
                try {
                    s.cancel();
                } catch  {}
                done();
            }
        }, est);
        this.onLog?.(`[speech:${speaker}] ${item.text}`);
        this.onSpeakingChange?.(true);
        try {
            if (s.paused) s.resume();
            s.speak(u);
        } catch (e) {
            this.onLog?.(`[speech error] ${String(e)}`);
            done();
        }
    }
}
function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
}


//# sourceURL=speech.ts