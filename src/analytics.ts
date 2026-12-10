/**
 * Usage analytics, sent to PostHog: which screens are opened, which games
 * are played and how they go, how long a visit lasts, and what went wrong.
 * It is here to show how the app is used, not who uses it.
 *
 * What is sent is an event name, a few plain facts about it (a level, a
 * count, right or wrong), and a random id made up on this device. Never a
 * name, the leaderboard name, anything typed or said, or a trade. An error
 * is sent as its kind, its message with anything it quotes taken out, and
 * where in the code it happened: see errorReport.ts.
 *
 * It is off unless EXPO_PUBLIC_POSTHOG_KEY is set, and the player can turn
 * it off in Settings. Events go straight to PostHog's capture API, so there
 * is no native code and nothing to rebuild.
 */
import Constants from 'expo-constants';
import { AppState, Dimensions, Platform } from 'react-native';
import { describeError } from './errorReport';
import { AsyncStorage } from './storage';

const KEY = process.env.EXPO_PUBLIC_POSTHOG_KEY ?? '';
/** PostHog's US cloud unless told otherwise; the EU one is https://eu.i.posthog.com. */
const HOST = (process.env.EXPO_PUBLIC_POSTHOG_HOST ?? 'https://us.i.posthog.com').replace(/\/+$/, '');

const STORAGE_KEY = 'capcourt.analytics.v1';
/** An error the app could not carry on from, kept until it is known to be sent: the app may close first. */
const CRASH_KEY = 'capcourt.analytics.crash.v1';
/** The most errors reported from one opening of the app, so one that repeats cannot flood. */
const MOST_ERRORS = 30;
const APP_VERSION = Constants.expoConfig?.version;
/** Events are sent together: when this many are waiting, or after this long. */
const FLUSH_AT = 20;
const FLUSH_EVERY = 10_000;
/** The most kept while the network is down; older ones are dropped first. */
const MOST_QUEUED = 200;
/** A visit ends after this long with nothing happening, as PostHog itself counts it. */
const SESSION_GAP = 30 * 60_000;

type Value = string | number | boolean | null | undefined;
export type Properties = Record<string, Value>;

interface Queued {
  event: string;
  properties: Record<string, Value>;
  timestamp: string;
}

const randomBytes = (count: number) => {
  const bytes = new Uint8Array(count);
  const random = (globalThis as { crypto?: { getRandomValues?: (array: Uint8Array) => void } }).crypto;
  if (random?.getRandomValues) random.getRandomValues(bytes);
  else for (let i = 0; i < count; i++) bytes[i] = Math.floor(Math.random() * 256);
  return bytes;
};

/** A UUID version 7: the time first, then random. PostHog expects session ids in this form. */
export function uuid7(now = Date.now()): string {
  const bytes = randomBytes(16);
  for (let i = 0; i < 6; i++) bytes[i] = Math.floor(now / 2 ** (8 * (5 - i))) % 256;
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * What kind of device this is, in the property names PostHog's own charts
 * read: the system, phone or desktop, and the screen size. Nothing that
 * tells one phone from another of the same kind.
 */
function deviceFacts(): Record<string, Value> {
  const { width, height } = Dimensions.get('window');
  const size = { $screen_width: Math.round(width), $screen_height: Math.round(height) };
  if (Platform.OS !== 'web') {
    return { ...size, $os: Platform.OS === 'ios' ? 'iOS' : 'Android', $device_type: 'Mobile' };
  }
  const agent = (globalThis as { navigator?: { userAgent?: string } }).navigator?.userAgent ?? '';
  const $os = /Android/.test(agent)
    ? 'Android'
    : /iPhone|iPad|iPod/.test(agent)
      ? 'iOS'
      : /Windows/.test(agent)
        ? 'Windows'
        : /Mac OS X/.test(agent)
          ? 'Mac OS X'
          : /Linux/.test(agent)
            ? 'Linux'
            : undefined;
  return { ...size, $os, $device_type: /Android|iPhone|iPod|Mobile/.test(agent) ? 'Mobile' : /iPad|Tablet/.test(agent) ? 'Tablet' : 'Desktop' };
}

/** This device, to PostHog: a random id of its own, tied to nothing else, not even the leaderboard's. */
let deviceId = '';
/** The player's choice in Settings; on until they say otherwise. */
let allowed = true;
let session = { id: '', last: 0 };
let screenName = '';
let queue: Queued[] = [];
let sending = false;

const ready = AsyncStorage.getItem(STORAGE_KEY)
  .then((stored) => {
    deviceId = stored ? (JSON.parse(stored) as { id?: string }).id ?? '' : '';
  })
  .catch(() => {})
  .then(() => {
    if (deviceId) return;
    deviceId = uuid7();
    void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ id: deviceId })).catch(() => {});
  })
  // A crash from last time that never got sent goes out now, ahead of everything else.
  .then(() => AsyncStorage.getItem(CRASH_KEY))
  .then((stored) => {
    if (!stored) return;
    void AsyncStorage.setItem(CRASH_KEY, '').catch(() => {});
    const crash = JSON.parse(stored) as Queued;
    if (on() && typeof crash.event === 'string') queue.unshift(crash);
  })
  .catch(() => {});

/** Whether this build has anywhere to send usage data at all. */
export const ANALYTICS_AVAILABLE = KEY !== '';

/** Whether anything is recorded at all: a key is set, and the player hasn't turned it off. */
const on = () => KEY !== '' && allowed;

/** Called by the settings as they load and change. Turning it off throws away what was waiting. */
export function setAnalyticsAllowed(next: boolean): void {
  allowed = next;
  if (!next) queue = [];
}

/** Records something that happened. `properties` are plain facts only: see the note at the top of this file. */
export function track(event: string, properties: Properties = {}): void {
  if (!on()) return;
  const now = Date.now();
  if (!session.id || now - session.last > SESSION_GAP) session = { id: uuid7(now), last: now };
  session.last = now;
  queue.push({
    event,
    properties: {
      ...properties,
      $session_id: session.id,
      $screen_name: screenName || undefined,
      $lib: 'capcourt',
      platform: Platform.OS,
      ...deviceFacts(),
      // Events are counted, not gathered into a profile of a person.
      $process_person_profile: false,
    },
    timestamp: new Date(now).toISOString(),
  });
  if (queue.length > MOST_QUEUED) queue = queue.slice(-MOST_QUEUED);
  if (queue.length >= FLUSH_AT) void flush();
}

let errorsReported = 0;

/**
 * Records that something went wrong. `fatal` means the app could not carry on.
 * A fatal one is also kept on the device, in case the app closes before it is sent.
 */
export function reportError(error: unknown, fatal: boolean): void {
  try {
    if (!on() || errorsReported >= MOST_ERRORS) return;
    errorsReported++;
    const { type, message, stack } = describeError(error);
    track('$exception', { $exception_type: type, $exception_message: message, $exception_stack: stack, $exception_fatal: fatal, $app_version: APP_VERSION });
    const sent = queue[queue.length - 1];
    if (fatal && sent?.event === '$exception') void AsyncStorage.setItem(CRASH_KEY, JSON.stringify(sent)).catch(() => {});
    void flush();
  } catch {
    // Reporting an error must never be the cause of another.
  }
}

/** Records a screen coming into view. The same screen twice in a row counts once. */
export function screen(name: string): void {
  if (name === screenName) return;
  screenName = name;
  track('$screen', { $screen_name: name });
}

/** Sends what is waiting. Anything that fails to send waits for the next time. */
export async function flush(): Promise<void> {
  if (sending || queue.length === 0 || !on()) return;
  sending = true;
  await ready;
  const batch = queue;
  queue = [];
  try {
    const response = await fetch(`${HOST}/batch/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: KEY,
        batch: batch.map((item) => ({
          event: item.event,
          properties: { ...item.properties, distinct_id: deviceId },
          timestamp: item.timestamp,
        })),
      }),
    });
    if (!response.ok && response.status >= 500) throw new Error(String(response.status));
    // A crash that has gone out need not be kept for the next opening.
    if (batch.some((item) => item.properties.$exception_fatal === true)) void AsyncStorage.setItem(CRASH_KEY, '').catch(() => {});
  } catch {
    // No network, or PostHog is down: keep them, oldest first, unless it has since been turned off.
    if (on()) queue = [...batch, ...queue].slice(-MOST_QUEUED);
  } finally {
    sending = false;
  }
}

// Sent on a timer, and whenever the app is put away, when it may not get another chance.
if (KEY !== '') {
  setInterval(() => void flush(), FLUSH_EVERY);
  let state = AppState.currentState;
  // In a browser these fire each time the tab loses or gains focus, which says nothing about a visit.
  // There the events still go out when the tab is left; only the phone records being put away and brought back.
  const phone = Platform.OS !== 'web';
  AppState.addEventListener('change', (next) => {
    if (next === state) return;
    if (next === 'active') {
      if (phone) track('Application Became Active');
    } else if (state === 'active') {
      if (phone) track('Application Backgrounded');
      void flush();
    }
    state = next;
  });
  track('Application Opened');

  // Errors nothing in the app caught. On a phone the system says whether the app can carry on;
  // in a browser the page stays open, so none there is counted as fatal.
  type Handler = (error: unknown, isFatal?: boolean) => void;
  const phoneErrors = (globalThis as { ErrorUtils?: { getGlobalHandler?: () => Handler | undefined; setGlobalHandler?: (handler: Handler) => void } }).ErrorUtils;
  const page = globalThis as { addEventListener?: (type: string, listener: (event: { error?: unknown; message?: unknown; reason?: unknown }) => void) => void };
  if (phone && phoneErrors?.setGlobalHandler) {
    const before = phoneErrors.getGlobalHandler?.();
    phoneErrors.setGlobalHandler((error, isFatal) => {
      reportError(error, isFatal === true);
      before?.(error, isFatal);
    });
  } else if (!phone && page.addEventListener) {
    page.addEventListener('error', (event) => reportError(event.error ?? event.message, false));
    page.addEventListener('unhandledrejection', (event) => reportError(event.reason, false));
  }
}
