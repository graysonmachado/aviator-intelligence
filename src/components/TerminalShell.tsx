import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  Calculator,
  Compass,
  Cpu,
  Database,
  FileText,
  FlaskConical,
  History,
  LogOut,
  Menu,
  Settings,
  ShieldAlert,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { NavSection, useResearch } from '../context/ResearchContext';
import { AiResearcherSection } from '../sections/AiResearcherSection';
import { BacktestingSection } from '../sections/BacktestingSection';
import { DataLabSection } from '../sections/DataLabSection';
import { GameExplorerSection } from '../sections/GameExplorerSection';
import { LiveMonitorSection } from '../sections/LiveMonitorSection';
import { OverviewSection } from '../sections/OverviewSection';
import { ProbabilityLabSection } from '../sections/ProbabilityLabSection';
import { ReportsSection } from '../sections/ReportsSection';
import { RiskManagementSection } from '../sections/RiskManagementSection';
import { SettingsSection } from '../sections/SettingsSection';
import { SimulationEngineSection } from '../sections/SimulationEngineSection';
import { StrategyLabSection } from '../sections/StrategyLabSection';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: BarChart3 },
  { id: 'game-explorer', label: 'Game Explorer', icon: Compass },
  { id: 'data-lab', label: 'Data Laboratory', icon: Database },
  { id: 'live-monitor', label: 'Live Research Monitor', icon: Activity },
  { id: 'ai-researcher', label: 'AI Researcher', icon: Bot },
  { id: 'strategy-lab', label: 'Strategy Laboratory', icon: FlaskConical },
  { id: 'simulation-engine', label: 'Simulation Engine', icon: Cpu },
  { id: 'backtesting', label: 'Backtesting', icon: History },
  { id: 'probability-lab', label: 'Probability Laboratory', icon: Calculator },
  { id: 'risk-management', label: 'Risk Management', icon: ShieldAlert },
  { id: 'reports', label: 'Reports', icon: FileText },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function TerminalShell() {
  const {
    user,
    authReady,
    authError,
    signInWithGoogle,
    signOutUser,
    activeNav,
    setActiveNav,
  } = useResearch();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#090B0F] flex items-center justify-center p-6">
        <div className="text-xs font-mono text-slate-400">Initializing quantitative workspace...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#090B0F] text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#10131A] border border-white/[0.08] rounded-lg p-8 space-y-6">
          <div className="space-y-2">
            <h1 className="text-xl font-semibold tracking-tight text-slate-100">
              AVIATOR INTELLIGENCE
            </h1>
            <p className="text-sm text-slate-400 leading-relaxed">
              Multi-game probability research, historical dataset analysis, reproducible Monte Carlo simulation, and Gemini quantitative research terminal.
            </p>
          </div>

          <div className="bg-[#090B0F] border border-white/[0.06] rounded-md p-4 text-xs text-slate-400 space-y-1.5 leading-relaxed">
            <div className="font-semibold text-slate-200">Research & Virtual Simulation Only</div>
            <p>
              All bankrolls and stakes are strictly virtual. This platform never connects to external gambling accounts, processes real funds, or claims to predict random outcomes.
            </p>
          </div>

          {authError && (
            <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-md text-xs text-red-300">
              {authError}
            </div>
          )}

          <button
            onClick={() => void signInWithGoogle()}
            className="w-full py-2.5 px-4 text-sm font-medium bg-blue-600 hover:bg-blue-500 text-white rounded-md transition-colors"
          >
            Sign in with Google
          </button>
        </div>
      </div>
    );
  }

  const activeItem = NAV_ITEMS.find((n) => n.id === activeNav) ?? NAV_ITEMS[0];

  const renderSection = () => {
    switch (activeNav) {
      case 'overview':
        return <OverviewSection />;
      case 'game-explorer':
        return <GameExplorerSection />;
      case 'data-lab':
        return <DataLabSection />;
      case 'live-monitor':
        return <LiveMonitorSection />;
      case 'ai-researcher':
        return <AiResearcherSection />;
      case 'strategy-lab':
        return <StrategyLabSection />;
      case 'simulation-engine':
        return <SimulationEngineSection />;
      case 'backtesting':
        return <BacktestingSection />;
      case 'probability-lab':
        return <ProbabilityLabSection />;
      case 'risk-management':
        return <RiskManagementSection />;
      case 'reports':
        return <ReportsSection />;
      case 'settings':
        return <SettingsSection />;
    }
  };

  return (
    <div className="min-h-screen bg-[#090B0F] text-[#E6E9EF] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-[#0D1016] border-r border-white/[0.08]">
        <div className="h-14 px-5 flex items-center border-b border-white/[0.08]">
          <span className="font-display font-bold text-sm tracking-tight text-slate-100 whitespace-nowrap">
            AVIATOR INTELLIGENCE
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeNav === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveNav(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-blue-600/15 text-blue-300 border border-blue-500/30'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/[0.08] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-200 truncate">
              {user.displayName || 'Researcher'}
            </div>
            <div className="text-[11px] font-mono text-slate-500 truncate">{user.email}</div>
          </div>
          <button
            onClick={() => void signOutUser()}
            title="Sign out"
            className="p-1.5 text-slate-400 hover:text-slate-200 rounded-md hover:bg-white/[0.05] shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 bg-[#0D1016] border-r border-white/[0.08] flex flex-col">
            <div className="h-14 px-4 flex items-center justify-between border-b border-white/[0.08]">
              <span className="font-display font-bold text-sm text-slate-100">
                AVIATOR INTELLIGENCE
              </span>
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveNav(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2 text-xs font-medium rounded-md ${
                      isActive
                        ? 'bg-blue-600/15 text-blue-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 px-4 sm:px-6 border-b border-white/[0.08] flex items-center justify-between gap-4 bg-[#090B0F] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-400 hover:text-slate-200"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-400 truncate">
              <span className="hidden sm:inline text-slate-500">AVIATOR INTELLIGENCE</span>
              <span className="hidden sm:inline text-slate-600">/</span>
              <span className="font-medium text-slate-200 truncate">{activeItem.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={() => setActiveNav('ai-researcher')}
              className="px-3.5 py-1.5 text-xs font-medium bg-[#161B24] hover:bg-white/[0.08] border border-white/[0.1] text-slate-200 rounded-md transition-colors whitespace-nowrap"
            >
              Ask AI Researcher
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto overflow-x-hidden">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeNav}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
            >
              {renderSection()}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
