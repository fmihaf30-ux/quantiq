import React, { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router';
import { store } from '../lib/store';
import type { MT5Account } from '../types';
import { 
  LayoutGrid, 
  Scan, 
  Zap, 
  BarChart3, 
  Upload, 
  Bot, 
  Radio, 
  Headphones, 
  Settings, 
  ChevronRight,
  Activity,
  Menu,
  X,
  Sun,
  Moon,
  Layers
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

export const Sidebar: React.FC = () => {
  const location = useLocation();
  const { theme, toggleTheme } = useTheme();
  const [isOpen, setIsOpen] = useState(false);
  const [, setAccounts] = useState(store.getAccounts());
  const [activeAccount, setActiveAccount] = useState<MT5Account | undefined>(store.getActiveAccount());

  useEffect(() => {
    return store.subscribe(() => {
      setAccounts(store.getAccounts());
      setActiveAccount(store.getActiveAccount());
    });
  }, []);

  const navItems = [
    {
      title: 'Overview',
      to: '/dashboard',
      icon: LayoutGrid,
    },
  ];

  const quickAccessTools = [
    {
      title: 'Auto Trading',
      to: '/bots',
      icon: Zap,
      tag: 'SMC',
    },
    {
      title: 'Trade Lens',
      to: '/lens',
      icon: Scan,
      tag: 'SCAN',
    },
    {
      title: 'Execution Desk',
      to: '/ai-trading',
      icon: BarChart3,
    },
    {
      title: 'Upload Chart',
      to: '/upload-chart',
      icon: Upload,
    },
    {
      title: 'Strategy Bots',
      to: '/manage-bots',
      icon: Bot,
    },
    {
      title: 'Pulse Signals',
      to: '/pulse-signals',
      icon: Radio,
      tag: 'LIVE',
    },
  ];

  const bottomItems = [
    {
      title: 'Contact Support',
      to: '/support',
      icon: Headphones,
    },
    {
      title: 'Settings',
      to: '/settings',
      icon: Settings,
      hasArrow: true,
    },
  ];

  const isLight = theme === 'light';

  return (
    <>
      {/* Mobile Hamburger Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        aria-label="Toggle Navigation"
        className={`fixed top-3.5 left-4 z-50 rounded-xl border p-2 md:hidden shadow-sm transition-colors ${
          isLight
            ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            : 'border-[#242a38] bg-[#11141c] text-slate-300 hover:bg-[#181d28]'
        }`}
      >
        {isOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
      </button>

      {/* Backdrop for mobile */}
      {isOpen && (
        <div
          onClick={() => setIsOpen(false)}
          className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-xs md:hidden"
        />
      )}

      {/* Sidebar Container */}
      <aside
        className={`fixed top-0 bottom-0 left-0 z-40 w-64 flex flex-col border-r transition-transform duration-200 ease-in-out md:translate-x-0 ${
          isLight
            ? 'border-slate-200/90 bg-white'
            : 'border-[#1d2331] bg-[#0b0d13]'
        } ${isOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}`}
      >
        {/* Quantiq Brand Header */}
        <div
          className={`flex items-center justify-between px-5 h-16 border-b ${
            isLight ? 'border-slate-200/80 bg-white' : 'border-[#181c26] bg-[#0b0d13]'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
              <Activity className="h-4 w-4 text-white stroke-[2.4]" />
            </div>
            <div className="flex flex-col">
              <div className="flex items-center gap-1.5">
                <span
                  className={`font-display font-bold text-lg tracking-tight ${
                    isLight ? 'text-slate-900' : 'text-white'
                  }`}
                >
                  QUANTIQ
                </span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[9px] font-mono font-bold tracking-wider uppercase border ${
                    isLight
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                  }`}
                >
                  PRO
                </span>
              </div>
              <span className="text-[10px] font-medium text-slate-500 tracking-wide">
                Institutional MT5 Engine
              </span>
            </div>
          </div>

          {/* Theme Quick Toggle */}
          <button
            onClick={toggleTheme}
            className={`p-2 rounded-lg border text-xs transition-colors cursor-pointer ${
              isLight
                ? 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                : 'bg-[#141822] border-[#222838] text-slate-300 hover:bg-[#1b202e] hover:text-white'
            }`}
            title={`Switch to ${isLight ? 'Dark' : 'Light'} Mode`}
          >
            {isLight ? (
              <Moon className="h-3.5 w-3.5 text-slate-700" />
            ) : (
              <Sun className="h-3.5 w-3.5 text-amber-400" />
            )}
          </button>
        </div>

        {/* Navigation Body */}
        <div className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
          {/* Primary Section */}
          <div className="space-y-1">
            <div className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Command Center
            </div>
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive =
                location.pathname === item.to ||
                (item.to === '/dashboard' && location.pathname === '/');
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setIsOpen(false)}
                  className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-all ${
                    isActive
                      ? isLight
                        ? 'bg-emerald-50/90 text-emerald-900 border border-emerald-200/80 shadow-2xs'
                        : 'bg-emerald-500/12 text-white border border-emerald-500/25'
                      : isLight
                      ? 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                      : 'text-slate-400 hover:bg-[#141822] hover:text-slate-200'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 ${
                      isActive
                        ? isLight
                          ? 'text-emerald-600'
                          : 'text-emerald-400'
                        : 'text-slate-400'
                    }`}
                  />
                  <span>{item.title}</span>
                </Link>
              );
            })}
          </div>

          {/* Trading Suite Section */}
          <div className="space-y-1">
            <div className="flex items-center gap-2 px-3 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <Layers className="h-3 w-3 text-slate-400" />
              <span>Execution & Analytics</span>
            </div>

            <div className="space-y-0.5">
              {quickAccessTools.map((tool) => {
                const Icon = tool.icon;
                const isActive = location.pathname === tool.to;
                return (
                  <Link
                    key={tool.to}
                    to={tool.to}
                    onClick={() => setIsOpen(false)}
                    className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-medium transition-all ${
                      isActive
                        ? isLight
                          ? 'bg-emerald-50/90 text-emerald-950 font-semibold border border-emerald-200/80 shadow-2xs'
                          : 'bg-emerald-500/12 text-white font-semibold border border-emerald-500/25'
                        : isLight
                        ? 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                        : 'text-slate-400 hover:bg-[#141822] hover:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Icon
                        className={`h-4 w-4 ${
                          isActive
                            ? isLight
                              ? 'text-emerald-600'
                              : 'text-emerald-400'
                            : 'text-slate-400'
                        }`}
                      />
                      <span>{tool.title}</span>
                    </div>
                    {tool.tag && (
                      <span
                        className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                          isActive
                            ? isLight
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                              : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                            : isLight
                            ? 'bg-slate-100 text-slate-600 border-slate-200'
                            : 'bg-[#161b26] text-slate-400 border-[#232a3b]'
                        }`}
                      >
                        {tool.tag}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>

          {/* Bottom Items */}
          <div
            className={`space-y-0.5 border-t pt-4 ${
              isLight ? 'border-slate-200/80' : 'border-[#181c26]'
            }`}
          >
            <div className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              System
            </div>
            {bottomItems.map((item) => {
              const Icon = item.icon;
              const isActive = location.pathname === item.to;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setIsOpen(false)}
                  className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-medium transition-all ${
                    isActive
                      ? isLight
                        ? 'bg-emerald-50/90 text-emerald-950 font-semibold border border-emerald-200/80'
                        : 'bg-emerald-500/12 text-white font-semibold border border-emerald-500/25'
                      : isLight
                      ? 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                      : 'text-slate-400 hover:bg-[#141822] hover:text-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Icon
                      className={`h-4 w-4 ${
                        isActive
                          ? isLight
                            ? 'text-emerald-600'
                            : 'text-emerald-400'
                          : 'text-slate-400'
                      }`}
                    />
                    <span>{item.title}</span>
                  </div>
                  {item.hasArrow && (
                    <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                  )}
                </Link>
              );
            })}
          </div>
        </div>

        {/* Active Account Pill Footer */}
        <div
          className={`p-3 border-t ${
            isLight
              ? 'border-slate-200/80 bg-slate-50/70'
              : 'border-[#181c26] bg-[#080a0f]'
          }`}
        >
          <Link
            to="/settings"
            className={`flex items-center justify-between rounded-xl border p-2.5 transition-colors ${
              isLight
                ? 'border-slate-200 bg-white hover:border-slate-300 shadow-2xs'
                : 'border-[#1f2637] bg-[#11151f] hover:border-[#2d364d]'
            }`}
          >
            <div className="flex items-center gap-2.5 overflow-hidden">
              <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
              <div className="flex flex-col truncate">
                <span
                  className={`text-[11px] font-bold truncate ${
                    isLight ? 'text-slate-900' : 'text-white'
                  }`}
                >
                  {activeAccount
                    ? `${activeAccount.broker} (${activeAccount.accountNumber})`
                    : 'No MT5 Connected'}
                </span>
                <span
                  className={`text-[11px] font-mono font-bold ${
                    isLight ? 'text-emerald-600' : 'text-emerald-400'
                  }`}
                >
                  $
                  {activeAccount
                    ? activeAccount.balance.toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                      })
                    : '0.00'}
                </span>
              </div>
            </div>
            <span
              className={`text-[10px] font-semibold px-2 py-1 rounded-md border ${
                isLight
                  ? 'bg-slate-50 text-slate-700 border-slate-200'
                  : 'bg-[#181e2c] text-slate-300 border-[#262f45]'
              }`}
            >
              Manage
            </span>
          </Link>
        </div>
      </aside>
    </>
  );
};
