use core::cell::UnsafeCell;
use core::f32::consts::{FRAC_PI_2, TAU};

pub const BLOCK_SIZE: usize = 128;
pub const NOTE_COUNT: usize = 8;

const MAX_VOICES: usize = 28;
const NUM_PARTIALS: usize = 7;
const MIN_SAMPLE_RATE: f32 = 8_000.0;
const MAX_SAMPLE_RATE: f32 = 96_000.0;
const REF_SAMPLE_RATE: f32 = 44_100.0;
const DENORMAL_FLOOR: f32 = 1e-20;
const VOICE_STOP_THRESHOLD: f32 = 1e-5;

/// C5 major diatonic octave matching the eight tree bulbs from bottom to crown.
pub const NOTE_FREQUENCIES: [f32; NOTE_COUNT] = [
    523.25116, // C5
    587.3295,  // D5
    659.2551,  // E5
    698.4565,  // F5
    783.9909,  // G5
    880.0,     // A5
    987.7666,  // B5
    1046.5023, // C6
];

const PARTIAL_RATIOS: [f32; NUM_PARTIALS] = [1.0, 1.0011, 2.0018, 3.0075, 4.165, 5.41, 6.79];
const PARTIAL_GAINS: [f32; NUM_PARTIALS] = [0.68, 0.16, 0.29, 0.115, 0.052, 0.028, 0.02];
const PARTIAL_DECAY_SCALES: [f32; NUM_PARTIALS] = [1.0, 0.9, 0.56, 0.31, 0.16, 0.085, 0.035];

const COMB_L_44K: [usize; 4] = [1116, 1188, 1277, 1356];
const COMB_R_44K: [usize; 4] = [1139, 1211, 1300, 1379];
const ALLPASS_L_44K: [usize; 2] = [225, 556];
const ALLPASS_R_44K: [usize; 2] = [248, 579];

const MAX_COMB_LEN: usize = 3072;
const MAX_ALLPASS_LEN: usize = 1312;

#[derive(Clone, Copy)]
struct Voice {
    active: bool,
    delay_samples: u32,
    attack_pos: f32,
    attack_inc: f32,
    gain_l: f32,
    gain_r: f32,
    phases: [f32; NUM_PARTIALS],
    phase_incs: [f32; NUM_PARTIALS],
    amps: [f32; NUM_PARTIALS],
    decay_muls: [f32; NUM_PARTIALS],
    noise_amp: f32,
    noise_decay: f32,
    noise_prev: f32,
    highpass_noise: bool,
}

impl Voice {
    const fn inactive() -> Self {
        Self {
            active: false,
            delay_samples: 0,
            attack_pos: 0.0,
            attack_inc: 0.0,
            gain_l: 0.0,
            gain_r: 0.0,
            phases: [0.0; NUM_PARTIALS],
            phase_incs: [0.0; NUM_PARTIALS],
            amps: [0.0; NUM_PARTIALS],
            decay_muls: [0.0; NUM_PARTIALS],
            noise_amp: 0.0,
            noise_decay: 0.0,
            noise_prev: 0.0,
            highpass_noise: false,
        }
    }

    fn energy(&self) -> f32 {
        self.amps[0] + self.amps[2] + self.noise_amp
    }

    fn start_bell(
        &mut self,
        sample_rate: f32,
        freq: f32,
        velocity: f32,
        pan: f32,
        decay_factor: f32,
        delay_samples: u32,
        noise_level: f32,
    ) {
        let clamped_vel = velocity.clamp(0.05, 1.0);
        let angle = (pan.clamp(-0.6, 0.6) + 1.0) * 0.5 * FRAC_PI_2;
        let base_tau = 1.08 * (NOTE_FREQUENCIES[0] / freq).powf(0.58) * decay_factor;
        let nyquist = sample_rate * 0.46;

        self.active = true;
        self.delay_samples = delay_samples;
        self.attack_pos = 0.0;
        self.attack_inc = 1.0 / (0.0022 * sample_rate).max(1.0);
        self.gain_l = angle.cos() * clamped_vel * 0.42;
        self.gain_r = angle.sin() * clamped_vel * 0.42;

        for i in 0..NUM_PARTIALS {
            let partial_freq = freq * PARTIAL_RATIOS[i];
            self.phases[i] = 0.0;
            if partial_freq < nyquist {
                let tau = (base_tau * PARTIAL_DECAY_SCALES[i]).max(0.018);
                self.phase_incs[i] = partial_freq / sample_rate;
                self.amps[i] = PARTIAL_GAINS[i];
                self.decay_muls[i] = (-1.0 / (tau * sample_rate)).exp();
            } else {
                self.phase_incs[i] = 0.0;
                self.amps[i] = 0.0;
                self.decay_muls[i] = 0.0;
            }
        }

        self.noise_amp = noise_level;
        self.noise_decay = (-1.0 / (0.0032 * sample_rate)).exp();
        self.noise_prev = 0.0;
        self.highpass_noise = true;
    }

    fn start_wood_tap(&mut self, sample_rate: f32, base_freq: f32) {
        let angle = 0.5 * FRAC_PI_2;
        let ratios = [1.0, 2.76, 4.92];
        let gains = [0.72, 0.24, 0.09];
        let taus = [0.062, 0.026, 0.012];

        self.active = true;
        self.delay_samples = 0;
        self.attack_pos = 0.0;
        self.attack_inc = 1.0 / (0.0012 * sample_rate).max(1.0);
        self.gain_l = angle.cos() * 0.28;
        self.gain_r = angle.sin() * 0.28;

        for i in 0..NUM_PARTIALS {
            self.phases[i] = 0.0;
            if i < ratios.len() {
                self.phase_incs[i] = (base_freq * ratios[i]) / sample_rate;
                self.amps[i] = gains[i];
                self.decay_muls[i] = (-1.0 / (taus[i] * sample_rate)).exp();
            } else {
                self.phase_incs[i] = 0.0;
                self.amps[i] = 0.0;
                self.decay_muls[i] = 0.0;
            }
        }

        self.noise_amp = 0.22;
        self.noise_decay = (-1.0 / (0.009 * sample_rate)).exp();
        self.noise_prev = 0.0;
        self.highpass_noise = false;
    }

    fn next_sample(&mut self, white_noise: f32) -> (f32, f32) {
        if !self.active {
            return (0.0, 0.0);
        }
        if self.delay_samples > 0 {
            self.delay_samples -= 1;
            return (0.0, 0.0);
        }

        let mut sum = 0.0;
        let mut peak_amp = self.noise_amp;

        for i in 0..NUM_PARTIALS {
            let amp = self.amps[i];
            if amp > VOICE_STOP_THRESHOLD {
                sum += (self.phases[i] * TAU).sin() * amp;
                let next_phase = self.phases[i] + self.phase_incs[i];
                self.phases[i] = if next_phase >= 1.0 {
                    next_phase - 1.0
                } else {
                    next_phase
                };
                let next_amp = amp * self.decay_muls[i];
                self.amps[i] = next_amp;
                if next_amp > peak_amp {
                    peak_amp = next_amp;
                }
            } else {
                self.amps[i] = 0.0;
            }
        }

        if self.noise_amp > VOICE_STOP_THRESHOLD {
            let shaped = if self.highpass_noise {
                (white_noise - self.noise_prev) * 0.5
            } else {
                (white_noise + self.noise_prev) * 0.5
            };
            self.noise_prev = white_noise;
            sum += shaped * self.noise_amp;
            self.noise_amp *= self.noise_decay;
        } else {
            self.noise_amp = 0.0;
        }

        let env = if self.attack_pos < 1.0 {
            self.attack_pos = (self.attack_pos + self.attack_inc).min(1.0);
            self.attack_pos * (2.0 - self.attack_pos)
        } else {
            1.0
        };

        if peak_amp <= VOICE_STOP_THRESHOLD {
            self.active = false;
        }

        let sample = sum * env;
        (sample * self.gain_l, sample * self.gain_r)
    }
}

struct CombFilter {
    buf: [f32; MAX_COMB_LEN],
    len: usize,
    index: usize,
    filter_store: f32,
}

impl CombFilter {
    const fn new(len: usize) -> Self {
        Self {
            buf: [0.0; MAX_COMB_LEN],
            len,
            index: 0,
            filter_store: 0.0,
        }
    }

    fn reset(&mut self, len: usize) {
        self.len = len.clamp(16, MAX_COMB_LEN);
        self.index = 0;
        self.filter_store = 0.0;
        self.buf[..self.len].fill(0.0);
    }

    fn process(&mut self, input: f32, feedback: f32, damp: f32) -> f32 {
        let output = flush_denormal(self.buf[self.index]);
        self.filter_store = flush_denormal(output * (1.0 - damp) + self.filter_store * damp);
        self.buf[self.index] = flush_denormal(input + self.filter_store * feedback);
        self.index += 1;
        if self.index >= self.len {
            self.index = 0;
        }
        output
    }
}

struct AllpassFilter {
    buf: [f32; MAX_ALLPASS_LEN],
    len: usize,
    index: usize,
}

impl AllpassFilter {
    const fn new(len: usize) -> Self {
        Self {
            buf: [0.0; MAX_ALLPASS_LEN],
            len,
            index: 0,
        }
    }

    fn reset(&mut self, len: usize) {
        self.len = len.clamp(8, MAX_ALLPASS_LEN);
        self.index = 0;
        self.buf[..self.len].fill(0.0);
    }

    fn process(&mut self, input: f32) -> f32 {
        let buffered = flush_denormal(self.buf[self.index]);
        let output = buffered - input;
        self.buf[self.index] = flush_denormal(input + buffered * 0.5);
        self.index += 1;
        if self.index >= self.len {
            self.index = 0;
        }
        output
    }
}

struct StereoReverb {
    combs_l: [CombFilter; 4],
    combs_r: [CombFilter; 4],
    allpass_l: [AllpassFilter; 2],
    allpass_r: [AllpassFilter; 2],
}

impl StereoReverb {
    const fn new() -> Self {
        Self {
            combs_l: [
                CombFilter::new(0),
                CombFilter::new(0),
                CombFilter::new(0),
                CombFilter::new(0),
            ],
            combs_r: [
                CombFilter::new(0),
                CombFilter::new(0),
                CombFilter::new(0),
                CombFilter::new(0),
            ],
            allpass_l: [AllpassFilter::new(0), AllpassFilter::new(0)],
            allpass_r: [AllpassFilter::new(0), AllpassFilter::new(0)],
        }
    }

    fn reset(&mut self, sample_rate: f32) {
        let scale = sample_rate / REF_SAMPLE_RATE;
        for i in 0..4 {
            self.combs_l[i].reset(((COMB_L_44K[i] as f32) * scale).round() as usize);
            self.combs_r[i].reset(((COMB_R_44K[i] as f32) * scale).round() as usize);
        }
        for i in 0..2 {
            self.allpass_l[i].reset(((ALLPASS_L_44K[i] as f32) * scale).round() as usize);
            self.allpass_r[i].reset(((ALLPASS_R_44K[i] as f32) * scale).round() as usize);
        }
    }

    fn process(&mut self, in_l: f32, in_r: f32) -> (f32, f32) {
        let mono_send = (in_l + in_r) * 0.22;
        let feedback = 0.78;
        let damp = 0.38;

        let mut wet_l = 0.0;
        let mut wet_r = 0.0;
        for i in 0..4 {
            wet_l += self.combs_l[i].process(mono_send + in_l * 0.08, feedback, damp);
            wet_r += self.combs_r[i].process(mono_send + in_r * 0.08, feedback, damp);
        }

        for i in 0..2 {
            wet_l = self.allpass_l[i].process(wet_l);
            wet_r = self.allpass_r[i].process(wet_r);
        }

        (wet_l * 0.24, wet_r * 0.24)
    }
}

pub struct BellEngine {
    sample_rate: f32,
    rng_state: u32,
    voices: [Voice; MAX_VOICES],
    reverb: StereoReverb,
    out_left: [f32; BLOCK_SIZE],
    out_right: [f32; BLOCK_SIZE],
}

impl BellEngine {
    pub const fn new() -> Self {
        Self {
            sample_rate: 0.0,
            rng_state: 0,
            voices: [Voice::inactive(); MAX_VOICES],
            reverb: StereoReverb::new(),
            out_left: [0.0; BLOCK_SIZE],
            out_right: [0.0; BLOCK_SIZE],
        }
    }

    pub fn init(&mut self, sample_rate: f32) {
        let rate = if sample_rate.is_finite() {
            sample_rate.clamp(MIN_SAMPLE_RATE, MAX_SAMPLE_RATE)
        } else {
            48_000.0
        };
        self.sample_rate = rate;
        self.rng_state = 0x2026_1225;
        for voice in &mut self.voices {
            *voice = Voice::inactive();
        }
        self.reverb.reset(rate);
        self.out_left.fill(0.0);
        self.out_right.fill(0.0);
    }

    pub fn trigger_bell(&mut self, note_index: usize, velocity: f32, pan: f32) {
        if note_index >= NOTE_COUNT {
            return;
        }
        let cents = self.next_bipolar() * 2.4;
        let detune = 2.0_f32.powf(cents / 1200.0);
        let freq = NOTE_FREQUENCIES[note_index] * detune;
        let sr = self.sample_rate;
        let slot = self.allocate_voice();
        slot.start_bell(sr, freq, velocity, pan, 1.0, 0, 0.085);
    }

    pub fn trigger_star(&mut self) {
        let chord = [
            (1046.5023_f32, 0.0_f32, 0.30_f32, -0.22_f32),
            (1318.5103, 0.052, 0.26, -0.07),
            (1567.9817, 0.108, 0.24, 0.08),
            (1975.5332, 0.168, 0.20, 0.24),
        ];
        let sr = self.sample_rate;
        for (freq, delay_sec, velocity, pan) in chord {
            let delay = (delay_sec * sr).round() as u32;
            let slot = self.allocate_voice();
            slot.start_bell(sr, freq, velocity, pan, 1.15, delay, 0.05);
        }
    }

    pub fn trigger_wood_tap(&mut self, step: u32) {
        let pitches = [186.0_f32, 224.0, 272.0];
        let freq = pitches[(step as usize).min(pitches.len() - 1)];
        let sr = self.sample_rate;
        let slot = self.allocate_voice();
        slot.start_wood_tap(sr, freq);
    }

    pub fn trigger_snowman(&mut self) {
        let sparkle = [
            (1567.9817_f32, 0.0_f32, 0.36_f32),
            (1760.0, 0.064, 0.34),
            (2093.0045, 0.128, 0.38),
        ];
        let sr = self.sample_rate;
        for (freq, delay_sec, velocity) in sparkle {
            let delay = (delay_sec * sr).round() as u32;
            let slot = self.allocate_voice();
            slot.start_bell(sr, freq, velocity, 0.28, 0.85, delay, 0.14);
        }
    }

    pub fn render(&mut self, frames: usize) -> usize {
        let count = frames.min(BLOCK_SIZE);
        for i in 0..count {
            let mut dry_l = 0.0;
            let mut dry_r = 0.0;
            let noise = self.next_bipolar();

            for voice in &mut self.voices {
                if voice.active {
                    let (vl, vr) = voice.next_sample(noise);
                    dry_l += vl;
                    dry_r += vr;
                }
            }

            let (wet_l, wet_r) = self.reverb.process(dry_l, dry_r);
            self.out_left[i] = soft_limit(dry_l * 0.88 + wet_l);
            self.out_right[i] = soft_limit(dry_r * 0.88 + wet_r);
        }
        count
    }

    fn allocate_voice(&mut self) -> &mut Voice {
        if let Some(pos) = self.voices.iter().position(|v| !v.active) {
            return &mut self.voices[pos];
        }
        let mut quietest_idx = 0;
        let mut lowest_energy = f32::INFINITY;
        for (i, voice) in self.voices.iter().enumerate() {
            if voice.delay_samples == 0 {
                let energy = voice.energy();
                if energy < lowest_energy {
                    lowest_energy = energy;
                    quietest_idx = i;
                }
            }
        }
        &mut self.voices[quietest_idx]
    }

    fn next_bipolar(&mut self) -> f32 {
        let mut x = self.rng_state;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.rng_state = x;
        ((x >> 8) as f32) * (2.0 / 16_777_216.0) - 1.0
    }
}

#[inline]
fn flush_denormal(value: f32) -> f32 {
    if value.abs() < DENORMAL_FLOOR {
        0.0
    } else {
        value
    }
}

#[inline]
fn soft_limit(value: f32) -> f32 {
    (value * 0.92).tanh()
}

struct GlobalEngine(UnsafeCell<BellEngine>);

// WebAssembly exports execute on a single thread inside the module instance.
unsafe impl Sync for GlobalEngine {}

static ENGINE: GlobalEngine = GlobalEngine(UnsafeCell::new(BellEngine::new()));

#[inline]
fn engine_mut() -> &'static mut BellEngine {
    // SAFETY: exported functions do not re-enter and each Wasm instance is single-threaded.
    unsafe { &mut *ENGINE.0.get() }
}

#[no_mangle]
pub extern "C" fn synth_init(sample_rate: f32) {
    engine_mut().init(sample_rate);
}

#[no_mangle]
pub extern "C" fn synth_trigger_bell(note_index: u32, velocity: f32, pan: f32) {
    engine_mut().trigger_bell(note_index as usize, velocity, pan);
}

#[no_mangle]
pub extern "C" fn synth_trigger_star() {
    engine_mut().trigger_star();
}

#[no_mangle]
pub extern "C" fn synth_trigger_wood_tap(step: u32) {
    engine_mut().trigger_wood_tap(step);
}

#[no_mangle]
pub extern "C" fn synth_trigger_snowman() {
    engine_mut().trigger_snowman();
}

#[no_mangle]
pub extern "C" fn synth_render(frames: u32) -> u32 {
    engine_mut().render(frames as usize) as u32
}

#[no_mangle]
pub extern "C" fn synth_out_left_ptr() -> *const f32 {
    engine_mut().out_left.as_ptr()
}

#[no_mangle]
pub extern "C" fn synth_out_right_ptr() -> *const f32 {
    engine_mut().out_right.as_ptr()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn peak_over_blocks(engine: &mut BellEngine, blocks: usize) -> f32 {
        let mut peak = 0.0_f32;
        for _ in 0..blocks {
            let rendered = engine.render(BLOCK_SIZE);
            for i in 0..rendered {
                let l = engine.out_left[i];
                let r = engine.out_right[i];
                assert!(l.is_finite() && r.is_finite(), "non-finite sample produced");
                peak = peak.max(l.abs()).max(r.abs());
            }
        }
        peak
    }

    #[test]
    fn bell_rings_and_decays_cleanly() {
        let mut engine = BellEngine::new();
        engine.init(48_000.0);
        engine.trigger_bell(0, 0.9, 0.0);

        let attack_peak = peak_over_blocks(&mut engine, 40);
        assert!(attack_peak > 0.15, "expected audible bell output, got {attack_peak}");

        // Skip ~5.5 seconds for bell + reverb tail to settle.
        let _ = peak_over_blocks(&mut engine, 2060);
        let tail_peak = peak_over_blocks(&mut engine, 20);
        assert!(tail_peak < 0.01, "expected decayed tail, got {tail_peak}");
    }

    #[test]
    fn stereo_pan_places_left_and_right_bulbs() {
        let mut engine = BellEngine::new();
        engine.init(48_000.0);
        engine.trigger_bell(1, 0.9, -0.5);

        let mut energy_l = 0.0_f32;
        let mut energy_r = 0.0_f32;
        for _ in 0..16 {
            engine.render(BLOCK_SIZE);
            for i in 0..BLOCK_SIZE {
                energy_l += engine.out_left[i] * engine.out_left[i];
                energy_r += engine.out_right[i] * engine.out_right[i];
            }
        }
        assert!(energy_l > energy_r * 1.6, "left energy {energy_l} should exceed right {energy_r}");
    }

    #[test]
    fn heavy_polyphony_stays_within_unit_headroom() {
        let mut engine = BellEngine::new();
        engine.init(44_100.0);
        for round in 0..4 {
            for note in 0..NOTE_COUNT {
                engine.trigger_bell(note, 1.0, (round as f32) * 0.1 - 0.15);
            }
        }
        engine.trigger_star();
        engine.trigger_snowman();
        engine.trigger_wood_tap(2);

        let peak = peak_over_blocks(&mut engine, 200);
        assert!(peak > 0.5 && peak <= 1.0, "unexpected polyphonic peak {peak}");
    }

    #[test]
    fn ignores_out_of_range_note_index() {
        let mut engine = BellEngine::new();
        engine.init(48_000.0);
        engine.trigger_bell(NOTE_COUNT, 1.0, 0.0);
        let peak = peak_over_blocks(&mut engine, 8);
        assert_eq!(peak, 0.0);
    }

    #[test]
    fn all_eight_notes_produce_audio_at_96khz() {
        for note in 0..NOTE_COUNT {
            let mut engine = BellEngine::new();
            engine.init(96_000.0);
            engine.trigger_bell(note, 0.85, 0.1);
            let peak = peak_over_blocks(&mut engine, 30);
            assert!(peak > 0.1, "note {note} was unexpectedly silent");
        }
    }
}
