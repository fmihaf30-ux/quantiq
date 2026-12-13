// ============================================================================
// smcPrimitive.ts — Native Lightweight-Charts canvas primitive for SMC shapes
//
// Two z-layers:
//   bottom -> soft zone fills (behind candles)
//   top    -> borders, dashed lines, labels (above candles)
// Every shape is anchored to its origin candle timestamp and true price height.
// ============================================================================

import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  Time,
} from 'lightweight-charts';
import type { SmcShape } from '../../lib/quantiq-smc/types';

export interface SmcPalette {
  obBullFill: string;
  obBullStroke: string;
  obBullText: string;
  obBearFill: string;
  obBearStroke: string;
  obBearText: string;
  fvgFill: string;
  fvgText: string;
  liq: string;
  bosUp: string;
  bosDown: string;
  structText: string;
  labelBg: string;
  premiumFill: string;
  discountFill: string;
  premiumText: string;
  discountText: string;
  eqLine: string;
}

export const getSmcPalette = (isLight: boolean): SmcPalette =>
  isLight
    ? {
        obBullFill: 'rgba(109,88,235,0.14)',
        obBullStroke: 'rgba(109,88,235,0.80)',
        obBullText: '#6d58eb',
        obBearFill: 'rgba(109,88,235,0.14)',
        obBearStroke: 'rgba(109,88,235,0.80)',
        obBearText: '#6d58eb',
        fvgFill: 'rgba(217,119,6,0.13)',
        fvgText: '#b45309',
        liq: 'rgba(2,132,199,0.90)',
        bosUp: 'rgba(13,148,136,0.90)',
        bosDown: 'rgba(220,38,38,0.90)',
        structText: '#475569',
        labelBg: 'rgba(255,255,255,0.85)',
        premiumFill: 'rgba(220,38,38,0.06)',
        discountFill: 'rgba(13,148,136,0.06)',
        premiumText: '#dc2626',
        discountText: '#0d9488',
        eqLine: 'rgba(100,116,139,0.65)',
      }
    : {
        obBullFill: 'rgba(139,124,240,0.14)',
        obBullStroke: 'rgba(139,124,240,0.70)',
        obBullText: '#a78bfa',
        obBearFill: 'rgba(139,124,240,0.14)',
        obBearStroke: 'rgba(139,124,240,0.70)',
        obBearText: '#a78bfa',
        fvgFill: 'rgba(242,183,61,0.10)',
        fvgText: '#f2b73d',
        liq: 'rgba(56,189,248,0.85)',
        bosUp: 'rgba(45,212,191,0.90)',
        bosDown: 'rgba(248,113,113,0.90)',
        structText: '#94a3b8',
        labelBg: 'rgba(10,12,20,0.75)',
        premiumFill: 'rgba(239,83,80,0.07)',
        discountFill: 'rgba(38,166,154,0.07)',
        premiumText: '#f87171',
        discountText: '#2dd4bf',
        eqLine: 'rgba(148,163,184,0.55)',
      };

const FONT = "10px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
const FONT_BOLD = "700 10px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
const FONT_SMALL = "700 9px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

type Layer = 'bottom' | 'top';

class SmcRenderer implements IPrimitivePaneRenderer {
  private placed: { x1: number; x2: number; y1: number; y2: number }[] = [];
  constructor(
    private readonly src: SmcCanvasPrimitive,
    private readonly layer: Layer
  ) {}

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  draw(target: any): void {
    target.useMediaCoordinateSpace(
      (scope: { context: CanvasRenderingContext2D; mediaSize: { width: number } }) => {
        const ctx = scope.context;
        const width = scope.mediaSize.width;
        const shapes = this.src.getShapes();
        const pal = this.src.getPalette();
        ctx.save();
        ctx.font = FONT;
        ctx.textBaseline = 'middle';
        this.placed = [];
        for (const s of shapes) {
          if (this.layer === 'bottom') {
            if (s.kind === 'zone') this.drawZoneFill(ctx, width, s, pal);
          } else if (s.kind === 'zone') this.drawZoneEdge(ctx, width, s, pal);
          else if (s.kind === 'hline') this.drawHLine(ctx, width, s, pal);
          else if (s.kind === 'segment') this.drawSegment(ctx, s, pal);
          else if (s.kind === 'label') this.drawLabel(ctx, s, pal);
        }
        ctx.restore();
      }
    );
  }

  /** Nudges a label downward until it no longer overlaps an already-placed label. Returns the adjusted y. */
  private avoid(x1: number, x2: number, y: number): number {
    const h = 12;
    let cy = y;
    for (let guard = 0; guard < 8; guard++) {
      const hit = this.placed.find(
        (r) => x1 < r.x2 && x2 > r.x1 && cy - h / 2 < r.y2 && cy + h / 2 > r.y1
      );
      if (!hit) break;
      cy = hit.y2 + h / 2 + 1;
    }
    this.placed.push({ x1, x2, y1: cy - h / 2, y2: cy + h / 2 });
    return cy;
  }

  private zoneRect(
    width: number,
    s: Extract<SmcShape, { kind: 'zone' }>
  ): { x: number; y: number; w: number; h: number } | null {
    const x1 = this.src.x(s.from);
    const x2 = s.to === 'right' ? width : this.src.x(s.to);
    if (x1 === null && x2 === null) return null;
    const left = x1 ?? -6;
    const right = x2 ?? width;
    const y1 = this.src.y(s.top);
    const y2 = this.src.y(s.bottom);
    if (y1 === null || y2 === null) return null;
    const top = Math.min(y1, y2);
    const h = Math.max(Math.abs(y2 - y1), 2);
    return right - left < 1 ? null : { x: left, y: top, w: right - left, h };
  }

  private zoneColors(style: Extract<SmcShape, { kind: 'zone' }>['style'], pal: SmcPalette) {
    switch (style) {
      case 'ob_bull':
        return { fill: pal.obBullFill, stroke: pal.obBullStroke, text: pal.obBullText };
      case 'ob_bear':
        return { fill: pal.obBearFill, stroke: pal.obBearStroke, text: pal.obBearText };
      case 'fvg':
        return { fill: pal.fvgFill, stroke: null, text: pal.fvgText };
      case 'premium':
        return { fill: pal.premiumFill, stroke: null, text: pal.premiumText };
      case 'discount':
      default:
        return { fill: pal.discountFill, stroke: null, text: pal.discountText };
    }
  }

  private drawZoneFill(
    ctx: CanvasRenderingContext2D,
    width: number,
    s: Extract<SmcShape, { kind: 'zone' }>,
    pal: SmcPalette
  ) {
    const r = this.zoneRect(width, s);
    if (!r) return;
    ctx.fillStyle = this.zoneColors(s.style, pal).fill;
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }

  private drawZoneEdge(
    ctx: CanvasRenderingContext2D,
    width: number,
    s: Extract<SmcShape, { kind: 'zone' }>,
    pal: SmcPalette
  ) {
    const r = this.zoneRect(width, s);
    if (!r) return;
    const c = this.zoneColors(s.style, pal);
    if (c.stroke) {
      ctx.strokeStyle = c.stroke;
      ctx.lineWidth = 1;
      ctx.setLineDash(s.dashed ? [4, 3] : []);
      ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
      ctx.setLineDash([]);
    }
    if (s.label) {
      ctx.font = FONT_BOLD;
      ctx.textAlign = 'right';
      ctx.fillStyle = c.text;
      const tw = ctx.measureText(s.label).width;
      const rx = r.x + r.w - 8;
      // Right-aligned just inside the price axis so labels never collide with candles or each other.
      const ly = this.avoid(rx - tw, rx, r.y + Math.min(12, Math.max(8, r.h / 2)));
      ctx.fillText(s.label, rx, ly);
      ctx.textAlign = 'left';
    }
  }

  private drawHLine(
    ctx: CanvasRenderingContext2D,
    width: number,
    s: Extract<SmcShape, { kind: 'hline' }>,
    pal: SmcPalette
  ) {
    const x1 = this.src.x(s.from);
    const x2 = s.to === 'right' ? width : this.src.x(s.to);
    const y = this.src.y(s.price);
    if (y === null || (x1 === null && x2 === null)) return;
    const left = x1 ?? -6;
    const right = x2 ?? width;
    const color = s.style === 'liq' ? pal.liq : pal.eqLine;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    ctx.setLineDash([]);
    if (s.label) {
      ctx.font = FONT_BOLD;
      const alignRight = s.to === 'right';
      const tw = ctx.measureText(s.label).width;
      const lx = alignRight ? right - 8 : left + 6;
      const ly = this.avoid(alignRight ? lx - tw : lx, alignRight ? lx : lx + tw, y - 8);
      ctx.textAlign = alignRight ? 'right' : 'left';
      ctx.fillStyle = pal.labelBg;
      ctx.fillRect(alignRight ? lx - tw - 3 : lx - 3, ly - 6, tw + 6, 12);
      ctx.fillStyle = color;
      ctx.fillText(s.label, lx, ly);
      ctx.textAlign = 'left';
    }
  }

  private drawSegment(
    ctx: CanvasRenderingContext2D,
    s: Extract<SmcShape, { kind: 'segment' }>,
    pal: SmcPalette
  ) {
    const x1 = this.src.x(s.t1);
    const x2 = this.src.x(s.t2);
    const y = this.src.y(s.price);
    if (x1 === null || x2 === null || y === null) return;
    const color = s.style === 'bos_up' ? pal.bosUp : pal.bosDown;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(x1, y);
    ctx.lineTo(x2, y);
    ctx.stroke();
    ctx.setLineDash([]);
    if (s.label) {
      ctx.font = FONT_SMALL;
      const midX = (x1 + x2) / 2;
      const tw = ctx.measureText(s.label).width;
      ctx.fillStyle = pal.labelBg;
      ctx.fillRect(midX - tw / 2 - 4, y - 15, tw + 8, 12);
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.fillText(s.label, midX, y - 9);
      ctx.textAlign = 'left';
    }
  }

  private drawLabel(
    ctx: CanvasRenderingContext2D,
    s: Extract<SmcShape, { kind: 'label' }>,
    pal: SmcPalette
  ) {
    const x = this.src.x(s.time);
    const y = this.src.y(s.price);
    if (x === null || y === null) return;
    ctx.font = FONT_SMALL;
    const tw = ctx.measureText(s.text).width;
    const ly = s.above ? y - 10 : y + 10;
    ctx.fillStyle = pal.labelBg;
    ctx.fillRect(x - tw / 2 - 3, ly - 6, tw + 6, 12);
    ctx.fillStyle = pal.structText;
    ctx.textAlign = 'center';
    ctx.fillText(s.text, x, ly);
    ctx.textAlign = 'left';
  }
}

class SmcPaneView implements IPrimitivePaneView {
  constructor(
    private readonly src: SmcCanvasPrimitive,
    private readonly layer: Layer
  ) {}
  zOrder() {
    return this.layer;
  }
  renderer(): IPrimitivePaneRenderer {
    return new SmcRenderer(this.src, this.layer);
  }
}

export class SmcCanvasPrimitive implements ISeriesPrimitive<Time> {
  private shapes: SmcShape[] = [];
  private palette: SmcPalette = getSmcPalette(false);
  private param: SeriesAttachedParameter<Time> | null = null;
  private readonly views: IPrimitivePaneView[];

  constructor() {
    this.views = [new SmcPaneView(this, 'bottom'), new SmcPaneView(this, 'top')];
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.param = param;
  }
  detached(): void {
    this.param = null;
  }
  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }
  updateAllViews(): void {}

  setShapes(shapes: SmcShape[]): void {
    this.shapes = shapes;
    this.param?.requestUpdate();
  }
  setPalette(palette: SmcPalette): void {
    this.palette = palette;
    this.param?.requestUpdate();
  }
  getShapes(): SmcShape[] {
    return this.shapes;
  }
  getPalette(): SmcPalette {
    return this.palette;
  }

  /** Time -> x. Origins scrolled off the left edge clamp to the left border; future times return null. */
  x(time: number): number | null {
    const ts = this.param?.chart.timeScale();
    if (!ts) return null;
    const c = ts.timeToCoordinate(time as Time);
    if (c !== null && c !== undefined) return c as number;
    const vr = ts.getVisibleRange();
    if (vr && typeof vr.from === 'number' && time <= (vr.from as number)) return -6;
    return null;
  }
  y(price: number): number | null {
    const c = this.param?.series.priceToCoordinate(price);
    return c === null || c === undefined ? null : (c as number);
  }
}
