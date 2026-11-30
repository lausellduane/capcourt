import type { EffectId } from './effects.ts';

/** The voices replies can be spoken in: five women, five men and five robots. */
export interface Voice {
  id: string;
  /** The name shown to the user. */
  name: string;
  kind: 'female' | 'male' | 'robot';
  /** Shown under the name: the accent, or for a robot the kind of sound. */
  style: string;
  /** The speech model's speaker behind the voice. */
  speaker: string;
  /** Robots are a speaker put through an effect. */
  effect?: EffectId;
}

// The first of each kind is the default.
export const VOICES: Voice[] = [
  { id: 'af_heart', name: 'Harper', kind: 'female', style: 'American', speaker: 'af_heart' },
  { id: 'af_bella', name: 'Bella', kind: 'female', style: 'American', speaker: 'af_bella' },
  { id: 'af_nicole', name: 'Nicole', kind: 'female', style: 'American', speaker: 'af_nicole' },
  { id: 'af_sarah', name: 'Sarah', kind: 'female', style: 'American', speaker: 'af_sarah' },
  { id: 'bf_emma', name: 'Emma', kind: 'female', style: 'British', speaker: 'bf_emma' },

  { id: 'am_michael', name: 'Michael', kind: 'male', style: 'American', speaker: 'am_michael' },
  { id: 'am_fenrir', name: 'Marcus', kind: 'male', style: 'American', speaker: 'am_fenrir' },
  { id: 'am_puck', name: 'Tyler', kind: 'male', style: 'American', speaker: 'am_puck' },
  { id: 'bm_george', name: 'George', kind: 'male', style: 'British', speaker: 'bm_george' },
  { id: 'bm_fable', name: 'Oliver', kind: 'male', style: 'British', speaker: 'bm_fable' },

  { id: 'robot_bolt', name: 'Bolt', kind: 'robot', style: 'Metallic', speaker: 'am_michael', effect: 'metallic' },
  { id: 'robot_zap', name: 'Zap', kind: 'robot', style: 'Buzzing', speaker: 'af_bella', effect: 'ring' },
  { id: 'robot_mono', name: 'Mono', kind: 'robot', style: 'One note', speaker: 'am_fenrir', effect: 'monotone' },
  { id: 'robot_titan', name: 'Titan', kind: 'robot', style: 'Low and heavy', speaker: 'bm_george', effect: 'heavy' },
  { id: 'robot_chip', name: 'Chip', kind: 'robot', style: 'Lo-fi', speaker: 'af_heart', effect: 'lofi' },
];

export const voicesOf = (kind: Voice['kind']) => VOICES.filter((v) => v.kind === kind);
