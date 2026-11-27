// Vendored from github.com/anmxlarxra1/reporivals-audio-engine (src/audio-engine/music.ts),
// commit 4ff558b5219c7da403eb60f78d20bfebdc05af8c, converted from TypeScript with node:module stripTypeScriptTypes.
// Not modified otherwise. See ./SOURCE.md.
export class MusicPlayer {
    ctx;
    out;
    fade = null;
    timer = null;
    stopTimer = null;
    el = null;
    elSource = null;
    step = 0;
    nextTime = 0;
    constructor(ctx, out){
        this.ctx = ctx;
        this.out = out;
    }
    get playing() {
        return this.fade !== null;
    }
    start(url, fadeIn = 1.5) {
        this.stop(0);
        const ctx = this.ctx;
        const fade = ctx.createGain();
        fade.gain.setValueAtTime(0.0001, ctx.currentTime);
        fade.gain.exponentialRampToValueAtTime(1, ctx.currentTime + Math.max(0.05, fadeIn));
        fade.connect(this.out);
        this.fade = fade;
        if (url) {
            const el = new Audio(url);
            el.loop = true;
            el.crossOrigin = "anonymous";
            this.el = el;
            try {
                this.elSource = ctx.createMediaElementSource(el);
                this.elSource.connect(fade);
            } catch  {}
            el.play().catch(()=>{});
            return;
        }
        this.step = 0;
        this.nextTime = ctx.currentTime + 0.1;
        const tick = ()=>this.schedule();
        tick();
        this.timer = setInterval(tick, 50);
    }
    stop(fadeOut = 1.2) {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
        if (this.stopTimer) {
            clearTimeout(this.stopTimer);
            this.stopTimer = null;
        }
        const fade = this.fade;
        const el = this.el;
        const src = this.elSource;
        this.fade = null;
        this.el = null;
        this.elSource = null;
        if (!fade) return;
        const kill = ()=>{
            try {
                el?.pause();
                if (el) el.src = "";
                src?.disconnect();
                fade.disconnect();
            } catch  {}
        };
        if (fadeOut <= 0) return kill();
        const now = this.ctx.currentTime;
        fade.gain.cancelScheduledValues(now);
        fade.gain.setValueAtTime(Math.max(0.0001, fade.gain.value), now);
        fade.gain.exponentialRampToValueAtTime(0.0001, now + fadeOut);
        this.stopTimer = setTimeout(()=>{
            this.stopTimer = null;
            kill();
        }, fadeOut * 1000 + 100);
    }
    schedule() {
        const ctx = this.ctx;
        const out = this.fade;
        if (!out) return;
        const stepDur = 60 / 132 / 4;
        if (this.nextTime < ctx.currentTime - 0.2) this.nextTime = ctx.currentTime + 0.05;
        const roots = [
            45,
            41,
            43,
            40
        ];
        while(this.nextTime < ctx.currentTime + 0.25){
            const t = this.nextTime;
            const s = this.step % 16;
            const bar = Math.floor(this.step / 16) % roots.length;
            const root = roots[bar];
            if (s === 0 || s === 6 || s === 8 || s === 11) this.kick(t);
            if (s === 4 || s === 12) this.snare(t);
            if (s % 2 === 1) this.hat(t, s % 4 === 3 ? 0.05 : 0.03);
            const bassPattern = [
                0,
                0,
                12,
                0,
                0,
                0,
                12,
                0,
                0,
                0,
                12,
                0,
                0,
                7,
                12,
                10
            ];
            this.bass(t, midi(root + bassPattern[s]), stepDur * 0.9);
            if (s === 0) for (const iv of [
                12,
                15,
                19
            ])this.pad(t, midi(root + iv), stepDur * 16);
            this.nextTime += stepDur;
            this.step++;
        }
    }
    env(t, peak, dur, attack = 0.005) {
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(peak, t + attack);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        g.connect(this.fade);
        return g;
    }
    kick(t) {
        const o = this.ctx.createOscillator();
        o.frequency.setValueAtTime(130, t);
        o.frequency.exponentialRampToValueAtTime(42, t + 0.15);
        o.connect(this.env(t, 0.5, 0.25));
        o.start(t);
        o.stop(t + 0.3);
    }
    noiseHit(t, type, freq, peak, dur) {
        const ctx = this.ctx;
        const len = Math.floor(ctx.sampleRate * dur);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = buf.getChannelData(0);
        for(let i = 0; i < len; i++)d[i] = Math.random() * 2 - 1;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const f = ctx.createBiquadFilter();
        f.type = type;
        f.frequency.value = freq;
        src.connect(f).connect(this.env(t, peak, dur));
        src.start(t);
    }
    snare(t) {
        this.noiseHit(t, "bandpass", 1800, 0.25, 0.18);
        const o = this.ctx.createOscillator();
        o.type = "triangle";
        o.frequency.setValueAtTime(220, t);
        o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
        o.connect(this.env(t, 0.15, 0.1));
        o.start(t);
        o.stop(t + 0.12);
    }
    hat(t, peak) {
        this.noiseHit(t, "highpass", 7000, peak, 0.04);
    }
    bass(t, freq, dur) {
        const ctx = this.ctx;
        const o = ctx.createOscillator();
        o.type = "sawtooth";
        o.frequency.value = freq;
        const f = ctx.createBiquadFilter();
        f.type = "lowpass";
        f.Q.value = 6;
        f.frequency.setValueAtTime(1400, t);
        f.frequency.exponentialRampToValueAtTime(200, t + dur);
        o.connect(f).connect(this.env(t, 0.12, dur));
        o.start(t);
        o.stop(t + dur + 0.02);
    }
    pad(t, freq, dur) {
        const ctx = this.ctx;
        const o = ctx.createOscillator();
        o.type = "triangle";
        o.frequency.value = freq;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.035, t + 0.4);
        g.gain.setValueAtTime(0.035, t + dur - 0.3);
        g.gain.linearRampToValueAtTime(0.0001, t + dur);
        o.connect(g).connect(this.fade);
        o.start(t);
        o.stop(t + dur + 0.05);
    }
}
const midi = (n)=>440 * Math.pow(2, (n - 69) / 12);


//# sourceURL=music.ts