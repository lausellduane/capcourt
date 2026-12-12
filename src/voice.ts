/**
 * Speaking replies aloud in the voice the user chose. The voices are made by
 * the Cap Court server, a sentence at a time, so the first is heard while the
 * rest are still being made. If the server can't speak, the device's own
 * voice says it instead.
 */
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import type { AudioPlayer } from 'expo-audio';
import * as Speech from 'expo-speech';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { VOICES, voicesOf } from '../server/src/voices';
import type { Voice } from '../server/src/voices';
import { track } from './analytics';
import { API_URL } from './api';
import { getSettings } from './settings';
import type { Settings } from './settings';

export type VoiceKind = Settings['voice'];
export type VoiceTone = Settings['tone'];
export type { Voice };
export { voicesOf };

export const VOICE_KINDS: { id: VoiceKind; label: string }[] = [
  { id: 'female', label: 'Female' },
  { id: 'male', label: 'Male' },
  { id: 'robot', label: 'Robot' },
];

// The server's voices change pace only; the device's stand-in voice can shift pitch too.
export const VOICE_TONES: { id: VoiceTone; label: string; rate: number; pitch: number }[] = [
  { id: 'calm', label: 'Calm', rate: 0.8, pitch: 0.85 },
  { id: 'natural', label: 'Natural', rate: 1, pitch: 1 },
  { id: 'upbeat', label: 'Upbeat', rate: 1.22, pitch: 1.2 },
];

/** The voice in use: the one chosen, or the first of its kind. */
export function currentVoice(settings: Pick<Settings, 'voice' | 'voiceId'> = getSettings()): Voice {
  const ofKind = voicesOf(settings.voice);
  return ofKind.find((v) => v.id === settings.voiceId) ?? ofKind[0] ?? VOICES[0];
}

/** "$16.20M" as it should be said: "16.2 million dollars". */
const spoken = (text: string) =>
  text.replace(/\$(\d+(?:\.\d+)?)M\b/g, (_, n: string) => `${parseFloat(n)} million dollars`);

/**
 * Longer sentences are spoken in parts. Short parts matter most early on: the
 * second is made while the brief opening one plays, so it must be quick to make.
 */
const LONG = 80;

/** A long sentence in parts, broken where a speaker would pause. */
function clauses(sentence: string): string[] {
  if (sentence.length <= LONG) return [sentence];
  const out: string[] = [];
  // After a semicolon or colon, or before a comma's "and", "or", "so", "but".
  for (const piece of sentence.split(/(?<=[;:])\s+|(?<=,)\s+(?=(?:and|or|so|but)\b)/)) {
    const last = out[out.length - 1];
    if (last && last.length + piece.length < LONG) out[out.length - 1] = `${last} ${piece}`;
    else out.push(piece);
  }
  return out;
}

/**
 * The pieces a reply is spoken in, each made and played on its own. The first
 * is kept short so speaking starts quickly; very short ones ride with a neighbour.
 */
function pieces(text: string): string[] {
  const parts = text.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [text];
  const out: string[] = [];
  for (const part of parts.map((p) => p.trim()).filter(Boolean)) {
    const last = out[out.length - 1];
    // A full stop inside a number ("16.2") or after "Jr." isn't the end of a sentence.
    if (last && /\d\.$/.test(last) && /^\d/.test(part)) out[out.length - 1] = last + part;
    else if (last && /\b(Jr|Sr|vs|St)\.$/.test(last)) out[out.length - 1] = `${last} ${part}`;
    // Two short sentences are said in one go, except the opening one.
    else if (last && out.length > 1 && last.length + part.length < 60) out[out.length - 1] = `${last} ${part}`;
    else out.push(part);
  }
  return out.flatMap(clauses);
}

// Each new thing to say, and each stop, makes whatever came before stale.
let turn = 0;

// Whether a reply is being spoken, for anything on screen that shows it.
let speaking = false;
const watchers = new Set<() => void>();
function setSpeaking(now: boolean): void {
  if (speaking === now) return;
  speaking = now;
  for (const watcher of watchers) watcher();
}
const watch = (watcher: () => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};
/** True from when a reply starts being made into speech until the last of it is heard. */
export const useSpeaking = () =>
  useSyncExternalStore(
    watch,
    () => speaking,
    () => speaking,
  );
let player: AudioPlayer | undefined;
/** Told whether the sentence was heard, or false when it never started. */
let finish: ((played: boolean) => void) | undefined;
/** A sentence that has made no sound after this long, in milliseconds, is taken as not going to. */
const START_WITHIN = 5000;

/**
 * Gets an iPhone ready to speak. Left alone, the ring switch on its side silences a reply even
 * at full volume. Someone who asks the app something expects to hear the answer, and the app
 * has its own mute, so a reply plays whatever the switch says. Sounds played afterwards do too.
 */
async function loud(): Promise<void> {
  if (Platform.OS !== 'ios') return;
  try {
    await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false });
  } catch {
    // Left as it was.
  }
}

function release(played = true): void {
  const done = finish;
  finish = undefined;
  try {
    player?.pause();
    player?.remove();
  } catch {
    // Already gone.
  }
  player = undefined;
  done?.(played);
}

/** Whether the device has a voice of its own. Some browsers, such as the one inside another app, have none. */
const deviceVoice = (): boolean => Platform.OS !== 'web' || typeof globalThis.speechSynthesis !== 'undefined';

/** Stops anything being said. */
export function stopSpeaking(): void {
  turn++;
  release();
  if (deviceVoice()) void Speech.stop().catch(() => {});
  setSpeaking(false);
}

const urlFor = (text: string, voice: Voice, speed: number) =>
  `${API_URL}/api/speech?voice=${voice.id}&speed=${speed}&text=${encodeURIComponent(text)}`;

/** Has the server make one sentence, so that playing it afterwards starts at once. */
async function prepare(url: string): Promise<boolean> {
  try {
    const res = await fetch(url);
    return res.ok;
  } catch {
    return false;
  }
}

/** Plays one prepared sentence to the end. False if it could not be played. */
function play(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    finish = resolve;
    try {
      // The sound is kept hold of between sentences: letting go of it would cut off the mic if it had just been tapped.
      const mine = createAudioPlayer({ uri: url }, { keepAudioSessionActive: true });
      player = mine;
      let started = false;
      setTimeout(() => {
        if (player === mine && !started) release(false);
      }, START_WITHIN);
      mine.addListener('playbackStatusUpdate', (status) => {
        if (player !== mine) return;
        if (status.playing || status.currentTime > 0) started = true;
        if (status.error) release(false);
        else if (status.didJustFinish) release();
      });
      mine.play();
    } catch {
      release(false);
    }
  });
}

/** The device's own voice, for when the server can't speak. */
function sayOnDevice(text: string, tone: (typeof VOICE_TONES)[number], kind: VoiceKind, mine: number): void {
  // Devices don't say which voices are men's; a lowered pitch stands in for one, and a very low one for a robot.
  const standIn = { female: 1, male: 0.72, robot: 0.55 }[kind];
  const over = () => {
    if (mine === turn) setSpeaking(false);
  };
  // With no voice on the device at all, the reply stays on screen only.
  if (!deviceVoice()) return over();
  Speech.speak(text, {
    language: 'en-US',
    rate: tone.rate,
    pitch: tone.pitch * standIn,
    onDone: over,
    onStopped: over,
    onError: over,
  });
}

/** Speaks `text` in the chosen voice and tone, cutting off anything still being said. */
export async function say(text: string): Promise<void> {
  stopSpeaking();
  const mine = turn;
  setSpeaking(true);
  const settings = getSettings();
  const voice = currentVoice(settings);
  const tone = VOICE_TONES.find((t) => t.id === settings.tone) ?? VOICE_TONES[1];
  const parts = pieces(spoken(text));
  const urls = parts.map((part) => urlFor(part, voice, tone.rate));

  // The pieces are made one after another without waiting for playback, so
  // the server gets ahead and there is no gap between them.
  const ready: Promise<boolean>[] = [];
  for (let i = 0; i < urls.length; i++) {
    ready.push((ready[i - 1] ?? Promise.resolve(true)).then((ok) => (ok && mine === turn ? prepare(urls[i]) : false)));
  }

  await loud();
  if (mine !== turn) return;

  for (let i = 0; i < urls.length; i++) {
    const ok = await ready[i];
    if (mine !== turn) return;
    if (!ok) return sayOnDevice(parts.slice(i).join(' '), tone, settings.voice, mine);
    const played = await play(urls[i]);
    if (mine !== turn) return;
    if (!played) {
      // The server made it but this device would not play it: its own voice says the rest.
      track('voice_problem', { why: 'no_sound' });
      return sayOnDevice(parts.slice(i).join(' '), tone, settings.voice, mine);
    }
  }
  setSpeaking(false);
}
