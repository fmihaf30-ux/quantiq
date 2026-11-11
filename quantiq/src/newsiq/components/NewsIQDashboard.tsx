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
  Activity, 
  CheckCircle2, 
  AlertTriangle, 
  ChevronRight, 
  Star, 
  Send, 
  ShieldAlert,
  Calendar,
  Layers,
  Sparkles
} from "lucide-react";

export interface NewsIQDashboardProps {
  events: MacroCalendarEvent[];
  activeSignal: MacroSignal | null;
  onAnalyzeCluster: (events: MacroCalendarEvent[]) => Promise<void> | void;
  isAnalyzing: boolean;
  onExecuteTrade?: (signal: MacroSignal) => Promise<void> | void;
  isExecuting?: boolean;
}

export const NewsIQDashboard: React.FC<NewsIQDashboardProps> = ({
  events,
  activeSignal,
  onAnalyzeCluster,
  isAnalyzing,
  onExecuteTrade,
  isExecuting = false
}) => {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const [impactFilter, setImpactFilter] = useState<"All" | "High">("High");

  const filteredEvents = events.filter(e =>
    impactFilter === "All" ? true : e.impact === "High"
  );

  // Group simultaneous imminent events
  const nextScheduledTime = filteredEvents[0]?.scheduled_at_utc;
  const simultaneousEvents = nextScheduledTime
    ? filteredEvents.filter(e => e.scheduled_at_utc === nextScheduledTime)
    : [];

  return (
    <div className="space-y-6 w-full font-sans">
      {/* 1. NewsIQ Header & Events List */}
      <div className={`rounded-2xl border p-5 transition-all shadow-sm ${
        isLight 
          ? "border-slate-200 bg-white" 
          : "border-[#1e2538] bg-[#0e121b]"
      }`}>
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-4">
          <div>
            <h2 className={`text-lg font-bold tracking-tight flex items-center gap-2 ${
              isLight ? "text-slate-900" : "text-white"
            }`}>
              <Clock className="w-5 h-5 text-indigo-500" />
              <span>NewsIQ — Upcoming Macro Events</span>
            </h2>
            <p className={`text-xs mt-0.5 ${isLight ? "text-slate-500" : "text-slate-400"}`}>
              NFP, CPI, and central bank releases affecting XAUUSD & major USD pairs
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className={`inline-flex rounded-xl border p-0.5 ${
              isLight ? "border-slate-200 bg-slate-100" : "border-[#202738] bg-[#141824]"
            }`}>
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
        {simultaneousEvents.length > 0 && (
          <div className={`flex flex-col sm:flex-row items-start sm:items-center justify-between p-4 mb-4 rounded-xl border gap-3 ${
            isLight
              ? "border-indigo-100 bg-indigo-50/70"
              : "border-indigo-500/25 bg-indigo-950/20"
          }`}>
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-indigo-500" />
                <p className={`text-sm font-bold ${isLight ? "text-slate-900" : "text-white"}`}>
                  {simultaneousEvents.length} events releasing concurrently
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
                isLight
                  ? "bg-indigo-600 hover:bg-indigo-700 text-white"
                  : "bg-indigo-500 hover:bg-indigo-400 text-white"
              }`}
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Synthesizing Council...</span>
                </>
              ) : (
                <>
                  <Brain className="w-4 h-4" />
                  <span>Analyze All ({simultaneousEvents.length})</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* Individual Event Cards */}
        <div className="space-y-2.5">
          {filteredEvents.map(event => {
            const isSimultaneous = simultaneousEvents.some(s => s.id === event.id);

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
                }`}
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    {isSimultaneous && (
                      <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                        isLight 
                          ? "bg-indigo-100 text-indigo-700" 
                          : "bg-indigo-500/20 text-indigo-400 border border-indigo-500/30"
                      }`}>
                        Next Up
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
                    <p className={`text-xs font-bold tabular-nums font-mono ${
                      isLight ? "text-slate-900" : "text-slate-200"
                    }`}>
                      {getCountdown(event.scheduled_at_utc)}
                    </p>
                    {(() => {
                      const diff = new Date(event.scheduled_at_utc).getTime() - Date.now();
                      if (diff <= 0) {
                        return (
                          <p className="text-[10px] text-emerald-500 font-medium flex items-center gap-1 justify-end">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span> Released
                          </p>
                        );
                      }
                      if (diff <= 1000 * 60 * 60 * 2) {
                        return (
                          <p className="text-[10px] text-amber-500 font-medium flex items-center gap-1 justify-end">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse"></span> Imminent
                          </p>
                        );
                      }
                      return (
                        <p className={`text-[10px] font-medium flex items-center gap-1 justify-end ${
                          isLight ? "text-slate-500" : "text-slate-400"
                        }`}>
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span> Scheduled
                        </p>
                      );
                    })()}
                  </div>

                  <button
                    onClick={() => onAnalyzeCluster([event])}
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
          })}
        </div>
      </div>

      {/* 2. Active News Signal Display */}
      {activeSignal && (
        <div className={`rounded-2xl border-2 overflow-hidden shadow-lg transition-all animate-in fade-in duration-300 ${
          isLight ? "bg-white border-indigo-200" : "bg-[#0e121b] border-indigo-500/40"
        }`}>
          {/* Signal Header Banner */}
          <div
            className={`flex flex-col sm:flex-row items-start sm:items-center justify-between px-6 py-5 border-b gap-4 ${
              activeSignal.signal === "BUY"
                ? isLight 
                  ? "bg-emerald-50/80 border-emerald-200 text-emerald-800"
                  : "bg-emerald-500/10 border-emerald-500/20 text-emerald-400"
                : activeSignal.signal === "SELL"
                ? isLight
                  ? "bg-rose-50/80 border-rose-200 text-rose-800"
                  : "bg-rose-500/10 border-rose-500/20 text-rose-400"
                : isLight
                  ? "bg-slate-100 border-slate-200 text-slate-700"
                  : "bg-slate-800/40 border-slate-700/40 text-slate-300"
            }`}
          >
            <div className="flex items-center gap-3.5">
              <div className={`p-2.5 rounded-xl flex items-center justify-center border ${
                activeSignal.signal === "BUY"
                  ? isLight ? "bg-emerald-100 border-emerald-300 text-emerald-700" : "bg-emerald-500/20 border-emerald-500/40 text-emerald-400"
                  : activeSignal.signal === "SELL"
                  ? isLight ? "bg-rose-100 border-rose-300 text-rose-700" : "bg-rose-500/20 border-rose-500/40 text-rose-400"
                  : isLight ? "bg-slate-200 border-slate-300 text-slate-700" : "bg-slate-700/30 border-slate-600 text-slate-300"
              }`}>
                {activeSignal.signal === "BUY" ? (
                  <TrendingUp className="w-6 h-6" />
                ) : activeSignal.signal === "SELL" ? (
                  <TrendingDown className="w-6 h-6" />
                ) : (
                  <Clock className="w-6 h-6" />
                )}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className={`text-2xl font-black tracking-tight ${isLight ? "text-slate-900" : "text-white"}`}>
                    {activeSignal.signal} {activeSignal.pair}
                  </h3>
                  <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border ${
                    activeSignal.signal === "BUY"
                      ? isLight ? "bg-emerald-100 text-emerald-800 border-emerald-300" : "bg-emerald-500/20 text-emerald-400 border-emerald-500/40"
                      : activeSignal.signal === "SELL"
                      ? isLight ? "bg-rose-100 text-rose-800 border-rose-300" : "bg-rose-500/20 text-rose-400 border-rose-500/40"
                      : "bg-slate-500/20 text-slate-400 border-slate-500/40"
                  }`}>
                    {activeSignal.decision_engine.confidence_label} Conviction
                  </span>
                </div>
                <p className={`text-xs uppercase tracking-widest mt-0.5 font-semibold ${
                  isLight ? "text-slate-500" : "text-slate-400"
                }`}>
                  {activeSignal.event_type} {activeSignal.is_pre_release && "· Pre-Release Setup"}
                </p>
              </div>
            </div>

            <div className="text-right self-end sm:self-center">
              <div className={`text-3xl font-black tabular-nums font-mono ${
                activeSignal.signal === "BUY"
                  ? isLight ? "text-emerald-700" : "text-emerald-400"
                  : activeSignal.signal === "SELL"
                  ? isLight ? "text-rose-700" : "text-rose-400"
                  : isLight ? "text-slate-900" : "text-white"
              }`}>
                {Math.round(activeSignal.decision_engine.probability)}%
              </div>
              <div className={`text-[10px] uppercase tracking-wider font-semibold ${
                isLight ? "text-slate-500" : "text-slate-400"
              }`}>
                Probability · {activeSignal.decision_engine.confidence_label} Confidence
              </div>
            </div>
          </div>

          {/* Key Metrics Grid */}
          <div className={`grid grid-cols-2 md:grid-cols-4 divide-x divide-y md:divide-y-0 border-b ${
            isLight ? "divide-slate-200 border-slate-200" : "divide-[#1c2333] border-[#1c2333]"
          }`}>
            <div className="p-4">
              <div className={`text-[10px] uppercase tracking-wider mb-1 font-semibold ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                Direction
              </div>
              <div
                className={`font-bold text-sm ${
                  activeSignal.signal === "BUY"
                    ? "text-emerald-500"
                    : activeSignal.signal === "SELL"
                    ? "text-rose-500"
                    : "text-slate-400"
                }`}
              >
                {activeSignal.signal === "BUY" ? "Bullish" : activeSignal.signal === "SELL" ? "Bearish" : "Wait"}
              </div>
            </div>

            <div className="p-4">
              <div className={`text-[10px] uppercase tracking-wider mb-1 font-semibold ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                Expected Move
              </div>
              <div className={`font-bold text-sm tabular-nums font-mono ${isLight ? "text-slate-900" : "text-white"}`}>
                ${activeSignal.decision_engine.expected_move_usd.low} – ${activeSignal.decision_engine.expected_move_usd.high}
              </div>
            </div>

            <div className="p-4">
              <div className={`text-[10px] uppercase tracking-wider mb-1 font-semibold ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                Volatility
              </div>
              <div className="font-bold text-sm text-amber-500">
                {activeSignal.decision_engine.expected_volatility}
              </div>
            </div>

            <div className="p-4">
              <div className={`text-[10px] uppercase tracking-wider mb-1 font-semibold ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                Risk Profile
              </div>
              <div className={`font-bold text-sm ${isLight ? "text-slate-900" : "text-white"}`}>
                {activeSignal.decision_engine.risk_level}
              </div>
            </div>
          </div>

          {/* AI Council & Drivers Section */}
          <div className={`grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x border-b ${
            isLight ? "divide-slate-200 border-slate-200" : "divide-[#1c2333] border-[#1c2333]"
          }`}>
            {/* AI Council Votes */}
            <div className="p-5">
              <div className="text-[10px] uppercase tracking-wider mb-3 flex items-center justify-between font-bold">
                <span className={isLight ? "text-slate-600" : "text-slate-400"}>AI Council Consensus</span>
                <span className="tabular-nums font-mono">
                  <span className="text-emerald-500 font-bold">BUY {activeSignal.decision_engine.vote_counts.buy}</span>
                  <span className="text-slate-400 mx-1.5">·</span>
                  <span className="text-rose-500 font-bold">SELL {activeSignal.decision_engine.vote_counts.sell}</span>
                </span>
              </div>

              <div className="space-y-3">
                {activeSignal.decision_engine.agent_votes.map((vote, i) => (
                  <div key={i} className={`flex items-start gap-3 text-xs p-2.5 rounded-xl border ${
                    isLight ? "border-slate-200 bg-slate-50" : "border-[#1b2233] bg-[#111624]"
                  }`}>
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
                      <span className={`font-bold ${isLight ? "text-slate-900" : "text-white"}`}>{vote.agent}: </span>
                      <span className={isLight ? "text-slate-600" : "text-slate-400"}>{vote.rationale}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Decision Drivers (Star Ratings) */}
            <div className="p-5">
              <div className={`text-[10px] uppercase tracking-wider mb-3 font-bold ${
                isLight ? "text-slate-600" : "text-slate-400"
              }`}>
                Decision Drivers
              </div>
              <div className="space-y-2.5 text-xs">
                {Object.entries(activeSignal.decision_engine.drivers).map(([key, val]) => (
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

              {/* Probabilities */}
              <div className={`mt-4 pt-3 border-t space-y-1.5 text-xs ${
                isLight ? "border-slate-200" : "border-[#1c2333]"
              }`}>
                <div className={`text-[10px] uppercase tracking-wider mb-1.5 font-bold ${
                  isLight ? "text-slate-600" : "text-slate-400"
                }`}>
                  Most Likely Consensus Outcome
                </div>
                <div className="flex justify-between items-center">
                  <span className={isLight ? "text-slate-600" : "text-slate-400"}>Below Consensus</span>
                  <span className={`font-bold tabular-nums font-mono ${isLight ? "text-slate-900" : "text-white"}`}>
                    {activeSignal.decision_engine.outcome_probabilities.p_below}%
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className={isLight ? "text-slate-600" : "text-slate-400"}>Matches Consensus</span>
                  <span className={`font-bold tabular-nums font-mono ${isLight ? "text-slate-900" : "text-white"}`}>
                    {activeSignal.decision_engine.outcome_probabilities.p_match}%
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className={isLight ? "text-slate-600" : "text-slate-400"}>Above Consensus</span>
                  <span className={`font-bold tabular-nums font-mono ${isLight ? "text-slate-900" : "text-white"}`}>
                    {activeSignal.decision_engine.outcome_probabilities.p_above}%
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Thesis & Bullets */}
          <div className="p-5">
            <div className={`text-[10px] uppercase tracking-wider mb-2 font-bold ${
              isLight ? "text-slate-600" : "text-slate-400"
            }`}>
              Analyst Thesis & Transmission Mechanics
            </div>
            <p className={`text-sm leading-relaxed mb-3 ${isLight ? "text-slate-800" : "text-slate-200"}`}>
              {activeSignal.analysis_text}
            </p>
            <ul className="space-y-2 text-xs">
              {activeSignal.why_bullets.map((b, i) => (
                <li key={i} className="flex items-start gap-2.5">
                  <ChevronRight className={`w-4 h-4 shrink-0 mt-0.5 ${
                    isLight ? "text-indigo-600" : "text-indigo-400"
                  }`} />
                  <span className={isLight ? "text-slate-700" : "text-slate-300"}>{b}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Real-time Reaction Status (Post-Release) */}
          {activeSignal.reaction_status && (
            <div className={`p-4 border-t flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
              isLight ? "bg-slate-50 border-slate-200" : "bg-[#111624] border-[#1c2333]"
            }`}>
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className={`text-xs font-bold ${isLight ? "text-slate-700" : "text-slate-300"}`}>
                  Post-News Market Reaction:
                </span>
                <span
                  className={`px-2.5 py-0.5 text-xs font-black rounded-lg border ${
                    activeSignal.reaction_status === "CONFIRMED"
                      ? "bg-emerald-500/20 text-emerald-500 border-emerald-500/40"
                      : activeSignal.reaction_status === "REJECTED"
                      ? "bg-rose-500/20 text-rose-500 border-rose-500/40"
                      : "bg-amber-500/20 text-amber-500 border-amber-500/40"
                  }`}
                >
                  {activeSignal.reaction_status}
                </span>
                {!activeSignal.reaction_final_at && (
                  <span className="text-[11px] text-emerald-500 font-bold flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span>
                    Watching live reaction...
                  </span>
                )}
              </div>

              <div className="text-right text-xs">
                <span className={isLight ? "text-slate-500" : "text-slate-400"}>Net Displacement: </span>
                <span
                  className={`font-black font-mono tabular-nums text-sm ${
                    (activeSignal.reaction_net_pips || 0) >= 0 ? "text-emerald-500" : "text-rose-500"
                  }`}
                >
                  {(activeSignal.reaction_net_pips || 0) >= 0 ? "+" : ""}
                  {activeSignal.reaction_net_pips?.toFixed(1)} pips
                </span>
              </div>
            </div>
          )}

          {/* MT5 Trade Execution Bar */}
          {onExecuteTrade && (
            <div className={`p-4 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
              isLight ? "bg-slate-100/80 border-slate-200" : "bg-[#0a0d14] border-[#1c2333]"
            }`}>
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
                disabled={isExecuting}
                className={`px-5 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 shadow-sm disabled:opacity-50 cursor-pointer ${
                  activeSignal.signal === "BUY"
                    ? "bg-emerald-600 hover:bg-emerald-500 text-white"
                    : activeSignal.signal === "SELL"
                    ? "bg-rose-600 hover:bg-rose-500 text-white"
                    : "bg-indigo-600 hover:bg-indigo-500 text-white"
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
                    <span>Execute {activeSignal.signal} {activeSignal.pair} on MT5</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};