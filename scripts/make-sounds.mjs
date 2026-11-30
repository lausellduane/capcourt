// Makes the game's short sound effects as WAV files in assets/sounds.
// They are plain tones built here, so there is nothing to license or download.
// Run with: node scripts/make-sounds.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RATE = 22050;
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'sounds');
mkdirSync(out, { recursive: true });

/** One note: a tone that starts at once and dies away. `shape` 0 is pure, 1 is buzzy. */
function note({ hz, start, length, volume = 0.5, shape = 0 }) {
  return (t) => {
    const at = t - start;
    if (at < 0 || at > length) return 0;
    const attack = Math.min(1, at / 0.006);
    const decay = Math.exp((-4 * at) / length);
    const phase = 2 * Math.PI * hz * at;
    // A second, quieter tone an octave up gives a bell-like ring; odd harmonics give a buzz.
    const pure = Math.sin(phase) + 0.35 * Math.sin(2 * phase);
    const buzz = Math.sin(phase) + Math.sin(3 * phase) / 3 + Math.sin(5 * phase) / 5;
    return volume * attack * decay * ((1 - shape) * pure + shape * buzz);
  };
}

function write(name, seconds, notes) {
  const samples = Math.round(seconds * RATE);
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    const t = i / RATE;
    const value = notes.reduce((total, n) => total + n(t), 0);
    wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value)) * 32767), 44 + i * 2);
  }
  writeFileSync(join(out, name), wav);
  console.log(`${name}: ${(wav.length / 1024).toFixed(1)} KB`);
}

// Right: two quick rising notes.
write('right.wav', 0.45, [
  note({ hz: 659.25, start: 0, length: 0.2 }),
  note({ hz: 987.77, start: 0.11, length: 0.34 }),
]);

// Wrong: a short low buzz that drops.
write('wrong.wav', 0.4, [
  note({ hz: 185, start: 0, length: 0.18, shape: 1, volume: 0.4 }),
  note({ hz: 138.6, start: 0.15, length: 0.25, shape: 1, volume: 0.4 }),
]);

// Milestone: a rising run of four notes.
write('milestone.wav', 0.9, [
  note({ hz: 523.25, start: 0, length: 0.22 }),
  note({ hz: 659.25, start: 0.1, length: 0.22 }),
  note({ hz: 783.99, start: 0.2, length: 0.22 }),
  note({ hz: 1046.5, start: 0.3, length: 0.6, volume: 0.55 }),
]);
