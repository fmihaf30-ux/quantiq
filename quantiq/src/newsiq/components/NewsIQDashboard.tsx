import React, { useState } from "react";
import { MacroCalendarEvent, MacroSignal } from "../types";
import { getCountdown } from "../services/calendarService";
import { useTheme } from "../../context/ThemeContext";
import {
  Clock,
  Brain,
  TrendingUp,
  TrendingDown,
  Loader2,
  Star,
  Send,
  Layers,
  Sparkles,
  Check,
  Zap,
  X
} from "lucide-react";

export interface NewsIQDashboardProps {
  events: MacroCalendarEvent[];
  activeSignal: MacroSignal | null;
  savedSignals?: MacroSignal[];
  onSelectSignal?: (signal: MacroSignal) => void;
  onDismissSignal?: () => void;
  onAnalyzeCluster: (events: MacroCalendarEvent[]) => Promise<void> | void;
  isAnalyzing: boolean;
  onExecuteTrade?: (signal: MacroSignal) => Promise<void> | void;
  isExecuting?: boolean;
}

export const NewsIQDashboard: React.FC<NewsIQDashboardProps> = ({
  events,
  activeSignal,
  savedSignals = [],
  onSelectSignal,
  onDismissSignal,
  onAnalyzeCluster,
  isAnalyzing,
  onExecuteTrade,
  isExecuting = false
}) => {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const [impactFilter, setImpactFilter] = useState<"All" | "High">("All");

  const filteredEvents = events.filter(e =>
    impactFilter === "All" ? true : e.impact === "High"
  );

  // Group simultaneous events at the next upcoming timestamp (Pipnex parity)
  const nextUpcomingEvent = filteredEvents.find(
    e => new Date(e.scheduled_at_utc).getTime() > Date.now()
  ) || filteredEvents[0];
  const nextScheduledTime = nextUpcomingEvent?.scheduled_at_utc;
  const simultaneousEvents = nextScheduledTime
    ? filteredEvents.filter(e => e.scheduled_at_utc === nextScheduledTime)
    : [];

  const renderBondYieldBias = (delta?: number) => {
    if (typeof delta !== "number" || Number.isNaN(delta)) return "Neutral";
    if (delta > 0.5) return "Bullish";
    if (delta < -0.5) return "Bearish";
    return "Neutral";
  };

  return (
    <div className="space-y-6 w-full font-sans">
      {/* 1. Active News Signal Hero Card (Top placement matching Pipnex NewsIQ) */}
      {activeSignal && (() => {
        const engine = activeSignal.decision_engine;
        const isBuy = activeSignal.signal === "BUY";
        const isSell = activeSignal.signal === "SELL";
        const usdDir = activeSignal.usd_analysis?.direction;
        const goldLabel = isBuy ? "Bullish" : isSell ? "Bearish" : "Neutral";
        const yieldDelta = engine.market_context?.us10y_chg_5d;
        const yieldBias = renderBondYieldBias(yieldDelta);
        const yieldLevel = engine.market_context?.us10y_yield;

        return (
          <div
            className={`rounded-2xl border-2 overflow-hidden shadow-lg transition-all animate-in fade-in duration-300 ${
              isBuy
                ? isLight
                  ? "bg-white border-emerald-400/60"
                  : "bg-[#0e121b] border-emerald-500/45"
                : isSell
                ? isLight
                  ? "bg-white border-rose-400/60"
                  : "bg-[#0e121b] border-rose-500/45"
                : isLight
                ? "bg-white border-indigo-200"
                : "bg-[#0e121b] border-indigo-500/40"
            }`}
          >
            {/* Signal Header Banner */}
            <div
              className={`flex flex-col sm:flex-row items-start sm:items-center justify-between px-6 py-5 border-b gap-4 ${
                isBuy
                  ? isLight
                    ? "bg-emerald-50/80 border-emerald-200 text-emerald-800"
                    : "bg-emerald-500/10 border-emerald-500/20 text-emerald-400"
                  : isSell
                  ? isLight
                    ? "bg-rose-50/80 border-rose-200 text-rose-800"
                    : "bg-rose-500/10 border-rose-500/20 text-rose-400"
                  : isLight
                  ? "bg-slate-100 border-slate-200 text-slate-700"
                  : "bg-slate-800/40 border-slate-700/40 text-slate-300"
              }`}
            >
              <div className="flex items-center gap-3.5">
                <div
                  className={`p-2.5 rounded-xl flex items-center justify-center border ${
                    isBuy
                      ? isLight
                        ? "bg-emerald-100 border-emerald-300 text-emerald-700"
                        : "bg-emerald-500/20 border-emerald-500/40 text-emerald-400"
                      : isSell
                      ? isLight
                        ? "bg-rose-100 border-rose-300 text-rose-700"
                        : "bg-rose-500/20 border-rose-500/40 text-rose-400"
                      : isLight
                      ? "bg-slate-200 border-slate-300 text-slate-700"
                      : "bg-slate-700/30 border-slate-600 text-slate-300"
                  }`}
                >
                  {isBuy ? (
                    <TrendingUp className="w-6 h-6" />
                  ) : isSell ? (
                    <TrendingDown className="w-6 h-6" />
                  ) : (
                    <Clock className="w-6 h-6" />
                  )}
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className={`text-2xl font-black tracking-tight ${isLight ? "text-slate-900" : "text-white"}`}>
                      {activeSignal.signal} {activeSignal.pair}
                    </h3>
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border ${
                        isBuy
                          ? isLight
                            ? "bg-emerald-100 text-emerald-800 border-emerald-300"
                            : "bg-emerald-500/20 text-emerald-400 border-emerald-500/40"
                          : isSell
                          ? isLight
                            ? "bg-rose-100 text-rose-800 border-rose-300"
                            : "bg-rose-500/20 text-rose-400 border-rose-500/40"
                          : "bg-slate-500/20 text-slate-400 border-slate-500/40"
                      }`}
                    >
                      {engine.confidence_label} Confidence
                    </span>
                  </div>
                  <p className={`text-xs uppercase tracking-widest mt-0.5 font-semibold ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                    {activeSignal.event_type}
                    {activeSignal.is_pre_release ? " · Pre-Release" : " · Post-Release"}
                    {activeSignal.event_title ? ` · ${activeSignal.event_title}` : ""}
                  </p>
                </div>
              </div>

              <div className="text-right self-end sm:self-center">
                <div
                  className={`text-3xl font-black tabular-nums font-mono ${
                    isBuy
                      ? isLight
                        ? "text-emerald-700"
                        : "text-emerald-400"
                      : isSell
                      ? isLight
                        ? "text-rose-700"
                        : "text-rose-400"
                      : isLight
                      ? "text-slate-900"
                      : "text-white"
                  }`}
                >
                  {Math.round(engine.probability)}%
                </div>
                <div className={`text-[10px] uppercase tracking-wider font-semibold ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                  Probability · {engine.confidence_label} Confidence
                </div>
              </div>
            </div>

            {/* 4-Metric Key Strip */}
            <div
              className={`grid grid-cols-2 md:grid-cols-4 divide-x divide-y md:divide-y-0 border-b ${
                isLight ? "divide-slate-200 border-slate-200" : "divide-[#1c2333] border-[#1c2333]"
              }`}
            >
              <div className="p-4">
                <div className={`text-[10px] uppercase tracking-wider mb-1 font-semibold ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                  Direction
                </div>
                <div className={`font-bold text-sm ${isBuy ? "text-emerald-500" : isSell ? "text-rose-500" : "text-slate-400"}`}>
                  {isBuy ? "Bullish" : isSell ? "Bearish" : "Mixed"}
                </div>
              </div>

              <div className="p-4">
                <div className={`text-[10px] uppercase tracking-wider mb-1 font-semibold ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                  Expected Move
                </div>
                <div className={`font-bold text-sm tabular-nums font-mono ${isLight ? "text-slate-900" : "text-white"}`}>
                  {isSell ? "−" : "+"}${engine.expected_move_usd.low}–${engine.expected_move_usd.high}
                </div>
              </div>

              <div className="p-4">
                <div className={`text-[10px] uppercase tracking-wider mb-1 font-semibold ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                  Volatility
                </div>
                <div
                  className={`font-bold text-sm ${
                    engine.expected_volatility === "HIGH" || engine.expected_volatility === "EXTREME"
                      ? "text-rose-500"
                      : engine.expected_volatility === "LOW"
                      ? "text-emerald-500"
                      : "text-amber-500"
                  }`}
                >
                  {engine.expected_volatility}
                </div>
              </div>

              <div className="p-4">
                <div className={`text-[10px] uppercase tracking-wider mb-1 font-semibold ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                  Risk
                </div>
                <div
                  className={`font-bold text-sm ${
                    engine.risk_level === "HIGH"
                      ? "text-rose-500"
                      : engine.risk_level === "LOW"
                      ? "text-emerald-500"
                      : "text-amber-500"
                  }`}
                >
                  {engine.risk_level}
                </div>
              </div>
            </div>

            {/* Why This Prediction (Pipnex Parity) */}
            {activeSignal.why_bullets && activeSignal.why_bullets.length > 0 && (
              <div className={`px-6 py-4 border-b ${isLight ? "border-slate-200" : "border-[#1c2333]"}`}>
                <div className={`text-[10px] uppercase tracking-widest mb-2.5 font-bold ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                  Why this prediction
                </div>
                <ul className="space-y-2 text-sm">
                  {activeSignal.why_bullets.map((bullet, idx) => (
                    <li key={idx} className="flex items-start gap-2.5">
                      <Check
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          isBuy ? "text-emerald-500" : isSell ? "text-rose-500" : "text-indigo-400"
                        }`}
                      />
                      <span className={isLight ? "text-slate-700" : "text-slate-200"}>{bullet}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* 3-Column Macro Correlation Strip: USD | Gold | Bond Yields (Pipnex Parity) */}
            <div
              className={`grid grid-cols-3 divide-x border-b ${
                isLight ? "divide-slate-200 border-slate-200" : "divide-[#1c2333] border-[#1c2333]"
              }`}
            >
              <div className="p-4 text-center">
                <div className={`text-[10px] uppercase tracking-widest mb-1 font-semibold ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                  USD
                </div>
                <div
                  className={`font-bold text-sm ${
                    usdDir === "BULLISH"
                      ? "text-emerald-500"
                      : usdDir === "BEARISH"
                      ? "text-rose-500"
                      : isLight
                      ? "text-slate-600"
                      : "text-slate-400"
                  }`}
                >
                  {usdDir === "BULLISH" ? "Bullish" : usdDir === "BEARISH" ? "Bearish" : "Neutral"}
                </div>
              </div>

              <div className="p-4 text-center">
                <div className={`text-[10px] uppercase tracking-widest mb-1 font-semibold ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                  Gold
                </div>
                <div
                  className={`font-bold text-sm ${
                    goldLabel === "Bullish"
                      ? "text-emerald-500"
                      : goldLabel === "Bearish"
                      ? "text-rose-500"
                      : isLight
                      ? "text-slate-600"
                      : "text-slate-400"
                  }`}
                >
                  {goldLabel}
                </div>
              </div>

              <div className="p-4 text-center">
                <div className={`text-[10px] uppercase tracking-widest mb-1 font-semibold ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                  Bond Yields
                </div>
                <div
                  className={`font-bold text-sm ${
                    yieldBias === "Bullish"
                      ? "text-emerald-500"
                      : yieldBias === "Bearish"
                      ? "text-rose-500"
                      : isLight
                      ? "text-slate-600"
                      : "text-slate-400"
                  }`}
                >
                  {yieldBias}
                </div>
                {typeof yieldLevel === "number" && typeof yieldDelta === "number" && (
                  <div className={`text-[10px] font-mono mt-0.5 ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                    10Y {yieldLevel.toFixed(2)}% ({yieldDelta >= 0 ? "+" : ""}{yieldDelta.toFixed(2)}% 5d)
                  </div>
                )}
              </div>
            </div>

            {/* AI Council & Decision Drivers + Outcome Probabilities */}
            <div
              className={`grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x border-b ${
                isLight ? "divide-slate-200 border-slate-200" : "divide-[#1c2333] border-[#1c2333]"
              }`}
            >
              {/* AI Council Votes */}
              <div className="p-5">
                <div className="text-[10px] uppercase tracking-wider mb-3 flex items-center justify-between font-bold">
                  <span className={isLight ? "text-slate-600" : "text-slate-400"}>AI Council</span>
                  <span className="tabular-nums font-mono">
                    <span className="text-emerald-500 font-bold">BUY {engine.vote_counts.buy}</span>
                    <span className="text-slate-400 mx-1.5">·</span>
                    <span className="text-rose-500 font-bold">SELL {engine.vote_counts.sell}</span>
                  </span>
                </div>

                <div className="space-y-3">
                  {engine.agent_votes.map((vote, i) => (
                    <div
                      key={i}
                      className={`flex items-start gap-3 text-xs p-2.5 rounded-xl border ${
                        isLight ? "border-slate-200 bg-slate-50" : "border-[#1b2233] bg-[#111624]"
                      }`}
                    >
                      <span
                        className={`px-2 py-0.5 rounded font-black uppercase text-[10px] shrink-0 border ${
                          vote.verdict === "BUY"
                            ? "bg-emerald-500/20 text-emerald-500 border-emerald-500/40"
                            : "bg-rose-500/20 text-rose-500 border-rose-500/40"
                        }`}
                      >
                        {vote.verdict} {vote.confidence}%
                      </span>
                      <div>
                        <div className={`font-bold ${isLight ? "text-slate-900" : "text-white"}`}>{vote.agent}</div>
                        <div className={`mt-0.5 leading-snug ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                          {vote.rationale}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Decision Drivers & Most Likely Outcome */}
              <div className="p-5">
                <div className={`text-[10px] uppercase tracking-wider mb-3 font-bold ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                  Decision Drivers
                </div>
                <div className="space-y-2.5 text-xs">
                  {Object.entries(engine.drivers).map(([key, val]) => (
                    <div key={key} className="flex items-center justify-between">
                      <span className={`capitalize font-semibold ${isLight ? "text-slate-700" : "text-slate-300"}`}>
                        {key}
                      </span>
                      <div className="flex items-center gap-1">
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Star
                            key={i}
                            className={`w-3.5 h-3.5 ${
                              i < val
                                ? "fill-amber-400 text-amber-400"
                                : isLight
                                ? "fill-slate-200 text-slate-200"
                                : "fill-slate-800 text-slate-700"
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                <div className={`mt-5 pt-4 border-t space-y-1.5 text-xs ${isLight ? "border-slate-200" : "border-[#1c2333]"}`}>
                  <div className={`text-[10px] uppercase tracking-wider mb-2 font-bold ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                    Most Likely Outcome
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="flex items-center gap-2">
                      <span className="text-emerald-500">●</span>
                      <span className={isLight ? "text-slate-600" : "text-slate-400"}>Below Forecast</span>
                    </span>
                    <span className={`font-bold tabular-nums font-mono ${isLight ? "text-slate-900" : "text-white"}`}>
                      {engine.outcome_probabilities.p_below}%
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="flex items-center gap-2">
                      <span className="text-amber-500">●</span>
                      <span className={isLight ? "text-slate-600" : "text-slate-400"}>Match Forecast</span>
                    </span>
                    <span className={`font-bold tabular-nums font-mono ${isLight ? "text-slate-900" : "text-white"}`}>
                      {engine.outcome_probabilities.p_match}%
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="flex items-center gap-2">
                      <span className="text-rose-500">●</span>
                      <span className={isLight ? "text-slate-600" : "text-slate-400"}>Above Forecast</span>
                    </span>
                    <span className={`font-bold tabular-nums font-mono ${isLight ? "text-slate-900" : "text-white"}`}>
                      {engine.outcome_probabilities.p_above}%
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Analyst Verdict */}
            <div className={`px-6 py-4 border-b ${isLight ? "border-slate-200" : "border-[#1c2333]"}`}>
              <div className={`text-[10px] uppercase tracking-widest mb-2 font-bold ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                Analyst Verdict
              </div>
              <p className={`text-sm leading-relaxed ${isLight ? "text-slate-800" : "text-slate-200"}`}>
                {activeSignal.analysis_text}
              </p>
            </div>

            {/* Live Reaction Status Bar (with Reaction Confidence %) */}
            {activeSignal.reaction_status && (
              <div
                className={`px-6 py-4 border-b flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
                  isLight ? "bg-slate-50 border-slate-200" : "bg-[#111624] border-[#1c2333]"
                }`}
              >
                <div className="flex items-center gap-2.5 flex-wrap">
                  <Zap className="w-3.5 h-3.5 text-amber-500" />
                  <span className={`text-xs font-bold ${isLight ? "text-slate-700" : "text-slate-300"}`}>
                    Live Reaction
                  </span>
                  <span
                    className={`px-2.5 py-0.5 text-[11px] font-black rounded-lg border ${
                      activeSignal.reaction_status === "CONFIRMED"
                        ? "bg-emerald-500/20 text-emerald-500 border-emerald-500/40"
                        : activeSignal.reaction_status === "REJECTED"
                        ? "bg-rose-500/20 text-rose-500 border-rose-500/40"
                        : activeSignal.reaction_status === "FLIPPED"
                        ? "bg-amber-500/20 text-amber-500 border-amber-500/40"
                        : activeSignal.reaction_status === "CHOPPY"
                        ? "bg-slate-500/20 text-slate-400 border-slate-500/40"
                        : "bg-sky-500/20 text-sky-400 border-sky-500/40"
                    }`}
                  >
                    {activeSignal.reaction_status}
                  </span>
                  {activeSignal.reaction_final_at ? (
                    <span className="text-[11px] text-slate-400 font-semibold">final</span>
                  ) : (
                    <span className="text-[11px] text-emerald-500 font-bold flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                      watching…
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-5 text-xs">
                  <div>
                    <span className={isLight ? "text-slate-500" : "text-slate-400"}>Net Move: </span>
                    <span
                      className={`font-black font-mono tabular-nums ${
                        (activeSignal.reaction_net_pips ?? 0) >= 0 ? "text-emerald-500" : "text-rose-500"
                      }`}
                    >
                      {(activeSignal.reaction_net_pips ?? 0) >= 0 ? "+" : ""}
                      {(activeSignal.reaction_net_pips ?? 0).toFixed(1)} pips
                    </span>
                  </div>
                  <div>
                    <span className={isLight ? "text-slate-500" : "text-slate-400"}>Reaction Confidence: </span>
                    <span className={`font-black font-mono tabular-nums ${isLight ? "text-slate-900" : "text-white"}`}>
                      {Math.round((activeSignal.reaction_confidence ?? 0) * 100)}%
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Direct MT5 Trade Execution Bar (Quantiq Advantage) */}
            {onExecuteTrade && (
              <div
                className={`px-6 py-4 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  isLight ? "bg-slate-100/80 border-slate-200" : "bg-[#0a0d14] border-[#1c2333]"
                }`}
              >
                <div className="text-xs">
                  {activeSignal.entry_suggestion ? (
                    <div className="flex flex-wrap items-center gap-3 font-mono">
                      <span className={isLight ? "text-slate-600" : "text-slate-400"}>
                        Entry: <strong className={isLight ? "text-slate-900" : "text-white"}>${activeSignal.entry_suggestion.entry}</strong>
                      </span>
                      <span className="text-slate-400">|</span>
                      <span className={isLight ? "text-slate-600" : "text-slate-400"}>
                        SL: <strong className="text-rose-500">${activeSignal.entry_suggestion.stopLoss}</strong>
                      </span>
                      <span className="text-slate-400">|</span>
                      <span className={isLight ? "text-slate-600" : "text-slate-400"}>
                        TP: <strong className="text-emerald-500">${activeSignal.entry_suggestion.takeProfit}</strong>
                      </span>
                    </div>
                  ) : (
                    <span className={isLight ? "text-slate-600" : "text-slate-400"}>
                      Direct institutional execution onto active MT5 broker bridge
                    </span>
                  )}
                </div>

                <button
                  onClick={() => onExecuteTrade(activeSignal)}
                  disabled={isExecuting || activeSignal.signal === "WAIT"}
                  className={`px-5 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 shadow-sm disabled:opacity-50 cursor-pointer ${
                    isBuy
                      ? "bg-emerald-600 hover:bg-emerald-500 text-white"
                      : isSell
                      ? "bg-rose-600 hover:bg-rose-500 text-white"
                      : "bg-slate-600 text-white cursor-not-allowed"
                  }`}
                >
                  {isExecuting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Transmitting to MT5...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>
                        {activeSignal.signal === "WAIT"
                          ? "WAIT — No Order Dispatched"
                          : `Execute ${activeSignal.signal} ${activeSignal.pair} on MT5`}
                      </span>
                    </>
                  )}
                </button>
              </div>
            )}

            {/* Disclaimer & Dismiss Footer */}
            <div className="flex items-center justify-between px-6 py-3 text-[11px] text-slate-400">
              <span>Not financial advice. Trading involves risk.</span>
              {onDismissSignal && (
                <button
                  onClick={onDismissSignal}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    isLight ? "hover:bg-slate-100 text-slate-600" : "hover:bg-[#1a2030] text-slate-400 hover:text-white"
                  }`}
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Dismiss</span>
                </button>
              )}
            </div>
          </div>
        );
      })()}

      {/* 2. NewsIQ Header & Upcoming Macro Events List */}
      <div
        className={`rounded-2xl border p-5 transition-all shadow-sm ${
          isLight ? "border-slate-200 bg-white" : "border-[#1e2538] bg-[#0e121b]"
        }`}
      >
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-4">
          <div>
            <h2 className={`text-lg font-bold tracking-tight flex items-center gap-2 ${isLight ? "text-slate-900" : "text-white"}`}>
              <Clock className="w-5 h-5 text-indigo-500" />
              <span>NewsIQ — Upcoming Macro Events</span>
            </h2>
            <p className={`text-xs mt-0.5 ${isLight ? "text-slate-500" : "text-slate-400"}`}>
              NFP, CPI, and central bank releases affecting XAUUSD & USD pairs (auto-refreshes every 60s)
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div
              className={`inline-flex rounded-xl border p-0.5 ${
                isLight ? "border-slate-200 bg-slate-100" : "border-[#202738] bg-[#141824]"
              }`}
            >
              <button
                className={`px-3 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  impactFilter === "All"
                    ? isLight
                      ? "bg-white text-slate-900 shadow-sm"
                      : "bg-[#252e42] text-white shadow-sm"
                    : isLight
                    ? "text-slate-500 hover:text-slate-900"
                    : "text-slate-400 hover:text-white"
                }`}
                onClick={() => setImpactFilter("All")}
              >
                All
              </button>
              <button
                className={`px-3 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  impactFilter === "High"
                    ? isLight
                      ? "bg-white text-slate-900 shadow-sm"
                      : "bg-[#252e42] text-white shadow-sm"
                    : isLight
                    ? "text-slate-500 hover:text-slate-900"
                    : "text-slate-400 hover:text-white"
                }`}
                onClick={() => setImpactFilter("High")}
              >
                High Impact
              </button>
            </div>
          </div>
        </div>

        {/* Simultaneous Events Banner */}
        {simultaneousEvents.length > 0 && nextScheduledTime && (
          <div
            className={`flex flex-col sm:flex-row items-start sm:items-center justify-between p-4 mb-4 rounded-xl border gap-3 ${
              isLight ? "border-indigo-100 bg-indigo-50/70" : "border-indigo-500/25 bg-indigo-950/20"
            }`}
          >
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-indigo-500" />
                <p className={`text-sm font-bold ${isLight ? "text-slate-900" : "text-white"}`}>
                  {simultaneousEvents.length} event{simultaneousEvents.length > 1 ? "s" : ""} at same time
                </p>
              </div>
              <p className={`text-xs ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                {new Date(nextScheduledTime).toLocaleString(undefined, {
                  timeZone: "UTC",
                  dateStyle: "medium",
                  timeStyle: "short"
                })}{" "}
                UTC · Combined cluster analysis prevents conflicting execution
              </p>
            </div>

            <button
              onClick={() => onAnalyzeCluster(simultaneousEvents)}
              disabled={isAnalyzing}
              className={`px-4 py-2 text-xs font-bold rounded-xl transition-all flex items-center gap-2 shadow-sm disabled:opacity-50 cursor-pointer ${
                isLight ? "bg-indigo-600 hover:bg-indigo-700 text-white" : "bg-indigo-500 hover:bg-indigo-400 text-white"
              }`}
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Analyzing...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Analyze All ({simultaneousEvents.length})</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* Individual Event Cards */}
        <div className="space-y-2.5">
          {filteredEvents.length === 0 ? (
            <p className="text-sm text-slate-400 py-6 text-center">
              {impactFilter === "High"
                ? "No high-impact events in the next 7 days."
                : "No upcoming events in the next 7 days."}
            </p>
          ) : (
            filteredEvents.map(event => {
              const isSimultaneous = simultaneousEvents.some(s => s.id === event.id);
              const diff = new Date(event.scheduled_at_utc).getTime() - Date.now();
              const isPassed = diff <= 0;
              const isImminent = diff > 0 && diff <= 24 * 60 * 60 * 1000;

              return (
                <div
                  key={event.id}
                  className={`rounded-xl border p-4 transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
                    isSimultaneous
                      ? isLight
                        ? "border-indigo-200 bg-indigo-50/30 ring-1 ring-indigo-500/10"
                        : "border-indigo-500/30 bg-indigo-950/10 ring-1 ring-indigo-500/20"
                      : isLight
                      ? "border-slate-200 bg-slate-50/50 hover:border-slate-300"
                      : "border-[#1e2538] bg-[#111624] hover:border-[#2a344d]"
                  } ${isPassed ? "opacity-75" : ""}`}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      {isSimultaneous && (
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded animate-pulse ${
                            isLight
                              ? "bg-indigo-100 text-indigo-700"
                              : "bg-indigo-500/20 text-indigo-400 border border-indigo-500/30"
                          }`}
                        >
                          Next Up
                        </span>
                      )}
                      {isPassed && (
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded border border-slate-500/30 text-slate-400">
                          Passed
                        </span>
                      )}
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                          event.impact === "High"
                            ? "bg-rose-500/15 text-rose-500 border-rose-500/30"
                            : "bg-amber-500/15 text-amber-500 border-amber-500/30"
                        }`}
                      >
                        {event.impact} Impact
                      </span>
                      <span className={`text-xs font-semibold ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                        {event.event_type} · {event.country}
                      </span>
                    </div>

                    <h4 className={`text-sm font-bold truncate ${isLight ? "text-slate-900" : "text-white"}`}>
                      {event.title}
                    </h4>
                    <p className={`text-xs mt-0.5 font-mono ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                      Consensus: <span className={`font-bold ${isLight ? "text-slate-900" : "text-slate-200"}`}>{event.forecast}</span>
                      <span className="mx-2 text-slate-400">|</span>
                      Previous: <span className={`font-bold ${isLight ? "text-slate-900" : "text-slate-200"}`}>{event.previous}</span>
                      {event.actual && (
                        <>
                          <span className="mx-2 text-slate-400">|</span>
                          Actual: <span className="text-emerald-500 font-bold">{event.actual}</span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-3.5 self-end sm:self-center">
                    <div className="text-right">
                      <p className={`text-xs font-bold tabular-nums font-mono ${isLight ? "text-slate-900" : "text-slate-200"}`}>
                        {getCountdown(event.scheduled_at_utc)}
                      </p>
                      {isPassed ? (
                        <p className="text-[10px] text-emerald-500 font-medium flex items-center gap-1 justify-end">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> Released
                        </p>
                      ) : isImminent ? (
                        <p className="text-[10px] text-amber-500 font-medium flex items-center gap-1 justify-end">
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" /> Imminent
                        </p>
                      ) : (
                        <p className={`text-[10px] font-medium flex items-center gap-1 justify-end ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-400" /> Scheduled
                        </p>
                      )}
                    </div>

                    <button
                      onClick={() => {
                        // Match Pipnex: bundle all simultaneous events sharing the exact timestamp
                        const sameTimestampGroup = filteredEvents.filter(
                          other => other.scheduled_at_utc === event.scheduled_at_utc
                        );
                        onAnalyzeCluster(sameTimestampGroup.length > 0 ? sameTimestampGroup : [event]);
                      }}
                      disabled={isAnalyzing}
                      className={`px-3 py-1.5 text-xs font-bold rounded-lg border transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                        isLight
                          ? "border-slate-300 bg-white hover:bg-slate-50 text-slate-800"
                          : "border-[#2d374d] bg-[#171d2b] hover:bg-[#20283c] text-slate-200"
                      }`}
                    >
                      <Brain className="w-3.5 h-3.5 text-indigo-500" />
                      <span>AI Analyze</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* 3. Persistent Saved Signals Feed ("News Signal (NFP/CPI)" — Pipnex Parity) */}
      <div
        className={`rounded-2xl border p-5 transition-all shadow-sm ${
          isLight ? "border-slate-200 bg-white" : "border-[#1e2538] bg-[#0e121b]"
        }`}
      >
        <div className="mb-4">
          <h3 className={`text-base font-bold tracking-tight flex items-center gap-2 ${isLight ? "text-slate-900" : "text-white"}`}>
            <TrendingUp className="w-5 h-5 text-emerald-500" />
            <span>News Signal (NFP/CPI)</span>
          </h3>
          <p className={`text-xs mt-0.5 ${isLight ? "text-slate-500" : "text-slate-400"}`}>
            High-confidence trading signals generated from macro events
          </p>
        </div>

        {savedSignals.length === 0 ? (
          <p className="text-sm text-slate-400 text-center py-8">
            No active signals yet. Click &quot;AI Analyze&quot; on an event above to generate a signal.
          </p>
        ) : (
          <div className="space-y-4">
            {savedSignals.map(sig => {
              const sigBuy = sig.signal === "BUY";
              const sigSell = sig.signal === "SELL";
              const isSelected = activeSignal?.id === sig.id;
              return (
                <div
                  key={sig.id}
                  className={`rounded-xl border p-4 transition-all ${
                    isSelected
                      ? isLight
                        ? "border-indigo-300 bg-indigo-50/20"
                        : "border-indigo-500/40 bg-indigo-950/10"
                      : isLight
                      ? "border-slate-200 bg-slate-50/40"
                      : "border-[#1e2538] bg-[#111624]"
                  }`}
                >
                  <div className="flex items-start justify-between mb-3 gap-3">
                    <div>
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-black uppercase ${
                          sigBuy
                            ? "bg-emerald-500/20 text-emerald-500 border border-emerald-500/30"
                            : sigSell
                            ? "bg-rose-500/20 text-rose-500 border border-rose-500/30"
                            : "bg-slate-500/20 text-slate-400 border border-slate-500/30"
                        }`}
                      >
                        {sigBuy ? <TrendingUp className="w-3 h-3" /> : sigSell ? <TrendingDown className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                        {sig.signal}
                      </span>
                      <p className={`font-bold mt-1.5 text-sm ${isLight ? "text-slate-900" : "text-white"}`}>{sig.pair}</p>
                      <p className="text-xs text-slate-400">
                        {sig.event_type}
                        {sig.event_title ? ` (${sig.event_title})` : ""} —{" "}
                        {new Date(sig.scheduled_at_utc || sig.created_at || Date.now()).toLocaleDateString()}
                      </p>
                    </div>

                    <div className="text-right">
                      <div className={`text-lg font-black font-mono ${isLight ? "text-slate-900" : "text-white"}`}>
                        {sig.confidence.toFixed(1)}%
                      </div>
                      <p className="text-[11px] text-slate-400">Confidence</p>
                    </div>
                  </div>

                  <div className={`mb-3 rounded-lg p-3 ${isLight ? "bg-slate-100/80" : "bg-[#0b0f19]"}`}>
                    <p className={`text-xs font-bold mb-1 flex items-center gap-1 ${isLight ? "text-slate-800" : "text-slate-200"}`}>
                      <Sparkles className="w-3 h-3 text-indigo-400" />
                      Fundamental Analysis
                    </p>
                    <p className={`text-xs leading-relaxed ${isLight ? "text-slate-700" : "text-slate-300"}`}>
                      {sig.analysis_text}
                    </p>
                  </div>

                  {sig.reaction_status && (
                    <div
                      className={`mb-3 rounded-lg p-3 border ${
                        isLight ? "bg-white border-slate-200" : "bg-[#0c101a] border-[#1c2333]"
                      }`}
                    >
                      <div className="flex items-center justify-between mb-2">
                        <p className={`text-xs font-bold flex items-center gap-1.5 ${isLight ? "text-slate-800" : "text-slate-200"}`}>
                          <Zap className="w-3 h-3 text-amber-500" />
                          Live Reaction
                          {sig.reaction_final_at ? (
                            <span className="text-[10px] text-slate-400 ml-1">final</span>
                          ) : (
                            <span className="text-[10px] text-emerald-500 ml-1 animate-pulse">watching…</span>
                          )}
                        </p>
                        <span
                          className={`px-2 py-0.5 text-[10px] font-black rounded border ${
                            sig.reaction_status === "CONFIRMED"
                              ? "bg-emerald-500/20 text-emerald-500 border-emerald-500/40"
                              : sig.reaction_status === "REJECTED"
                              ? "bg-rose-500/20 text-rose-500 border-rose-500/40"
                              : sig.reaction_status === "FLIPPED"
                              ? "bg-amber-500/20 text-amber-500 border-amber-500/40"
                              : sig.reaction_status === "CHOPPY"
                              ? "bg-slate-500/20 text-slate-400 border-slate-500/40"
                              : "bg-sky-500/20 text-sky-400 border-sky-500/40"
                          }`}
                        >
                          {sig.reaction_status}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <p className="text-slate-400">Net Move</p>
                          <p
                            className={`font-bold font-mono ${
                              (sig.reaction_net_pips ?? 0) >= 0 ? "text-emerald-500" : "text-rose-500"
                            }`}
                          >
                            {(sig.reaction_net_pips ?? 0) >= 0 ? "+" : ""}
                            {(sig.reaction_net_pips ?? 0).toFixed(1)} pips
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-400">Reaction Confidence</p>
                          <p className={`font-bold font-mono ${isLight ? "text-slate-900" : "text-white"}`}>
                            {Math.round((sig.reaction_confidence ?? 0) * 100)}%
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-slate-400">
                      ⚠️ Not financial advice. Trading involves risk.
                    </span>
                    <div className="flex items-center gap-2">
                      {onSelectSignal && !isSelected && (
                        <button
                          onClick={() => onSelectSignal(sig)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                            isLight
                              ? "border-slate-300 bg-white hover:bg-slate-100 text-slate-700"
                              : "border-[#2a344d] bg-[#161c2b] hover:bg-[#1f273c] text-slate-200"
                          }`}
                        >
                          Inspect Full Council
                        </button>
                      )}
                      {onExecuteTrade && sig.signal !== "WAIT" && (
                        <button
                          onClick={() => onExecuteTrade(sig)}
                          disabled={isExecuting}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                            sigBuy ? "bg-emerald-600 hover:bg-emerald-500" : "bg-rose-600 hover:bg-rose-500"
                          }`}
                        >
                          <Send className="w-3 h-3" />
                          <span>Send to MT5</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
