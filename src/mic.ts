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

/** How long to wait before listening again after being cut off, in milliseconds. */
const RETRY_AFTER = 350;

const listen = () =>
  ExpoSpeechRecognitionModule.start({
    lang: 'en-US',
    interimResults: true,
    continuous: false,
    contextualStrings: names,
  });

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
  // `again` is set while a second try is on its way, and `tried` once it has been used.
  const session = useRef({ transcript: '', others: [] as string[], sent: false, tried: false, again: false });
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
    if (session.current.again) {
      // Cut off before a word was heard: listen again once whatever cut in has let go of the sound.
      session.current.again = false;
      setTimeout(() => {
        if (owner !== me) return;
        if (session.current.sent) {
          owner = null;
          setListening(false);
          return;
        }
        try {
          listen();
        } catch {
          owner = null;
          setListening(false);
        }
      }, RETRY_AFTER);
      return;
    }
    owner = null;
    setListening(false);
    // Some devices end without marking a result final.
    sendHeard();
    setHeard('');
  });
  useSpeechRecognitionEvent('error', (event) => {
    if (owner !== me) return;
    // On an iPhone, sound that was just stopped lets go of the audio a moment later, and that
    // cuts off the listening that has only begun. Nothing was said yet, so try once more, quietly.
    const s = session.current;
    if (event.error === 'interrupted' && !s.tried && !s.sent && !s.transcript.trim()) {
      s.tried = true;
      s.again = true;
      return;
    }
    // An error is the end of this listening, whether or not an 'end' follows it.
    owner = null;
    setListening(false);
    setHeard('');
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

  const asking = useRef(false);
  const start = useCallback(async () => {
    // A second tap while the first is still getting under way (the permission questions, or the
    // moment before the recognizer says it has started) would start it twice, and the second
    // start cuts off the first.
    if (asking.current || owner === me) return;
    asking.current = true;
    session.current = { transcript: '', others: [], sent: false, tried: false, again: false };
    setHeard('');
    try {
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync().finally(() => {
        asking.current = false;
      });
      if (!permission.granted) {
        handlers.current.onProblem('Cap Court needs microphone permission to listen. You can also type below.');
        return;
      }
      owner = me;
      listen();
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
