// ═══════════════════════════════════════════════════════
//  TEMPLE ESCAPE — PROCEDURAL SOUND ENGINE
//  All sounds generated in real-time via Web Audio API
// ═══════════════════════════════════════════════════════

const SoundEngine = (() => {
  let ctx = null;
  let masterGain = null;
  let musicNodes = [];
  let musicPlaying = false;

  function init() {
    if (ctx) return;
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      masterGain = ctx.createGain();
      masterGain.gain.value = 0.6;
      masterGain.connect(ctx.destination);
    } catch(e) { console.warn('Web Audio not supported'); }
  }

  function resume() {
    if (ctx && ctx.state === 'suspended') ctx.resume();
  }

  function noise(duration, freq, type='sine', vol=0.3, decay=true) {
    if (!ctx) return;
    const osc  = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    if (decay) gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.connect(gain); gain.connect(masterGain);
    osc.start(); osc.stop(ctx.currentTime + duration);
  }

  function sweep(startFreq, endFreq, duration, type='sine', vol=0.3) {
    if (!ctx) return;
    const osc  = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(endFreq, ctx.currentTime + duration);
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.connect(gain); gain.connect(masterGain);
    osc.start(); osc.stop(ctx.currentTime + duration);
  }

  function bufferNoise(duration, vol=0.15) {
    if (!ctx) return;
    const bufSize = ctx.sampleRate * duration;
    const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i=0; i<bufSize; i++) data[i] = Math.random()*2-1;
    const src  = ctx.createBufferSource();
    const gain = ctx.createGain();
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass'; filt.frequency.value = 300; filt.Q.value = 0.5;
    src.buffer = buf;
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    src.connect(filt); filt.connect(gain); gain.connect(masterGain);
    src.start(); src.stop(ctx.currentTime + duration);
  }

  const sounds = {
    coin()    { sweep(880, 1320, 0.12, 'sine',    0.25); sweep(1320,2000,0.08,'sine',0.15); },
    jump()    { sweep(220, 440,  0.18, 'sine',    0.3);  },
    slide()   { sweep(440, 180,  0.15, 'sawtooth',0.2);  },
    land()    { bufferNoise(0.08, 0.2); noise(0.08, 80, 'sine', 0.3); },
    hit()     { bufferNoise(0.3, 0.35); sweep(200,60,0.3,'sawtooth',0.4); },
    relic()   {
      [523,659,784,1047].forEach((f,i)=>{
        setTimeout(()=>noise(0.2,f,'sine',0.3), i*80);
      });
    },
    shield()  { sweep(400,800,0.15,'sine',0.25); sweep(800,1200,0.1,'sine',0.2); },
    magnet()  { noise(0.4, 440,'sawtooth',0.15); },
    gameOver(){
      sweep(440,220,0.4,'sawtooth',0.4);
      setTimeout(()=>sweep(220,110,0.6,'sawtooth',0.35),400);
      setTimeout(()=>bufferNoise(0.5,0.2),600);
    },
    levelUp() {
      [523,659,784,1047,1318].forEach((f,i)=>{
        setTimeout(()=>noise(0.15,f,'sine',0.25), i*60);
      });
    },
    footstep(){ bufferNoise(0.06, 0.06); },
  };

  // ── Atmospheric music loop ──────────────────────────────
  function startMusic() {
    if (!ctx || musicPlaying) return;
    musicPlaying = true;
    playMusicLoop();
  }

  function stopMusic() {
    musicPlaying = false;
    musicNodes.forEach(n => { try { n.stop(); } catch(e){} });
    musicNodes = [];
  }

  const NOTES = [196,220,246,261,293,329,349,392];
  let beatIdx = 0;

  function playMusicLoop() {
    if (!ctx || !musicPlaying) return;
    const now = ctx.currentTime;
    const bpm = 140;
    const beat = 60 / bpm;

    // Bass drum
    const bassOsc  = ctx.createOscillator();
    const bassGain = ctx.createGain();
    bassOsc.type = 'sine';
    bassOsc.frequency.setValueAtTime(120, now);
    bassOsc.frequency.exponentialRampToValueAtTime(40, now + beat * 0.3);
    bassGain.gain.setValueAtTime(0.35, now);
    bassGain.gain.exponentialRampToValueAtTime(0.001, now + beat * 0.4);
    bassOsc.connect(bassGain); bassGain.connect(masterGain);
    bassOsc.start(now); bassOsc.stop(now + beat);
    musicNodes.push(bassOsc);

    // Melodic note every other beat
    if (beatIdx % 2 === 0) {
      const mNote = NOTES[beatIdx % NOTES.length];
      const mOsc  = ctx.createOscillator();
      const mGain = ctx.createGain();
      mOsc.type = 'triangle';
      mOsc.frequency.value = mNote;
      mGain.gain.setValueAtTime(0.07, now);
      mGain.gain.exponentialRampToValueAtTime(0.001, now + beat * 1.5);
      mOsc.connect(mGain); mGain.connect(masterGain);
      mOsc.start(now); mOsc.stop(now + beat * 2);
      musicNodes.push(mOsc);
    }

    beatIdx++;
    setTimeout(playMusicLoop, beat * 1000);
  }

  return { init, resume, sounds, startMusic, stopMusic };
})();