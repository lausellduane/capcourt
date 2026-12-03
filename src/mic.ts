/**
 * The microphone, for any screen that takes a spoken trade. The recognizer
 * is one for the whole app and every screen hears its events, so each use
 * answers only for the listening it started itself.
 */
import { useCallback, useRef, useState } from 'react';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { track } from './analytics';
import { vocabulary } from './api';

// Player and team names, passed to the recognizer so it favours them.
let names: string[] = [];
let asked = false;
const loadNames = () => {
  if (asked) return;
  asked = true;
  void vocabulary().then((phrases) => {
    names = phrases;
  });
};

/** Whichever screen started the listening now going on. */
let owner: object | null = null;

interface Options {
  /**
   * Called once with what was heard, when the speaker stops. `others` are the
   * recognizer's other guesses at the same words, likeliest first: a name it
   * got wrong in its first guess is often right in a later one.
   */
  onText: (text: string, others: string[]) => void;
  /** Called with a sentence to show when listening can't start or fails. */
  onProblem: (message: string) => void;
}

export function useMic({ onText, onProblem }: Options) {
  const me = useRef({}).current;
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  // What the recognizer has heard this time, and whether it was passed on yet.
  const session = useRef<{ transcript: string; others: string[]; sent: boolean }>({ transcript: '', others: [], sent: false });
  const handlers = useRef({ onText, onProblem });
  handlers.current = { onText, onProblem };
  loadNames();

  const sendHeard = useCallback(() => {
    const s = session.current;
    if (s.sent || !s.transcript.trim()) return;
    s.sent = true;
    setHeard('');
    // That the mic was used, not what was heard.
    track('spoke');
    handlers.current.onText(s.transcript, s.others);
  }, []);

  useSpeechRecognitionEvent('start', () => {
    if (owner === me) setListening(true);
  });
  useSpeechRecognitionEvent('result', (event) => {
    if (owner !== me) return;
    const transcript = event.results[0]?.transcript ?? '';
    session.current.transcript = transcript;
    session.current.others = event.results
      .slice(1)
      .map((guess) => guess.transcript)
      .filter((guess) => guess && guess !== transcript);
    setHeard(transcript);
    if (event.isFinal) sendHeard();
  });
  useSpeechRecognitionEvent('end', () => {
    if (owner !== me) return;
    owner = null;
    setListening(false);
    // Some devices end without marking a result final.
    sendHeard();
    setHeard('');
  });
  useSpeechRecognitionEvent('error', (event) => {
    if (owner !== me) return;
    setListening(false);
    if (event.error === 'aborted') return;
    track('mic_problem', { error: event.error });
    handlers.current.onProblem(
      event.error === 'no-speech'
        ? "I didn't hear anything. Tap the mic and try again."
        : event.error === 'not-allowed'
          ? 'Cap Court needs microphone and speech recognition permission. You can also type below.'
          : `Speech recognition failed (${event.error}). You can type below.`,
    );
  });

  const start = useCallback(async () => {
    session.current = { transcript: '', others: [], sent: false };
    setHeard('');
    try {
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!permission.granted) {
        handlers.current.onProblem('Cap Court needs microphone permission to listen. You can also type below.');
        return;
      }
      owner = me;
      ExpoSpeechRecognitionModule.start({
        lang: 'en-US',
        interimResults: true,
        continuous: false,
        contextualStrings: names,
      });
    } catch {
      if (owner === me) owner = null;
      handlers.current.onProblem("Speech recognition isn't available here. You can type below.");
    }
  }, [me]);

  const stop = useCallback(() => ExpoSpeechRecognitionModule.stop(), []);
  /** Stops listening and throws away what was heard. */
  const cancel = useCallback(() => {
    if (owner !== me) return;
    session.current.sent = true;
    ExpoSpeechRecognitionModule.abort();
  }, [me]);

  return { listening, heard, start, stop, cancel };
}
