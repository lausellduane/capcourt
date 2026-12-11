/**
 * The game's sounds and phone buzzes. Both are extras: if a sound can't be
 * played or the phone can't buzz, nothing is said about it.
 */
import { createAudioPlayer } from 'expo-audio';
import type { AudioPlayer } from 'expo-audio';
import { Platform, Vibration } from 'react-native';
import { getSettings } from './settings';

export type Moment = 'right' | 'wrong' | 'milestone';

const SOUNDS: Record<Moment, number> = {
  right: require('../assets/sounds/right.wav'),
  wrong: require('../assets/sounds/wrong.wav'),
  milestone: require('../assets/sounds/milestone.wav'),
};

// One player per sound, made the first time it is needed and kept.
const players: Partial<Record<Moment, AudioPlayer>> = {};

function playSound(moment: Moment): void {
  try {
    const player = (players[moment] ??= createAudioPlayer(SOUNDS[moment], { keepAudioSessionActive: true }));
    void player.seekTo(0);
    player.play();
  } catch {
    // No sound on this device.
  }
}

/** The buzz for each moment, as on-off milliseconds, for phones without finer control. */
const PATTERNS: Record<Moment, number[]> = {
  right: [0, 25],
  wrong: [0, 70, 60, 70],
  milestone: [0, 30, 50, 30, 50, 60],
};

function buzz(moment: Moment): void {
  if (Platform.OS === 'web') return;
  try {
    // Loaded here, not at the top: an app built before this module was added doesn't have it.
    const Haptics = require('expo-haptics') as typeof import('expo-haptics');
    const kind =
      moment === 'wrong' ? Haptics.NotificationFeedbackType.Error : Haptics.NotificationFeedbackType.Success;
    Haptics.notificationAsync(kind).catch(() => Vibration.vibrate(PATTERNS[moment]));
  } catch {
    try {
      Vibration.vibrate(PATTERNS[moment]);
    } catch {
      // No buzz on this device.
    }
  }
}

/** Marks a moment in the game with a buzz and, unless sound is off, a sound. */
export function mark(moment: Moment): void {
  buzz(moment);
  if (!getSettings().muted) playSound(moment);
}
