import { Linking, Platform, Share } from 'react-native';
import type { View } from 'react-native';
import type { SavedTrade } from './saved';
import { loadImageModules } from './shareImage';

/** The most a post on X can hold. */
const SHORT_LIMIT = 280;
const SIGN_OFF = 'Checked with Cap Court';

/** "MIA ↔ BKN", for subjects and titles. */
export const shareTitle = (trade: SavedTrade) =>
  `NBA trade idea: ${[...new Set(trade.trade.flatMap((leg) => [leg.from, leg.to]))].join(' ↔ ')}`;

/**
 * The trade written out as a short post. With `short`, salaries are dropped if
 * that is what it takes to fit a post on X.
 */
export function shareText(trade: SavedTrade, short = false): string {
  const write = (withSalaries: boolean) => {
    const lines = trade.trade.map((leg) => {
      const assets = leg.assets.map((a) => (withSalaries && a.detail ? `${a.label} (${a.detail})` : a.label));
      return `${leg.fromName} → ${leg.toName}: ${assets.join(', ')}`;
    });
    const verdict = trade.valid ? 'legal under the CBA' : 'not legal under the CBA';
    return [`NBA trade idea (${verdict}):`, '', ...lines, '', SIGN_OFF].join('\n');
  };
  const full = write(true);
  return short && full.length > SHORT_LIMIT ? write(false) : full;
}

export interface ShareTarget {
  id: string;
  name: string;
  /** Background of the round tile that stands in for the network (no logos are used). */
  color: string;
  /** One or two letters shown on the tile. */
  mark: string;
  /**
   * How the share happens:
   * - `link`: opens the network's own compose page with the text filled in.
   * - `sheet`: the network takes text only from the phone's share sheet, so that opens instead;
   *   on the web the text is copied and the site opened, ready to paste.
   */
  via: 'link' | 'sheet';
  /** The compose page, for `link`; the site to open after copying, for `sheet` on the web. */
  url: (trade: SavedTrade) => string;
  /** Only makes sense on a phone. */
  phoneOnly?: boolean;
  /** The app a picture can be handed to directly on a phone, where that is possible. */
  app?: { social: string; androidPackage: string };
}

const q = encodeURIComponent;

export const SHARE_TARGETS: ShareTarget[] = [
  {
    id: 'x',
    name: 'X',
    color: '#111111',
    mark: 'X',
    via: 'link',
    app: { social: 'twitter', androidPackage: 'com.twitter.android' },
    url: (t) => `https://x.com/intent/post?text=${q(shareText(t, true))}`,
  },
  { id: 'threads', name: 'Threads', color: '#1f1f1f', mark: '@', via: 'link', url: (t) => `https://www.threads.net/intent/post?text=${q(shareText(t))}` },
  { id: 'bluesky', name: 'Bluesky', color: '#0a7aff', mark: 'B', via: 'link', url: (t) => `https://bsky.app/intent/compose?text=${q(shareText(t, true))}` },
  {
    id: 'reddit',
    name: 'Reddit',
    color: '#ff4500',
    mark: 'R',
    via: 'link',
    url: (t) => `https://www.reddit.com/submit?type=TEXT&title=${q(shareTitle(t))}&text=${q(shareText(t))}`,
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    color: '#1fa855',
    mark: 'W',
    via: 'link',
    app: { social: 'whatsapp', androidPackage: 'com.whatsapp' },
    url: (t) => `https://wa.me/?text=${q(shareText(t))}`,
  },
  {
    id: 'telegram',
    name: 'Telegram',
    color: '#2aabee',
    mark: 'T',
    via: 'link',
    app: { social: 'telegram', androidPackage: 'org.telegram.messenger' },
    // Telegram's share page is built around a link; with none to give, the text goes in its place.
    url: (t) => `https://t.me/share/url?url=${q(shareText(t))}`,
  },
  {
    id: 'messages',
    name: 'Messages',
    color: '#34c759',
    mark: 'M',
    via: 'link',
    phoneOnly: true,
    // iOS wants "&" before the body; everything else wants "?".
    url: (t) => `sms:${Platform.OS === 'ios' ? '&' : '?'}body=${q(shareText(t))}`,
  },
  {
    id: 'email',
    name: 'Email',
    color: '#6b7280',
    mark: '✉',
    via: 'link',
    url: (t) => `mailto:?subject=${q(shareTitle(t))}&body=${q(shareText(t))}`,
  },
  // These two have no compose page that accepts text.
  {
    id: 'facebook',
    name: 'Facebook',
    color: '#1877f2',
    mark: 'f',
    via: 'sheet',
    app: { social: 'facebook', androidPackage: 'com.facebook.katana' },
    url: () => 'https://www.facebook.com/',
  },
  {
    id: 'instagram',
    name: 'Instagram',
    color: '#c13584',
    mark: 'IG',
    via: 'sheet',
    app: { social: 'instagram', androidPackage: 'com.instagram.android' },
    url: () => 'https://www.instagram.com/',
  },
];

const onWeb = Platform.OS === 'web';
const touchDevice = () =>
  !onWeb || (typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0);

/** The targets worth showing on this device. */
export const shareTargets = () => SHARE_TARGETS.filter((t) => !t.phoneOnly || touchDevice());

/** Whether the device has its own share sheet (every phone; some browsers). */
export const hasShareSheet = () =>
  !onWeb || (typeof navigator !== 'undefined' && typeof navigator.share === 'function');

/** Whether text can be copied (the web; the phone build has no clipboard module). */
export const canCopy = () => onWeb && typeof navigator !== 'undefined' && Boolean(navigator.clipboard);

export async function copyText(trade: SavedTrade): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(shareText(trade));
    return true;
  } catch {
    return false;
  }
}

/** Opens the phone's or browser's own share sheet, which lists every app that can take text. */
export async function openShareSheet(trade: SavedTrade): Promise<void> {
  try {
    await Share.share({ message: shareText(trade), title: shareTitle(trade) });
  } catch {
    // Closing the sheet without choosing is not an error worth reporting.
  }
}

/** Whether this build can share the card as a picture. */
export const canShareImage = () => loadImageModules() !== null;

/**
 * Takes a picture of the card and opens the phone's share menu with it.
 * Returns a note for the user if it couldn't.
 */
export async function shareImage(card: View | null, trade: SavedTrade): Promise<string | undefined> {
  const modules = loadImageModules();
  if (!modules || !card) return "This build of the app can't share pictures yet.";
  try {
    const uri = await modules.captureRef(card, { format: 'png', quality: 1, result: 'tmpfile' });
    await modules.shareAsync(uri, { mimeType: 'image/png', dialogTitle: shareTitle(trade) });
    return undefined;
  } catch {
    return "Couldn't make the picture. You can still share the text.";
  }
}

/**
 * Shares the picture to one network. Where the phone can hand it straight to
 * that app it does; otherwise the phone's share menu opens with the picture,
 * and the note says which app to pick.
 */
export async function shareImageTo(
  target: ShareTarget,
  card: View | null,
  trade: SavedTrade,
): Promise<string | undefined> {
  const modules = loadImageModules();
  if (!modules || !card) return "This build of the app can't share pictures yet.";
  let uri: string;
  try {
    uri = await modules.captureRef(card, { format: 'png', quality: 1, result: 'tmpfile' });
  } catch {
    return "Couldn't make the picture. You can still share the text.";
  }
  if (target.app && modules.shareToApp && (await modules.shareToApp(uri, target.app))) return undefined;
  try {
    await modules.shareAsync(uri, { mimeType: 'image/png', dialogTitle: `Share to ${target.name}` });
  } catch {
    return "Couldn't open the share menu.";
  }
  return `Pick ${target.name} in the menu.`;
}

// ---- Pictures on the web ----

/** Where to start a post with nothing filled in, for pasting a copied picture into. */
const BLANK_COMPOSE: Record<string, string> = {
  x: 'https://x.com/intent/post',
  threads: 'https://www.threads.net/intent/post',
  bluesky: 'https://bsky.app/intent/compose',
  reddit: 'https://www.reddit.com/submit?type=IMAGE',
  whatsapp: 'https://web.whatsapp.com/',
  telegram: 'https://web.telegram.org/',
  facebook: 'https://www.facebook.com/',
  instagram: 'https://www.instagram.com/',
};

const fileOf = (blob: Blob) => new File([blob], 'capcourt-trade.png', { type: 'image/png' });

/** Whether this browser can hand a picture to its own share menu (most phones; some desktops). */
export function canShareWebImage(blob: Blob): boolean {
  try {
    return onWeb && typeof navigator.share === 'function' && navigator.canShare?.({ files: [fileOf(blob)] }) === true;
  } catch {
    return false;
  }
}

/** Opens the browser's share menu with the picture. */
export async function shareWebImage(blob: Blob, trade: SavedTrade): Promise<void> {
  try {
    await navigator.share({ files: [fileOf(blob)], title: shareTitle(trade) });
  } catch {
    // Closing the menu without choosing is not an error worth reporting.
  }
}

/** Puts the picture on the clipboard, ready to paste into a post. */
export async function copyWebImage(blob: Blob): Promise<boolean> {
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    return false;
  }
}

/** Saves the picture as a file. */
export function downloadWebImage(url: string, name = 'capcourt-trade.png'): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/**
 * Shares the picture to one network from a browser. A web page can't attach
 * a picture to another site's post, so the picture is copied and the
 * network's blank post opened, ready for a paste. Returns the note to show.
 */
export async function shareWebImageTo(
  target: ShareTarget,
  image: { blob: Blob; url: string },
): Promise<string> {
  const copied = await copyWebImage(image.blob);
  if (!copied) {
    downloadWebImage(image.url);
    return `Picture saved to your downloads. Attach it to your ${target.name} ${target.id === 'email' ? 'message' : 'post'}.`;
  }
  const blank = BLANK_COMPOSE[target.id];
  if (blank) open(blank);
  return blank
    ? `Picture copied. Paste it into ${target.name} with Ctrl+V.`
    : `Picture copied. Paste it into your ${target.name === 'Email' ? 'email' : 'message'} with Ctrl+V.`;
}

function open(url: string): void {
  // On the web a new tab keeps the app open behind the compose page.
  if (onWeb && !/^(?:sms|mailto):/.test(url)) window.open(url, '_blank', 'noopener');
  else void Linking.openURL(url).catch(() => {});
}

/**
 * Shares to one target. Returns a note to show the user when something
 * other than "the compose page opened" happened.
 */
export async function shareTo(target: ShareTarget, trade: SavedTrade): Promise<string | undefined> {
  if (target.via === 'link') {
    open(target.url(trade));
    return undefined;
  }
  if (!onWeb) {
    await openShareSheet(trade);
    return undefined;
  }
  const copied = canCopy() && (await copyText(trade));
  open(target.url(trade));
  return copied
    ? `Text copied. Paste it into your ${target.name} post.`
    : `${target.name} can't be given the text directly; copy it from the card.`;
}
