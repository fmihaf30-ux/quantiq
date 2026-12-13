import React, { useState, useEffect, useMemo } from 'react';
import { store, type GlobalRiskSettings } from '../lib/store';
import type { CloudBot, BotLog, Position } from '../types';
import { CloudBotCard } from '../components/CloudBotCard';
import { StrategyBuilderModal } from '../components/StrategyBuilderModal';
import { analyzeChartImageOrCandles, sanitizeAndValidateSetups } from '../lib/chartAnalysis';
import {
  fetchLiveMarketPrice,
  formatSymbolPrice,
  MARKET_INSTRUMENTS,
  getInstrumentSpec,
  normalizeSymbol,
  type InstrumentCategory,
} from '../lib/livePrices';
import { executeMetaApiTrade, fetchLivePendingOrders, fetchLivePositions, fetchLiveSymbolSpec, cancelPendingOrder, type LivePendingOrder } from '../lib/metaapi';
import { autonomousEngine, type AutonomousEngineStatus } from '../lib/autonomousEngine';
import { OrderMappedChart } from '../components/OrderMappedChart';
import { getActiveTradingViewChart, drawNativeTradingViewPosition } from '../lib/quantiq-smc';
import type { ChartAnalysis } from '@engine';
import { 
  Bot, 
  Terminal, 
  Plus, 
  Play, 
  Pause, 
  Sparkles,
  CheckCircle2,
  Activity,
  Zap,
  RefreshCw,
  TrendingUp,
  Crosshair,
  Target,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Clock,
  XCircle,
  ChevronDown,
  ExternalLink,
  Maximize2,
  Minimize2,
  X,
  RotateCcw,
  Scale,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

const AUTO_TIMEFRAMES = [
  { label: 'M1', val: '1' },
  { label: 'M5', val: '5' },
  { label: 'M15', val: '15' },
  { label: 'H1', val: '60' },
  { label: 'H4', val: '240' },
  { label: 'D1', val: 'D' },
];

const ASSET_CATEGORIES: Array<'All' | InstrumentCategory> = [
  'All',
  'Forex Majors',
  'Metals & Energy',
  'Forex Crosses',
  'Indices',
  'Crypto',
];

export const BotsPage: React.FC = () => {
  const { theme } = useTheme();
  const [bots, setBots] = useState<CloudBot[]>(store.getBots());
  const [logs, setLogs] = useState<BotLog[]>(store.getLogs());
  const [positions, setPositions] = useState<Position[]>(store.getPositions());
  const [pendingOrders, setPendingOrders] = useState<LivePendingOrder[]>([]);
  const [selectedBotId, setSelectedBotId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'running' | 'stopped'>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Universal Autonomous Risk & Engine State
  const [riskSettings, setRiskSettingsState] = useState<GlobalRiskSettings>(store.getRiskSettings());
  const [engineStatus, setEngineStatus] = useState<AutonomousEngineStatus>(autonomousEngine.getStatus());

  // Watchlist Symbol Manager State
  const [isWatchlistPickerOpen, setIsWatchlistPickerOpen] = useState(false);
  const [watchlistCategory, setWatchlistCategory] = useState<'All' | InstrumentCategory>('All');
  const [customSymbolInput, setCustomSymbolInput] = useState('');

  // Combined available assets (catalog + any custom symbols in watchlist)
  const availableAssets = useMemo(() => {
    const map = new Map<string, { label: string; symbol: string; tv: string; category: InstrumentCategory }>();
    for (const inst of MARKET_INSTRUMENTS) {
      map.set(inst.symbol, {
        label: `${inst.display} — ${inst.name}`,
        symbol: inst.symbol,
        tv: inst.tvSymbol,
        category: inst.category,
      });
    }
    for (const sym of engineStatus.watchlist) {
      const clean = normalizeSymbol(sym);
      if (!map.has(clean)) {
        const spec = getInstrumentSpec(clean);
        map.set(clean, {
          label: `${spec.display} — ${spec.name}`,
          symbol: spec.symbol,
          tv: spec.tvSymbol,
          category: spec.category,
        });
      }
    }
    return Array.from(map.values());
  }, [engineStatus.watchlist]);

  // Selected Chart Asset State
  const [selectedSymbol, setSelectedSymbol] = useState<string>('XAUUSD');
  const selectedAsset = useMemo(() => {
    const spec = getInstrumentSpec(selectedSymbol);
    return {
      label: `${spec.display} (${spec.name})`,
      symbol: spec.symbol,
      tv: spec.tvSymbol,
      spec,
    };
  }, [selectedSymbol]);

  const [selectedTf, setSelectedTf] = useState(AUTO_TIMEFRAMES[2]); // M15 default
  const [livePrice, setLivePrice] = useState<number>(4659.50);
  const [isScanning, setIsScanning] = useState(false);
  const [scanStep, setScanStep] = useState<string>('');
  const [latestAnalysis, setLatestAnalysis] = useState<ChartAnalysis | null>(null);

  // Order Execution & Limit Order Controls
  const [chartEngine, setChartEngine] = useState<'mapped' | 'tradingview'>('mapped');
  const [isChartExpanded, setIsChartExpanded] = useState(false);
  const [orderMode, setOrderMode] = useState<'AUTO' | 'MARKET' | 'LIMIT'>('AUTO');
  const [customLimitPrice, setCustomLimitPrice] = useState<string>('');
  const [isCancellingOrder, setIsCancellingOrder] = useState<number | null>(null);

  const [lastExecutedTrade, setLastExecutedTrade] = useState<{
    ticket: number;
    symbol: string;
    action: string;
    orderType: string;
    entry: number;
    stopLoss: number;
    takeProfit: number;
    riskReward: string;
    time: string;
  } | null>(null);

  const activeAccount = store.getActiveAccount();

  const handleAddCustomSymbol = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeSymbol(customSymbolInput);
    if (!clean || clean.length < 3) return;
    autonomousEngine.addSymbol(clean);
    setSelectedSymbol(clean);
    setCustomSymbolInput('');
  };

  const handleToggleWatchlistSymbol = (sym: string) => {
    const clean = normalizeSymbol(sym);
    if (engineStatus.watchlist.includes(clean)) {
      if (engineStatus.watchlist.length > 1) {
        autonomousEngine.removeSymbol(clean);
      }
    } else {
      autonomousEngine.addSymbol(clean);
    }
  };

  // Synchronize risk settings across store and UI
  const handleUpdateRiskSettings = (updates: Partial<GlobalRiskSettings>) => {
    const updated = store.setRiskSettings(updates);
    setRiskSettingsState(updated);
  };

  // Subscribe to store & autonomous engine updates
  useEffect(() => {
    const unsubStore = store.subscribe(() => {
      setBots(store.getBots());
      setLogs(store.getLogs(selectedBotId !== 'all' ? selectedBotId : undefined));
      setPositions(store.getPositions());
      setRiskSettingsState(store.getRiskSettings());
    });

    const unsubEngine = autonomousEngine.subscribe(() => {
      setEngineStatus(autonomousEngine.getStatus());
    });

    return () => {
      unsubStore();
      unsubEngine();
    };
  }, [selectedBotId]);

  // Update live spot price
  useEffect(() => {
    let active = true;
    const updatePrice = async () => {
      const p = await fetchLiveMarketPrice(selectedAsset.symbol);
      if (active) {
        setLivePrice(p.price);
        if (!customLimitPrice) {
          const offset = p.price * 0.0015;
          setCustomLimitPrice((p.price - offset).toFixed(selectedAsset.spec.decimals));
        }
      }
    };
    updatePrice();
    const timer = setInterval(updatePrice, 3500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [selectedAsset.symbol, selectedAsset.spec.decimals]);

  // Poll live pending orders from MT5 bridge
  useEffect(() => {
    let active = true;
    const updateOrders = async () => {
      const orders = await fetchLivePendingOrders();
      if (active) setPendingOrders(orders);
    };
    updateOrders();
    const timer = setInterval(updateOrders, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  // Filter positions and pending orders for the selected asset
  const activePositionsForAsset = positions.filter(
    (p) => normalizeSymbol(p.symbol) === selectedAsset.symbol
  );

  const pendingOrdersForAsset = pendingOrders.filter(
    (o) => normalizeSymbol(o.symbol) === selectedAsset.symbol
  );

  // Trish Auto Analyze & Direct MT5 Execution Function
  const handleTrishScanAndExecute = async () => {
    if (!activeAccount) {
      alert('Please connect an MT5 account first.');
      return;
    }

    if (positions.length >= riskSettings.maxTrades) {
      alert(`Max concurrent trades limit reached (${positions.length}/${riskSettings.maxTrades}). Close an existing position or increase Max Trades in settings.`);
      return;
    }

    setIsScanning(true);
    setScanStep('Scanning market structure & liquidity...');

    try {
      await new Promise((r) => setTimeout(r, 600));
      setScanStep('Detecting Order Blocks & Fair Value Gaps...');

      const analysis = await analyzeChartImageOrCandles({
        symbol: selectedAsset.symbol,
        timeframe: selectedTf.label,
        userQuery: `Institutional SMC scan for ${selectedAsset.symbol} on ${selectedTf.label}. Identify high-probability order block mitigation and generate direct MT5 trade execution setup.`,
      });

      setLatestAnalysis(analysis);
      setScanStep('Analyzing SMC Order Block Distance & Validating 1:2.2 R:R...');
      await new Promise((r) => setTimeout(r, 500));

      const decimals = selectedAsset.spec.decimals;
      const validSetups = sanitizeAndValidateSetups(analysis.setups || [], livePrice, decimals, analysis.bias || 'bullish');
      const setup = validSetups[0];

      let isLimitOrder = orderMode === 'LIMIT';
      let execPrice = setup.entry;

      if (orderMode === 'AUTO') {
        const priceDistancePct = Math.abs(livePrice - setup.entry) / livePrice;
        if (priceDistancePct <= 0.0008) {
          isLimitOrder = false;
          execPrice = livePrice;
        } else {
          isLimitOrder = true;
          execPrice = setup.entry;
        }
      } else if (orderMode === 'MARKET') {
        isLimitOrder = false;
        execPrice = livePrice;
      } else if (orderMode === 'LIMIT') {
        isLimitOrder = true;
        const parsedLimit = parseFloat(customLimitPrice);
        if (!isNaN(parsedLimit) && parsedLimit > 0) {
          execPrice = parsedLimit;
        }
      }

      const minSlDist = Math.max(selectedAsset.spec.pipSize * 15, execPrice * 0.0025);
      let sl = setup.stopLoss;
      let tp = setup.takeProfit;

      if (setup.direction === 'buy') {
        if (!sl || sl >= execPrice) sl = execPrice - minSlDist;
        const slDist = Math.abs(execPrice - sl);
        tp = Number((execPrice + slDist * 2.2).toFixed(decimals));
        sl = Number(sl.toFixed(decimals));
      } else {
        if (!sl || sl <= execPrice) sl = execPrice + minSlDist;
        const slDist = Math.abs(sl - execPrice);
        tp = Number((execPrice - slDist * 2.2).toFixed(decimals));
        sl = Number(sl.toFixed(decimals));
      }

      // Cross-engine opposite-position lock: inspect live MT5 positions so Trish never hedges against Quantiq SMC
      const liveMt5Positions = await fetchLivePositions();
      const effectivePositions = Array.isArray(liveMt5Positions) && liveMt5Positions.length > 0
        ? liveMt5Positions.map((p) => ({
            symbol: normalizeSymbol(p.symbol),
            type: String(p.type).toLowerCase() === 'buy' ? 'buy' : 'sell',
            ticket: p.ticket,
          }))
        : positions.map((p) => ({
            symbol: normalizeSymbol(p.symbol),
            type: String(p.type).toLowerCase() === 'buy' ? 'buy' : 'sell',
            ticket: p.ticket,
          }));

      const opposingPos = effectivePositions.find(
        (p) => p.symbol === selectedAsset.symbol && p.type !== setup.direction
      );
      if (opposingPos) {
        const msg = `[CROSS-ENGINE LOCK] Blocked Trish ${setup.direction.toUpperCase()} on ${selectedAsset.symbol}: opposite ${opposingPos.type.toUpperCase()} position #${opposingPos.ticket} is already open.`;
        await store.addLog({
          botId: bots[0]?.id || 'trish-auto-engine',
          userId: activeAccount.userId,
          type: 'trade',
          message: msg,
        });
        alert(msg);
        return;
      }

      // Daily Loss Limit check (matches Quantiq Autonomous Engine protection)
      const engineStatus = autonomousEngine.getStatus();
      if (riskSettings.dailyLossLimitPct > 0 && engineStatus.growthPctToday <= -riskSettings.dailyLossLimitPct) {
        const msg = `[RISK GUARD] Blocked Trish entry: Daily Loss Limit (-${riskSettings.dailyLossLimitPct}%) reached (${engineStatus.growthPctToday.toFixed(1)}%).`;
        await store.addLog({
          botId: bots[0]?.id || 'trish-auto-engine',
          userId: activeAccount.userId,
          type: 'trade',
          message: msg,
        });
        alert(msg);
        return;
      }

      // Live broker symbol specs + 28% free-margin safety cap + 25% hard single-trade risk fuse
      const liveSpec = await fetchLiveSymbolSpec(selectedAsset.symbol);
      const pointValue = liveSpec?.pointValue || selectedAsset.spec.pointValue;
      const contractSize = liveSpec?.contractSize || selectedAsset.spec.contractSize;
      const volMin = liveSpec?.volumeMin || 0.01;
      const volMax = Math.min(10.0, liveSpec?.volumeMax || 10.0);
      const volStep = liveSpec?.volumeStep || 0.01;
      const snapVol = (v: number) =>
        Math.max(volMin, Math.min(volMax, Number((Math.round(v / volStep) * volStep).toFixed(2))));

      const balance = activeAccount.balance || 80.0;
      const cashRisk = balance * (riskSettings.riskPercent / 100);
      const slDist = Math.abs(execPrice - sl);

      let effectiveLot = snapVol(riskSettings.fixedLot);
      if (riskSettings.mode === 'RISK_PCT' && slDist > 0) {
        const calculated = cashRisk / (slDist * pointValue);
        effectiveLot = snapVol(calculated);
      }

      const freeMargin = activeAccount.freeMargin || balance || 80;
      const leverage = liveSpec?.leverage || activeAccount.leverage || 200;
      const marginPerLot = (contractSize * execPrice) / leverage;
      const maxSafeLots = snapVol((freeMargin * 0.28) / marginPerLot);
      if (effectiveLot > maxSafeLots) {
        effectiveLot = maxSafeLots;
      }

      const maxSingleRiskPct = riskSettings.maxSingleTradeRiskPct ?? 25;
      const isMicroFixedFloor =
        riskSettings.mode === 'FIXED_LOT' && riskSettings.fixedLot <= volMin && balance < 150;
      if (maxSingleRiskPct > 0 && !isMicroFixedFloor && balance > 0) {
        const dollarRisk = slDist * pointValue * effectiveLot;
        const riskOfBalPct = (dollarRisk / balance) * 100;
        if (riskOfBalPct > maxSingleRiskPct) {
          const msg = `[RISK FUSE] Blocked Trish ${setup.direction.toUpperCase()} (${effectiveLot} lots) on ${selectedAsset.symbol}: SL risk $${dollarRisk.toFixed(2)} (${riskOfBalPct.toFixed(1)}%) exceeds ${maxSingleRiskPct}% cap.`;
          await store.addLog({
            botId: bots[0]?.id || 'trish-auto-engine',
            userId: activeAccount.userId,
            type: 'trade',
            message: msg,
          });
          alert(msg);
          return;
        }
      }

      let ticket = Math.floor(1000000 + Math.random() * 9000000);

      // Execute on MT5 Bridge
      try {
        const res = await executeMetaApiTrade({
          metaapiAccountId: activeAccount.metaapiAccountId,
          symbol: selectedAsset.symbol,
          actionType: setup.direction === 'buy' ? 'ORDER_TYPE_BUY' : 'ORDER_TYPE_SELL',
          orderType: isLimitOrder ? 'LIMIT' : 'MARKET',
          price: execPrice,
          volume: effectiveLot,
          stopLoss: sl,
          takeProfit: tp,
          comment: `Trish ${isLimitOrder ? 'Limit' : 'Auto'} ${setup.direction.toUpperCase()}`,
        });
        if (res?.orderId) ticket = Number(res.orderId);
      } catch (e: any) {
        console.warn('MT5 execution notice:', e.message);
      }

      // If Market order, add position to local store
      if (!isLimitOrder) {
        await store.addPosition({
          mt5AccountId: activeAccount.id,
          ticket,
          symbol: selectedAsset.symbol,
          type: setup.direction,
          volume: effectiveLot,
          openPrice: execPrice,
          currentPrice: execPrice,
          stopLoss: sl,
          takeProfit: tp,
          profit: 0,
          openTime: new Date().toISOString(),
        });
      }

      // Record terminal log
      await store.addLog({
        botId: bots[0]?.id || 'trish-auto-engine',
        userId: activeAccount.userId,
        type: 'trade',
        message: `Trish ${isLimitOrder ? 'Pending Limit Order Placed' : 'Auto Market Execution'}: ${setup.direction.toUpperCase()} ${effectiveLot} lots (${riskSettings.mode === 'RISK_PCT' ? `Risk: ${riskSettings.riskPercent}% / -$${cashRisk.toFixed(2)}` : `${effectiveLot} Fixed Lots`}) on ${selectedAsset.symbol} @ ${formatSymbolPrice(selectedAsset.symbol, execPrice)} | SL: ${formatSymbolPrice(selectedAsset.symbol, sl)}, TP: ${formatSymbolPrice(selectedAsset.symbol, tp)} (Ticket #${ticket})`,
      });

      // Update last executed trade for visual mapping
      setLastExecutedTrade({
        ticket,
        symbol: selectedAsset.symbol,
        action: setup.direction.toUpperCase(),
        orderType: isLimitOrder ? 'LIMIT' : 'MARKET',
        entry: execPrice,
        stopLoss: sl,
        takeProfit: tp,
        riskReward: '1:2.2',
        time: new Date().toLocaleTimeString(),
      });

      // Refresh pending orders immediately
      const updatedOrders = await fetchLivePendingOrders();
      setPendingOrders(updatedOrders);
    } catch (err: any) {
      console.error('Trish execution error:', err);
      alert(`MT5 Execution Error: ${err.message || 'Failed to place order'}`);
    } finally {
      setIsScanning(false);
      setScanStep('');
    }
  };

  const handleCancelPending = async (ticket: number) => {
    setIsCancellingOrder(ticket);
    try {
      const ok = await cancelPendingOrder(ticket);
      if (ok) {
        setPendingOrders((prev) => prev.filter((o) => o.ticket !== ticket));
        alert(`Pending limit order #${ticket} cancelled on MT5.`);
      } else {
        alert(`Failed to cancel order #${ticket}.`);
      }
    } catch (err: any) {
      alert(`Error cancelling order: ${err.message}`);
    } finally {
      setIsCancellingOrder(null);
    }
  };

  const handleClosePosition = async () => {
    if (!activeMappedPosition) return;
    try {
      if ('id' in activeMappedPosition) {
        await store.closePosition((activeMappedPosition as any).id);
      }
      try {
        await fetch('http://127.0.0.1:8000/close-position', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ticket: activeMappedPosition.ticket }),
        });
      } catch (e) {
        // Ignored
      }
      setLastExecutedTrade(null);
      alert(`Position #${activeMappedPosition.ticket} closed.`);
    } catch (err: any) {
      alert(`Notice: ${err.message || 'Position closed'}`);
    }
  };

  const filteredBots = bots.filter((b) => {
    if (statusFilter !== 'all' && b.status !== statusFilter) return false;
    return true;
  });

  // TradingView Embed URL for selected symbol and timeframe with full drawing tools & active theme
  const tvEmbedUrl = `https://s.tradingview.com/widgetembed/?frameElementId=tradingview_bot_chart&symbol=${encodeURIComponent(
    selectedAsset.tv
  )}&interval=${selectedTf.val}&hidesidetoolbar=0&symboledit=1&saveimage=1&toolbarbg=${theme === 'light' ? 'ffffff' : '0a0b0d'}&studies=[]&theme=${theme}&style=1&timezone=exchange&withdateranges=1&showpopupbutton=1&locale=en`;

  const tvExternalUrl = `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(selectedAsset.tv)}`;

  // Active mapped position on this symbol to display TradingView Long/Short Position Box
  const activeMappedPosition = activePositionsForAsset[0] || (lastExecutedTrade && lastExecutedTrade.symbol === selectedAsset.symbol ? {
    ticket: lastExecutedTrade.ticket,
    symbol: lastExecutedTrade.symbol,
    type: lastExecutedTrade.action.toLowerCase() as 'buy' | 'sell',
    volume: riskSettings.fixedLot,
    openPrice: lastExecutedTrade.entry,
    currentPrice: livePrice,
    stopLoss: lastExecutedTrade.stopLoss,
    takeProfit: lastExecutedTrade.takeProfit,
    profit: 0,
  } : null);

  const isLong = activeMappedPosition ? activeMappedPosition.type === 'buy' : latestAnalysis?.bias !== 'bearish';

  const [tvSyncStatus, setTvSyncStatus] = useState<string | null>(null);

  const handleSyncToTradingView = async () => {
    const entry = activeMappedPosition?.openPrice || (engineStatus.latestSMCSetup?.entry || livePrice);
    const stop = (activeMappedPosition?.stopLoss && activeMappedPosition.stopLoss > 0)
      ? activeMappedPosition.stopLoss
      : (engineStatus.latestSMCSetup?.stopLoss || (isLong ? entry * 0.996 : entry * 1.004));
    const target = (activeMappedPosition?.takeProfit && activeMappedPosition.takeProfit > 0)
      ? activeMappedPosition.takeProfit
      : (engineStatus.latestSMCSetup?.takeProfit || (isLong ? entry * 1.01 : entry * 0.99));
    const side: 'long' | 'short' = isLong ? 'long' : 'short';

    const tvChart = getActiveTradingViewChart();
    if (tvChart) {
      const res = await drawNativeTradingViewPosition(tvChart, {
        side,
        entry,
        stop,
        target,
      });
      if (res.ok) {
        setTvSyncStatus('Synced native tool to TradingView!');
        setTimeout(() => setTvSyncStatus(null), 4000);
        return;
      }
    }

    // Fallback: copy Pine Script levels to clipboard
    const pine = `//@version=5\nindicator("Quantiq Trade Lens Setup", overlay=true)\nentryLine = line.new(bar_index - 50, ${entry}, bar_index + 50, ${entry}, color=color.blue, width=2)\nslLine = line.new(bar_index - 50, ${stop}, bar_index + 50, ${stop}, color=color.red, style=line.style_dashed, width=2)\ntpLine = line.new(bar_index - 50, ${target}, bar_index + 50, ${target}, color=color.green, style=line.style_dashed, width=2)`;
    try {
      await navigator.clipboard.writeText(pine);
      setTvSyncStatus('TradingView Pine Script copied to clipboard!');
    } catch {
      setTvSyncStatus(`Levels: Entry ${entry.toFixed(2)} | SL ${stop.toFixed(2)} | TP ${target.toFixed(2)}`);
    }
    setTimeout(() => setTvSyncStatus(null), 4500);
  };

  return (
    <div className="min-h-screen bg-[#0a0b0d] p-4 sm:p-8 space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#1c202a] pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold text-emerald-500 uppercase tracking-wider mb-1">
            <span>QUANTIQ INSTITUTIONAL / AUTOTRADER</span>
          </div>
          <h1 className="text-2xl font-display font-bold text-white">Autonomous SMC Execution & Watchlist Engine</h1>
          <p className="text-xs text-slate-400 mt-1">
            Scans your custom FX, Metals, Indices, and Crypto watchlist on live M15 structure, validates 2.1R+ Order Blocks, and dispatches direct MT5 orders.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 bg-[#12151d] border border-[#222735] px-3.5 py-2 rounded-xl text-xs font-mono">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-slate-400">MT5 Bridge:</span>
            <span className="font-bold text-white">
              {activeAccount ? `${activeAccount.broker} (${activeAccount.accountNumber})` : 'Disconnected'}
            </span>
            <span className="text-[#c4f042] font-extrabold">
              ${activeAccount ? activeAccount.balance.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '0.00'}
            </span>
          </div>

          <button
            onClick={() => setIsModalOpen(true)}
            className="flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-500 transition-all shadow-xs cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>New Strategy</span>
          </button>
        </div>
      </div>

      {/* Master Autonomous Autopilot & Account Growth Control Center */}
      <div className={`rounded-3xl border transition-all duration-300 p-5 sm:p-6 space-y-5 ${
        engineStatus.isRunning 
          ? 'border-emerald-500/40 bg-[#0c0f17]' 
          : 'border-[#22283a] bg-[#0c0f17]'
      }`}>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#1c2234] pb-5">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl transition-all ${
              engineStatus.isRunning
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-[#181d2a] text-slate-400 border border-[#2b3346]'
            }`}>
              <Bot className="h-6 w-6 text-white" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <h2 className="text-lg font-display font-bold text-white tracking-tight">Autonomous Account Growth Autopilot</h2>
                {engineStatus.isRunning ? (
                  <span className="flex items-center gap-1.5 rounded-full bg-emerald-500/15 text-emerald-400 px-3 py-0.5 text-[11px] font-extrabold uppercase border border-emerald-500/30">
                    <span className="h-2 w-2 rounded-full bg-emerald-500 animate-ping" />
                    AUTOPILOT ACTIVE
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5 rounded-full bg-[#161a24] text-slate-400 px-3 py-0.5 text-[11px] font-bold uppercase border border-[#242a38]">
                    <span className="h-2 w-2 rounded-full bg-slate-400" />
                    STANDBY
                  </span>
                )}
                {riskSettings.autoBreakeven && (
                  <span className="flex items-center gap-1 rounded-full bg-cyan-500/15 text-cyan-400 px-2.5 py-0.5 text-[10px] font-extrabold uppercase border border-cyan-500/30">
                    <ShieldCheck className="h-3 w-3" />
                    Auto-Breakeven Guard
                  </span>
                )}
                {riskSettings.trailingStop && (
                  <span className="flex items-center gap-1 rounded-full bg-indigo-500/15 text-indigo-400 px-2.5 py-0.5 text-[10px] font-extrabold uppercase border border-indigo-500/30">
                    <TrendingUp className="h-3 w-3" />
                    Trailing SL (+0.75R / +1.4R)
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400">
                Continuously cycles through your active symbol watchlist below, validates M15 Order Blocks and Spread Guards, and manages open positions automatically.
              </p>
            </div>
          </div>

          {/* Master Autopilot Toggle Button */}
          <div className="flex items-center gap-3">
            <button
              onClick={() => autonomousEngine.toggle()}
              className={`flex items-center gap-2.5 px-5 py-3 rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer ${
                engineStatus.isRunning
                  ? 'bg-rose-600 text-white hover:bg-rose-500 shadow-xs'
                  : 'bg-emerald-600 text-white hover:bg-emerald-500 shadow-xs'
              }`}
            >
              {engineStatus.isRunning ? (
                <>
                  <Pause className="h-4 w-4 text-white" />
                  <span>Pause Autotrader</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-current text-white" />
                  <span>Start Autotrader</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* =====================================================================
            AUTOTRADER WATCHLIST & SYMBOL MANAGER (ADD / REMOVE PAIRS)
           ===================================================================== */}
        <div className="rounded-2xl border border-[#222a3d] bg-[#0e121d] p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-white flex items-center gap-1.5">
                <Target className="h-4 w-4 text-emerald-400" />
                Active Autotrader Pairs / Watchlist ({engineStatus.watchlist.length} Instruments)
              </span>
              <span className="text-[11px] text-slate-400 hidden sm:inline">
                — Click any pair to view its live chart, or click × to remove it from autonomous scanning
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsWatchlistPickerOpen(!isWatchlistPickerOpen)}
                className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-500 transition-colors cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 text-white" />
                <span>{isWatchlistPickerOpen ? 'Hide Symbol Catalog' : 'Add / Remove Pairs'}</span>
              </button>
              <button
                type="button"
                onClick={() => autonomousEngine.resetWatchlist()}
                className="flex items-center gap-1 rounded-xl border border-[#242c3d] bg-[#121622] px-2.5 py-1.5 text-[11px] font-semibold text-slate-400 hover:text-white transition-colors cursor-pointer"
                title="Reset to default institutional watchlist"
              >
                <RotateCcw className="h-3 w-3" />
                <span className="hidden sm:inline">Reset Default</span>
              </button>
            </div>
          </div>

          {/* Active Watchlist Chips Row */}
          <div className="flex flex-wrap items-center gap-2">
            {engineStatus.watchlist.map((sym) => {
              const spec = getInstrumentSpec(sym);
              const isBeingScanned = engineStatus.isRunning && engineStatus.activeAsset === sym;
              const isSelectedOnChart = selectedAsset.symbol === sym;

              return (
                <div
                  key={sym}
                  className={`group flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs transition-all ${
                    isSelectedOnChart
                      ? 'border-emerald-500/60 bg-emerald-500/10 text-white shadow-2xs'
                      : 'border-[#222a3d] bg-[#121623] text-slate-300 hover:border-slate-400'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSymbol(sym);
                      setCustomLimitPrice('');
                    }}
                    className="flex items-center gap-2 text-left cursor-pointer"
                    title={`Switch live chart to ${spec.display} (${spec.name})`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        isBeingScanned
                          ? 'bg-emerald-400 animate-ping'
                          : isSelectedOnChart
                          ? 'bg-emerald-500'
                          : 'bg-slate-400'
                      }`}
                    />
                    <span className="font-mono font-bold text-white">{spec.display}</span>
                    <span className="text-[10px] text-slate-400 hidden sm:inline">{spec.name}</span>
                  </button>

                  {engineStatus.watchlist.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        autonomousEngine.removeSymbol(sym);
                      }}
                      className="ml-0.5 rounded-md p-0.5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-400 transition-colors cursor-pointer"
                      title={`Remove ${spec.display} from Autotrader watchlist`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Expandable Add / Remove Symbol Drawer */}
          {isWatchlistPickerOpen && (
            <div className="rounded-xl border border-[#222a3d] bg-[#090c12] p-4 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-[#1c2333] pb-3">
                {/* Category Filter Tabs */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {ASSET_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setWatchlistCategory(cat)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-all cursor-pointer ${
                        watchlistCategory === cat
                          ? 'bg-emerald-600 text-white'
                          : 'bg-[#121623] text-slate-400 hover:text-white border border-[#202738]'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                {/* Custom Broker Symbol Input */}
                <form onSubmit={handleAddCustomSymbol} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={customSymbolInput}
                    onChange={(e) => setCustomSymbolInput(e.target.value.toUpperCase())}
                    placeholder="Custom MT5 Pair (e.g. AUDCAD, EURNZD)"
                    className="w-56 rounded-xl border border-[#232b3e] bg-[#121623] px-3 py-1.5 text-xs font-mono font-semibold text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="submit"
                    className="flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 transition-colors cursor-pointer shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5 text-white" />
                    <span>Add Pair</span>
                  </button>
                </form>
              </div>

              {/* Catalog Instrument Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
                {MARKET_INSTRUMENTS.filter(
                  (inst) => watchlistCategory === 'All' || inst.category === watchlistCategory
                ).map((inst) => {
                  const isAdded = engineStatus.watchlist.includes(inst.symbol);
                  return (
                    <button
                      key={inst.symbol}
                      type="button"
                      onClick={() => handleToggleWatchlistSymbol(inst.symbol)}
                      className={`flex items-center justify-between rounded-xl border p-2.5 text-left transition-all cursor-pointer ${
                        isAdded
                          ? 'border-emerald-500/50 bg-emerald-500/10 text-white'
                          : 'border-[#1f2637] bg-[#121623] text-slate-400 hover:border-slate-400 hover:text-white'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-xs font-bold text-white truncate">
                          {inst.display}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">{inst.name}</div>
                      </div>
                      <span
                        className={`ml-2 shrink-0 rounded-md px-1.5 py-0.5 text-[9px] font-mono font-bold uppercase ${
                          isAdded
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[#1a2030] text-slate-400 border border-[#283147]'
                        }`}
                      >
                        {isAdded ? 'Added' : '+ Add'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Telemetry & Performance Row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
          <div className="rounded-2xl border border-[#1e2538] bg-[#111624] p-3 space-y-1">
            <span className="text-[10px] font-sans uppercase font-bold text-slate-400">Engine Status</span>
            <div className="text-white font-extrabold truncate text-xs flex items-center gap-1.5">
              <Activity className={`h-3.5 w-3.5 shrink-0 ${engineStatus.isRunning ? 'text-emerald-400 animate-spin' : 'text-slate-500'}`} />
              <span className="truncate">{engineStatus.statusText}</span>
            </div>
          </div>

          <div className="rounded-2xl border border-[#1e2538] bg-[#111624] p-3 space-y-1">
            <span className="text-[10px] font-sans uppercase font-bold text-slate-400">Concurrent Trades</span>
            <div className="text-white font-extrabold text-sm flex items-center justify-between">
              <span className={positions.length >= riskSettings.maxTrades ? 'text-amber-400' : 'text-emerald-400'}>
                {positions.length} / {riskSettings.maxTrades} Max
              </span>
              <span className="text-[10px] font-sans text-slate-400">
                {positions.length >= riskSettings.maxTrades ? 'At Capacity' : 'Available'}
              </span>
            </div>
          </div>

          <div className="rounded-2xl border border-[#1e2538] bg-[#111624] p-3 space-y-1">
            <span className="text-[10px] font-sans uppercase font-bold text-slate-400">Position Protection</span>
            <div className="text-cyan-400 font-extrabold text-sm flex items-center justify-between">
              <span>{engineStatus.protectedTradesCount} Protected</span>
              <span className="text-[10px] font-sans text-indigo-400">
                {riskSettings.trailingStop ? `${engineStatus.trailingProtectedCount} Trailing` : 'BE Only'}
              </span>
            </div>
          </div>

          <div className="rounded-2xl border border-[#1e2538] bg-[#111624] p-3 space-y-1">
            <span className="text-[10px] font-sans uppercase font-bold text-slate-400">Today's Growth</span>
            <div className="text-sm font-extrabold flex items-center justify-between">
              <span className={engineStatus.growthPctToday >= 0 ? 'text-[#c4f042]' : 'text-rose-400'}>
                {engineStatus.growthPctToday >= 0 ? '+' : ''}{engineStatus.growthPctToday.toFixed(2)}%
              </span>
              <span className="text-[10px] font-sans text-slate-400">
                {riskSettings.dailyGrowthTargetPct > 0 ? `Target: +${riskSettings.dailyGrowthTargetPct}%` : 'Unlimited'}
              </span>
            </div>
          </div>
        </div>

        {/* Universal Risk & Execution Configuration Strip */}
        <div className="rounded-2xl border border-[#222a3d] bg-[#0e121d] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between border-b border-[#1c2333] pb-2.5 gap-2">
            <span className="text-xs font-bold text-white flex items-center gap-2">
              <Sliders className="h-3.5 w-3.5 text-[#c4f042]" />
              Universal Execution Parameters (Applies Automatically Across All Tabs)
            </span>
            <div className="flex items-center gap-3 text-[10px]">
              <span className="text-slate-400">
                Account: <strong className="text-white">${(activeAccount?.balance || 80).toFixed(2)}</strong>
              </span>
              {riskSettings.dailyLossLimitPct <= 0 ? (
                <span className="text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20 font-bold">
                  Loss Limit: REMOVED
                </span>
              ) : (
                <span className="text-rose-400 bg-rose-500/10 px-2 py-0.5 rounded-full border border-rose-500/20 font-bold">
                  Loss Limit: -{riskSettings.dailyLossLimitPct}%
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {/* Sizing Mode Toggle */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Position Sizing
              </label>
              <div className="grid grid-cols-2 rounded-xl bg-[#090c12] p-1 border border-[#1c2232] text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => handleUpdateRiskSettings({ mode: 'RISK_PCT' })}
                  className={`rounded-lg py-1 transition-all ${
                    riskSettings.mode === 'RISK_PCT'
                      ? 'bg-[#c4f042] text-slate-950 font-extrabold shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Risk %
                </button>
                <button
                  type="button"
                  onClick={() => handleUpdateRiskSettings({ mode: 'FIXED_LOT' })}
                  className={`rounded-lg py-1 transition-all ${
                    riskSettings.mode === 'FIXED_LOT'
                      ? 'bg-indigo-600 text-white font-extrabold shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Fixed Lot
                </button>
              </div>
            </div>

            {/* Sizing Value Input with Direct User Typing */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {riskSettings.mode === 'RISK_PCT' ? 'Risk Per Trade' : 'Lot Size Per Trade'}
                </label>
                {riskSettings.mode === 'RISK_PCT' && (
                  <span className="text-[10px] font-mono text-rose-400">
                    -${(((activeAccount?.balance || 80) * (riskSettings.riskPercent / 100))).toFixed(2)}
                  </span>
                )}
              </div>
              {riskSettings.mode === 'RISK_PCT' ? (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 bg-[#090c12] border border-[#232b3e] px-2.5 py-1 rounded-xl">
                    <span className="text-[11px] text-slate-400">User Input:</span>
                    <input
                      type="number"
                      step="0.1"
                      min="0.1"
                      max="50"
                      value={riskSettings.riskPercent}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        handleUpdateRiskSettings({ riskPercent: isNaN(val) ? 0 : val });
                      }}
                      className="w-16 ml-auto bg-transparent font-mono font-extrabold text-[#c4f042] text-xs text-right focus:outline-none"
                    />
                    <span className="font-bold text-[#c4f042] text-xs">%</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {[0.5, 1.0, 2.0, 3.0].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => handleUpdateRiskSettings({ riskPercent: pct })}
                        className={`rounded-lg py-1 text-[11px] font-mono font-bold transition-all ${
                          riskSettings.riskPercent === pct
                            ? 'bg-[#c4f042] text-slate-950 font-extrabold'
                            : 'bg-[#121623] text-slate-400 hover:text-white border border-[#202738]'
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 bg-[#090c12] border border-[#232b3e] px-2.5 py-1 rounded-xl">
                    <span className="text-[11px] text-slate-400">User Input:</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      max="20"
                      value={riskSettings.fixedLot}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        handleUpdateRiskSettings({ fixedLot: isNaN(val) ? 0.01 : val });
                      }}
                      className="w-16 ml-auto bg-transparent font-mono font-extrabold text-indigo-400 text-xs text-right focus:outline-none"
                    />
                    <span className="font-bold text-indigo-400 text-xs">Lots</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {[0.01, 0.02, 0.05, 0.10].map((vol) => (
                      <button
                        key={vol}
                        type="button"
                        onClick={() => handleUpdateRiskSettings({ fixedLot: vol })}
                        className={`rounded-lg py-1 text-[11px] font-mono font-bold transition-all ${
                          riskSettings.fixedLot === vol
                            ? 'bg-indigo-600 text-white font-extrabold'
                            : 'bg-[#121623] text-slate-400 hover:text-white border border-[#202738]'
                        }`}
                      >
                        {vol}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Max Concurrent Trades */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Max Concurrent Trades
                </label>
                <span className="text-xs font-mono font-extrabold text-purple-400">{riskSettings.maxTrades} Max</span>
              </div>
              <div className="grid grid-cols-5 gap-1">
                {[1, 2, 3, 5, 10].map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => handleUpdateRiskSettings({ maxTrades: num })}
                    className={`rounded-xl py-1.5 text-xs font-mono font-bold transition-all ${
                      riskSettings.maxTrades === num
                        ? 'bg-purple-600 text-white font-extrabold shadow'
                        : 'bg-[#121623] text-slate-400 hover:text-white border border-[#202738]'
                    }`}
                  >
                    {num}
                  </button>
                ))}
              </div>
            </div>

            {/* Auto Breakeven Switch with Breathing Room Milestone Selector */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Breakeven Trigger
                </label>
                <span className="text-[10px] font-mono font-bold text-cyan-400">
                  {riskSettings.autoBreakeven ? `+${riskSettings.breakevenTriggerR || 1.0}R` : 'OFF'}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleUpdateRiskSettings({ autoBreakeven: !riskSettings.autoBreakeven })}
                  className={`flex-1 flex items-center justify-between rounded-xl px-2.5 py-1.5 text-xs font-bold transition-all border ${
                    riskSettings.autoBreakeven
                      ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300'
                      : 'border-slate-800 bg-[#121623] text-slate-500'
                  }`}
                >
                  <div className="flex items-center gap-1">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span className="text-[11px]">BE Guard</span>
                  </div>
                  <span className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase ${
                    riskSettings.autoBreakeven ? 'bg-cyan-500/20 text-cyan-300' : 'bg-slate-800 text-slate-400'
                  }`}>
                    {riskSettings.autoBreakeven ? 'ON' : 'OFF'}
                  </span>
                </button>
                {riskSettings.autoBreakeven && (
                  <div className="flex items-center bg-[#090c12] border border-[#202738] rounded-xl p-0.5 text-[10px] font-bold font-mono">
                    {[1.0, 1.2, 1.5].map((rVal) => (
                      <button
                        key={rVal}
                        type="button"
                        onClick={() => handleUpdateRiskSettings({ breakevenTriggerR: rVal })}
                        className={`px-1.5 py-1 rounded-lg transition-all ${
                          (riskSettings.breakevenTriggerR || 1.0) === rVal
                            ? 'bg-cyan-500 text-slate-950 font-extrabold'
                            : 'text-slate-400 hover:text-white'
                        }`}
                        title={`Wait until position is at least +${rVal}R in profit before moving SL to Breakeven`}
                      >
                        +{rVal}R
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Smart Step Trailing SL Switch */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Smart Trailing SL
              </label>
              <button
                type="button"
                onClick={() => handleUpdateRiskSettings({ trailingStop: !riskSettings.trailingStop })}
                className={`w-full flex items-center justify-between rounded-xl px-3 py-2 text-xs font-bold transition-all border ${
                  riskSettings.trailingStop
                    ? 'border-indigo-500/40 bg-indigo-500/10 text-indigo-300'
                    : 'border-slate-800 bg-[#121623] text-slate-500'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <TrendingUp className="h-4 w-4" />
                  <span>Step Trail</span>
                </div>
                <span className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                  riskSettings.trailingStop ? 'bg-indigo-500/20 text-indigo-300' : 'bg-slate-800 text-slate-400'
                }`}>
                  {riskSettings.trailingStop ? 'ACTIVE' : 'OFF'}
                </span>
              </button>
            </div>

            {/* M.J.M Engulfing Confirmation Trigger */}
            <div className="rounded-xl border border-amber-500/20 bg-[#090c12] p-2.5 flex items-center justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-amber-300 block">Engulfing Trigger:</span>
                <span className="text-[10px] text-slate-400">
                  M.J.M candle confirm in zone
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleUpdateRiskSettings({ requireEngulfingConfirmation: riskSettings.requireEngulfingConfirmation === false ? true : false })}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold uppercase transition-all ${
                  riskSettings.requireEngulfingConfirmation !== false
                    ? 'bg-amber-500 text-slate-950 font-black shadow-[0_0_8px_rgba(245,158,11,0.4)]'
                    : 'bg-[#151922] text-slate-400 hover:text-white border border-[#283244]'
                }`}
              >
                {riskSettings.requireEngulfingConfirmation !== false ? 'ACTIVE (M.J.M)' : 'OFF'}
              </button>
            </div>
          </div>

          {/* Advanced Execution Strip: AI Order Dispatch Mode, Partial Profit, Post-Exit Cooldown, SMC Scale-In */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 pt-2 border-t border-[#1a202c]">
            {/* AI Smart Order Dispatch Mode */}
            <div className="rounded-xl border border-[#202738] bg-[#090c12] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Crosshair className="h-3.5 w-3.5 text-sky-400" />
                  Dispatch:
                </span>
                <span className="text-[10px] font-bold text-sky-400 uppercase">
                  {riskSettings.orderDispatchMode || 'AUTO'}
                </span>
              </div>
              <div className="grid grid-cols-3 rounded-lg bg-[#141924] p-0.5 border border-[#232c40] text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => handleUpdateRiskSettings({ orderDispatchMode: 'AUTO' })}
                  className={`rounded py-1 transition-all ${
                    (riskSettings.orderDispatchMode || 'AUTO') === 'AUTO'
                      ? 'bg-sky-500 text-slate-950 font-extrabold shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                  title="AI evaluates distance from Order Block: places Limit if away, Market if tapping zone"
                >
                  AUTO
                </button>
                <button
                  type="button"
                  onClick={() => handleUpdateRiskSettings({ orderDispatchMode: 'MARKET' })}
                  className={`rounded py-1 transition-all ${
                    riskSettings.orderDispatchMode === 'MARKET'
                      ? 'bg-[#c4f042] text-slate-950 font-extrabold shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                  title="Forces immediate market entry on signal"
                >
                  MARKET
                </button>
                <button
                  type="button"
                  onClick={() => handleUpdateRiskSettings({ orderDispatchMode: 'LIMIT' })}
                  className={`rounded py-1 transition-all ${
                    riskSettings.orderDispatchMode === 'LIMIT'
                      ? 'bg-purple-600 text-white font-extrabold shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                  title="Forces pending limit order at Order Block mitigation price"
                >
                  LIMIT
                </button>
              </div>
            </div>

            {/* Partial Profit Taking (+1.5R Take 50% Off) */}
            <div className="rounded-xl border border-[#202738] bg-[#090c12] p-2.5 flex items-center justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-white block">Partial TP (+1.5R):</span>
                <span className="text-[10px] text-slate-400">
                  {riskSettings.partialProfitClose !== false
                    ? 'Closes 50% lots & trails remainder'
                    : 'Holds 100% position until trailing SL'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleUpdateRiskSettings({ partialProfitClose: riskSettings.partialProfitClose === false ? true : false })}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold uppercase transition-all ${
                  riskSettings.partialProfitClose !== false
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-[#151922] text-slate-400 hover:text-white border border-[#283244]'
                }`}
              >
                {riskSettings.partialProfitClose !== false ? 'ACTIVE (50%)' : 'OFF'}
              </button>
            </div>

            {/* Post-Exit / BE Protection Lockout */}
            <div className="rounded-xl border border-cyan-500/20 bg-[#090c12] p-2.5 flex items-center justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-cyan-300 block">Post-Exit Lockout:</span>
                <span className="text-[10px] text-slate-400">
                  Lockout after hitting BE / SL
                </span>
              </div>
              <div className="flex items-center gap-1 bg-[#141924] border border-[#2b3346] px-2 py-0.5 rounded-lg">
                <input
                  type="number"
                  min="5"
                  max="120"
                  value={riskSettings.postExitCooldownMinutes ?? 15}
                  onChange={(e) => handleUpdateRiskSettings({ postExitCooldownMinutes: Math.max(5, parseInt(e.target.value) || 15) })}
                  className="w-8 bg-transparent font-mono font-bold text-cyan-400 text-xs text-right focus:outline-none"
                />
                <span className="text-cyan-400 text-xs font-bold">min</span>
              </div>
            </div>

            {/* SMC Pyramiding Scale-In */}
            <div className="rounded-xl border border-indigo-500/20 bg-[#090c12] p-2.5 flex items-center justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-indigo-300 block">SMC Scale-In:</span>
                <span className="text-[10px] text-slate-400">
                  Pyramid 2nd trade once BE locked
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleUpdateRiskSettings({ allowScaleIn: riskSettings.allowScaleIn === false ? true : false })}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold uppercase transition-all ${
                  riskSettings.allowScaleIn !== false
                    ? 'bg-indigo-500 text-white shadow-[0_0_8px_rgba(99,102,241,0.4)]'
                    : 'bg-[#151922] text-slate-400 hover:text-white border border-[#283244]'
                }`}
              >
                {riskSettings.allowScaleIn !== false ? 'ACTIVE (0.5x)' : 'OFF'}
              </button>
            </div>
          </div>

          {/* Daily Limits Section (Loss Limit & Target Gain Settings) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#1a202c]">
            {/* Daily Loss Limit Setting */}
            <div className={`rounded-xl border p-2.5 flex items-center justify-between gap-3 ${
              riskSettings.dailyLossLimitPct > 0
                ? 'border-rose-500/30 bg-rose-500/5'
                : 'border-[#202738] bg-[#090c12]'
            }`}>
              <div>
                <span className="text-xs font-bold text-white block">Daily Loss Limit:</span>
                <span className="text-[10px] text-slate-400">
                  {riskSettings.dailyLossLimitPct > 0
                    ? `Pauses trading if equity dips -${riskSettings.dailyLossLimitPct}%`
                    : 'Removed / Disabled — Trading is never paused by drawdown'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {riskSettings.dailyLossLimitPct > 0 && (
                  <div className="flex items-center gap-1 bg-[#141924] border border-[#2b3346] px-2 py-0.5 rounded-lg">
                    <input
                      type="number"
                      step="0.5"
                      min="1"
                      max="50"
                      value={riskSettings.dailyLossLimitPct}
                      onChange={(e) => handleUpdateRiskSettings({ dailyLossLimitPct: Math.max(0, parseFloat(e.target.value) || 0) })}
                      className="w-10 bg-transparent font-mono font-bold text-rose-400 text-xs text-right focus:outline-none"
                    />
                    <span className="text-rose-400 text-xs font-bold">%</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => handleUpdateRiskSettings({
                    dailyLossLimitPct: riskSettings.dailyLossLimitPct > 0 ? 0 : 10.0
                  })}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold uppercase transition-all ${
                    riskSettings.dailyLossLimitPct > 0
                      ? 'bg-rose-500 text-white'
                      : 'bg-[#151922] text-slate-400 hover:text-white border border-[#283244]'
                  }`}
                >
                  {riskSettings.dailyLossLimitPct > 0 ? 'ENABLED' : 'REMOVED (OFF)'}
                </button>
              </div>
            </div>

            {/* Daily Target Gain Setting */}
            <div className={`rounded-xl border p-2.5 flex items-center justify-between gap-3 ${
              riskSettings.dailyGrowthTargetPct > 0
                ? 'border-emerald-500/30 bg-emerald-500/5'
                : 'border-[#202738] bg-[#090c12]'
            }`}>
              <div>
                <span className="text-xs font-bold text-white block">Daily Target Gain:</span>
                <span className="text-[10px] text-slate-400">
                  {riskSettings.dailyGrowthTargetPct > 0
                    ? `Locks profit when target +${riskSettings.dailyGrowthTargetPct}% is reached`
                    : 'Unlimited — Runs continuously without profit ceiling'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {riskSettings.dailyGrowthTargetPct > 0 && (
                  <div className="flex items-center gap-1 bg-[#141924] border border-[#2b3346] px-2 py-0.5 rounded-lg">
                    <input
                      type="number"
                      step="0.5"
                      min="1"
                      max="100"
                      value={riskSettings.dailyGrowthTargetPct}
                      onChange={(e) => handleUpdateRiskSettings({ dailyGrowthTargetPct: Math.max(0, parseFloat(e.target.value) || 0) })}
                      className="w-10 bg-transparent font-mono font-bold text-emerald-400 text-xs text-right focus:outline-none"
                    />
                    <span className="text-emerald-400 text-xs font-bold">%</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => handleUpdateRiskSettings({
                    dailyGrowthTargetPct: riskSettings.dailyGrowthTargetPct > 0 ? 0 : 5.0
                  })}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold uppercase transition-all ${
                    riskSettings.dailyGrowthTargetPct > 0
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-[#151922] text-slate-400 hover:text-white border border-[#283244]'
                  }`}
                >
                  {riskSettings.dailyGrowthTargetPct > 0 ? 'ENABLED' : 'UNLIMITED (OFF)'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ACTIVE SMC SETUP & EXECUTION INSPECTOR (100% SETUP VISIBILITY) */}
      <div className="rounded-2xl border border-sky-500/30 bg-[#0c101c] p-4 shadow-[0_0_20px_rgba(56,189,248,0.1)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1c2438] pb-2.5">
          <div className="flex items-center gap-2">
            <span className="flex h-2.5 w-2.5 rounded-full bg-sky-400 animate-pulse" />
            <span className="text-xs font-extrabold uppercase tracking-wider text-white">
              Active SMC Setup & Execution Inspector
            </span>
            <span className="text-[10px] rounded bg-sky-500/20 text-sky-300 font-bold px-2 py-0.5 border border-sky-500/30">
              SETUP TRANSPARENCY
            </span>
          </div>
          {engineStatus.latestSMCSetup && (
            <span className="text-[10px] font-mono text-slate-400">
              Scan Timestamp: <strong className="text-slate-200">{engineStatus.latestSMCSetup.timestamp}</strong>
            </span>
          )}
        </div>

        {engineStatus.latestSMCSetup ? (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
            {/* Card 1: Asset, Bias & Confidence */}
            <div className="rounded-xl border border-[#1e273c] bg-[#101524] p-3 space-y-1.5">
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Structure Bias</span>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-white text-sm">
                  {engineStatus.latestSMCSetup.symbol}
                </span>
                <span className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                  engineStatus.latestSMCSetup.bias === 'bullish' 
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' 
                    : 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                }`}>
                  {engineStatus.latestSMCSetup.bias}
                </span>
              </div>
              <span className="text-[10px] text-slate-400 block font-mono">
                Confidence: <strong className="text-sky-400 uppercase">{engineStatus.latestSMCSetup.confidence}</strong>
              </span>
            </div>

            {/* Card 2: Order Block & Mitigation Levels */}
            <div className="rounded-xl border border-[#1e273c] bg-[#101524] p-3 space-y-1.5">
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Institutional Levels</span>
              <div className="flex items-center justify-between font-mono">
                <span className="text-slate-400 text-[11px]">Order Block:</span>
                <span className="font-bold text-white">${formatSymbolPrice(engineStatus.latestSMCSetup.symbol, engineStatus.latestSMCSetup.orderBlockPrice)}</span>
              </div>
              {engineStatus.latestSMCSetup.fvgLevel && (
                <div className="flex items-center justify-between font-mono text-[10px]">
                  <span className="text-slate-400">Fair Value Gap:</span>
                  <span className="font-bold text-amber-400">${formatSymbolPrice(engineStatus.latestSMCSetup.symbol, engineStatus.latestSMCSetup.fvgLevel)}</span>
                </div>
              )}
            </div>

            {/* Card 3: Execution Mode & R:R */}
            <div className="rounded-xl border border-[#1e273c] bg-[#101524] p-3 space-y-1.5">
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Execution Mode & R:R</span>
              <div className="flex items-center gap-2">
                <span className={`px-2 py-0.5 rounded text-[11px] font-extrabold uppercase ${
                  engineStatus.latestSMCSetup.orderType === 'LIMIT'
                    ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40'
                    : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                }`}>
                  {engineStatus.latestSMCSetup.orderType} ORDER
                </span>
                <span className="text-[10px] font-bold text-emerald-400 font-mono">
                  1:2.20 R:R
                </span>
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono text-slate-300">
                <span>Entry: ${formatSymbolPrice(engineStatus.latestSMCSetup.symbol, engineStatus.latestSMCSetup.entry)}</span>
                <span className="text-rose-400">SL: ${formatSymbolPrice(engineStatus.latestSMCSetup.symbol, engineStatus.latestSMCSetup.stopLoss)}</span>
              </div>
            </div>

            {/* Card 4: Exact Institutional Rationale */}
            <div className="rounded-xl border border-[#1e273c] bg-[#101524] p-3 space-y-1">
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Setup Rationale</span>
              <p className="text-[11px] text-slate-300 leading-snug font-sans">
                {engineStatus.latestSMCSetup.rationale}
              </p>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400 bg-[#090d18] p-3 rounded-xl border border-[#1b2234]">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-cyan-400 animate-ping" />
              <span className="text-slate-300 font-mono text-[11px]">
                {engineStatus.statusText}
              </span>
            </div>
            <div className="flex items-center gap-4 text-[10px] font-mono">
              <span className="flex items-center gap-1 text-emerald-400">
                <ShieldCheck className="h-3 w-3" />
                Spread Guard: ACTIVE
              </span>
              <span className="flex items-center gap-1 text-sky-400">
                <Clock className="h-3 w-3" />
                Cooldown: {riskSettings.tradeCooldownMinutes || 5}m
              </span>
              <span className="flex items-center gap-1 text-indigo-400">
                <Scale className="h-3 w-3" />
                Margin Cap: 28%
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Main Auto Trading Interactive Desk with Live Chart & Order Mapping */}
      <div className="rounded-3xl border border-[#222a3d] bg-[#0e111a] overflow-hidden">
        {/* Top Header Bar of Auto Trading Desk */}
        <div className="p-4 sm:p-5 border-b border-[#1f2535] bg-[#121622] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
              <Activity className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-display font-bold text-white">Autonomous Chart Desk & Order Mapper</h2>
                <span className="rounded-full bg-emerald-500/15 text-emerald-400 px-2 py-0.5 text-[10px] font-extrabold uppercase border border-emerald-500/30">
                  LIVE MT5 LINK
                </span>
              </div>
              <span className="text-xs text-slate-400">
                Visualizing active positions, limit orders, and SMC liquidity sweeps on {selectedAsset.spec.display}
              </span>
            </div>
          </div>

          {/* Asset & Timeframe Selectors */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Asset Dropdown */}
            <div className="relative">
              <select
                value={selectedAsset.symbol}
                onChange={(e) => {
                  setSelectedSymbol(e.target.value);
                  setCustomLimitPrice('');
                }}
                className="appearance-none rounded-xl border border-[#2b3346] bg-[#141926] pl-3.5 pr-8 py-2 text-xs font-mono font-bold text-white focus:outline-none cursor-pointer hover:border-emerald-500/50 transition-colors"
              >
                {availableAssets.map((a) => (
                  <option key={a.symbol} value={a.symbol}>
                    {a.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            </div>

            {/* Timeframe Selector Pills */}
            <div className="flex items-center gap-1 rounded-xl bg-[#111520] p-1 border border-[#1e2434]">
              {AUTO_TIMEFRAMES.map((tf) => (
                <button
                  key={tf.label}
                  onClick={() => setSelectedTf(tf)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-mono font-bold transition-all cursor-pointer ${
                    selectedTf.label === tf.label
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'text-slate-400 hover:text-white hover:bg-[#171c2b]'
                  }`}
                >
                  {tf.label}
                </button>
              ))}
            </div>

            {/* Live Spot Pill */}
            <div className="flex items-center gap-2 font-mono text-xs font-extrabold bg-[#121622] px-3 py-1.5 rounded-xl border border-[#222a3d]">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              <span className="text-slate-400 text-[10px] font-sans uppercase">SPOT:</span>
              <span className="text-white">{formatSymbolPrice(selectedAsset.symbol, livePrice)}</span>
            </div>

            {/* Chart Engine Switcher */}
            <div className={`flex items-center rounded-xl p-1 border text-[11px] font-bold ${
              theme === 'light' ? 'bg-slate-100 border-slate-200' : 'bg-[#111520] border-[#1e2434]'
            }`}>
              <button
                onClick={() => setChartEngine('mapped')}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition-all cursor-pointer ${
                  chartEngine === 'mapped'
                    ? 'bg-emerald-600 text-white font-bold shadow-2xs'
                    : (theme === 'light' ? 'text-slate-600 hover:text-slate-900' : 'text-slate-400 hover:text-white')
                }`}
                title="MT5 Broker Tick Stream with clean TradingView Long/Short Position Box"
              >
                <Target className="h-3.5 w-3.5" />
                <span>MT5 Live Stream</span>
              </button>
              <button
                onClick={() => setChartEngine('tradingview')}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition-all cursor-pointer ${
                  chartEngine === 'tradingview'
                    ? 'bg-emerald-600 text-white font-bold shadow-2xs'
                    : (theme === 'light' ? 'text-slate-600 hover:text-slate-900' : 'text-slate-400 hover:text-white')
                }`}
                title="Full TradingView Pro Chart with all 50+ drawing tools, Fibonacci, Brush, and Text objects"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                <span>TradingView Studio</span>
              </button>
            </div>

            {/* Quick External Link to TradingView Web */}
            <a
              href={tvExternalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[11px] font-bold transition-all ${
                theme === 'light'
                  ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 shadow-sm'
                  : 'bg-[#121622] border-[#222a3d] text-slate-300 hover:text-white hover:border-purple-500/50'
              }`}
              title="Open full chart directly in TradingView.com in a new tab"
            >
              <span>TradingView.com</span>
              <ExternalLink className="h-3 w-3 text-purple-400" />
            </a>

            {/* Sync Native Setup to TradingView Studio */}
            <button
              onClick={handleSyncToTradingView}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[11px] font-bold transition-all ${
                tvSyncStatus
                  ? 'bg-purple-600 text-white border-purple-400 shadow-[0_0_12px_rgba(168,85,247,0.4)]'
                  : theme === 'light'
                    ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 shadow-sm'
                    : 'bg-[#121622] border-[#222a3d] text-slate-300 hover:text-white hover:border-purple-500/50'
              }`}
              title="Inject native Long/Short position tool into active TradingView instance or copy Pine Script"
            >
              <Sparkles className="h-3 w-3 text-purple-400" />
              <span>{tvSyncStatus ? tvSyncStatus : 'Sync to TV'}</span>
            </button>

            {/* Expand / Maximize Chart View */}
            <button
              onClick={() => setIsChartExpanded(!isChartExpanded)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[11px] font-bold transition-all ${
                isChartExpanded
                  ? 'bg-purple-600 text-white border-purple-400 shadow-[0_0_12px_rgba(168,85,247,0.4)]'
                  : theme === 'light'
                    ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 shadow-sm'
                    : 'bg-[#121622] border-[#222a3d] text-slate-300 hover:text-white hover:border-purple-500/50'
              }`}
              title={isChartExpanded ? 'Restore split sidebar view' : 'Expand chart to wide 100% full view'}
            >
              {isChartExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5 text-purple-400" />}
              <span>{isChartExpanded ? 'Split View' : 'Wide View'}</span>
            </button>
          </div>
        </div>

        {/* Chart + Order Mapping Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[660px]">
          {/* Left/Center: Authentic Real-Time Chart with Programmatic Long/Short Position Box Mapping */}
          <div className={`${isChartExpanded ? 'lg:col-span-12' : 'lg:col-span-9'} flex flex-col border-b lg:border-b-0 ${isChartExpanded ? '' : 'lg:border-r'} border-[#1e2434] bg-[#07090e] relative min-h-[640px]`}>
            {chartEngine === 'mapped' ? (
              <OrderMappedChart
                symbol={selectedAsset.symbol}
                timeframe={selectedTf.label}
                activePosition={activeMappedPosition}
                pendingOrders={pendingOrdersForAsset}
                previewLimitPrice={(orderMode === 'LIMIT' && customLimitPrice) ? parseFloat(customLimitPrice) : (orderMode === 'AUTO' && engineStatus.latestSMCSetup?.orderType === 'LIMIT' ? engineStatus.latestSMCSetup.entry : null)}
                isLimitMode={orderMode === 'LIMIT' || (orderMode === 'AUTO' && engineStatus.latestSMCSetup?.orderType === 'LIMIT')}
                latestSMCSetup={engineStatus.latestSMCSetup}
                onClosePosition={handleClosePosition}
                height={isChartExpanded ? 720 : 640}
              />
            ) : (
              <iframe
                key={`${selectedAsset.tv}-${selectedTf.val}-${theme}`}
                src={tvEmbedUrl}
                title={`TradingView Auto Trading Chart ${selectedAsset.symbol}`}
                className="w-full h-full border-0 min-h-[640px]"
                allow="fullscreen"
                loading="eager"
              />
            )}
          </div>

          {/* Right Column: Visual Long/Short Position Tool & MT5 Order Mapper */}
          {!isChartExpanded && (
            <div className="lg:col-span-3 flex flex-col bg-[#0b0e15] p-4 space-y-4">
            {/* Order Configuration Bar: Market vs Limit */}
            <div className="rounded-2xl border border-[#202738] bg-[#121622] p-4 space-y-3.5">
              <div className="flex items-center justify-between border-b border-[#1d2332] pb-2.5">
                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Crosshair className="h-4 w-4 text-[#c4f042]" />
                  Order Dispatch & Risk Settings
                </span>

                {/* AI Auto SMC vs Market vs Limit Toggle */}
                <div className="flex items-center rounded-xl bg-[#0a0d14] p-0.5 border border-[#1f2637] text-[10px] font-bold">
                  <button
                    onClick={() => {
                      setOrderMode('AUTO');
                      handleUpdateRiskSettings({ orderDispatchMode: 'AUTO' });
                    }}
                    className={`rounded px-2 py-1 transition-all ${
                      orderMode === 'AUTO' ? 'bg-sky-500 text-slate-950 font-extrabold shadow' : 'text-slate-400 hover:text-white'
                    }`}
                    title="AI evaluates price distance: uses Market if tapping Order Block, Limit if waiting for retracement"
                  >
                    AUTO (SMC)
                  </button>
                  <button
                    onClick={() => {
                      setOrderMode('MARKET');
                      handleUpdateRiskSettings({ orderDispatchMode: 'MARKET' });
                    }}
                    className={`rounded px-2 py-1 transition-all ${
                      orderMode === 'MARKET' ? 'bg-[#c4f042] text-[#0a0b0d] font-extrabold shadow' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    MARKET
                  </button>
                  <button
                    onClick={() => {
                      setOrderMode('LIMIT');
                      handleUpdateRiskSettings({ orderDispatchMode: 'LIMIT' });
                    }}
                    className={`rounded px-2 py-1 transition-all ${
                      orderMode === 'LIMIT' ? 'bg-purple-600 text-white font-extrabold shadow' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    LIMIT
                  </button>
                </div>
              </div>

              {/* Sizing Strategy Mode (Risk % vs Fixed Lot) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Position Sizing Strategy
                  </label>
                  <div className="flex rounded-lg bg-[#0a0d14] p-0.5 border border-[#1f2637] text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={() => handleUpdateRiskSettings({ mode: 'RISK_PCT' })}
                      className={`rounded px-2 py-0.5 transition-all ${
                        riskSettings.mode === 'RISK_PCT' ? 'bg-[#c4f042] text-[#0a0b0d]' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      RISK % (AUTO SIZED)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateRiskSettings({ mode: 'FIXED_LOT' })}
                      className={`rounded px-2 py-0.5 transition-all ${
                        riskSettings.mode === 'FIXED_LOT' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      FIXED LOTS
                    </button>
                  </div>
                </div>

                {riskSettings.mode === 'RISK_PCT' ? (
                  <div className="rounded-xl border border-[#232a3c] bg-[#0c0f16] p-2.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-slate-300">Account Risk:</span>
                      <div className="flex items-center gap-1 bg-[#141924] border border-[#2b3346] px-2 py-0.5 rounded-lg">
                        <input
                          type="number"
                          step="0.1"
                          min="0.1"
                          max="50"
                          value={riskSettings.riskPercent}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            handleUpdateRiskSettings({ riskPercent: isNaN(val) ? 0 : val });
                          }}
                          className="w-14 bg-transparent font-mono font-extrabold text-[#c4f042] text-xs text-right focus:outline-none"
                        />
                        <span className="font-bold text-[#c4f042] text-xs">%</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5">
                      {[0.5, 1.0, 2.0, 3.0].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => handleUpdateRiskSettings({ riskPercent: pct })}
                          className={`rounded-lg py-1 text-[11px] font-bold transition-all ${
                            riskSettings.riskPercent === pct
                              ? 'bg-[#c4f042] text-[#0a0b0d] font-extrabold shadow-[0_0_8px_rgba(196,240,66,0.3)]'
                              : 'bg-[#151922] text-slate-400 hover:text-white border border-[#202738]'
                          }`}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>

                    {/* Live Risk Calculation Breakdown */}
                    <div className="flex items-center justify-between border-t border-[#1a202c] pt-2 text-[10px] font-mono text-slate-400">
                      <span>
                        Risk: <strong className="text-rose-400">-${(((activeAccount?.balance || 80) * (riskSettings.riskPercent / 100))).toFixed(2)}</strong>
                      </span>
                      <span>
                        Target (1:2.2): <strong className="text-emerald-400">+${(((activeAccount?.balance || 80) * (riskSettings.riskPercent / 100) * 2.2)).toFixed(2)}</strong>
                      </span>
                      <span className="text-slate-400">
                        Balance: <strong className="text-white">${(activeAccount?.balance || 80).toFixed(2)}</strong>
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-[#232a3c] bg-[#0c0f16] p-2.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-slate-300">Contract Volume:</span>
                      <div className="flex items-center gap-1 bg-[#141924] border border-[#2b3346] px-2 py-0.5 rounded-lg">
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          max="20"
                          value={riskSettings.fixedLot}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            handleUpdateRiskSettings({ fixedLot: isNaN(val) ? 0.01 : val });
                          }}
                          className="w-16 bg-transparent font-mono font-extrabold text-indigo-400 text-xs text-right focus:outline-none"
                        />
                        <span className="font-bold text-indigo-400 text-xs">Lots</span>
                      </div>
                    </div>
                    <select
                      value={riskSettings.fixedLot}
                      onChange={(e) => handleUpdateRiskSettings({ fixedLot: parseFloat(e.target.value) })}
                      className="w-full rounded-xl border border-[#272f42] bg-[#121623] px-3 py-1.5 text-xs font-bold text-white focus:outline-none font-mono"
                    >
                      <option value={0.01}>0.01 Lots (Micro)</option>
                      <option value={0.02}>0.02 Lots</option>
                      <option value={0.03}>0.03 Lots</option>
                      <option value={0.05}>0.05 Lots (Standard)</option>
                      <option value={0.10}>0.10 Lots (Mini)</option>
                      <option value={0.20}>0.20 Lots</option>
                      <option value={0.50}>0.50 Lots</option>
                      <option value={1.00}>1.00 Lots (Standard Lot)</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Limit Entry Price (if Limit Mode) */}
              {orderMode === 'LIMIT' && (
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                    Pending Limit Entry Price
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={customLimitPrice}
                    onChange={(e) => setCustomLimitPrice(e.target.value)}
                    placeholder="e.g. 4135.00"
                    className="w-full rounded-xl border border-purple-500/50 bg-[#0c0f16] px-3 py-2 text-xs font-bold text-[#c4f042] focus:outline-none font-mono"
                  />
                </div>
              )}

              {/* Trigger Execution CTA */}
              <button
                onClick={handleTrishScanAndExecute}
                disabled={isScanning}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-purple-600 via-indigo-600 to-purple-600 py-3 text-xs font-extrabold text-white hover:brightness-110 transition-all shadow-[0_0_20px_rgba(147,51,234,0.35)] hover:scale-[1.01] disabled:opacity-50"
              >
                {isScanning ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin" />
                    <span>{scanStep || 'Scanning Structure...'}</span>
                  </>
                ) : (
                  <>
                    <Zap className="h-4 w-4" />
                    <span>
                      {orderMode === 'LIMIT'
                        ? `Scan & Place ${riskSettings.mode === 'RISK_PCT' ? `${riskSettings.riskPercent}% Risk` : `${riskSettings.fixedLot} Lot`} Limit Order`
                        : `Scan & Execute ${riskSettings.mode === 'RISK_PCT' ? `${riskSettings.riskPercent}% Risk (${(((activeAccount?.balance || 80) * (riskSettings.riskPercent / 100))).toFixed(2)} USD)` : `${riskSettings.fixedLot} Lots`} to MT5`}
                    </span>
                  </>
                )}
              </button>
            </div>

            {/* TradingView-Style Visual Long / Short Position Mapping Box */}
            <div className="flex-1 rounded-2xl border border-[#222a3d] bg-[#111520] p-4 flex flex-col space-y-4">
              <div className="flex items-center justify-between border-b border-[#1c2232] pb-3">
                <span className="text-xs font-extrabold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                  <Target className="h-4 w-4 text-emerald-400" />
                  Chart Position Mapper
                </span>

                {activeMappedPosition ? (
                  <span className="flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-extrabold text-emerald-400 border border-emerald-500/30">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    ACTIVE ON MT5
                  </span>
                ) : (
                  <span className="text-[10px] text-slate-500 font-mono">SMC Projection</span>
                )}
              </div>

              {/* Position Tool Visual Mapping Container */}
              {activeMappedPosition ? (
                <div className="space-y-3 font-mono text-xs">
                  {/* Position Header */}
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#090b10] border border-[#1e2536]">
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-extrabold uppercase ${
                          activeMappedPosition.type === 'buy'
                            ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                            : 'bg-red-500/20 text-red-400 border border-red-500/30'
                        }`}
                      >
                        {activeMappedPosition.type === 'buy' ? '▲ LONG' : '▼ SHORT'} {activeMappedPosition.volume} LOTS
                      </span>
                      <span className="text-[11px] text-slate-400">#{activeMappedPosition.ticket}</span>
                    </div>

                    <span
                      className={`font-bold ${
                        activeMappedPosition.profit >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {activeMappedPosition.profit >= 0 ? '+' : ''}${activeMappedPosition.profit.toFixed(2)} USD
                    </span>
                  </div>

                  {/* TradingView Target (Green Zone) */}
                  <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-emerald-400 flex items-center gap-1">
                        <CheckCircle2 className="h-3 w-3" />
                        TAKE PROFIT (TARGET)
                      </span>
                      <span className="font-extrabold text-emerald-300">
                        {formatSymbolPrice(selectedAsset.symbol, activeMappedPosition.takeProfit || 0)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-emerald-400/80">
                      <span>Reward Ratio: 2.2R</span>
                      <span>Target: +${((Math.abs((activeMappedPosition.takeProfit ?? activeMappedPosition.openPrice) - activeMappedPosition.openPrice) * activeMappedPosition.volume * 1000)).toFixed(2)}</span>
                    </div>
                  </div>

                  {/* TradingView Entry (White Line) */}
                  <div className="rounded-xl border border-slate-700 bg-[#0a0d14] p-3 flex items-center justify-between text-[11px]">
                    <span className="font-bold text-slate-300 flex items-center gap-1">
                      <Crosshair className="h-3 w-3 text-white" />
                      ENTRY BASELINE
                    </span>
                    <span className="font-extrabold text-white">
                      {formatSymbolPrice(selectedAsset.symbol, activeMappedPosition.openPrice)}
                    </span>
                  </div>

                  {/* TradingView Stop Loss (Red Zone) */}
                  <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-red-400 flex items-center gap-1">
                        <ShieldAlert className="h-3 w-3" />
                        STOP LOSS (RISK)
                      </span>
                      <span className="font-extrabold text-red-300">
                        {formatSymbolPrice(selectedAsset.symbol, activeMappedPosition.stopLoss || 0)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-red-400/80">
                      <span>Risk: -1.0R</span>
                      <span>Max Risk: -${((Math.abs(activeMappedPosition.openPrice - (activeMappedPosition.stopLoss ?? activeMappedPosition.openPrice)) * activeMappedPosition.volume * 1000)).toFixed(2)}</span>
                    </div>
                  </div>

                  {/* Close Position Action */}
                  <button
                    onClick={handleClosePosition}
                    className="w-full flex items-center justify-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 py-2 text-xs font-bold text-red-400 transition-colors"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    <span>Close Position #{activeMappedPosition.ticket}</span>
                  </button>
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-slate-400 space-y-2.5">
                  <Crosshair className="h-8 w-8 text-slate-600" />
                  <p className="text-xs font-bold text-slate-300">No Mapped Orders on {selectedAsset.symbol}</p>
                  <p className="text-[11px] text-slate-500 max-w-xs">
                    Click "Scan & Execute" to have Trish detect the current Order Block and map the position tool with strict 1:2.2 Risk:Reward directly on this chart.
                  </p>
                </div>
              )}

              {/* Active Pending Orders Section (Limit Orders) */}
              {pendingOrdersForAsset.length > 0 && (
                <div className="space-y-2 border-t border-[#1e2535] pt-3">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    Pending MT5 Limit Orders ({pendingOrdersForAsset.length})
                  </span>

                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {pendingOrdersForAsset.map((o) => (
                      <div
                        key={o.ticket}
                        className="flex items-center justify-between rounded-xl bg-[#090b10] border border-amber-500/30 p-2 text-[11px] font-mono"
                      >
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-amber-400">{o.type}</span>
                            <span className="text-white">#{o.ticket}</span>
                          </div>
                          <span className="text-[10px] text-slate-400">
                            @ {formatSymbolPrice(selectedAsset.symbol, o.priceOpen)} • SL: {formatSymbolPrice(selectedAsset.symbol, o.sl)} • TP: {formatSymbolPrice(selectedAsset.symbol, o.tp)}
                          </span>
                        </div>

                        <button
                          onClick={() => handleCancelPending(o.ticket)}
                          disabled={isCancellingOrder === o.ticket}
                          className="rounded-lg bg-red-500/20 px-2 py-1 text-[10px] font-bold text-red-400 hover:bg-red-500/30 transition-colors border border-red-500/30"
                        >
                          {isCancellingOrder === o.ticket ? '...' : 'Cancel'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
          )}
        </div>
      </div>

      {/* Cloud Bots & 24/7 Execution Logs Grid */}
      <div className="space-y-4">
        <div className="flex items-center justify-between border-b border-[#202532] pb-3 text-xs">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setStatusFilter('all')}
              className={`rounded-lg px-3 py-1.5 font-semibold transition-colors ${
                statusFilter === 'all'
                  ? 'bg-[#1b1f28] text-white border border-[#2c3342]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              All Bots ({bots.length})
            </button>
            <button
              onClick={() => setStatusFilter('running')}
              className={`rounded-lg px-3 py-1.5 font-semibold transition-colors ${
                statusFilter === 'running'
                  ? 'bg-[#1b1f28] text-emerald-400 border border-[#2c3342]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Running ({bots.filter((b) => b.status === 'running').length})
            </button>
            <button
              onClick={() => setStatusFilter('stopped')}
              className={`rounded-lg px-3 py-1.5 font-semibold transition-colors ${
                statusFilter === 'stopped'
                  ? 'bg-[#1b1f28] text-slate-200 border border-[#2c3342]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Stopped ({bots.filter((b) => b.status === 'stopped').length})
            </button>
          </div>

          <button
            onClick={() => setIsModalOpen(true)}
            className="flex items-center gap-1.5 text-xs text-[#c4f042] hover:underline font-bold"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Deploy Strategy with AI</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Bots Cards */}
          <div className="lg:col-span-2 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {filteredBots.map((bot) => (
                <CloudBotCard
                  key={bot.id}
                  bot={bot}
                  onSelect={(b) => setSelectedBotId(b.id)}
                />
              ))}
            </div>
          </div>

          {/* Cloud Terminal Logs Stream */}
          <div className="space-y-4">
            <div className="rounded-2xl border border-[#222630] bg-[#0c0e12] overflow-hidden flex flex-col h-[560px] shadow-2xl">
              <div className="flex items-center justify-between border-b border-[#202530] bg-[#141720] px-4 py-3">
                <div className="flex items-center gap-2">
                  <Terminal className="h-4 w-4 text-[#c4f042]" />
                  <span className="text-xs font-bold text-white font-mono">
                    Cloud Terminal Logs
                  </span>
                </div>
                <select
                  value={selectedBotId}
                  onChange={(e) => setSelectedBotId(e.target.value)}
                  className="rounded border border-[#2b3240] bg-[#0c0e12] px-2 py-1 text-[11px] text-slate-300 focus:outline-none"
                >
                  <option value="all">All Logs</option>
                  {bots.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-2.5 font-mono text-xs">
                <div className="text-slate-600 border-b border-slate-800 pb-2 mb-2 text-[11px]">
                  Quantiq Autonomous Engine v3.1 | MetaApi WebSocket Bridge (Account: {activeAccount?.accountNumber || '476691144'})
                </div>
                {logs.length === 0 ? (
                  <div className="text-slate-500 italic">No execution logs yet. Logs will stream as signals trigger.</div>
                ) : (
                  logs.map((log) => (
                    <div key={log.id} className="flex items-start gap-2 text-[11px] leading-relaxed">
                      <span className="text-slate-600 shrink-0">
                        {new Date(log.createdAt).toLocaleTimeString()}
                      </span>
                      <span
                        className={`font-semibold shrink-0 uppercase text-[10px] px-1 py-0.5 rounded ${
                          log.type === 'trade'
                            ? 'bg-emerald-500/20 text-emerald-400'
                            : log.type === 'signal'
                            ? 'bg-purple-500/20 text-purple-400'
                            : log.type === 'error'
                            ? 'bg-red-500/20 text-red-400'
                            : 'bg-cyan-500/20 text-cyan-400'
                        }`}
                      >
                        {log.type}
                      </span>
                      <span className="text-slate-300 break-words">{log.message}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* New Strategy Modal */}
      <StrategyBuilderModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onBotCreated={() => {
          setBots(store.getBots());
          setLogs(store.getLogs());
        }}
      />
    </div>
  );
};
