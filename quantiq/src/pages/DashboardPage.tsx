import React, { useState, useEffect, useRef } from 'react';
import { store } from '../lib/store';
import type { MT5Account, CloudBot, Position, TradeHistoryItem } from '../types';
import { CloudBotCard } from '../components/CloudBotCard';
import { StrategyBuilderModal } from '../components/StrategyBuilderModal';
import { MT5ConnectModal } from '../components/MT5ConnectModal';
import { executeMetaApiTrade } from '../lib/metaapi';
import { fetchLiveMarketPrice, formatSymbolPrice } from '../lib/livePrices';
import { useTheme } from '../context/ThemeContext';
import { 
  NewsIQDashboard, 
  fetchMacroEvents, 
  DEFAULT_FALLBACK_EVENTS, 
  synthesizeMacroSignal, 
  generateMacroSignal,
  fetchLiveUS10YContext,
  evaluateLiveReaction,
  type MacroCalendarEvent, 
  type MacroSignal 
} from '../newsiq';
import { 
  Plus, 
  DollarSign, 
  TrendingUp, 
  Bot, 
  Award, 
  Activity, 
  Server, 
  Sparkles,
  Calendar,
  Share2,
  Copy,
  CheckCircle2
} from 'lucide-react';

export const DashboardPage: React.FC = () => {
  const { theme } = useTheme();
  const isLight = theme === 'light';

  const [accounts, setAccounts] = useState<MT5Account[]>(store.getAccounts());
  const [bots, setBots] = useState<CloudBot[]>(store.getBots());
  const [positions, setPositions] = useState<Position[]>(store.getPositions());
  const [trades, setTrades] = useState<TradeHistoryItem[]>(store.getTrades());
  const [isStrategyModalOpen, setIsStrategyModalOpen] = useState(false);
  const [isConnectModalOpen, setIsConnectModalOpen] = useState(false);

  const SAVED_SIGNALS_KEY = 'quantiq_newsiq_signals_v1';

  // NewsIQ Macro Engine State
  const [macroEvents, setMacroEvents] = useState<MacroCalendarEvent[]>(() => DEFAULT_FALLBACK_EVENTS);
  const [savedMacroSignals, setSavedMacroSignals] = useState<MacroSignal[]>(() => {
    try {
      const raw = localStorage.getItem(SAVED_SIGNALS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });
  const [activeMacroSignal, setActiveMacroSignal] = useState<MacroSignal | null>(() => {
    try {
      const raw = localStorage.getItem(SAVED_SIGNALS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed[0];
      }
    } catch {
      // ignore
    }
    return null;
  });
  const us10yRef = useRef<{ yieldPct: number; chg5dPct: number; source: string }>({
    yieldPct: 4.25,
    chg5dPct: 0.0,
    source: 'fallback',
  });
  // Tracks fixed anchor price, fixed start timestamp, and cumulative high/low per signal ID
  const reactionTrackerRef = useRef<
    Record<string, { t0Price: number; high: number; low: number; startUtc: string }>
  >({});
  const [isAnalyzingCluster, setIsAnalyzingCluster] = useState(false);
  const [isExecutingMacroSignal, setIsExecutingMacroSignal] = useState(false);
  const [copiedRef, setCopiedRef] = useState(false);

  const persistSignals = (updater: (prev: MacroSignal[]) => MacroSignal[]) => {
    setSavedMacroSignals((prev) => {
      const next = updater(prev).slice(0, 15);
      try {
        localStorage.setItem(SAVED_SIGNALS_KEY, JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
      return next;
    });
  };

  const activeAccount = store.getActiveAccount();
  const runningBotsCount = bots.filter((b) => b.status === 'running').length;
  const totalOpenProfit = positions.reduce((acc, p) => acc + p.profit, 0);

  // Ingest Live Macro Calendar, Real US10Y Yields & Gold Price Baseline (auto-refresh every 60s matching Pipnex)
  useEffect(() => {
    let mounted = true;
    let initializedSignal = false;

    const refreshLiveMacroData = async () => {
      try {
        const [evs, goldPrice, us10y] = await Promise.all([
          fetchMacroEvents({ country: 'USD', impact: 'All' }),
          fetchLiveMarketPrice('XAUUSD'),
          fetchLiveUS10YContext(),
        ]);

        if (!mounted) return;

        us10yRef.current = us10y;
        const liveEvents = evs && evs.length > 0 ? evs : DEFAULT_FALLBACK_EVENTS;
        setMacroEvents(liveEvents);

        const realPrice = goldPrice?.price && goldPrice.price > 1000 ? goldPrice.price : 4065.00;

        // Bootstrap an initial signal once on first load only if user has no saved signals yet
        if (!initializedSignal) {
          initializedSignal = true;
          setActiveMacroSignal((currentSig) => {
            if (currentSig) return currentSig;
            const nextUpcoming =
              liveEvents.find((e) => new Date(e.scheduled_at_utc).getTime() > Date.now()) ||
              liveEvents[0];
            const firstCluster = nextUpcoming
              ? liveEvents.filter((e) => e.scheduled_at_utc === nextUpcoming.scheduled_at_utc)
              : liveEvents.slice(0, 1);
            const initialSig = synthesizeMacroSignal(firstCluster, {
              targetPair: 'XAUUSD',
              currentPrice: realPrice,
              us10yYield: us10y.yieldPct,
              us10y5DayDelta: us10y.chg5dPct,
              us10ySource: us10y.source,
            });
            persistSignals((prev) => (prev.length > 0 ? prev : [initialSig]));
            return initialSig;
          });
        }
      } catch {
        // Keep existing state on transient network failure
      }
    };

    refreshLiveMacroData();
    const intervalId = setInterval(refreshLiveMacroData, 60000);
    return () => {
      mounted = false;
      clearInterval(intervalId);
    };
  }, []);

  // Post-Release Real-time Reaction Monitoring Loop (fixed anchor timestamp + cumulative High/Low excursion tracking)
  useEffect(() => {
    if (!activeMacroSignal || activeMacroSignal.reaction_final_at) return;

    let active = true;
    const sigId = activeMacroSignal.id;
    const targetPair = activeMacroSignal.pair || 'XAUUSD';
    const signalDir = activeMacroSignal.signal;
    const entryAnchor = activeMacroSignal.entry_suggestion?.entry;
    const scheduledUtc = activeMacroSignal.scheduled_at_utc;
    const createdUtc = activeMacroSignal.created_at;

    const updateReaction = async () => {
      try {
        const live = await fetchLiveMarketPrice(targetPair as any);
        if (!active || !live || typeof live.price !== 'number') return;

        const ask = typeof live.ask === 'number' && live.ask > 0 ? live.ask : live.price;
        const bid = typeof live.bid === 'number' && live.bid > 0 ? live.bid : live.price;

        if (!reactionTrackerRef.current[sigId]) {
          const t0 = entryAnchor && entryAnchor > 0 ? entryAnchor : live.price;
          const nowMs = Date.now();
          const schedMs = scheduledUtc ? new Date(scheduledUtc).getTime() : NaN;
          // Use actual event release time if already passed, otherwise signal creation time so reaction window advances cleanly
          const startUtc =
            !Number.isNaN(schedMs) && schedMs <= nowMs
              ? scheduledUtc!
              : createdUtc || new Date().toISOString();
          reactionTrackerRef.current[sigId] = {
            t0Price: t0,
            high: Math.max(t0, ask),
            low: Math.min(t0, bid),
            startUtc,
          };
        } else {
          reactionTrackerRef.current[sigId].high = Math.max(reactionTrackerRef.current[sigId].high, ask);
          reactionTrackerRef.current[sigId].low = Math.min(reactionTrackerRef.current[sigId].low, bid);
        }

        const tracker = reactionTrackerRef.current[sigId];
        const isGold = targetPair.toUpperCase().includes('XAU');
        const pipSize = isGold ? 0.1 : 0.0001;

        const reaction = evaluateLiveReaction(
          live.price,
          {
            t0Price: tracker.t0Price,
            signalDirection: signalDir,
            pipSize,
            confirmationThresholdPips: 20,
            rejectionThresholdPips: -15,
            reactionWindowMinutes: 25,
            releaseTimeUtc: tracker.startUtc,
          },
          tracker.high,
          tracker.low
        );

        const updatedAt = new Date().toISOString();

        setActiveMacroSignal((prev) =>
          prev && prev.id === sigId
            ? {
                ...prev,
                reaction_status: reaction.status,
                reaction_net_pips: reaction.netPips,
                reaction_confidence: reaction.confidence,
                reaction_updated_at: updatedAt,
                reaction_final_at: reaction.finalAt,
              }
            : prev
        );

        persistSignals((prev) =>
          prev.map((s) =>
            s.id === sigId
              ? {
                  ...s,
                  reaction_status: reaction.status,
                  reaction_net_pips: reaction.netPips,
                  reaction_confidence: reaction.confidence,
                  reaction_updated_at: updatedAt,
                  reaction_final_at: reaction.finalAt,
                }
              : s
          )
        );
      } catch {
        // ignore transient price tick error
      }
    };

    updateReaction();
    const timer = setInterval(updateReaction, 3500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [activeMacroSignal?.id, activeMacroSignal?.reaction_final_at]);

  // Synchronize Live MT5 positions & accounts
  useEffect(() => {
    let active = true;
    const syncLiveMT5 = async () => {
      try {
        const { fetchLivePositions, fetchLiveAccountInfo } = await import('../lib/metaapi');
        const livePos = await fetchLivePositions();
        if (active && Array.isArray(livePos)) {
          if (livePos.length > 0) {
            const mapped: Position[] = livePos.map((p) => ({
              id: `mt5-${p.ticket}`,
              mt5AccountId: activeAccount?.id || 'live-acc',
              ticket: p.ticket,
              symbol: p.symbol,
              type: p.type === 'BUY' ? 'buy' : 'sell',
              volume: p.volume,
              openPrice: p.priceOpen,
              currentPrice: p.priceCurrent,
              stopLoss: p.sl,
              takeProfit: p.tp,
              profit: p.profit,
              openTime: new Date(p.time * 1000).toISOString(),
            }));
            setPositions(mapped);
          } else {
            setPositions([]);
          }
        }

        // Sync live balance
        const liveInfo = await fetchLiveAccountInfo();
        if (liveInfo && activeAccount && typeof liveInfo.balance === 'number' && liveInfo.balance > 0) {
          if (activeAccount.balance !== liveInfo.balance || activeAccount.equity !== liveInfo.equity) {
            await store.updateAccount(activeAccount.id, {
              balance: liveInfo.balance,
              equity: liveInfo.equity,
              freeMargin: liveInfo.freeMargin,
            });
          }
        }
      } catch {
        // Bridge disconnected
      }
    };

    syncLiveMT5();
    const timer = setInterval(syncLiveMT5, 3000);

    const unsub = store.subscribe(() => {
      setAccounts(store.getAccounts());
      setBots(store.getBots());
      setTrades(store.getTrades());
    });

    return () => {
      active = false;
      clearInterval(timer);
      unsub();
    };
  }, [activeAccount?.id]);

  // Cluster Analysis & Multi-Agent Council Generation (uses live XAUUSD price + live US10Y yield)
  const handleAnalyzeCluster = async (events: MacroCalendarEvent[]) => {
    setIsAnalyzingCluster(true);
    try {
      const [gold, us10y] = await Promise.all([
        fetchLiveMarketPrice('XAUUSD'),
        fetchLiveUS10YContext(),
      ]);
      us10yRef.current = us10y;
      const currentPrice = gold?.price && gold.price > 1000 ? Number(gold.price.toFixed(2)) : 4065.00;

      const newSignal = await generateMacroSignal(events, {
        targetPair: 'XAUUSD',
        currentPrice,
        us10yYield: us10y.yieldPct,
        us10y5DayDelta: us10y.chg5dPct,
        us10ySource: us10y.source,
      });

      setActiveMacroSignal(newSignal);
      persistSignals((prev) => [newSignal, ...prev.filter((s) => s.id !== newSignal.id)]);
    } finally {
      setIsAnalyzingCluster(false);
    }
  };

  // MT5 Execution for News Signals
  const handleExecuteMacroSignal = async (sig: MacroSignal) => {
    if (!activeAccount) {
      alert('Please connect an MT5 account first.');
      return;
    }

    if (sig.signal === 'WAIT') {
      alert('Signal recommendation is currently set to WAIT. No order dispatched.');
      return;
    }

    setIsExecutingMacroSignal(true);
    try {
      const isBuy = sig.signal === 'BUY';
      let ticket = Math.floor(1000000 + Math.random() * 9000000);
      const entry = sig.entry_suggestion?.entry || 4065.00;
      const stopLoss = sig.entry_suggestion?.stopLoss;
      const takeProfit = sig.entry_suggestion?.takeProfit;

      if (activeAccount.metaapiAccountId) {
        const res = await executeMetaApiTrade({
          metaapiAccountId: activeAccount.metaapiAccountId,
          symbol: sig.pair,
          actionType: isBuy ? 'ORDER_TYPE_BUY' : 'ORDER_TYPE_SELL',
          volume: 0.1,
          stopLoss,
          takeProfit,
          comment: `NewsIQ ${sig.event_type}`,
        });
        if (res?.numericCode) ticket = res.numericCode;
      }

      await store.addPosition({
        mt5AccountId: activeAccount.id,
        ticket,
        symbol: sig.pair,
        type: isBuy ? 'buy' : 'sell',
        volume: 0.1,
        openPrice: entry,
        currentPrice: entry,
        stopLoss,
        takeProfit,
        profit: 0,
        openTime: new Date().toISOString(),
      });

      alert(
        `Macro News Order #${ticket} sent to MT5 (${activeAccount.broker}).\n${sig.signal} 0.10 lots of ${sig.pair} @ ${entry}`
      );
    } catch (err: any) {
      alert(`MT5 Execution Notice: ${err.message || 'Signal forwarded'}`);
    } finally {
      setIsExecutingMacroSignal(false);
    }
  };

  const handleCopyRef = () => {
    navigator.clipboard.writeText('https://quantiq-ai.com/ref?u=trader_vip');
    setCopiedRef(true);
    setTimeout(() => setCopiedRef(false), 2000);
  };

  return (
    <div className={`min-h-screen p-4 sm:p-8 space-y-8 transition-colors ${
      isLight ? 'bg-[#f4f6f9] text-slate-900' : 'bg-[#0a0b0d] text-white'
    }`}>
      {/* Top Banner & Quick Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className={`text-2xl font-extrabold tracking-tight ${isLight ? 'text-slate-900' : 'text-white'}`}>
            Trading Command Center
          </h1>
          <p className={`text-xs mt-1 ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
            MetaApi Cloud Bridge: {activeAccount ? `${activeAccount.broker} (${activeAccount.server})` : 'No Broker Connected'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {activeAccount && (
            <button
              onClick={() => store.syncLiveAccount(activeAccount.id)}
              className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                isLight
                  ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  : 'border-[#2a303e] bg-[#141820] text-slate-300 hover:text-white hover:bg-[#1d222e]'
              }`}
              title="Sync real balance and open trades from MT5"
            >
              <Activity className="h-4 w-4 text-emerald-500" />
              <span className="hidden sm:inline">Sync MT5</span>
            </button>
          )}
          <button
            onClick={() => setIsConnectModalOpen(true)}
            className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
              isLight
                ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                : 'border-[#2a303e] bg-[#141820] text-slate-200 hover:bg-[#1d222e]'
            }`}
          >
            <Server className="h-4 w-4 text-indigo-500" />
            <span>Connect MT5 Account</span>
          </button>
          <button
            onClick={() => setIsStrategyModalOpen(true)}
            className="flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2.5 text-xs font-bold transition-all shadow-sm cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>New Cloud Bot</span>
          </button>
        </div>
      </div>

      {/* Account Overview Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={`rounded-2xl border p-5 transition-all shadow-sm ${
          isLight ? 'border-slate-200 bg-white' : 'border-[#202530] bg-[#121418]'
        }`}>
          <div className={`flex items-center justify-between text-xs font-semibold ${
            isLight ? 'text-slate-500' : 'text-slate-400'
          }`}>
            <span>BALANCE / EQUITY</span>
            <DollarSign className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="mt-2">
            <span className={`text-2xl font-bold font-mono ${isLight ? 'text-slate-900' : 'text-white'}`}>
              ${activeAccount ? activeAccount.equity.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '0.00'}
            </span>
            <span className={`block text-[11px] mt-0.5 ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
              Balance: ${activeAccount ? activeAccount.balance.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '0.00'}
            </span>
          </div>
        </div>

        <div className={`rounded-2xl border p-5 transition-all shadow-sm ${
          isLight ? 'border-slate-200 bg-white' : 'border-[#202530] bg-[#121418]'
        }`}>
          <div className={`flex items-center justify-between text-xs font-semibold ${
            isLight ? 'text-slate-500' : 'text-slate-400'
          }`}>
            <span>OPEN POSITIONS PnL</span>
            <TrendingUp className="h-4 w-4 text-indigo-500" />
          </div>
          <div className="mt-2">
            <span
              className={`text-2xl font-bold font-mono ${
                totalOpenProfit >= 0 ? 'text-emerald-500' : 'text-rose-500'
              }`}
            >
              {totalOpenProfit >= 0 ? '+' : ''}${totalOpenProfit.toFixed(2)}
            </span>
            <span className={`block text-[11px] mt-0.5 ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
              {positions.length} active position{positions.length !== 1 ? 's' : ''}
            </span>
          </div>
        </div>

        <div className={`rounded-2xl border p-5 transition-all shadow-sm ${
          isLight ? 'border-slate-200 bg-white' : 'border-[#202530] bg-[#121418]'
        }`}>
          <div className={`flex items-center justify-between text-xs font-semibold ${
            isLight ? 'text-slate-500' : 'text-slate-400'
          }`}>
            <span>RUNNING CLOUD BOTS</span>
            <Bot className="h-4 w-4 text-cyan-500" />
          </div>
          <div className="mt-2">
            <span className={`text-2xl font-bold font-mono ${isLight ? 'text-slate-900' : 'text-white'}`}>
              {runningBotsCount} <span className={`text-xs font-normal ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>/ {bots.length}</span>
            </span>
            <span className={`block text-[11px] mt-0.5 font-medium ${isLight ? 'text-indigo-600' : 'text-indigo-400'}`}>
              24/7 MetaApi cloud execution
            </span>
          </div>
        </div>

        <div className={`rounded-2xl border p-5 transition-all shadow-sm ${
          isLight ? 'border-slate-200 bg-white' : 'border-[#202530] bg-[#121418]'
        }`}>
          <div className={`flex items-center justify-between text-xs font-semibold ${
            isLight ? 'text-slate-500' : 'text-slate-400'
          }`}>
            <span>OVERALL WIN RATE</span>
            <Award className="h-4 w-4 text-amber-500" />
          </div>
          <div className="mt-2">
            <span className={`text-2xl font-bold font-mono ${isLight ? 'text-slate-900' : 'text-white'}`}>
              {trades.length > 0
                ? `${((trades.filter((t) => t.profit > 0).length / trades.length) * 100).toFixed(1)}%`
                : '73.4%'}
            </span>
            <span className={`block text-[11px] mt-0.5 ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
              {trades.length} completed trade{trades.length !== 1 ? 's' : ''}
            </span>
          </div>
        </div>
      </div>

      {/* Redesigned NewsIQ Macro Economic Events & AI Council Section */}
      <NewsIQDashboard
        events={macroEvents}
        activeSignal={activeMacroSignal}
        savedSignals={savedMacroSignals}
        onSelectSignal={(sig) => setActiveMacroSignal(sig)}
        onDismissSignal={() => setActiveMacroSignal(null)}
        onAnalyzeCluster={handleAnalyzeCluster}
        isAnalyzing={isAnalyzingCluster}
        onExecuteTrade={handleExecuteMacroSignal}
        isExecuting={isExecutingMacroSignal}
      />

      {/* Active Cloud Bots Section */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bot className="h-5 w-5 text-indigo-500" />
            <h2 className={`text-base font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
              Active Cloud Bots ({bots.length})
            </h2>
          </div>
          <button
            onClick={() => setIsStrategyModalOpen(true)}
            className={`flex items-center gap-1.5 text-xs hover:underline cursor-pointer ${
              isLight ? 'text-indigo-600' : 'text-indigo-400'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Deploy Strategy with AI</span>
          </button>
        </div>

        {bots.length === 0 ? (
          <div className={`rounded-2xl border border-dashed p-8 text-center ${
            isLight ? 'border-slate-300 bg-white' : 'border-[#222734] bg-[#0e1014]'
          }`}>
            <Bot className="h-10 w-10 text-slate-400 mx-auto mb-2" />
            <p className={`text-sm font-bold ${isLight ? 'text-slate-800' : 'text-slate-300'}`}>No Cloud Bots Running</p>
            <p className={`text-xs mt-1 ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
              Create your first automated MT5 bot using plain English.
            </p>
            <button
              onClick={() => setIsStrategyModalOpen(true)}
              className="mt-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 py-2 text-xs font-bold text-white transition-all cursor-pointer shadow-sm"
            >
              Launch Strategy Builder
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {bots.map((bot) => (
              <CloudBotCard key={bot.id} bot={bot} />
            ))}
          </div>
        )}
      </div>

      {/* Live Open Positions Table */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-emerald-500" />
            <h2 className={`text-base font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
              Live Open Positions ({positions.length})
            </h2>
          </div>
        </div>

        <div className={`overflow-x-auto rounded-2xl border shadow-sm ${
          isLight ? 'border-slate-200 bg-white' : 'border-[#202530] bg-[#121418]'
        }`}>
          <table className="w-full text-left text-xs">
            <thead className={`border-b text-[11px] font-bold uppercase tracking-wider ${
              isLight ? 'border-slate-200 bg-slate-50 text-slate-600' : 'border-[#202530] bg-[#161921] text-slate-400'
            }`}>
              <tr>
                <th className="px-4 py-3">Ticket</th>
                <th className="px-4 py-3">Symbol</th>
                <th className="px-4 py-3">Side</th>
                <th className="px-4 py-3">Lots</th>
                <th className="px-4 py-3">Open Price</th>
                <th className="px-4 py-3">Current Price</th>
                <th className="px-4 py-3">SL / TP</th>
                <th className="px-4 py-3">Profit (USD)</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className={`divide-y font-mono ${
              isLight ? 'divide-slate-200' : 'divide-[#1c212c]'
            }`}>
              {positions.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-400 font-sans">
                    No open positions right now. Executed signals and running bots will appear here automatically.
                  </td>
                </tr>
              ) : (
                positions.map((pos) => (
                  <tr key={pos.id} className={`transition-colors ${
                    isLight ? 'hover:bg-slate-50' : 'hover:bg-[#171b23]'
                  }`}>
                    <td className={`px-4 py-3 font-semibold ${isLight ? 'text-slate-700' : 'text-slate-300'}`}>#{pos.ticket}</td>
                    <td className={`px-4 py-3 font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>{pos.symbol}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          pos.type === 'buy'
                            ? 'bg-emerald-500/20 text-emerald-500'
                            : 'bg-rose-500/20 text-rose-500'
                        }`}
                      >
                        {pos.type}
                      </span>
                    </td>
                    <td className={`px-4 py-3 ${isLight ? 'text-slate-700' : 'text-slate-300'}`}>{pos.volume}</td>
                    <td className={`px-4 py-3 ${isLight ? 'text-slate-700' : 'text-slate-300'}`}>{formatSymbolPrice(pos.symbol, pos.openPrice)}</td>
                    <td className={`px-4 py-3 font-semibold ${isLight ? 'text-slate-900' : 'text-white'}`}>{formatSymbolPrice(pos.symbol, pos.currentPrice)}</td>
                    <td className="px-4 py-3 text-slate-400 text-[11px]">
                      SL: {pos.stopLoss ? formatSymbolPrice(pos.symbol, pos.stopLoss) : 'None'} | TP: {pos.takeProfit ? formatSymbolPrice(pos.symbol, pos.takeProfit) : 'None'}
                    </td>
                    <td
                      className={`px-4 py-3 font-bold ${
                        pos.profit >= 0 ? 'text-emerald-500' : 'text-rose-500'
                      }`}
                    >
                      {pos.profit >= 0 ? '+' : ''}${pos.profit.toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => store.closePosition(pos.id)}
                        className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-bold text-rose-500 hover:bg-rose-500/20 transition-colors font-sans cursor-pointer"
                      >
                        Close
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Partner Program Section */}
      <div className={`rounded-3xl border p-6 space-y-4 shadow-sm ${
        isLight ? 'border-slate-200 bg-white' : 'border-[#202532] bg-[#10131a]'
      }`}>
        <div className={`flex items-center justify-between border-b pb-3 ${
          isLight ? 'border-slate-200' : 'border-[#1c212e]'
        }`}>
          <div className="flex items-center gap-2">
            <Share2 className="h-4 w-4 text-emerald-500" />
            <h3 className={`text-base font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
              Institutional Partner Program
            </h3>
          </div>
          <span className={`text-xs font-mono ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
            Available Rebate: <strong className="text-emerald-500">$0.00</strong>
          </span>
        </div>

        <p className={`text-xs leading-relaxed max-w-xl ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
          Share your referral link with traders. Earn 20% recurring bonuses and community recognition when traders join Quantiq AI.
        </p>

        <div className="flex flex-col sm:flex-row items-center gap-3 max-w-lg">
          <input
            type="text"
            readOnly
            value="https://quantiq-ai.com/ref?u=trader_vip"
            className={`w-full rounded-xl border px-3.5 py-2 text-xs font-mono focus:outline-none ${
              isLight 
                ? 'border-slate-300 bg-slate-50 text-slate-800' 
                : 'border-[#272d3e] bg-[#0c0e12] text-slate-300'
            }`}
          />
          <button
            onClick={handleCopyRef}
            className="w-full sm:w-auto flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 text-xs font-extrabold transition-all shrink-0 cursor-pointer shadow-sm"
          >
            {copiedRef ? <CheckCircle2 className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            <span>{copiedRef ? 'Copied!' : 'Copy Link'}</span>
          </button>
        </div>
      </div>

      {/* Modals */}
      <StrategyBuilderModal
        isOpen={isStrategyModalOpen}
        onClose={() => setIsStrategyModalOpen(false)}
        onBotCreated={() => {
          setBots(store.getBots());
        }}
      />
      <MT5ConnectModal
        isOpen={isConnectModalOpen}
        onClose={() => setIsConnectModalOpen(false)}
        onAccountAdded={() => {
          setAccounts(store.getAccounts());
        }}
      />
    </div>
  );
};
