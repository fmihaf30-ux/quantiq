// ============================================================================
// smcShapes.ts — Clean, candle-anchored SMC drawing model
//
// Converts raw engine entities into a small, uncluttered set of shapes:
//   - Only live (fresh / tested) Order Blocks: max 2 bullish + 2 bearish
//   - Only unfilled Fair Value Gaps: max 1 bullish + 1 bearish
//   - Last 3 external + last 2 internal BOS / CHoCH (pivot -> breakout candle)
//   - 1 active/swept equal-high and 1 equal-low liquidity pool
//   - HH / HL / LH / LL swing tags (recent window)
//   - Premium / Discount halves with EQ 50% midline
// Drawing-only: never influences trade decisions.
// ============================================================================

import type {
  Bar,
  FairValueGap,
  LiquidityPool,
  OrderBlock,
  SmcShape,
  StructureBreak,
  Swing,
} from './types';

const MAX_OB_PER_SIDE = 2;
const MAX_FVG_PER_SIDE = 1;
const MAX_EXTERNAL_BREAKS = 3;
const MAX_INTERNAL_BREAKS = 2;
const SWING_LABEL_WINDOW = 90;
const MAX_SWING_LABELS = 8;

export function buildSmcShapes(
  bars: Bar[],
  swings: Swing[],
  breaks: StructureBreak[],
  orderBlocks: OrderBlock[],
  fvgs: FairValueGap[],
  pools: LiquidityPool[],
  atr14: number
): SmcShape[] {
  if (bars.length < 5) return [];
  const shapes: SmcShape[] = [];
  const lastIdx = bars.length - 1;
  const windowStartTime = bars[Math.max(0, bars.length - SWING_LABEL_WINDOW)].time;
  const atr = Math.max(atr14, 1e-9);

  // 1) Premium / Discount + EQ 50% (drawn first so everything sits on top)
  // Quantiq classifies most pivots as 'internal'; fall back to them when no external swing exists.
  const externalSwings = swings.filter((s) => s.level === 'external');
  const structuralSwings = externalSwings.length >= 2 ? externalSwings : swings;
  const lastExtHigh = [...structuralSwings].reverse().find((s) => s.type === 'high');
  const lastExtLow = [...structuralSwings].reverse().find((s) => s.type === 'low');
  if (lastExtHigh && lastExtLow && Math.abs(lastExtHigh.price - lastExtLow.price) > atr * 1.5) {
    const hi = Math.max(lastExtHigh.price, lastExtLow.price);
    const lo = Math.min(lastExtHigh.price, lastExtLow.price);
    const eq = (hi + lo) / 2;
    const from = Math.min(lastExtHigh.time, lastExtLow.time);
    shapes.push(
      { kind: 'zone', style: 'premium', from, to: 'right', top: hi, bottom: eq, label: 'PREMIUM' },
      { kind: 'zone', style: 'discount', from, to: 'right', top: eq, bottom: lo, label: 'DISCOUNT' },
      { kind: 'hline', style: 'eq', from, to: 'right', price: eq, label: 'EQ 50%' }
    );
  }

  // 2) Fair Value Gaps: unfilled only, latest 1 per side
  const liveFvgs = fvgs.filter(
    (f) => !f.isInverted && (f.state === 'fresh' || f.state === 'tested')
  );
  for (const side of ['bullish', 'bearish'] as const) {
    liveFvgs
      .filter((f) => f.type === side)
      .slice(-MAX_FVG_PER_SIDE)
      .forEach((f) =>
        shapes.push({
          kind: 'zone',
          style: 'fvg',
          from: f.time,
          to: 'right',
          top: Math.max(f.top, f.bottom),
          bottom: Math.min(f.top, f.bottom),
          label: 'FVG',
        })
      );
  }

  // 3) Order Blocks: live only (never invalidated / mitigated), latest 2 per side
  const liveObs = orderBlocks.filter((o) => o.state === 'fresh' || o.state === 'tested');
  for (const side of ['bullish', 'bearish'] as const) {
    liveObs
      .filter((o) => o.type === side)
      .slice(-MAX_OB_PER_SIDE)
      .forEach((o) => {
        const q = o.qualityScore;
        const strength = q >= 0.75 ? 'STRONG' : q >= 0.55 ? 'MED' : 'OK';
        shapes.push({
          kind: 'zone',
          style: side === 'bullish' ? 'ob_bull' : 'ob_bear',
          from: o.startTime,
          to: 'right',
          top: Math.max(o.proximal, o.distal),
          bottom: Math.min(o.proximal, o.distal),
          dashed: o.state === 'tested',
          label: `${side === 'bullish' ? 'BULL' : 'BEAR'} OB · ${strength}${
            o.state === 'tested' ? ' · TESTED' : ''
          }`,
        });
      });
  }

  // 4) Liquidity: one equal-highs and one equal-lows line, stopped at the sweep candle
  const liveSide = (highSide: boolean) =>
    pools
      .filter(
        (p) =>
          (p.state === 'active' || p.state === 'swept') &&
          (highSide ? p.type === 'EQH' || p.type === 'BSL' : p.type === 'EQL' || p.type === 'SSL')
      )
      .slice(-1)[0];
  for (const highSide of [true, false]) {
    const pool = liveSide(highSide);
    if (!pool || pool.members.length === 0) continue;
    const from = Math.min(...pool.members.map((m) => m.time));
    const sweepTime =
      pool.state === 'swept' && pool.sweepBarIndex !== undefined
        ? bars[Math.min(lastIdx, Math.max(0, pool.sweepBarIndex))]?.time
        : undefined;
    shapes.push({
      kind: 'hline',
      style: 'liq',
      from,
      to: sweepTime ?? 'right',
      price: pool.price,
      label: `${highSide ? 'EQH · BSL' : 'EQL · SSL'}${sweepTime ? ' · SWEPT' : ''}`,
    });
  }

  // 5) Structure breaks: segment strictly from broken pivot -> breakout candle
  const toSegment = (b: StructureBreak): SmcShape => {
    const external = b.brokenSwing?.level === 'external';
    return {
      kind: 'segment',
      style: b.direction === 'bullish' ? 'bos_up' : 'bos_down',
      t1: b.brokenSwing?.time ?? b.time,
      t2: b.time,
      price: b.brokenSwing?.price ?? b.price,
      label: `${external ? 'External' : 'Internal'} ${b.type === 'CHOCH' ? 'CHoCH' : 'BOS'}`,
    };
  };
  const extBreaks = breaks.filter((b) => b.brokenSwing?.level === 'external');
  const intBreaks = breaks.filter((b) => b.brokenSwing?.level !== 'external');
  // Several consecutive breaks can reference the same pivot: keep only the first breakout per pivot.
  const dedupe = (list: StructureBreak[]) => {
    const seen = new Set<string>();
    return list.filter((b) => {
      const key = `${b.brokenSwing?.time ?? b.time}:${(b.brokenSwing?.price ?? b.price).toFixed(3)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };
  dedupe(extBreaks).slice(-MAX_EXTERNAL_BREAKS).forEach((b) => shapes.push(toSegment(b)));
  dedupe(intBreaks).slice(-MAX_INTERNAL_BREAKS).forEach((b) => shapes.push(toSegment(b)));

  // 6) HH / HL / LH / LL swing tags (recent window, capped to avoid clutter)
  const taggable = structuralSwings
    .filter((s) => s.time >= windowStartTime)
    .slice(-MAX_SWING_LABELS);
  for (const s of taggable) {
    shapes.push({
      kind: 'label',
      time: s.time,
      price: s.price,
      text: s.label,
      above: s.type === 'high',
    });
  }

  return shapes;
}
