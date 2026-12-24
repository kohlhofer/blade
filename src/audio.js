// Generative soundtrack: slow synth-brass harmony, a lonely lead, deep bass,
// rain, engine, thunder. Everything is synthesised live and never repeats.

import { RATE } from './citysounds.js';

const LOOKAHEAD = 0.5; // s of music scheduled ahead of the audio clock
const CONTROL_INTERVAL = 0.05; // s between parameter updates
const MASTER_LEVEL = 1.25;
const PLACE_LEVEL = 0.75; // the sounds that stand along the road: the rain and the hum come first
const CALL_LEVEL = 1.25; // the minaret, which is let in clear
const CABIN = 750; // Hz: what gets in through the body of the car
const BED_LEVEL = 0.16; // the hum of the whole city beneath them

const clamp01 = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
const clampOr = (v, fallback) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);
const rand = (a, b) => a + Math.random() * (b - a);
const chance = (p) => Math.random() < p;
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const mtof = (m) => 440 * 2 ** ((m - 69) / 12);
const mod12 = (n) => ((n % 12) + 12) % 12;

function pickWeighted(weights) {
  const entries = Object.entries(weights);
  let r = Math.random() * entries.reduce((sum, [, w]) => sum + w, 0);
  for (const [key, w] of entries) if ((r -= w) <= 0) return Number(key);
  return Number(entries[0][0]);
}

/* ---------- harmony ---------- */

// Each mode lists where a chord may go next, by scale degree (0 = tonic).
// Diminished degrees are left out, so every chord has a perfect fifth.
const AEOLIAN = {
  scale: [0, 2, 3, 5, 7, 8, 10],
  moves: {
    0: { 5: 4, 3: 3, 6: 2, 2: 2, 4: 1 },
    2: { 5: 3, 6: 3, 3: 2, 0: 1 },
    3: { 0: 3, 5: 2, 6: 2, 4: 1 },
    4: { 5: 3, 0: 2, 3: 2 },
    5: { 6: 3, 0: 2, 2: 2, 3: 2 },
    6: { 0: 3, 5: 3, 2: 2, 3: 1 },
  },
};
const DORIAN = {
  scale: [0, 2, 3, 5, 7, 9, 10],
  moves: {
    0: { 3: 4, 6: 3, 2: 2, 4: 1, 1: 1 },
    1: { 0: 3, 2: 2, 3: 2 },
    2: { 3: 3, 6: 3, 0: 2 },
    3: { 0: 4, 6: 2, 2: 2 },
    4: { 0: 2, 3: 2, 6: 3 },
    6: { 0: 3, 3: 3, 2: 2 },
  },
};
const LYDIAN = {
  scale: [0, 2, 4, 6, 7, 9, 11],
  moves: {
    0: { 1: 3, 5: 3, 4: 2, 2: 2 },
    1: { 0: 4, 5: 2, 2: 1 },
    2: { 5: 3, 0: 3, 1: 1 },
    4: { 5: 3, 0: 3, 1: 2 },
    5: { 0: 3, 1: 3, 2: 2, 4: 2 },
    6: { 5: 2, 0: 2 },
  },
};

// Mood walks through these from darkest to most luminous. D dorian and F lydian
// share all their notes, so the last step brightens without a wrench.
const REGIONS = [
  { tonic: 1, mode: AEOLIAN },
  { tonic: 2, mode: AEOLIAN },
  { tonic: 2, mode: DORIAN },
  { tonic: 5, mode: LYDIAN },
];

// Chord colours as scale-step offsets from the root: add9, 7th, 9th, sus2.
const COLOURS = [[0, 2, 4, 8], [0, 2, 4, 6], [0, 2, 4, 6, 8], [0, 4, 8]];

// Above the clouds the harmony stays on the three major chords of F lydian
// (F, G, C) and keeps to the open colours, add9 and sus2.
const SKY_REGION = 3;
const SKY_MOVES = { 0: { 1: 3, 4: 3 }, 1: { 0: 4, 4: 1 }, 4: { 0: 3, 1: 2 } };
const OPEN_COLOURS = [COLOURS[0], COLOURS[3]];

function buildChord(region, degree, open = false) {
  const { scale } = region.mode;
  const at = (d) => scale[d % 7] + 12 * Math.floor(d / 7);
  const above = (offset) => at(degree + offset) - at(degree);
  const harshNinth = above(8) === 13;
  const dominant = above(2) === 4 && above(6) === 10; // too bluesy for this world
  const usable = COLOURS.filter(
    (c) => !(harshNinth && c.includes(8)) && !(dominant && c.includes(6)),
  );
  const preferred = open ? usable.filter((c) => OPEN_COLOURS.includes(c)) : [];
  const root = mod12(region.tonic + scale[degree]);
  const pcs = pick(preferred.length ? preferred : usable).map((o) => mod12(root + above(o)));
  return { region, degree, root, pcs };
}

// Open voicing across about 2.5 octaves. Voice leading: try many random
// voicings and keep the one whose voices move least from the previous chord.
const VOICE_HOMES = [48, 55, 62, 67, 74];

function voiceChord(chord, previous) {
  let best = null;
  let bestCost = Infinity;
  for (let n = 0; n < 90; n++) {
    const notes = VOICE_HOMES.map((home, i) => {
      const pc = i === 0 ? chord.root : pick(chord.pcs);
      const base = home + rand(-5, 5);
      return pc + 12 * Math.round((base - pc) / 12);
    }).sort((a, b) => a - b);
    let cost = Math.random() * 2;
    for (let i = 0; i < notes.length; i++) {
      cost += Math.abs(notes[i] - previous[i]);
      cost += Math.abs(notes[i] - VOICE_HOMES[i]) * 0.35;
      if (i === 0) continue;
      const gap = notes[i] - notes[i - 1];
      if (gap === 0) cost += 20;
      else if (gap < 3) cost += 7;
      if (i === 1 && gap < 5) cost += 6; // keep the bottom clear
    }
    const heard = new Set(notes.map(mod12));
    cost += chord.pcs.filter((pc) => !heard.has(pc)).length * 6;
    if (cost < bestCost) {
      bestCost = cost;
      best = notes;
    }
  }
  return best;
}

/* ---------- melody ---------- */

// A motif is a contour (scale steps) plus a rhythm, independent of key.
function makeMotif() {
  const count = 2 + Math.floor(Math.random() * 5);
  const shape = pick(['fall', 'fall', 'arch', 'rise']);
  const steps = [];
  const durations = [];
  for (let i = 0; i < count; i++) {
    const last = i === count - 1;
    durations.push(last ? rand(2.4, 4) : pick([0.6, 0.9, 0.9, 1.3, 1.8]) * rand(0.93, 1.07));
    if (last) break;
    const rising = shape === 'rise' || (shape === 'arch' && i < count / 2);
    const size = pickWeighted({ 1: 72, 2: 20, 4: 8 }); // mostly stepwise
    steps.push(size * (chance(rising ? 0.75 : 0.25) ? 1 : -1));
  }
  return { steps, durations };
}

function realiseMotif(motif, chord, near) {
  const { tonic, mode } = chord.region;
  const ladder = [];
  for (let m = 62; m <= 84; m++) if (mode.scale.includes(mod12(m - tonic))) ladder.push(m);
  const nearestChordTone = (target) => {
    const tones = ladder.filter((m) => chord.pcs.includes(mod12(m)));
    return tones.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a));
  };
  const notes = [nearestChordTone(near)];
  let index = ladder.indexOf(notes[0]);
  motif.steps.forEach((step, i) => {
    let next = index + step;
    if (next < 0 || next >= ladder.length) next = index - step; // bounce off the range
    index = Math.min(ladder.length - 1, Math.max(0, next));
    // Phrases always come to rest on a chord tone.
    if (i === motif.steps.length - 1) index = ladder.indexOf(nearestChordTone(ladder[index]));
    notes.push(ladder[index]);
  });
  return notes;
}

/* ---------- generated buffers ---------- */

// Turns a longer recording into a seamless loop by crossfading its overhang
// into its beginning, then levels it to a known RMS.
function finishLoop(ctx, channels, length, overhang, rms) {
  const buffer = ctx.createBuffer(channels.length, length, ctx.sampleRate);
  channels.forEach((data, c) => {
    const out = buffer.getChannelData(c);
    let sum = 0;
    for (let i = 0; i < length; i++) {
      out[i] = data[i];
      if (i < overhang) {
        const x = i / overhang;
        out[i] = data[i] * Math.sqrt(x) + data[length + i] * Math.sqrt(1 - x);
      }
      sum += out[i] * out[i];
    }
    const scale = rms / Math.sqrt(sum / length || 1);
    for (let i = 0; i < length; i++) out[i] *= scale;
  });
  return buffer;
}

function pinkNoise(ctx, seconds) {
  const length = Math.floor(seconds * ctx.sampleRate);
  const overhang = Math.floor(0.4 * ctx.sampleRate);
  const channels = [0, 1].map(() => {
    const data = new Float32Array(length + overhang);
    let a = 0, b = 0, c = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      a = 0.99765 * a + white * 0.099046;
      b = 0.963 * b + white * 0.2965164;
      c = 0.57 * c + white * 1.0526913;
      data[i] = a + b + c + white * 0.1848;
    }
    return data;
  });
  return finishLoop(ctx, channels, length, overhang, 0.2);
}

// Individual drops: sparse, very short noise ticks of varying size.
function patterNoise(ctx, seconds) {
  const rate = ctx.sampleRate;
  const length = Math.floor(seconds * rate);
  const overhang = Math.floor(0.2 * rate);
  const channels = [0, 1].map(() => {
    const data = new Float32Array(length + overhang);
    const drops = Math.floor((data.length / rate) * 110);
    for (let d = 0; d < drops; d++) {
      const start = Math.floor(Math.random() * data.length);
      const size = Math.random() ** 3 + 0.08;
      const decay = rand(0.001, 0.005) * rate;
      const end = Math.min(data.length, start + Math.floor(decay * 6));
      for (let i = start; i < end; i++) {
        data[i] += (Math.random() * 2 - 1) * size * Math.exp(-(i - start) / decay);
      }
    }
    return data;
  });
  return finishLoop(ctx, channels, length, overhang, 0.1);
}

// Long dark hall: -60 dB at about 6 s, with the highs dying first.
function hallImpulse(ctx) {
  const rate = ctx.sampleRate;
  const length = Math.floor(6.5 * rate);
  const preDelay = Math.floor(0.025 * rate);
  const buffer = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let low = 0;
    for (let i = preDelay; i < length; i++) {
      const t = (i - preDelay) / rate;
      const cutoff = 500 + 4500 * Math.exp(-t * 1.1);
      const k = 1 - Math.exp((-2 * Math.PI * cutoff) / rate);
      low += k * (Math.random() * 2 - 1 - low);
      const onset = Math.min(1, t / 0.04);
      const tail = Math.min(1, (length - i) / (0.3 * rate));
      data[i] = low * onset * tail * Math.exp((-6.9 * t) / 6);
    }
  }
  return buffer;
}

// A concrete tube: dense early slap, a flutter between the walls, dark and short.
function tubeImpulse(ctx) {
  const rate = ctx.sampleRate;
  const length = Math.floor(1.7 * rate);
  const buffer = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    const flutter = Math.floor((ch ? 0.031 : 0.027) * rate);
    let low = 0;
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      const k = 1 - Math.exp((-2 * Math.PI * (700 + 3200 * Math.exp(-t * 5))) / rate);
      low += k * (Math.random() * 2 - 1 - low);
      const beat = 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.cos((2 * Math.PI * i) / flutter), 6);
      data[i] = low * beat * Math.exp(-t * 4.2) * Math.min(1, t / 0.004);
    }
  }
  return buffer;
}

function saturationCurve() {
  const curve = new Float32Array(1025);
  for (let i = 0; i < curve.length; i++) {
    curve[i] = Math.tanh(1.8 * (i / 512 - 1)) / Math.tanh(1.8);
  }
  return curve;
}

/* ---------- engine ---------- */

function createEngine(ctx) {
  /* node helpers */
  const gain = (value, ...outputs) => {
    const node = ctx.createGain();
    node.gain.value = value;
    outputs.forEach((out) => node.connect(out));
    return node;
  };
  const filter = (type, frequency, q, output) => {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = q;
    if (output) node.connect(output);
    return node;
  };
  const osc = (type, frequency, output, detune = 0) => {
    const node = ctx.createOscillator();
    node.type = type;
    node.frequency.value = frequency;
    node.detune.value = detune;
    node.connect(output);
    return node;
  };
  const panner = (value, output) => {
    const node = ctx.createStereoPanner();
    node.pan.value = value;
    node.connect(output);
    return node;
  };
  const noise = (buffer, output, rate = 1) => {
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.loop = true;
    node.playbackRate.value = rate;
    node.connect(output);
    return node;
  };

  // Runs a short-lived group of sources, then disconnects the whole group.
  const live = (sources, nodes, from, until, onDone) => {
    let left = sources.length;
    for (const source of sources) {
      source.onended = () => {
        if (--left > 0) return;
        [...sources, ...nodes].forEach((node) => node.disconnect());
        if (onDone) onDone();
      };
      if (source.buffer) source.start(from, Math.random() * source.buffer.duration);
      else source.start(from);
      source.stop(until);
    }
  };

  /* master bus */
  const now0 = ctx.currentTime;
  const mute = gain(1, ctx.destination);
  // The compressor adds about 5 dB of automatic make-up gain; take it back here.
  const trim = gain(0.52, mute);
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.knee.value = 8;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.005;
  limiter.release.value = 0.3;
  limiter.connect(trim);
  // In a tunnel everything, the music included, closes in: the top rolls off and the tube rings.
  const tunnelLP = filter('lowpass', 20000, 0.6, limiter);
  const tube = ctx.createConvolver();
  tube.buffer = tubeImpulse(ctx);
  tube.connect(limiter);
  const tubeSend = gain(0, tube);
  tunnelLP.connect(tubeSend);
  const out = gain(0, tunnelLP);
  out.gain.setValueAtTime(0, now0);
  out.gain.linearRampToValueAtTime(MASTER_LEVEL, now0 + 4);
  // Two switches under the fade-in: everything that is not the score goes through `master`,
  // the score through its own dry path and its own hall, so either can be shut alone.
  const master = gain(1, out);
  const musicDry = gain(1, out);
  const hallM = ctx.createConvolver();

  const hall = ctx.createConvolver();
  hall.buffer = hallImpulse(ctx);
  hall.connect(gain(0.9, master));
  const reverb = gain(1, hall);
  hallM.buffer = hall.buffer;
  hallM.connect(gain(0.9, out));
  const musicWet = gain(1, hallM);

  // Tunnel walls: two short damped feedback delays, one on each side.
  const tunnelIn = gain(0);
  [[0.023, -0.7], [0.037, 0.7]].forEach(([time, side]) => {
    const delay = ctx.createDelay(0.1);
    delay.delayTime.value = time;
    const damp = filter('lowpass', 1500, 0.5, panner(side, master));
    tunnelIn.connect(delay);
    delay.connect(damp);
    damp.connect(gain(0.55, delay));
  });

  /* music buses */
  const padTone = filter('lowpass', 3000, 0.4);
  const padLevel = gain(1, gain(1.7, musicDry), gain(0.55, musicWet)); // density and swell ride this
  padTone.connect(padLevel);
  const padCore = gain(1, padTone); // roots and fifths: what is left of a chord in a quiet stretch
  const padColour = gain(1, padTone); // thirds, sevenths, ninths
  // A wordless choir an octave above the pad, shut unless the sky clears or a hologram swells.
  const shimmerGain = gain(0, gain(1, musicDry), gain(1.3, musicWet));
  const shimmerIn = gain(1);
  [[650, 1.2, 1], [1150, 1.6, 0.8], [2900, 2.2, 0.5]].forEach(([frequency, q, level]) => {
    shimmerIn.connect(filter('bandpass', frequency, q, gain(level, shimmerGain)));
  });
  const bassBus = gain(0.45, musicDry, gain(0.08, musicWet));

  const leadBus = gain(1, gain(0.9, musicDry), gain(0.8, musicWet));
  const echoL = ctx.createDelay(1);
  const echoR = ctx.createDelay(1);
  echoL.delayTime.value = 0.46;
  echoR.delayTime.value = 0.58;
  const echoDamp = filter('lowpass', 1700, 0.3, echoL);
  leadBus.connect(gain(0.45, echoDamp));
  echoL.connect(echoR);
  echoR.connect(gain(0.42, echoDamp));
  const echoOut = gain(0.5, musicDry, gain(0.7, musicWet));
  echoL.connect(panner(-0.6, echoOut));
  echoR.connect(panner(0.6, echoOut));

  const farBus = gain(1, gain(0.12, musicDry), gain(1, musicWet));

  // A small horn speaker on a far billboard: narrow band, mostly reverb.
  const hornOut = gain(1, gain(0.3, master), gain(0.55, reverb));
  const hornPeak = filter('peaking', 1400, 1, hornOut);
  hornPeak.gain.value = 5;
  const hornIn = filter('highpass', 480, 0.7, filter('lowpass', 3000, 0.8, hornPeak));
  const jingleIn = gain(1, hornIn);
  const slap = ctx.createDelay(0.5);
  slap.delayTime.value = 0.14;
  jingleIn.connect(slap);
  slap.connect(gain(0.45, hornIn));
  slap.connect(gain(0.25, slap));
  const curve = saturationCurve();

  /* continuous ambience */
  const pinkA = pinkNoise(ctx, 11.3);
  const pinkB = pinkNoise(ctx, 7.9);
  const drops = patterNoise(ctx, 9.7);

  const rainTone = filter('lowpass', 8500, 0.3);
  const rainGain = gain(0, master, tunnelIn);
  rainTone.connect(rainGain);
  const rainFloor = filter('highpass', 650, 0.4, rainTone);
  noise(pinkA, rainFloor).start();
  noise(pinkB, rainFloor, 0.93).start();
  const patterGain = gain(0, master);
  noise(drops, filter('bandpass', 1900, 0.7, patterGain)).start();

  const engineGain = gain(0, master, tunnelIn);
  const engineTone = filter('bandpass', 180, 2, engineGain);
  const engineLow = osc('sawtooth', 44, gain(0.5, engineTone), -7);
  const engineHigh = osc('sawtooth', 44, gain(0.5, engineTone), 8);
  engineLow.start();
  engineHigh.start();
  noise(pinkB, gain(0.8, engineTone), 0.6).start();

  const windGain = gain(0, master, tunnelIn);
  const windTone = filter('bandpass', 500, 0.6, windGain);
  noise(pinkA, windTone, 0.81).start();

  // Clear air above the cloud deck: a thin high hiss of wind.
  const airGain = gain(0, master);
  const airTone = filter('bandpass', 3800, 0.5, filter('highpass', 1800, 0.5, airGain));
  noise(pinkA, airTone, 1.7).start();

  const thunderBus = gain(1, master); // closed by clear air
  const thunderWet = gain(1, reverb);

  const whineGain = gain(0, master, gain(0.5, reverb));
  const whineA = osc('sine', 300, whineGain, -5);
  const whineB = osc('triangle', 300, gain(0.4, whineGain), 6);
  whineA.start();
  whineB.start();

  /* parameter smoothing: skip values that have not really moved */
  const targets = new Map();
  const glide = (param, value, tau) => {
    const last = targets.get(param);
    if (last !== undefined && Math.abs(value - last) <= Math.abs(last) * 0.004 + 1e-6) return;
    targets.set(param, value);
    param.setTargetAtTime(value, ctx.currentTime, tau);
  };

  /* ---------- instruments ---------- */

  // Returns a function that lets the chord go early.
  function playPad(notes, start, length, mood, core) {
    // Now and then a chord blooms like a brass section; most just breathe in.
    const swell = chance(0.28);
    const attack = swell ? rand(1.5, 2.2) : rand(2.4, 4);
    const release = rand(4, 6.5);
    const end = start + length + 0.8;
    const until = end + release * 1.8;
    const sources = [];
    const nodes = [];

    const vibratoDepth = gain(0);
    const vibrato = osc('sine', rand(4.3, 5.1), vibratoDepth);
    vibratoDepth.gain.setValueAtTime(0, start + attack);
    vibratoDepth.gain.linearRampToValueAtTime(rand(4, 8), start + attack + 4);
    const sweepDepth = gain(rand(150, 350)); // cents of filter movement
    const sweep = osc('sine', rand(0.06, 0.14), sweepDepth);
    sources.push(vibrato, sweep);
    const coreOut = gain(1, padCore);
    const colourOut = gain(1, padColour);
    const shimmerOut = gain(0, shimmerIn);
    shimmerOut.gain.setValueAtTime(0, start);
    shimmerOut.gain.linearRampToValueAtTime(1, start + attack * 1.3);
    shimmerOut.gain.setTargetAtTime(0, end, release / 4);
    nodes.push(vibratoDepth, sweepDepth, coreOut, colourOut, shimmerOut);

    notes.forEach((note, i) => {
      const t = start + (i === 0 ? 0 : rand(0, 0.7)); // players never enter together
      const frequency = mtof(note);
      const side = i === 0 ? 0 : (i % 2 ? -1 : 1) * rand(0.25, 0.75);
      const pan = panner(side, i === 0 || core.includes(mod12(note)) ? coreOut : colourOut);
      const level = 0.05 * (i === 0 ? 1 : 1 - i * 0.09) * rand(0.88, 1.05);

      const amp = gain(0, pan);
      amp.gain.setValueAtTime(0, t);
      amp.gain.linearRampToValueAtTime(level, t + attack);
      amp.gain.setTargetAtTime(0, end, release / 4);

      const tone = filter('lowpass', 180, 0.9, amp);
      const peak = (420 + mood * 900 + frequency * 1.6) * (swell ? 1.7 : 1);
      tone.frequency.setValueAtTime(180, t);
      tone.frequency.exponentialRampToValueAtTime(peak, t + attack * 1.15);
      tone.frequency.setTargetAtTime(peak * 0.62, t + attack * 1.15, 2.5);
      tone.frequency.setTargetAtTime(220, end, release / 3);
      sweepDepth.connect(tone.detune);

      const spread = rand(5, 9);
      const detunes = i < 3 ? [-spread, rand(-1, 1), spread] : [-spread, spread];
      const mix = gain(1.6 / detunes.length, tone);
      const saws = detunes.map((cents) => osc('sawtooth', frequency, mix, cents));
      saws.forEach((saw) => vibratoDepth.connect(saw.detune));
      const subLevel = gain(i < 2 ? 0.5 : 0.25, tone);
      const sub = osc('sine', i < 2 ? frequency : frequency / 2, subLevel);
      sources.push(...saws, sub);
      nodes.push(pan, amp, tone, mix, subLevel);

      if (i >= notes.length - 3) {
        // The choir doubles the top of the chord an octave up.
        const voicePan = panner(-side * 0.8, shimmerOut);
        const voice = gain(0.022 * rand(0.85, 1.1), voicePan);
        const width = rand(8, 14);
        const pair = [-width, width].map((cents) => osc('sawtooth', frequency * 2, voice, cents));
        pair.forEach((saw) => vibratoDepth.connect(saw.detune));
        sources.push(...pair);
        nodes.push(voicePan, voice);
      }
    });
    live(sources, nodes, start, until);
    return (at) => [coreOut, colourOut, shimmerOut].forEach((out) => out.gain.setTargetAtTime(0, at, 0.9));
  }

  function playBass(pc, start, length) {
    const note = 28 + mod12(pc - 28); // E1 to D#2
    const end = start + length - 0.3;
    const until = end + 5;
    const out = gain(1, bassBus);
    const amp = gain(0, out);
    amp.gain.setValueAtTime(0, start);
    amp.gain.linearRampToValueAtTime(0.17, start + 1.2);
    amp.gain.setTargetAtTime(0.11, start + 1.2, 3);
    amp.gain.setTargetAtTime(0, end, 0.7);
    const tone = filter('lowpass', 260, 0.5, amp);
    const shaper = ctx.createWaveShaper();
    shaper.curve = curve;
    shaper.connect(tone);
    const body = gain(0.7, shaper);
    const edge = gain(0.35, shaper);
    const sources = [osc('sine', mtof(note), body), osc('triangle', mtof(note), edge, 3)];
    if (note >= 36 && chance(0.35)) {
      // The floor falls away: sink an octave halfway through the chord.
      const drop = start + length * rand(0.45, 0.65);
      sources.forEach((s) => {
        s.frequency.setValueAtTime(mtof(note), drop);
        s.frequency.setTargetAtTime(mtof(note - 12), drop, 0.18);
      });
    }
    live(sources, [out, amp, tone, shaper, body, edge], start, until);
    return (at) => out.gain.setTargetAtTime(0, at, 0.6);
  }

  // One gliding voice per phrase. Returns the time the phrase ends.
  function playLead(notes, durations, start, mood) {
    const pan = panner(rand(-0.3, 0.3), leadBus);
    const amp = gain(0, pan);
    const tone = filter('lowpass', 900 + mood * 900, 1.2, amp);
    const sawLevel = gain(0.32, tone);
    const triangle = osc('triangle', mtof(notes[0]), tone);
    const saw = osc('sawtooth', mtof(notes[0]), sawLevel, 6);
    const vibratoDepth = gain(0, triangle.detune, saw.detune);
    const vibrato = osc('sine', rand(4.6, 5.4), vibratoDepth);

    const level = rand(0.085, 0.115);
    const portamento = rand(0.05, 0.12);
    amp.gain.setValueAtTime(0, start);
    vibratoDepth.gain.setValueAtTime(0, start);
    [triangle, saw].forEach((o) => o.frequency.setValueAtTime(mtof(notes[0] - 0.6), start));
    let t = start;
    notes.forEach((note, i) => {
      const length = durations[i];
      [triangle, saw].forEach((o) => o.frequency.setTargetAtTime(mtof(note), t, portamento));
      amp.gain.setTargetAtTime(level * rand(0.8, 1), t, i === 0 ? 0.22 : 0.1);
      vibratoDepth.gain.setTargetAtTime(2, t, 0.1);
      vibratoDepth.gain.setTargetAtTime(14, t + length * 0.4, 0.6);
      if (i < notes.length - 1) amp.gain.setTargetAtTime(level * 0.5, t + length * 0.78, 0.12);
      t += length;
    });
    amp.gain.setTargetAtTime(0, t, 0.7);
    tone.frequency.setTargetAtTime(500, t - 1, 0.9);
    live([triangle, saw, vibrato], [pan, amp, tone, sawLevel, vibratoDepth], start, t + 5);
    return t;
  }

  // Far-off ship or factory horn: root, then down a fourth.
  function playHorn(chord, start) {
    const high = 45 + mod12(chord.root - 45);
    const second = start + rand(1.8, 2.8);
    const end = second + rand(2.2, 3.4);
    const pan = panner(rand(-0.8, 0.8), farBus);
    const amp = gain(0, pan);
    const tone = filter('lowpass', 420, 1, amp);
    const horns = [-6, 5].map((cents) => osc('sawtooth', mtof(high), tone, cents));
    horns.forEach((h) => {
      h.frequency.setValueAtTime(mtof(high), second);
      h.frequency.setTargetAtTime(mtof(high - 5), second, 0.09);
    });
    amp.gain.setValueAtTime(0, start);
    amp.gain.linearRampToValueAtTime(0.06, start + 0.7);
    amp.gain.setTargetAtTime(0.025, second - 0.4, 0.12);
    amp.gain.setTargetAtTime(0.055, second, 0.25);
    amp.gain.setTargetAtTime(0, end, 0.6);
    live(horns, [pan, amp, tone], start, end + 4);
  }

  // Blurred temple-bell tone: inharmonic FM whose brightness fades first.
  function playBell(chord, start) {
    const frequency = mtof(72 + mod12(pick(chord.pcs)));
    const pan = panner(rand(-0.8, 0.8), farBus);
    const amp = gain(0, pan);
    amp.gain.setValueAtTime(0, start);
    amp.gain.linearRampToValueAtTime(0.05, start + 0.05);
    amp.gain.setTargetAtTime(0, start + 0.05, 1.4);
    const carrier = osc('sine', frequency, amp);
    const index = gain(0, carrier.frequency);
    index.gain.setValueAtTime(frequency * 1.3, start);
    index.gain.setTargetAtTime(0, start, 0.7);
    const modulator = osc('sine', frequency * pick([1.414, 2.76, 3.01]), index);
    live([carrier, modulator], [pan, amp, index], start, start + 10);
  }

  /* ---------- one-shot effects ---------- */

  let thunders = 0;
  function thunder(strength) {
    if (strength <= 0 || thunders >= 3 || wet <= 0.02) return; // no storm above the clouds
    thunders++;
    const start = ctx.currentTime + rand(0.3, 1.5);
    const length = rand(3, 6);
    const dry = gain(0.35, thunderBus);
    const amp = gain(0, dry, thunderWet);
    // Rolling: uneven peaks along a slow decay.
    amp.gain.setValueAtTime(0, start);
    let t = start + rand(0.08, 0.35);
    amp.gain.linearRampToValueAtTime(1.3 * strength, t);
    while (t < start + length) {
      t += rand(0.18, 0.6);
      const decay = Math.exp((-3 * (t - start)) / length);
      amp.gain.linearRampToValueAtTime(1.3 * strength * decay * rand(0.35, 1), t);
    }
    amp.gain.setTargetAtTime(0, t, 0.4);
    const tone = filter('lowpass', 150 + 200 * strength, 0.6, amp);
    tone.frequency.setTargetAtTime(75, start + 0.3, length / 3);
    const source = noise(pinkA, tone, rand(0.45, 0.65));
    live([source], [amp, dry, tone], start, t + 3, () => thunders--);
  }

  let whooshes = 0;
  let lastWhoosh = -1;
  function whoosh(strength) {
    const t = ctx.currentTime;
    if (strength <= 0 || whooshes >= 4 || t - lastWhoosh < 0.06) return;
    whooshes++;
    lastWhoosh = t;
    const length = rand(0.22, 0.42);
    const side = chance(0.5) ? 1 : -1;
    const pan = panner(side * 0.15, master);
    pan.connect(tunnelIn);
    pan.pan.setValueAtTime(side * 0.15, t);
    pan.pan.linearRampToValueAtTime(side * 0.9, t + length);
    const amp = gain(0, pan);
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(0.4 * strength, t + length * 0.25);
    amp.gain.setTargetAtTime(0, t + length * 0.25, length * 0.25);
    const top = rand(1500, 2300);
    const tone = filter('bandpass', top, 1.3, amp);
    tone.frequency.setValueAtTime(top, t);
    tone.frequency.exponentialRampToValueAtTime(top * 0.2, t + length);
    live([noise(pinkB, tone)], [pan, amp, tone], t, t + length * 2, () => whooshes--);
  }

  // Things going by: each kind is a short shaped breath of noise thrown to its side, some with a tone in it.
  const PASS = {
    wall: { len: [0.16, 0.3], top: [420, 760], fall: 0.45, q: 0.9, amp: 0.16 },      // a tower face close alongside
    sign: { len: [0.12, 0.2], top: [2600, 4200], fall: 0.6, q: 2.2, amp: 0.07, hum: 100 }, // a lit board, buzzing
    holo: { len: [0.5, 0.9], top: [900, 1500], fall: 2.2, q: 5, amp: 0.1, hum: 440 },  // a hologram, glassy
    hauler: { len: [1.6, 2.4], top: [150, 210], fall: 0.6, q: 1.2, amp: 0.3, hum: 46 }, // freight, heavy
    portal: { len: [0.35, 0.5], top: [240, 320], fall: 0.3, q: 0.8, amp: 0.4 },        // a tunnel mouth
  };
  let lastPass = -1;
  function pass(kind, side, strength) {
    const P = PASS[kind];
    const t = ctx.currentTime;
    if (!P || strength <= 0 || whooshes >= 6 || t - lastPass < 0.045) return;
    whooshes++;
    lastPass = t;
    const length = rand(P.len[0], P.len[1]);
    const s = side || (chance(0.5) ? 1 : -1);
    const pan = panner(s * 0.25, master);
    pan.pan.setValueAtTime(s * 0.25, t);
    pan.pan.linearRampToValueAtTime(s * 0.95, t + length);
    const amp = gain(0, pan);
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(P.amp * strength, t + length * 0.3);
    amp.gain.setTargetAtTime(0, t + length * 0.3, length * 0.22);
    const top = rand(P.top[0], P.top[1]);
    const tone = filter('bandpass', top, P.q, amp);
    tone.frequency.setValueAtTime(top, t);
    tone.frequency.exponentialRampToValueAtTime(top * P.fall, t + length);
    const sources = [noise(pinkB, tone)];
    const nodes = [pan, amp, tone];
    if (P.hum) {
      // a pitched body that drops as it goes by
      const osc = ctx.createOscillator();
      osc.type = kind === 'holo' ? 'sine' : 'sawtooth';
      const f = P.hum * rand(0.94, 1.06);
      osc.frequency.setValueAtTime(f * 1.06, t);
      osc.frequency.exponentialRampToValueAtTime(f * 0.9, t + length);
      const body = gain(kind === 'hauler' ? 0.5 : 0.25, amp);
      const soft = filter('lowpass', kind === 'holo' ? 2400 : 320, 0.5, body);
      osc.connect(soft);
      sources.push(osc);
      nodes.push(body, soft);
    }
    live(sources, nodes, t, t + length * 2.2, () => whooshes--);
  }

  // Vowel formants (Hz). Syllables are drawn from these at random, so no words can form.
  const VOWELS = [
    [730, 1090, 2440], [270, 2290, 3010], [300, 870, 2240], [530, 1840, 2480],
    [570, 840, 2410], [440, 1020, 2240], [660, 1720, 2410], [390, 1990, 2550],
  ];

  // A public-address voice from a far billboard: a buzz through three wandering
  // formants with the rhythm and falling pitch of speech, sometimes after a chime.
  let paBusy = false;
  function pa(side, strength) {
    if (strength <= 0 || paBusy) return;
    paBusy = true;
    const t0 = ctx.currentTime + 0.05;
    const pan = panner(0.8 * side, hornIn);
    const sources = [];
    const nodes = [pan];

    let speak = t0;
    if (chance(0.45)) {
      const base = rand(74, 81);
      const interval = pick([-3, -4, -5, -7, 4, 5]);
      [base, base + interval].forEach((note, i) => {
        const at = t0 + i * rand(0.45, 0.6);
        const ring = gain(0, pan);
        ring.gain.setValueAtTime(0, at);
        ring.gain.linearRampToValueAtTime(0.1 * strength, at + 0.008);
        ring.gain.setTargetAtTime(0, at + 0.008, 0.38);
        const overtone = gain(0.2, ring);
        sources.push(osc('sine', mtof(note), ring), osc('sine', mtof(note) * 2.01, overtone));
        nodes.push(ring, overtone);
      });
      speak = t0 + rand(1.3, 1.7);
    }

    const length = rand(2, 4);
    const amp = gain(0, pan);
    amp.gain.setValueAtTime(0, speak);
    const buzz = gain(1);
    const pitch = rand(105, 190);
    const size = rand(0.9, 1.15); // length of this speaker's throat
    const voice = osc('sawtooth', pitch, buzz);
    voice.frequency.setValueAtTime(pitch * 1.12, speak);
    const formants = [[7, 1], [10, 0.9], [11, 0.5]].map(([q, level]) => {
      const mouth = gain(level, amp);
      nodes.push(mouth);
      const formant = filter('bandpass', 1000, q, mouth);
      buzz.connect(formant);
      return formant;
    });
    const breath = gain(0, pan);
    breath.gain.setValueAtTime(0, speak);
    const hiss = filter('highpass', 2200, 0.6, breath);
    sources.push(voice, noise(pinkB, hiss));
    nodes.push(amp, buzz, breath, hiss, ...formants);

    const level = 0.65 * strength;
    let t = speak;
    let untilPause = 2 + Math.floor(rand(0, 4));
    while (t < speak + length) {
      const syllable = rand(0.11, 0.25);
      const vowel = pick(VOWELS);
      formants.forEach((f, k) => f.frequency.setTargetAtTime(vowel[k] * size * rand(0.95, 1.05), t, 0.035));
      const fall = 1.12 - 0.26 * ((t - speak) / length); // sentences sink as they go
      voice.frequency.setTargetAtTime(pitch * fall * rand(0.93, 1.08), t, 0.04);
      amp.gain.setTargetAtTime(level * rand(0.6, 1), t, 0.018);
      amp.gain.setTargetAtTime(level * 0.12, t + syllable * 0.72, 0.02);
      if (chance(0.4)) {
        breath.gain.setValueAtTime(0.16 * strength, t);
        breath.gain.setTargetAtTime(0, t, 0.014);
      }
      t += syllable;
      if (--untilPause <= 0) {
        amp.gain.setTargetAtTime(0, t, 0.03);
        t += rand(0.15, 0.4);
        untilPause = 2 + Math.floor(rand(0, 5));
      }
    }
    amp.gain.setTargetAtTime(0, t, 0.05);
    live(sources, nodes, t0, t + 0.6, () => { paBusy = false; });
  }

  // An advert jingle off a worn tape: a few notes of a pentatonic cell invented
  // on the spot, in the key the score is in, with wow, flutter and a slapback.
  let jingleBusy = false;
  function jingle(side, strength) {
    if (strength <= 0 || jingleBusy) return;
    jingleBusy = true;
    const t0 = ctx.currentTime + 0.05;
    const { tonic, mode } = chord ? chord.region : REGIONS[1];
    const steps = (mode === LYDIAN ? [0, 1, 2, 4, 5] : [0, 2, 3, 4, 6]).map((d) => mod12(tonic + mode.scale[d]));
    const rests = [mod12(tonic), mod12(tonic + 7)];
    const ladder = [];
    for (let m = 72; m <= 91; m++) if (steps.includes(mod12(m))) ladder.push(m);

    const count = 3 + Math.floor(rand(0, 4));
    let index = 2 + Math.floor(rand(0, ladder.length - 4));
    const notes = [ladder[index]];
    while (notes.length < count) {
      let next = index + pick([-2, -1, -1, 1, 1, 2, 3]);
      if (next < 0 || next >= ladder.length) next = index + (next < 0 ? 1 : -1);
      index = next;
      notes.push(ladder[index]);
    }
    // Come to rest on the tonic or the fifth.
    const last = notes[count - 1];
    notes[count - 1] = ladder
      .filter((m) => rests.includes(mod12(m)) && m !== notes[count - 2])
      .reduce((a, b) => (Math.abs(b - last) < Math.abs(a - last) ? b : a));

    const pan = panner(0.8 * side, jingleIn);
    const amp = gain(0, pan);
    amp.gain.setValueAtTime(0, t0);
    const wowDepth = gain(rand(10, 22));
    const flutterDepth = gain(rand(3, 7));
    const wow = osc('sine', rand(0.6, 1.3), wowDepth);
    const flutter = osc('sine', rand(6, 9), flutterDepth);
    const sources = [wow, flutter];
    const nodes = [pan, amp, wowDepth, flutterDepth];
    const offPitch = rand(-25, 25); // the tape never runs at quite the right speed
    const tuned = [];
    const bell = chance(0.6);
    let index0 = null;
    const ratio = pick([2, 3, 3.5]);
    if (bell) {
      const carrier = osc('sine', mtof(notes[0]), amp, offPitch);
      index0 = gain(0, carrier.frequency);
      const modulator = osc('sine', mtof(notes[0]) * ratio, index0, offPitch);
      tuned.push([carrier, 1], [modulator, ratio]);
      nodes.push(index0);
    } else {
      const thin = gain(0.5, amp);
      const soft = filter('lowpass', 2400, 0.5, thin);
      tuned.push([osc('square', mtof(notes[0]), soft, offPitch), 1]);
      nodes.push(thin, soft);
    }
    tuned.forEach(([o]) => {
      wowDepth.connect(o.detune);
      flutterDepth.connect(o.detune);
      sources.push(o);
    });

    slap.delayTime.setValueAtTime(rand(0.11, 0.17), t0);
    const unit = rand(0.15, 0.21);
    const level = 0.2 * strength;
    let t = t0;
    notes.forEach((note, i) => {
      const length = unit * (i === count - 1 ? 3 : pick([1, 1, 2]));
      const frequency = mtof(note);
      tuned.forEach(([o, r]) => o.frequency.setValueAtTime(frequency * r, t));
      if (index0) {
        index0.gain.setValueAtTime(frequency * 1.5, t);
        index0.gain.setTargetAtTime(frequency * 0.2, t, 0.12);
      }
      amp.gain.setTargetAtTime(level, t, 0.004);
      amp.gain.setTargetAtTime(level * 0.25, t + 0.03, length * 0.5);
      t += length;
    });
    amp.gain.setTargetAtTime(0, t, 0.22);
    live(sources, nodes, t0, t + 1.5, () => { jingleBusy = false; });
  }

  /* ---------- composer ---------- */

  let regionIndex = -1;
  let chordsInRegion = 0;
  let chord = null;
  let voices = VOICE_HOMES;
  let motif = null;
  let leadNote = 72;
  let nextChord = null;
  let nextLead = 0;
  let nextTexture = 0;

  // The picture, smoothed (see control): how full the score is, how clear the
  // sky is, how much a hologram fills the frame, and how much weather is left.
  let full = 1;
  let clear = 0;
  let swell = 0;
  let wet = 1;
  let sky = false; // harmony has gone up into the major
  let landing = false; // coming back down: start again from the minor tonic
  let releasePad = null;
  let releaseBass = null;

  // Follow mood one region at a time, with hysteresis and a minimum stay.
  function chooseRegion(mood) {
    if (sky) {
      if (regionIndex === SKY_REGION) return false;
      regionIndex = SKY_REGION;
      chordsInRegion = 0;
      return true;
    }
    if (regionIndex < 0) {
      regionIndex = Math.min(3, Math.floor(mood * 4));
      return true;
    }
    if (chordsInRegion < 4) return false;
    const low = regionIndex / 4 - 0.04;
    const high = (regionIndex + 1) / 4 + 0.04;
    if (mood >= low && mood <= high) return false;
    regionIndex += mood > high ? 1 : -1;
    chordsInRegion = 0;
    return true;
  }

  function composeChord(start, mood) {
    const moved = chooseRegion(mood) || landing;
    landing = false;
    const region = REGIONS[regionIndex];
    const moves = moved ? null : (sky ? SKY_MOVES : region.mode.moves)[chord.degree];
    const degree = moves ? pickWeighted(moves) : 0;
    // A quiet stretch of city holds each chord longer; clear air keeps moving.
    const base = sky ? rand(8, 11) : rand(8, 14) * (1 + 0.6 * (1 - full));
    const length = base + (degree === 0 ? rand(0, 2) : 0); // linger at home
    chord = { ...buildChord(region, degree, sky), start, end: start + length };
    chordsInRegion++;
    voices = voiceChord(chord, voices);
    releasePad = playPad(voices, start, length, Math.min(1, mood + 0.5 * clear), [chord.root, mod12(chord.root + 7)]);
    // Sometimes the bass stays on the tonic while the harmony moves above it.
    releaseBass = playBass(chance(0.15) ? region.tonic : chord.root, start, length);
    nextChord = chord.end;
  }

  // Breaking through the clouds, or sinking back, should not wait out a long
  // chord: let the current one go and bring the next in.
  function turnHarmony(now) {
    if (!chord || chord.end - now < 4.5) return;
    const at = now + 1.2;
    releasePad(at);
    releaseBass(at);
    chord.end = at;
    nextChord = at;
    if (sky) nextLead = Math.min(nextLead, at + rand(2.5, 4.5));
  }

  function composeLead(start, mood) {
    if (full < 0.25) {
      nextLead = start + rand(4, 9); // a quiet stretch: the lead stays out
      return;
    }
    const room = chord.end - start;
    if (room < 5) {
      nextLead = chord.end + rand(0.8, 2.2); // wait for the next chord to settle
      return;
    }
    // Recall the previous motif now and then, so phrases seem to remember.
    if (!motif || chance(0.65)) motif = makeMotif();
    const total = motif.durations.reduce((a, b) => a + b, 0);
    const squeeze = Math.min(1, room / total);
    const near = Math.min(80, Math.max(65, leadNote + rand(-5, 5)));
    const notes = realiseMotif(motif, chord, near);
    leadNote = notes[notes.length - 1];
    const end = playLead(notes, motif.durations.map((d) => d * squeeze), start, Math.min(1, mood + 0.5 * clear));
    nextLead = end + (sky ? rand(3, 8) : rand(10, 30) * (1 + 0.8 * (1 - full)));
  }

  function compose(now, mood) {
    const horizon = now + LOOKAHEAD;
    if (nextChord === null) {
      nextChord = now + 0.3;
      nextLead = now + rand(10, 18);
      nextTexture = now + rand(25, 60);
    }
    // After a pause (hidden tab) pick up from now; never replay missed notes.
    if (nextChord < now) nextChord = now + 0.1;
    if (nextLead < now) nextLead = now + rand(4, 10);
    if (nextTexture < now) nextTexture = now + rand(10, 40);

    if (nextChord <= horizon) composeChord(nextChord, mood);
    if (nextLead <= horizon) composeLead(nextLead, mood);
    if (nextTexture <= horizon) {
      (chance(0.5) ? playHorn : playBell)(chord, nextTexture);
      nextTexture += rand(30, 90) * (1 + 0.8 * (1 - full));
    }
  }

  /* ---------- live controls ---------- */

  /* ---------- what stands along the road ---------- */

  // The loops are worked out off to one side, so that the flight never waits for them; each joins in when it is ready.
  const loops = new Map();
  try {
    const worker = new Worker(new URL('./soundworker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: { kind, data } }) => {
      const buffer = ctx.createBuffer(1, data.length, RATE);
      buffer.copyToChannel(data, 0);
      loops.set(kind, buffer);
      if (kind === 'bed') [[-0.8, 0, 1], [0.8, 0.47, 0.97]].forEach(([side, from, rate]) => noise(buffer, panner(side, bedGain), rate).start(0, from * buffer.duration));
    };
    worker.onerror = () => console.warn('City sounds unavailable.');
  } catch { /* the city is only quieter for it */ }
  const cabin = (output) => filter('lowpass', CABIN, 0.5, output);
  const cityBus = { dry: gain(PLACE_LEVEL, cabin(master)), wet: gain(PLACE_LEVEL * 0.5, cabin(reverb)) };
  const callBus = { dry: gain(CALL_LEVEL, master), wet: gain(CALL_LEVEL * 0.5, reverb) };
  const bedGain = gain(0, master);
  const heard = new Map();
  let nextPlaces = 0;
  function places(list) {
    const now = ctx.currentTime;
    if (now < nextPlaces) return;
    nextPlaces = now + 0.025;
    const seen = new Set();
    for (const p of list) {
      const buffer = loops.get(p.kind);
      if (!buffer) continue;
      seen.add(p.id);
      let v = heard.get(p.id);
      const fresh = !v;
      if (fresh) {
        const bus = p.kind === 'call' ? callBus : cityBus;
        const pan = panner(p.pan, bus.dry), wet = gain(0, bus.wet), level = gain(0, pan, wet), tone = filter('lowpass', p.cut, 0.4, level), source = noise(buffer, tone, p.rate);
        // whatever comes and goes in the loop is timed to happen as it goes by
        const L = buffer.duration;
        source.start(now, p.cue === undefined ? p.start * L : (((p.cue - p.eta) % L) + L) % L);
        heard.set(p.id, v = { pan, wet, level, tone, source });
      }
      v.level.gain.setTargetAtTime(p.gain, now, fresh ? 0.06 : 0.03);
      v.pan.pan.setTargetAtTime(p.pan, now, 0.03);
      v.tone.frequency.setTargetAtTime(p.cut, now, 0.05);
      v.source.playbackRate.setTargetAtTime(p.rate, now, 0.04);
      v.wet.gain.setTargetAtTime(p.far, now, 0.08);
    }
    for (const [id, v] of heard) if (!seen.has(id)) {
      heard.delete(id);
      v.level.gain.cancelScheduledValues(now);
      v.level.gain.setTargetAtTime(0, now, 0.08);
      v.source.onended = () => Object.values(v).forEach((node) => node.disconnect());
      v.source.stop(now + 0.6);
    }
  }

  let nextControl = 0;
  let nextWobble = 0;
  let wobble = 0.7;
  let gust = 0.8;
  let lastControl = null;
  let density = 1;

  // One-pole smoothing of a host value that may jump; lands exactly on its target.
  const ease = (value, target, dt, tau) => {
    const next = target + (value - target) * Math.exp(-dt / tau);
    return Math.abs(target - next) < 0.002 ? target : next;
  };

  function control(now, { speed, boost, tunnel, rain, mood, density: busy, clear: open, swell: holo }) {
    if (now < nextControl) return;
    nextControl = now + CONTROL_INTERVAL;
    const dt = lastControl === null ? 0 : Math.min(1, now - lastControl);
    lastControl = now;
    density = ease(density, busy, dt, 2.5);
    clear = ease(clear, open, dt, 3);
    swell = ease(swell, holo, dt, 1.2);
    full = Math.max(density, clear); // the peak of the piece is never a bare drone
    wet = clamp01(1 - 1.3 * clear); // the weather is gone well before the top
    if (sky ? clear < 0.4 : clear > 0.5) {
      sky = !sky;
      if (!sky) {
        regionIndex = Math.min(2, Math.floor(mood * 4)); // back down into the minor
        chordsInRegion = 0;
        landing = true;
      }
      turnHarmony(now);
    }
    if (now >= nextWobble) {
      nextWobble = now + rand(0.4, 1.6);
      wobble = rand(0.4, 1);
      gust = rand(0.7, 1);
    }

    glide(rainTone.frequency, 8500 * (380 / 8500) ** tunnel, 0.25);
    const fall = clamp01((rain - 0.05) / 0.95) * wet; // a dry spell is dry
    glide(rainGain.gain, 0.42 * fall * (1 - 0.45 * tunnel), 0.3);
    glide(patterGain.gain, 0.5 * fall * wobble * (1 - 0.95 * tunnel), 0.35);
    glide(thunderBus.gain, wet, 0.3);
    glide(thunderWet.gain, wet, 0.3);
    glide(airTone.frequency, 3000 + 1800 * gust, 1.5);
    glide(airGain.gain, 0.07 * clear * (0.6 + 0.4 * wobble) * (1 - 0.8 * tunnel), 0.8);

    const pitch = 40 + 34 * speed + 14 * boost;
    glide(engineLow.frequency, pitch, 0.4);
    glide(engineHigh.frequency, pitch, 0.4);
    glide(engineTone.frequency, 130 + 260 * speed + 380 * boost, 0.35);
    glide(engineTone.Q, 1.6 + 3 * tunnel, 0.3);
    glide(engineGain.gain, (0.035 + 0.05 * speed + 0.04 * boost) * (1 + 0.8 * tunnel), 0.3);

    glide(windTone.frequency, 350 + 1000 * speed + 1100 * boost, 0.4);
    glide(windGain.gain, (0.16 * speed * speed + 0.08 * boost) * gust * (1 - 0.4 * tunnel) * (1 - 0.6 * clear), 0.4);

    const whine = 280 + 140 * speed + 620 * boost;
    glide(whineA.frequency, whine, 0.6);
    glide(whineB.frequency, whine * 1.5, 0.6);
    glide(whineGain.gain, 0.014 * boost * boost, 0.4);

    glide(tunnelIn.gain, 0.6 * tunnel, 0.2);
    glide(tunnelLP.frequency, 20000 * (2600 / 20000) ** tunnel, 0.18);
    glide(tunnelLP.Q, 0.6 + 2.2 * tunnel, 0.2);
    glide(tubeSend.gain, 1.5 * tunnel, 0.18);
    glide(padTone.frequency, 1800 + 2600 * mood + 1200 * boost + 2200 * clear + 900 * swell, 1.5);

    const colour = clamp01((full - 0.15) / 0.55);
    glide(padColour.gain, colour, 0.6);
    glide(padLevel.gain, (0.82 + 0.18 * colour) * (1 + 0.45 * swell) * (1 + 0.12 * clear), 0.5);
    glide(leadBus.gain, clamp01((full - 0.2) / 0.4) * (1 + 0.3 * clear), 0.8);
    glide(shimmerGain.gain, Math.min(1, swell + 0.7 * clear) * 2.6, 0.6);
    glide(hornOut.gain, 1 - tunnel, 0.2);
  }

  return {
    update(state) {
      const now = ctx.currentTime;
      control(now, state);
      places(state.places);
      glide(bedGain.gain, BED_LEVEL * (0.3 + 0.7 * state.density) * (1 - state.clear) * (1 - 0.9 * state.tunnel), 0.6);
      compose(now, state.mood);
    },
    thunder,
    whoosh,
    pass,
    pa,
    jingle,
    setMuted(muted) {
      mute.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.08);
    },
    setMusic(on) {
      musicDry.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.15);
      musicWet.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.15);
    },
    setFx(on) {
      master.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.15);
    },
  };
}

/* ---------- public API ---------- */

export function createAudio() {
  let ctx = null;
  let engine = null;
  let unavailable = false;
  let muted = false;
  let musicOn = true;
  let fxOn = true;

  const isRunning = () => engine !== null && ctx.state === 'running';

  return {
    start() {
      if (unavailable) return;
      if (!ctx) {
        try {
          const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
          ctx = new Context({ latencyHint: 'playback' });
          engine = createEngine(ctx);
          if (muted) engine.setMuted(true);
          if (!musicOn) engine.setMusic(false);
          if (!fxOn) engine.setFx(false);
        } catch {
          unavailable = true;
          engine = null;
          ctx?.close?.()?.catch?.(() => {});
          console.warn('Audio unavailable: running silent.');
          return;
        }
      }
      if (ctx.state !== 'running') ctx.resume()?.catch?.(() => {});
    },
    get running() {
      return isRunning();
    },
    update(_dt, s) {
      if (!isRunning()) return;
      engine.update({
        speed: clamp01(s?.speed),
        boost: clamp01(s?.boost),
        tunnel: clamp01(s?.tunnel),
        rain: clamp01(s?.rain),
        mood: clamp01(s?.mood),
        density: clampOr(s?.density, 1),
        clear: clampOr(s?.clear, 0),
        swell: clampOr(s?.swell, 0),
        places: s?.places ?? [],
      });
    },
    thunder(strength) {
      if (isRunning()) engine.thunder(clamp01(strength));
    },
    whoosh(strength) {
      if (isRunning()) engine.whoosh(clamp01(strength));
    },
    pass(kind, side, strength = 1) {
      if (isRunning()) engine.pass(kind, side, clamp01(strength));
    },
    // Distant billboard sound: side -1 left, 0 centre, 1 right. Ignored while
    // one of the same kind is still sounding.
    pa(side = 0, strength = 1) {
      if (isRunning()) engine.pa(Math.max(-1, Math.min(1, Number(side) || 0)), clamp01(strength));
    },
    jingle(side = 0, strength = 1) {
      if (isRunning()) engine.jingle(Math.max(-1, Math.min(1, Number(side) || 0)), clamp01(strength));
    },
    setMuted(value) {
      muted = Boolean(value);
      if (engine) engine.setMuted(muted);
    },
    setMusic(on) { musicOn = Boolean(on); if (engine) engine.setMusic(musicOn); },
    setFx(on) { fxOn = Boolean(on); if (engine) engine.setFx(fxOn); },
  };
}
