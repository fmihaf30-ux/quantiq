import React, { useState, useEffect } from 'react';
import { Routes, Route, Link, useLocation } from 'react-router';
import { Sidebar } from './components/Sidebar';
import { DashboardPage } from './pages/DashboardPage';
import { TradeLensPage } from './pages/TradeLensPage';
import { AITradingPage } from './pages/AITradingPage';
import { BotsPage } from './pages/BotsPage';
import { UploadChartPage } from './pages/UploadChartPage';
import { PulseSignalsPage } from './pages/PulseSignalsPage';
import { SettingsPage } from './pages/SettingsPage';
import { SupportPage } from './pages/SupportPage';
import { MT5ConnectModal } from './components/MT5ConnectModal';
import { store } from './lib/store';
import { Server, Activity, Sun, Moon } from 'lucide-react';
import { useTheme } from './context/ThemeContext';

export const App: React.FC = () => {
  const location = useLocation();
  const { theme, toggleTheme } = useTheme();
  const [, setAccounts] = useState(store.getAccounts());
  const [isConnectModalOpen, setIsConnectModalOpen] = useState(false);
  const activeAccount = store.getActiveAccount();

  useEffect(() => {
    return store.subscribe(() => {
      setAccounts(store.getAccounts());
    });
  }, []);

  const isAIDesk = location.pathname === '/ai-trading' || location.pathname === '/chart';
  const isLight = theme === 'light';

  const getPageLabel = (path: string) => {
    if (path === '/' || path === '/dashboard' || path === '/overview') return 'Overview';
    if (path === '/bots' || path === '/auto-trading' || path === '/manage-bots') return 'Autonomous Autotrader';
    if (path === '/lens' || path === '/trade-lens') return 'Trade Lens SMC';
    if (path === '/pulse-signals' || path === '/signals') return 'Pulse Signals';
    if (path === '/upload-chart') return 'Chart Diagnostics';
    return path.replace('/', '').replace('-', ' ');
  };

  return (
    <div
      className={`min-h-screen flex font-sans ${
        isLight ? 'bg-[#f4f6f9] text-slate-900' : 'bg-[#090b10] text-slate-100'
      }`}
    >
      {/* Quantiq Left Sidebar */}
      {!isAIDesk && <Sidebar />}

      {/* Main Content Area */}
      <div className={`flex-1 flex flex-col min-w-0 ${!isAIDesk ? 'md:pl-64' : ''}`}>
        {/* Top Header Bar */}
        {!isAIDesk && (
          <header
            className={`sticky top-0 z-30 h-16 border-b backdrop-blur-md px-4 sm:px-8 flex items-center justify-between ${
              isLight
                ? 'border-slate-200/90 bg-white/90'
                : 'border-[#181d28] bg-[#0b0d13]/90'
            }`}
          >
            <div className="flex items-center gap-2.5 pl-12 md:pl-0">
              <span className="text-[11px] text-slate-400 font-semibold uppercase tracking-wider hidden sm:inline">
                Quantiq Desk
              </span>
              <span className="text-slate-300 dark:text-slate-600 hidden sm:inline">/</span>
              <span
                className={`text-xs font-display font-bold uppercase tracking-wide ${
                  isLight ? 'text-slate-900' : 'text-slate-100'
                }`}
              >
                {getPageLabel(location.pathname)}
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              {/* Theme Toggle Button */}
              <button
                onClick={toggleTheme}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                  isLight
                    ? 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    : 'bg-[#121620] border-[#222838] text-slate-200 hover:bg-[#191f2d]'
                }`}
                title={`Switch to ${isLight ? 'Dark' : 'Light'} Mode`}
              >
                {isLight ? (
                  <>
                    <Moon className="h-3.5 w-3.5 text-slate-600" />
                    <span>Dark</span>
                  </>
                ) : (
                  <>
                    <Sun className="h-3.5 w-3.5 text-amber-400" />
                    <span>Light</span>
                  </>
                )}
              </button>

              {activeAccount ? (
                <div
                  className={`flex items-center gap-2 border px-3 py-1.5 rounded-xl text-xs font-mono ${
                    isLight
                      ? 'bg-white border-slate-200 text-slate-800 shadow-2xs'
                      : 'bg-[#12151d] border-[#222735] text-slate-200'
                  }`}
                >
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="text-slate-500 hidden sm:inline">{activeAccount.broker}:</span>
                  <span className="font-bold">{activeAccount.accountNumber}</span>
                  <span
                    className={`font-bold ml-1 ${
                      isLight ? 'text-emerald-600' : 'text-emerald-400'
                    }`}
                  >
                    ${activeAccount.balance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </span>
                  <Link
                    to="/settings"
                    className={`ml-1.5 text-[10px] font-sans font-semibold px-1.5 py-0.5 rounded border ${
                      isLight
                        ? 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                        : 'bg-[#1a1f2c] text-slate-300 border-[#293042] hover:text-white'
                    }`}
                    title="Switch or Edit Account"
                  >
                    Switch
                  </Link>
                </div>
              ) : (
                <button
                  onClick={() => setIsConnectModalOpen(true)}
                  className="flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-bold text-amber-600 dark:text-amber-300 hover:bg-amber-500/20 transition-colors cursor-pointer"
                >
                  <Server className="h-3.5 w-3.5" />
                  <span>Connect MT5</span>
                </button>
              )}

              <div
                className={`hidden lg:flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-semibold ${
                  isLight
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400'
                }`}
              >
                <Activity className="h-3.5 w-3.5" />
                <span>MT5 Bridge Live</span>
              </div>
            </div>
          </header>
        )}

        {/* Dynamic Route View */}
        <main className="flex-1">
          <Routes>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/overview" element={<DashboardPage />} />
            <Route path="/lens" element={<TradeLensPage />} />
            <Route path="/trade-lens" element={<TradeLensPage />} />
            <Route path="/chart" element={<AITradingPage />} />
            <Route path="/ai-trading" element={<AITradingPage />} />
            <Route path="/bots" element={<BotsPage />} />
            <Route path="/auto-trading" element={<BotsPage />} />
            <Route path="/manage-bots" element={<BotsPage />} />
            <Route path="/upload-chart" element={<UploadChartPage />} />
            <Route path="/pulse-signals" element={<PulseSignalsPage />} />
            <Route path="/signals" element={<PulseSignalsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/support" element={<SupportPage />} />
            <Route path="*" element={<DashboardPage />} />
          </Routes>
        </main>
      </div>

      {/* Connect Modal */}
      <MT5ConnectModal
        isOpen={isConnectModalOpen}
        onClose={() => setIsConnectModalOpen(false)}
        onAccountAdded={() => setAccounts(store.getAccounts())}
      />
    </div>
  );
};
