/**
 * Speaks text in one of the app's voices, using Kokoro, an open speech model
 * that runs on this machine: no account, no per-use cost. The model (about
 * 310 MB) is downloaded the first time it is needed and kept after that.
 */
import { EFFECTS } from './effects.ts';
import { VOICES } from './voices.ts';

const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
// The full-precision model. The compact one ("q8") is a quarter of the size but, on a
// desktop processor, takes four times as long to speak: too slow to keep ahead of playback.
const MODEL_PRECISION = 'fp32';
/** Longest text spoken in one request; the app sends a sentence at a time. */
export const MAX_SPEECH_CHARS = 600;
const MIN_SPEED = 0.6;
const MAX_SPEED = 1.5;

interface Generated {
  audio: Float32Array;
  sampling_rate: number;
}
interface Model {
  generate(text: string, options: { voice: string; speed: number }): Promise<Generated>;
}

let model: Promise<Model> | undefined;

/** Loads the model once. A failed load is forgotten, so the next request tries again. */
export function loadSpeechModel(): Promise<Model> {
  model ??= import('kokoro-js')
    .then(({ KokoroTTS }) => KokoroTTS.from_pretrained(MODEL_ID, { dtype: MODEL_PRECISION, device: 'cpu' }) as Promise<Model>)
    .catch((e) => {
      model = undefined;
      throw e;
    });
  return model;
}

/** 16-bit mono WAV, which every phone and browser plays. */
function toWav({ audio, sampling_rate }: Generated): Buffer {
  const wav = Buffer.alloc(44 + audio.length * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + audio.length * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // one channel
  wav.writeUInt32LE(sampling_rate, 24);
  wav.writeUInt32LE(sampling_rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(audio.length * 2, 40);
  for (let i = 0; i < audio.length; i++) {
    const s = Math.max(-1, Math.min(1, audio[i]));
    wav.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  return wav;
}

// Recently spoken sentences, so asking twice (the app fetches, then plays) costs nothing.
const CACHE_SIZE = 40;
const cache = new Map<string, Buffer>();
// The model speaks one sentence at a time; requests wait their turn.
let queue: Promise<unknown> = Promise.resolve();

export class SpeechRequestError extends Error {}

/** The audio of `text` in the given voice. `speed` is 1 for the voice's natural pace. */
export function speak(text: string, voiceId: string, speed = 1): Promise<Buffer> {
  const said = text.trim();
  if (!said) throw new SpeechRequestError('Nothing to say.');
  if (said.length > MAX_SPEECH_CHARS) throw new SpeechRequestError(`Text is longer than ${MAX_SPEECH_CHARS} characters.`);
  const voice = VOICES.find((v) => v.id === voiceId);
  if (!voice) throw new SpeechRequestError(`Unknown voice "${voiceId}".`);
  const effect = voice.effect && EFFECTS[voice.effect];
  const pace = Math.max(MIN_SPEED, Math.min(MAX_SPEED, Number.isFinite(speed) ? speed : 1));

  const key = `${voiceId}|${pace.toFixed(2)}|${said}`;
  const ready = cache.get(key);
  if (ready) return Promise.resolve(ready);

  const result = queue.then(async () => {
    const again = cache.get(key);
    if (again) return again;
    const tts = await loadSpeechModel();
    const made = await tts.generate(said, { voice: voice.speaker, speed: pace * (effect?.speed ?? 1) });
    // A robot is a speaker put through an effect.
    const wav = toWav(effect ? { audio: effect.apply(made.audio, made.sampling_rate), sampling_rate: made.sampling_rate } : made);
    cache.set(key, wav);
    if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
    return wav;
  });
  queue = result.catch(() => {});
  return result;
}
