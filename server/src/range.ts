/**
 * Which bytes of a file a request asks for. An iPhone's audio player will not
 * play a sound from a server that can't hand it over in parts: it first asks
 * for the first two bytes, then for the rest.
 */
export interface ByteRange {
  start: number;
  /** The last byte wanted, counted from 0. */
  end: number;
}

/**
 * The part of a `size`-byte file that a Range header asks for: undefined when
 * there is no header or it is one this server doesn't follow (the whole file
 * is sent then), and 'none' when it asks for bytes the file doesn't have.
 */
export function byteRange(header: string | undefined, size: number): ByteRange | 'none' | undefined {
  if (!header) return undefined;
  const asked = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!asked || (asked[1] === '' && asked[2] === '')) return undefined;
  if (asked[1] === '') {
    // "-500" is the last 500 bytes.
    const last = Number(asked[2]);
    if (last === 0 || size === 0) return 'none';
    return { start: Math.max(0, size - last), end: size - 1 };
  }
  const start = Number(asked[1]);
  const end = asked[2] === '' ? size - 1 : Math.min(Number(asked[2]), size - 1);
  if (start >= size || start > end) return 'none';
  return { start, end };
}
