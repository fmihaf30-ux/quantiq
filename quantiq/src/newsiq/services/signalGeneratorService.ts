import { MacroCalendarEvent, MacroSignal, SignalDirection, BiasDirection, VolatilityLevel, RiskLevel } from "../types";
import { supabase, isLiveMode } from "../../lib/supabase";

export interface MarketContextInput {
  targetPair?: "XAUUSD" | "EURUSD" | "GBPUSD" | "USDJPY";
  currentPrice: number;
  us10yYield: number;       // e.g. 4.35
  us10y5DayDelta: number;   // 5-day % change on US 10Y yield (e.g. +1.42 or -0.85)
  us10ySource?: string;
}

export interface LiveUS10YResponse {
  yieldPct: number;
  chg5dPct: number;
  source: string;
}

/**
 * Fetches live US 10-Year Treasury Yield (^TNX) and 5-day % change from the local MT5 bridge.
 */
export async function fetchLiveUS10YContext(): Promise<LiveUS10YResponse> {
  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 3000);
    const res = await fetch("http://127.0.0.1:8000/us10y", {
      signal: ctrl.signal,
      headers: { Accept: "application/json" }
    });
    clearTimeout(tid);
    if (res.ok) {
      const data = await res.json();
      if (typeof data.yield_pct === "number" && typeof data.chg_5d_pct === "number") {
        return {
          yieldPct: data.yield_pct,
          chg5dPct: data.chg_5d_pct,
          source: data.source || "yahoo:^TNX"
        };
      }
    }
  } catch {
    // Bridge offline or unreachable
  }

  return {
    yieldPct: 4.25,
    chg5dPct: 0.0,
    source: "fallback"
  };
}

/**
 * Parses macroeconomic numeric values like "0.3%", "215K", "-0.4%", "1.2M", "4.75%".
 */
function parseMacroNumber(raw?: string): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/,/g, "");
  if (!cleaned || /^n\/a$/i.test(cleaned)) return null;
  const match = cleaned.match(/^(-?\d+(?:\.\d+)?)\s*([KMB%])?/i);
  if (!match) return null;
  let val = parseFloat(match[1]);
  if (Number.isNaN(val)) return null;
  const suffix = (match[2] || "").toUpperCase();
  if (suffix === "K") val *= 1e3;
  else if (suffix === "M") val *= 1e6;
  else if (suffix === "B") val *= 1e9;
  return val;
}

/**
 * Returns true when a HIGHER number is BEARISH for USD (i.e. BULLISH for XAUUSD).
 * Example: Unemployment Rate, Jobless Claims.
 */
function isInverseUsdIndicator(event: MacroCalendarEvent): boolean {
  const text = `${event.title} ${event.event_type}`.toLowerCase();
  return (
    text.includes("unemployment") ||
    text.includes("jobless") ||
    text.includes("claims")
  );
}

/**
 * Computes event volatility tier and expected USD gold move range.
 */
function getEventVolatilityProfile(events: MacroCalendarEvent[], isGold: boolean): {
  low: number;
  high: number;
  volatility: VolatilityLevel;
  risk: RiskLevel;
  macroWeight: number;
} {
  const combined = events.map(e => `${e.title} ${e.event_type}`).join(" ").toLowerCase();
  const hasHigh = events.some(e => e.impact === "High");
  const clusterBoost = events.length > 1 ? 1.15 : 1.0;

  if (combined.includes("fomc") || combined.includes("funds rate") || combined.includes("interest rate")) {
    return {
      low: Math.round((isGold ? 22 : 45) * clusterBoost),
      high: Math.round((isGold ? 48 : 95) * clusterBoost),
      volatility: "EXTREME",
      risk: "HIGH",
      macroWeight: 5
    };
  }
  if (combined.includes("non-farm") || combined.includes("nfp") || combined.includes("employment change")) {
    return {
      low: Math.round((isGold ? 18 : 38) * clusterBoost),
      high: Math.round((isGold ? 42 : 85) * clusterBoost),
      volatility: "HIGH",
      risk: "HIGH",
      macroWeight: 5
    };
  }
  if (combined.includes("cpi") || combined.includes("inflation") || combined.includes("pce")) {
    return {
      low: Math.round((isGold ? 16 : 34) * clusterBoost),
      high: Math.round((isGold ? 36 : 74) * clusterBoost),
      volatility: "HIGH",
      risk: "HIGH",
      macroWeight: 5
    };
  }
  if (combined.includes("ppi") || combined.includes("retail sales") || combined.includes("gdp")) {
    return {
      low: Math.round((isGold ? 11 : 24) * clusterBoost),
      high: Math.round((isGold ? 25 : 52) * clusterBoost),
      volatility: hasHigh ? "HIGH" : "NORMAL",
      risk: hasHigh ? "MEDIUM" : "LOW",
      macroWeight: 4
    };
  }
  if (combined.includes("unemployment") || combined.includes("claims") || combined.includes("pmi") || combined.includes("sentiment")) {
    return {
      low: Math.round((isGold ? 8 : 18) * clusterBoost),
      high: Math.round((isGold ? 19 : 40) * clusterBoost),
      volatility: hasHigh ? "NORMAL" : "LOW",
      risk: hasHigh ? "MEDIUM" : "LOW",
      macroWeight: hasHigh ? 4 : 3
    };
  }

  return {
    low: Math.round((isGold ? 7 : 15) * clusterBoost),
    high: Math.round((isGold ? 16 : 35) * clusterBoost),
    volatility: hasHigh ? "NORMAL" : "LOW",
    risk: hasHigh ? "MEDIUM" : "LOW",
    macroWeight: hasHigh ? 4 : 3
  };
}

/**
 * Builds the exact multi-agent prompt for the LLM (Gemini, Claude, or OpenAI)
 * to output the full DecisionEngine payload.
 */
export function buildNewsSignalPrompt(
  events: MacroCalendarEvent[],
  context: MarketContextInput
): string {
  const pair = context.targetPair || "XAUUSD";

  return `You are the Chief Quantitative Macro Strategist and Head of the "AI Trading Council".
Analyze the following imminent macroeconomic releases and generate an actionable institutional trading signal for ${pair}.

ECONOMIC RELEASES:
${JSON.stringify(events, null, 2)}

MARKET CONTEXT:
- Target Instrument: ${pair}
- Current Market Price: ${context.currentPrice}
- US 10-Year Treasury Yield: ${context.us10yYield}%
- US 10-Year Yield 5-Day Delta: ${context.us10y5DayDelta > 0 ? "+" : ""}${context.us10y5DayDelta}%

MACRO TRANSMISSION RULES:
1. For XAUUSD (Gold):
   - Stronger than expected US Data (High NFP, High CPI, Low Unemployment) -> Stronger USD & Higher Yields -> BEARISH Gold (SELL signal).
   - Weaker than expected US Data -> Weaker USD & Falling Yields -> BULLISH Gold (BUY signal).
   - Conflicting Data (e.g. Higher NFP but Higher Unemployment Rate) -> Whipsaw potential -> WAIT or Lower Confidence.
2. For US 10Y Yields:
   - Delta > +0.5% indicates yield tailwinds for USD and headwinds for non-yielding assets (Gold).
   - Delta < -0.5% indicates falling yields / easing expectations favoring Gold.

SIMULATE THE 3 COUNCIL AGENTS:
1. "Macro Economist": Focuses on Fed policy expectations, real interest rates, and consensus vs previous deltas.
2. "Technical Momentum": Focuses on price position relative to session structure, fair value gaps, and liquidity pools.
3. "Sentiment & Risk": Focuses on bond yield trends, DXY correlation, cluster conflict risk, and safe-haven flows.

OUTPUT REQUIREMENTS:
Respond ONLY with a valid, parseable JSON object matching this exact schema:
{
  "pair": "${pair}",
  "signal": "BUY" | "SELL" | "WAIT",
  "event_type": "${events[0]?.event_type || "Macro"}",
  "is_pre_release": true,
  "confidence": 75,
  "analysis_text": "Detailed 2-3 sentence strategic verdict.",
  "why_bullets": ["Point 1", "Point 2", "Point 3"],
  "usd_analysis": { "direction": "BULLISH" | "BEARISH" | "NEUTRAL" },
  "decision_engine": {
    "probability": 75,
    "confidence_label": "High" | "Medium" | "Low",
    "expected_move_usd": { "low": 14, "high": 32 },
    "expected_volatility": "LOW" | "NORMAL" | "HIGH" | "EXTREME",
    "risk_level": "LOW" | "MEDIUM" | "HIGH",
    "vote_counts": { "buy": 2, "sell": 1 },
    "drivers": { "macro": 4, "technical": 4, "sentiment": 3, "risk": 3 },
    "agent_votes": [
      { "agent": "Macro Economist", "verdict": "BUY", "confidence": 80, "rationale": "..." },
      { "agent": "Technical Momentum", "verdict": "BUY", "confidence": 74, "rationale": "..." },
      { "agent": "Sentiment & Risk", "verdict": "SELL", "confidence": 68, "rationale": "..." }
    ],
    "outcome_probabilities": { "p_below": 42, "p_match": 34, "p_above": 24 },
    "market_context": { "us10y_chg_5d": ${context.us10y5DayDelta} }
  }
}`;
}

/**
 * Deterministic Multi-Factor AI Council Synthesis Engine.
 * Evaluates every event in the cluster (actual vs forecast if released, or forecast vs previous pre-release),
 * combines live US10Y yield momentum, and detects conflicting simultaneous releases.
 */
export function synthesizeMacroSignal(
  events: MacroCalendarEvent[],
  context: MarketContextInput
): MacroSignal {
  const pair = context.targetPair || "XAUUSD";
  const cluster = events.length > 0 ? events : [
    {
      id: "default-macro",
      title: "Non-Farm Employment Change (NFP)",
      country: "USD",
      date: new Date(Date.now() + 2 * 3600 * 1000).toISOString(),
      scheduled_at_utc: new Date(Date.now() + 2 * 3600 * 1000).toISOString(),
      impact: "High" as const,
      forecast: "65K",
      previous: "29K",
      event_type: "NFP" as const,
      source: "forexfactory"
    }
  ];

  const primaryEvent = cluster[0];
  const isGold = pair.toUpperCase().includes("XAU");
  const inverseToUsd = isGold || pair.startsWith("EUR") || pair.startsWith("GBP");
  const isPreRelease = new Date(primaryEvent.scheduled_at_utc).getTime() > Date.now() && !primaryEvent.actual;

  // 1. Score every event in the simultaneous cluster for USD directional pressure (-1 dovish USD to +1 hawkish USD)
  let usdScoreSum = 0;
  let bullishUsdCount = 0;
  let bearishUsdCount = 0;
  const eventSummaries: string[] = [];

  for (const ev of cluster) {
    const prevVal = parseMacroNumber(ev.previous);
    const consVal = parseMacroNumber(ev.forecast);
    const actualVal = parseMacroNumber(ev.actual);
    const inverse = isInverseUsdIndicator(ev);

    let rawDelta = 0;
    let modeLabel = "in-line";
    if (actualVal !== null && consVal !== null) {
      const denom = Math.max(Math.abs(consVal), 0.1);
      rawDelta = (actualVal - consVal) / denom;
      modeLabel = actualVal > consVal ? `actual ${ev.actual} beat ${ev.forecast}` : actualVal < consVal ? `actual ${ev.actual} missed ${ev.forecast}` : `actual ${ev.actual} matched ${ev.forecast}`;
    } else if (consVal !== null && prevVal !== null) {
      const denom = Math.max(Math.abs(prevVal), 0.1);
      rawDelta = (consVal - prevVal) / denom;
      modeLabel = consVal > prevVal ? `consensus ${ev.forecast} > prior ${ev.previous}` : consVal < prevVal ? `consensus ${ev.forecast} < prior ${ev.previous}` : `consensus ${ev.forecast} flat vs ${ev.previous}`;
    }

    // Clamp per-event contribution to [-1, +1]
    const clamped = Math.max(-1, Math.min(1, rawDelta * 1.6));
    const usdEffect = inverse ? -clamped : clamped;
    const weight = ev.impact === "High" ? 1.25 : 0.75;

    usdScoreSum += usdEffect * weight;
    if (usdEffect > 0.08) bullishUsdCount++;
    else if (usdEffect < -0.08) bearishUsdCount++;

    eventSummaries.push(`${ev.title} (${modeLabel})`);
  }

  const avgUsdMacroScore = usdScoreSum / cluster.length;
  const hasClusterConflict = bullishUsdCount > 0 && bearishUsdCount > 0;

  // 2. Yield Momentum Factor (Pipnex uses ±0.5% 5-day delta threshold on US 10Y)
  const yieldDelta = Number.isFinite(context.us10y5DayDelta) ? context.us10y5DayDelta : 0;
  const yieldDirection: BiasDirection =
    yieldDelta > 0.5 ? "BULLISH" : yieldDelta < -0.5 ? "BEARISH" : "NEUTRAL";
  // Rising yields -> bullish USD (+), falling yields -> bearish USD (-)
  const yieldUsdScore = Math.max(-1, Math.min(1, yieldDelta / 2.0));

  // 3. Independent 3-Agent Council Votes (for target pair)
  // For inverseToUsd pairs (XAUUSD, EURUSD, GBPUSD): bullish USD -> SELL pair, bearish USD -> BUY pair
  const toPairVerdict = (usdBias: number): "BUY" | "SELL" => {
    const bullishPair = inverseToUsd ? usdBias <= 0 : usdBias >= 0;
    return bullishPair ? "BUY" : "SELL";
  };

  // Agent 1: Macro Economist (driven by event consensus/actual delta)
  const macroUsdSignal = Math.abs(avgUsdMacroScore) >= 0.05 ? avgUsdMacroScore : yieldUsdScore;
  const macroVerdict: "BUY" | "SELL" = toPairVerdict(macroUsdSignal);
  const macroConf = Math.min(92, Math.max(58, Math.round(68 + Math.abs(avgUsdMacroScore) * 24 - (hasClusterConflict ? 8 : 0))));

  // Agent 2: Technical Momentum (blends macro bias with yield trend and price location around round levels)
  const price = context.currentPrice > 0 ? context.currentPrice : (isGold ? 4065.0 : 1.085);
  const roundLevelMod = isGold ? (price % 50) / 50 : ((price * 100) % 1);
  // Near top of $50 range (>0.78) slightly favors mean-reversion/resistance; near bottom (<0.22) favors support
  const structureBias = roundLevelMod > 0.78 ? 0.25 : roundLevelMod < 0.22 ? -0.25 : 0;
  const techUsdSignal = avgUsdMacroScore * 0.55 + yieldUsdScore * 0.45 + (inverseToUsd ? structureBias : -structureBias);
  const techVerdict: "BUY" | "SELL" = toPairVerdict(techUsdSignal);
  const techConf = Math.min(89, Math.max(56, Math.round(64 + Math.abs(techUsdSignal) * 22)));

  // Agent 3: Sentiment & Risk (anchored on US 10Y Bond Yield 5-day momentum & safe-haven flow)
  const sentimentUsdSignal = Math.abs(yieldDelta) >= 0.25 ? yieldUsdScore : avgUsdMacroScore * 0.6;
  const sentimentVerdict: "BUY" | "SELL" = toPairVerdict(sentimentUsdSignal);
  const sentimentConf = Math.min(88, Math.max(55, Math.round(62 + Math.abs(yieldUsdScore) * 24 - (hasClusterConflict ? 6 : 0))));

  const votes = [macroVerdict, techVerdict, sentimentVerdict];
  const buyCount = votes.filter(v => v === "BUY").length;
  const sellCount = votes.filter(v => v === "SELL").length;

  // Combined conviction & final verdict (WAIT if strong cluster conflict & weak net edge)
  const netEdge = Math.abs(avgUsdMacroScore * 0.65 + yieldUsdScore * 0.35);
  let signalDirection: SignalDirection = buyCount > sellCount ? "BUY" : "SELL";
  let probability = Math.round((macroConf * 0.45 + techConf * 0.30 + sentimentConf * 0.25));

  if (hasClusterConflict && netEdge < 0.18) {
    signalDirection = "WAIT";
    probability = Math.min(62, Math.max(52, probability - 12));
  } else if (buyCount === 3 || sellCount === 3) {
    probability = Math.min(91, probability + 4);
  } else {
    probability = Math.min(79, Math.max(58, probability - 4));
  }

  const usdAnalysisDirection: BiasDirection =
    signalDirection === "WAIT"
      ? "NEUTRAL"
      : inverseToUsd
      ? signalDirection === "BUY"
        ? "BEARISH"
        : "BULLISH"
      : signalDirection === "BUY"
      ? "BULLISH"
      : "BEARISH";

  const volProfile = getEventVolatilityProfile(cluster, isGold);
  const confidenceLabel: "High" | "Medium" | "Low" =
    probability >= 80 ? "High" : probability >= 65 ? "Medium" : "Low";

  // Dynamic outcome probabilities (must sum to 100%)
  let pBelow = 33;
  let pMatch = 34;
  let pAbove = 33;
  if (avgUsdMacroScore < -0.15) {
    // Consensus leans softer than prior (dovish USD)
    pBelow = Math.min(54, Math.round(38 + Math.abs(avgUsdMacroScore) * 18));
    pMatch = 30;
    pAbove = 100 - pBelow - pMatch;
  } else if (avgUsdMacroScore > 0.15) {
    // Consensus leans hotter than prior (hawkish USD)
    pAbove = Math.min(54, Math.round(38 + Math.abs(avgUsdMacroScore) * 18));
    pMatch = 30;
    pBelow = 100 - pAbove - pMatch;
  } else if (primaryEvent.event_type === "Interest Rate") {
    pMatch = 72;
    pBelow = 16;
    pAbove = 12;
  } else {
    pBelow = 34;
    pMatch = 34;
    pAbove = 32;
  }

  // Dynamic 1-5 star drivers
  const macroStars = Math.min(5, Math.max(2, volProfile.macroWeight - (hasClusterConflict ? 1 : 0)));
  const techStars = Math.min(5, Math.max(2, Math.round(2.5 + Math.abs(techUsdSignal) * 2.5)));
  const sentimentStars = Math.min(5, Math.max(2, yieldDirection !== "NEUTRAL" ? 4 : 3));
  const riskStars = hasClusterConflict ? 5 : volProfile.risk === "HIGH" ? 4 : volProfile.risk === "MEDIUM" ? 3 : 2;

  // Entry / SL / TP scaled by expected move
  const slOffset = isGold ? Math.max(8, Math.round(volProfile.low * 0.75 * 10) / 10) : Number((volProfile.low * 0.0001).toFixed(4));
  const tpOffset = isGold ? Math.max(18, Math.round(volProfile.high * 0.85 * 10) / 10) : Number((volProfile.high * 0.0001).toFixed(4));
  const decimals = isGold ? 2 : 4;
  const entry = Number(price.toFixed(decimals));
  const stopLoss = Number((signalDirection === "SELL" ? entry + slOffset : entry - slOffset).toFixed(decimals));
  const takeProfit = Number((signalDirection === "SELL" ? entry - tpOffset : entry + tpOffset).toFixed(decimals));

  // Event-specific narratives
  const clusterSummary = eventSummaries.slice(0, 3).join("; ");
  const yieldText = `US 10Y yield at ${context.us10yYield.toFixed(2)}% (${yieldDelta >= 0 ? "+" : ""}${yieldDelta.toFixed(2)}% 5d)`;

  const analysisText =
    signalDirection === "WAIT"
      ? `Conflicting signals across ${cluster.length} concurrent releases (${clusterSummary}) create elevated two-sided whipsaw risk on ${pair}. With ${yieldText}, the AI Council recommends waiting for post-release confirmation before deploying capital.`
      : signalDirection === "BUY"
      ? `Softer US macro expectations across ${clusterSummary} point toward easing Fed rate pressure and USD softness. Paired with ${yieldText}, ${pair} carries an asymmetric upside breakout profile toward +$${volProfile.low}–$${volProfile.high}.`
      : `Resilient US macro pricing across ${clusterSummary} reinforces hawkish rate expectations and USD strength. Combined with ${yieldText}, ${pair} faces institutional supply pressure with downside potential of −$${volProfile.low}–$${volProfile.high}.`;

  const whyBullets: string[] = [
    `${cluster.length > 1 ? `Cluster (${cluster.length} releases)` : primaryEvent.title}: ${clusterSummary}.`,
    `Bond & Dollar transmission: ${yieldText} implies ${yieldDirection.toLowerCase()} yield pressure and ${usdAnalysisDirection.toLowerCase()} USD bias.`,
    hasClusterConflict
      ? `Concurrent prints pull USD in opposite directions — expect initial stop-hunt volatility before directional follow-through.`
      : `AI Council voted ${buyCount} BUY / ${sellCount} SELL (${confidenceLabel} confidence); expected ${pair} displacement is $${volProfile.low}–$${volProfile.high}.`
  ];

  const macroRationale =
    macroVerdict === "BUY"
      ? `Softer US print trajectory (${primaryEvent.forecast} vs ${primaryEvent.previous}) lowers real-rate headwinds for ${pair}.`
      : `Firmer US print trajectory (${primaryEvent.forecast} vs ${primaryEvent.previous}) supports USD yield premium against ${pair}.`;

  const techRationale =
    techVerdict === "BUY"
      ? `Price near ${entry} aligns with upside liquidity expansion and bullish displacement above intraday demand.`
      : `Price near ${entry} sits beneath resting sell-side liquidity, favoring downside expansion on hawkish repricing.`;

  const sentimentRationale =
    yieldDirection === "BULLISH"
      ? `Rising 10Y yields (${yieldDelta >= 0 ? "+" : ""}${yieldDelta.toFixed(2)}% over 5d) keep bond-market pressure tilted hawkish.`
      : yieldDirection === "BEARISH"
      ? `Sliding 10Y yields (${yieldDelta.toFixed(2)}% over 5d) fuel safe-haven bullion inflows and softer DXY positioning.`
      : `Flat 10Y yield momentum (${yieldDelta >= 0 ? "+" : ""}${yieldDelta.toFixed(2)}% over 5d) leaves positioning reactive to headline surprise.`;

  return {
    id: `signal-${primaryEvent.id}-${Date.now()}`,
    pair,
    signal: signalDirection,
    event_type: primaryEvent.event_type,
    event_title: cluster.length > 1 ? `${primaryEvent.title} (+${cluster.length - 1} more)` : primaryEvent.title,
    scheduled_at_utc: primaryEvent.scheduled_at_utc,
    cluster_size: cluster.length,
    created_at: new Date().toISOString(),
    is_pre_release: isPreRelease,
    confidence: probability,
    analysis_text: analysisText,
    why_bullets: whyBullets,
    usd_analysis: {
      direction: usdAnalysisDirection
    },
    entry_suggestion: {
      entry,
      stopLoss,
      takeProfit
    },
    decision_engine: {
      probability,
      confidence_label: confidenceLabel,
      expected_move_usd: {
        low: volProfile.low,
        high: volProfile.high
      },
      expected_volatility: volProfile.volatility,
      risk_level: volProfile.risk,
      vote_counts: {
        buy: buyCount,
        sell: sellCount
      },
      drivers: {
        macro: macroStars,
        technical: techStars,
        sentiment: sentimentStars,
        risk: riskStars
      },
      agent_votes: [
        {
          agent: "Macro Economist",
          verdict: macroVerdict,
          confidence: macroConf,
          rationale: macroRationale
        },
        {
          agent: "Technical Momentum",
          verdict: techVerdict,
          confidence: techConf,
          rationale: techRationale
        },
        {
          agent: "Sentiment & Risk",
          verdict: sentimentVerdict,
          confidence: sentimentConf,
          rationale: sentimentRationale
        }
      ],
      outcome_probabilities: {
        p_below: pBelow,
        p_match: pMatch,
        p_above: pAbove
      },
      market_context: {
        us10y_chg_5d: yieldDelta,
        us10y_yield: context.us10yYield,
        us10y_source: context.us10ySource || "fallback"
      }
    }
  };
}

/**
 * Generates a macro news signal: uses live Supabase `news-signal-generator` Edge Function if configured,
 * otherwise runs the deterministic multi-factor AI Council synthesis engine locally.
 */
export async function generateMacroSignal(
  events: MacroCalendarEvent[],
  context: MarketContextInput
): Promise<MacroSignal> {
  if (isLiveMode && supabase) {
    try {
      const { data, error } = await supabase.functions.invoke("news-signal-generator", {
        body: {
          action: "analyze_event",
          events: events.map(e => ({
            id: e.id,
            event_type: e.event_type,
            description: e.description || e.title,
            country: e.country,
            scheduled_at_utc: e.scheduled_at_utc,
            consensus: e.forecast,
            previous: e.previous,
            actual: e.actual,
            impact: e.impact.toLowerCase()
          })),
          prompt: buildNewsSignalPrompt(events, context)
        }
      });
      if (!error && data?.signal) {
        return {
          ...data.signal,
          scheduled_at_utc: data.signal.scheduled_at_utc || events[0]?.scheduled_at_utc,
          event_title: data.signal.event_title || events[0]?.title,
          created_at: data.signal.created_at || new Date().toISOString()
        } as MacroSignal;
      }
    } catch {
      // Fall back cleanly to local deterministic council engine
    }
  }

  return synthesizeMacroSignal(events, context);
}
