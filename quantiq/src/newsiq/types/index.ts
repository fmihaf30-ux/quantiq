export type ImpactLevel = "High" | "Medium" | "Low" | "Holiday";
export type SignalDirection = "BUY" | "SELL" | "WAIT";
export type BiasDirection = "BULLISH" | "BEARISH" | "NEUTRAL";
export type VolatilityLevel = "LOW" | "NORMAL" | "HIGH" | "EXTREME";
export type RiskLevel = "LOW" | "MEDIUM" | "HIGH";
export type ReactionStatus = "CONFIRMED" | "REJECTED" | "FLIPPED" | "CHOPPY" | "PENDING";

export interface MacroCalendarEvent {
  id: string;
  title: string;
  country: string;
  date: string;               // ISO format (e.g. 2026-11-06T08:30:00-05:00)
  scheduled_at_utc: string;  // UTC normalized
  impact: ImpactLevel;
  forecast: string;           // Consensus
  previous: string;
  actual?: string;
  description?: string;
  event_type: "NFP" | "CPI" | "FOMC" | "Unemployment" | "Economic" | "Interest Rate";
  source: string;             // "forexfactory" | custom
}

export interface AgentVote {
  agent: string;              // "Macro Economist" | "Technical Momentum" | "Sentiment & Risk"
  verdict: "BUY" | "SELL";
  confidence: number;         // 0 - 100
  rationale: string;
}

export interface DecisionEngine {
  probability: number;        // Overall probability (0 - 100)
  confidence_label: "High" | "Medium" | "Low";
  expected_move_usd: {
    low: number;              // Low bound in USD (Gold) or pips (Forex)
    high: number;             // High bound
  };
  expected_volatility: VolatilityLevel;
  risk_level: RiskLevel;
  vote_counts: {
    buy: number;
    sell: number;
  };
  drivers: {
    macro: number;            // 1 to 5 stars
    technical: number;        // 1 to 5 stars
    sentiment: number;        // 1 to 5 stars
    risk: number;             // 1 to 5 stars
  };
  agent_votes: AgentVote[];
  outcome_probabilities: {
    p_below: number;          // % chance actual < consensus
    p_match: number;          // % chance actual == consensus
    p_above: number;          // % chance actual > consensus
  };
  market_context: {
    us10y_chg_5d: number;     // 5-day % delta on US 10-Year yield (Pipnex threshold: ±0.5)
    us10y_yield?: number;     // Current US 10-Year yield (%)
    us10y_source?: string;    // e.g. "yahoo:^TNX" or "fallback"
  };
}

export interface MacroSignal {
  id: string;
  pair: "XAUUSD" | "EURUSD" | "GBPUSD" | "USDJPY" | string;
  signal: SignalDirection;
  event_type: string;
  event_title?: string;
  scheduled_at_utc?: string;
  cluster_size?: number;
  created_at?: string;
  is_pre_release: boolean;
  confidence: number;
  analysis_text: string;
  why_bullets: string[];
  usd_analysis: {
    direction: BiasDirection;
  };
  entry_suggestion?: {
    entry: number;
    stopLoss: number;
    takeProfit: number;
  };
  decision_engine: DecisionEngine;

  // Post-Release Real-time Reaction Monitoring
  reaction_status?: ReactionStatus;
  reaction_net_pips?: number;
  reaction_confidence?: number;
  reaction_updated_at?: string;
  reaction_final_at?: string | null; // null: active "watching...", timestamp: locked
}
