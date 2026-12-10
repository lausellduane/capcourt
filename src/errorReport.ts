/**
 * What is sent about an error: its kind, what it said, and where in the
 * app's code it happened. An error message can quote whatever the code was
 * handling at the time, so anything quoted is taken out before it is sent,
 * along with the query part of any address.
 *
 * Kept free of anything from the phone or the browser, so it can be tested
 * as it is.
 */

/** Errors with the same kind and message are counted as one, on the first this many characters. */
export const LONGEST_MESSAGE = 300;
export const LONGEST_STACK = 8000;

export interface ErrorReport {
  type: string;
  message: string;
  /** The lines of the stack trace that name a place in the code, or nothing if there were none. */
  stack: string | undefined;
}

/** A name in single quotes, as in "reading 'score'": part of the code, not something a player wrote. */
const CODE_NAME = /^[A-Za-z_$][\w$.]{0,39}$/;

/** Takes out what an error may be quoting, and what follows the "?" or "#" of an address. */
export function scrub(text: string): string {
  return text
    .replace(/(https?:\/\/[^\s?#)]+)[?#][^\s)]*/g, '$1')
    .replace(/"[^"]*"|`[^`]*`/g, '"…"')
    .replace(/'([^']*)'/g, (all, inner: string) => (CODE_NAME.test(inner) ? all : "'…'"))
    .replace(/\s+/g, ' ')
    .trim();
}

/** A line of a stack trace that says where: "at name (file:1:2)" or "name@file:1:2". The rest repeat the message. */
const FRAME = /^\s*at\s|^[^\s@]*@\S/;

export function describeError(error: unknown): ErrorReport {
  const thrown = (typeof error === 'object' && error !== null ? error : {}) as { name?: unknown; message?: unknown; stack?: unknown };
  const type = typeof thrown.name === 'string' ? thrown.name.slice(0, 100) : '';
  const said = typeof thrown.message === 'string' ? thrown.message : typeof error === 'string' ? error : '';
  const frames =
    typeof thrown.stack === 'string'
      ? thrown.stack
          .split('\n')
          .filter((line) => FRAME.test(line))
          .map((line) => line.trim().replace(/(https?:\/\/[^\s?#)]+)[?#][^\s):]*/g, '$1'))
          .join('\n')
          .slice(0, LONGEST_STACK)
      : '';
  return { type, message: scrub(said).slice(0, LONGEST_MESSAGE), stack: frames || undefined };
}
