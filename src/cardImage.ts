/**
 * The share card drawn as a picture in a web browser, where there is no
 * native screenshot to take. It follows the layout of ShareCard in
 * TradeCards.tsx: two teams split the card in half, three to five share a
 * grid, and each part lists what that team receives. If the card's look
 * changes there, change it here as well.
 */
import { Platform } from 'react-native';
import { ZONE_NAME, capView, millions } from '../server/src/capView';
import { MARKS, PAD as SCALE_PAD, ZONE_COLOR } from './CapPicture';
import type { SavedTrade } from './saved';
import { INNER_C, LOGO_GOLD, LOGO_WHITE, OUTER_C } from './Logo';
import { BRAND_GAP, BRAND_MARK, colorOf, sidesOf } from './TradeCards';
import type { TeamSide } from './TradeCards';

export interface CardImage {
  blob: Blob;
  /** An address for the picture, for showing a preview. */
  url: string;
  /** Size in the card's own units (the picture itself is three times this, to stay sharp). */
  width: number;
  height: number;
}

const WIDTH = 330;
const SCALE = 3;
const PAD_X = 14;
const PAD_TOP = 14;
const PAD_BOTTOM = 16;
const GAP = 2;
const FOOTER = 50;
const LEAN = 0.05;
const DARK = '#101013';
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

interface Line {
  text: string;
  font: string;
  color: string;
  height: number;
  spacing?: number;
  after?: number;
}

/** Breaks text into at most `max` lines that fit `width`, ending in an ellipsis if cut. */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, max: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= max) return lines;
  const kept = lines.slice(0, max);
  let last = `${kept[max - 1]}…`;
  while (last.length > 2 && ctx.measureText(last).width > width) last = `${last.slice(0, -2)}…`;
  kept[max - 1] = last;
  return kept;
}

/** The lines of one team's part, top to bottom. */
function linesFor(ctx: CanvasRenderingContext2D, side: TeamSide, width: number, showFrom: boolean): Line[] {
  const lines: Line[] = [
    { text: side.id, font: `800 34px ${FONT}`, color: '#fff', height: 38, spacing: -1 },
    { text: 'RECEIVES', font: `700 10px ${FONT}`, color: 'rgba(255,255,255,0.65)', height: 14, spacing: 1.2, after: 8 },
  ];
  if (side.gets.length === 0) {
    lines.push({ text: 'Nothing back', font: `italic 400 13px ${FONT}`, color: 'rgba(255,255,255,0.6)', height: 18 });
  }
  for (const asset of side.gets) {
    ctx.font = `700 15px ${FONT}`;
    for (const text of wrap(ctx, asset.label, width, 2)) {
      lines.push({ text, font: `700 15px ${FONT}`, color: '#fff', height: 19 });
    }
    const detail = [asset.detail, showFrom ? `from ${asset.from}` : undefined].filter(Boolean).join(' · ');
    if (detail) lines.push({ text: detail, font: `400 12px ${FONT}`, color: 'rgba(255,255,255,0.75)', height: 17 });
    lines[lines.length - 1].after = 8;
  }
  return lines;
}

const heightOf = (lines: Line[]) =>
  PAD_TOP + lines.reduce((sum, l) => sum + l.height + (l.after ?? 0), 0) - (lines[lines.length - 1]?.after ?? 0) + PAD_BOTTOM;

function write(ctx: CanvasRenderingContext2D, lines: Line[], x: number, top: number, align: 'left' | 'right') {
  let y = top + PAD_TOP;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  for (const line of lines) {
    ctx.font = line.font;
    ctx.fillStyle = line.color;
    // Not every browser has letter spacing on a canvas; it is a nicety.
    (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${line.spacing ?? 0}px`;
    ctx.fillText(line.text, x, y + line.height / 2);
    y += line.height + (line.after ?? 0);
  }
}

const MUTED = '#a1a1aa';
const TEXT = '#f4f4f5';
const TRACK = '#242428';
const WARNING = '#f59e0b';

/**
 * The cap picture under the trade, as CapPicture draws it on the phone: a
 * legend, then each team's payroll before and after on a bar against the
 * cap, the tax and the two aprons. Returns its height and how to draw it.
 */
function capBlock(ctx: CanvasRenderingContext2D, trade: SavedTrade): { height: number; draw: (top: number) => void } {
  const none = { height: 0, draw: () => {} };
  const cap = trade.cap;
  if (!cap?.lines || cap.teams.length === 0 || cap.teams[0].postTradeTeamSalary === undefined) return none;
  const names: Record<string, string> = {};
  for (const leg of trade.trade) {
    names[leg.from] = leg.fromName;
    names[leg.to] = leg.toName;
  }
  const views = cap.teams.map((team) => capView(team, cap.lines));
  const points = views.flatMap((v) => [v.before, v.after, v.marks.cap, v.marks.second]);
  const low = Math.min(...points) - SCALE_PAD;
  const high = Math.max(...points) + SCALE_PAD;
  const inner = WIDTH - PAD_X * 2;
  const at = (n: number) => PAD_X + Math.max(0, Math.min(1, (n - low) / (high - low))) * inner;

  // Lay each team out first: the lines under a bar wrap, so its height isn't known until measured.
  const DETAIL = `400 12px ${FONT}`;
  const teams = views.map((view) => {
    ctx.font = DETAIL;
    const details: { text: string; color: string }[] = [];
    const add = (text: string, color = MUTED) => {
      for (const line of wrap(ctx, text, inner, 3)) details.push({ text: line, color });
    };
    add(`${view.standing}${view.players !== undefined ? ` · ${view.players} players` : ''}`);
    if (view.zoneBefore) add(`Before the trade: ${ZONE_NAME[view.zoneBefore].toLowerCase()}`);
    if (view.hardCap) {
      add(
        `${view.hardCap.isNew ? 'This trade hard-caps them' : 'Hard-capped'} at the ${view.hardCap.level} apron: ${
          view.hardCap.room >= 0 ? `${millions(view.hardCap.room)} of room left` : `${millions(view.hardCap.room)} over it`
        }`,
        view.hardCap.isNew ? WARNING : MUTED,
      );
    }
    return { view, details, height: 12 + 24 + 24 + 24 + details.length * 17 };
  });
  const height = PAD_TOP + 20 + 19 + teams.reduce((sum, team) => sum + team.height, 0) + 8;

  const draw = (top: number) => {
    const spaced = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
    const text = (value: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign = 'left', spacing = 0) => {
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      spaced.letterSpacing = `${spacing}px`;
      ctx.fillText(value, x, y);
    };
    const bar = (x: number, y: number, width: number, h: number, radius: number) => {
      ctx.beginPath();
      ctx.roundRect(x, y, Math.max(0, width), h, radius);
    };

    let y = top + PAD_TOP;
    text('CAP PICTURE WHEN SAVED', PAD_X, y + 7, `700 10px ${FONT}`, MUTED, 'left', 0.8);
    y += 20;
    let x = PAD_X;
    for (const mark of MARKS) {
      ctx.fillStyle = mark.color;
      bar(x, y + 2, 3, 11, 1);
      ctx.fill();
      text(mark.label, x + 8, y + 8, `400 11px ${FONT}`, MUTED);
      x += 8 + ctx.measureText(mark.label).width + 12;
    }
    y += 19;

    for (const { view, details } of teams) {
      const color = ZONE_COLOR[view.zone];
      y += 12;
      // The team, and the zone it ends up in.
      const zone = ZONE_NAME[view.zone];
      ctx.font = `700 11px ${FONT}`;
      const chip = ctx.measureText(zone).width + 16;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      bar(WIDTH - PAD_X - chip + 0.5, y + 0.5, chip - 1, 19, 9.5);
      ctx.stroke();
      text(zone, WIDTH - PAD_X - chip / 2, y + 10, `700 11px ${FONT}`, color, 'center');
      ctx.font = `700 13px ${FONT}`;
      const name = wrap(ctx, names[view.teamId] ?? view.teamId, inner - chip - 8, 1)[0];
      text(name, PAD_X, y + 10, `700 13px ${FONT}`, MUTED);
      y += 24;

      // Payroll before and after, and the change.
      const before = `${millions(view.before)} → `;
      text(before, PAD_X, y + 10, `400 15px ${FONT}`, MUTED);
      const beforeWidth = ctx.measureText(before).width;
      text(millions(view.after), PAD_X + beforeWidth, y + 10, `600 15px ${FONT}`, TEXT);
      const change = view.after - view.before;
      text(
        Math.abs(change) < 50_000 ? 'no change' : `${change > 0 ? '+' : '−'}${millions(change)}`,
        WIDTH - PAD_X,
        y + 10,
        `400 13px ${FONT}`,
        MUTED,
        'right',
      );
      y += 24;

      // The bar: what was there, then what the trade added (solid) or took away (an outline).
      const trackTop = y + 6;
      ctx.fillStyle = TRACK;
      bar(PAD_X, trackTop, inner, 8, 4);
      ctx.fill();
      ctx.save();
      bar(PAD_X, trackTop, inner, 8, 4);
      ctx.clip();
      const kept = Math.min(view.before, view.after);
      const moved = Math.max(view.before, view.after);
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = color;
      ctx.fillRect(PAD_X, trackTop, at(kept) - PAD_X, 8);
      ctx.globalAlpha = 1;
      if (moved > kept) {
        if (view.after > view.before) {
          ctx.fillRect(at(kept), trackTop, at(moved) - at(kept), 8);
        } else {
          ctx.strokeStyle = color;
          ctx.setLineDash([3, 2]);
          ctx.strokeRect(at(kept) + 0.5, trackTop + 0.5, at(moved) - at(kept) - 1, 7);
          ctx.setLineDash([]);
        }
      }
      ctx.restore();
      for (const mark of MARKS) {
        ctx.fillStyle = mark.color;
        bar(at(view.marks[mark.key]) - 1, y + 2, 2, 16, 1);
        ctx.fill();
      }
      y += 24;

      for (const line of details) {
        text(line.text, PAD_X, y + 8, DETAIL, line.color);
        y += 17;
      }
    }
  };
  return { height, draw };
}

/**
 * Draws the card for a saved trade, with its cap picture under the trade if
 * asked. Resolves null off the web or if the browser can't.
 */
export async function renderCardImage(trade: SavedTrade, withCap = false): Promise<CardImage | null> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const sides = sidesOf(trade);
  const two = sides.length === 2;
  const lean = WIDTH * LEAN;

  // Lay out first, to know how tall the card is.
  interface Cell {
    side: TeamSide;
    x: number;
    width: number;
    lines: Line[];
  }
  const rows: { cells: Cell[]; height: number }[] = [];
  if (two) {
    const textWidth = WIDTH / 2 - PAD_X - (lean + 6);
    const cells = sides.map((side, i) => ({
      side,
      x: i * (WIDTH / 2),
      width: WIDTH / 2,
      lines: linesFor(ctx, side, textWidth, false),
    }));
    rows.push({ cells, height: Math.max(...cells.map((c) => heightOf(c.lines))) });
  } else {
    for (let i = 0; i < sides.length; i += 2) {
      const pair = sides.slice(i, i + 2);
      const width = pair.length === 2 ? (WIDTH - GAP) / 2 : WIDTH;
      const cells = pair.map((side, k) => ({
        side,
        x: k * (width + GAP),
        width,
        lines: linesFor(ctx, side, width - PAD_X * 2, true),
      }));
      rows.push({ cells, height: Math.max(...cells.map((c) => heightOf(c.lines))) });
    }
  }
  const artHeight = rows.reduce((sum, r) => sum + r.height, 0) + GAP * (rows.length - 1);
  const cap = withCap ? capBlock(ctx, trade) : { height: 0, draw: () => {} };
  // Where the footer starts: under the trade, and under the cap picture when there is one.
  const footerTop = artHeight + cap.height;
  const height = Math.ceil(footerTop + FOOTER);

  canvas.width = WIDTH * SCALE;
  canvas.height = height * SCALE;
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = DARK;
  ctx.fillRect(0, 0, WIDTH, height);

  if (two) {
    const [left, right] = rows[0].cells;
    const mid = WIDTH / 2;
    const h = rows[0].height;
    const half = (points: [number, number][], color: string) => {
      ctx.beginPath();
      points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    };
    half([[0, 0], [mid + lean, 0], [mid - lean, h], [0, h]], colorOf(left.side.id));
    half([[mid + lean, 0], [WIDTH, 0], [WIDTH, h], [mid - lean, h]], colorOf(right.side.id));
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(0, 0, WIDTH, h);
    write(ctx, left.lines, PAD_X, 0, 'left');
    write(ctx, right.lines, WIDTH - PAD_X, 0, 'right');
  } else {
    let top = 0;
    for (const row of rows) {
      for (const cell of row.cells) {
        ctx.fillStyle = colorOf(cell.side.id);
        ctx.fillRect(cell.x, top, cell.width, row.height);
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.fillRect(cell.x, top, cell.width, row.height);
        write(ctx, cell.lines, cell.x + PAD_X, top, 'left');
      }
      top += row.height + GAP;
    }
  }

  // Footer: the verdict on the left, the app's mark and name on the right.
  const verdict = trade.valid ? '#22c55e' : '#ef4444';
  cap.draw(artHeight);

  const centre = footerTop + FOOTER / 2;
  ctx.strokeStyle = verdict;
  ctx.lineWidth = 1.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.arc(PAD_X + 6.5, centre, 5.8, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  if (trade.valid) {
    ctx.moveTo(PAD_X + 3.9, centre + 0.2);
    ctx.lineTo(PAD_X + 5.8, centre + 2.1);
    ctx.lineTo(PAD_X + 9.2, centre - 1.9);
  } else {
    ctx.moveTo(PAD_X + 4.4, centre - 2.1);
    ctx.lineTo(PAD_X + 8.6, centre + 2.1);
    ctx.moveTo(PAD_X + 8.6, centre - 2.1);
    ctx.lineTo(PAD_X + 4.4, centre + 2.1);
  }
  ctx.stroke();
  write(
    ctx,
    [{ text: trade.valid ? 'Legal under the CBA' : 'Not legal under the CBA', font: `700 12px ${FONT}`, color: verdict, height: FOOTER - PAD_TOP * 2 }],
    PAD_X + 18,
    footerTop,
    'left',
  );
  const name = { text: 'Cap Court', font: `800 15px ${FONT}`, color: '#fff', height: FOOTER - PAD_TOP * 2, spacing: -0.3 };
  write(ctx, [name], WIDTH - PAD_X, footerTop, 'right');
  // The mark sits just left of the name. It is drawn on a 120-unit grid, a little right of that grid's middle.
  ctx.font = name.font;
  const nameWidth = ctx.measureText(name.text).width;
  if (typeof Path2D !== 'undefined') {
    ctx.save();
    ctx.translate(WIDTH - PAD_X - nameWidth - BRAND_GAP - BRAND_MARK, centre - BRAND_MARK / 2);
    ctx.scale(BRAND_MARK / 120, BRAND_MARK / 120);
    ctx.translate(-6.5, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = LOGO_WHITE;
    ctx.lineWidth = 15;
    ctx.stroke(new Path2D(OUTER_C));
    ctx.strokeStyle = LOGO_GOLD;
    ctx.lineWidth = 13;
    ctx.stroke(new Path2D(INNER_C));
    ctx.restore();
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return null;
  return { blob, url: URL.createObjectURL(blob), width: WIDTH, height };
}
