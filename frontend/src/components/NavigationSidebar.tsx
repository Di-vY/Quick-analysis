'use client';

import React, { useState, useEffect } from 'react';
import {
  MessageSquareText,
  Database,
  Sun,
  Moon,
  KeyRound,
  Check,
  X,
} from 'lucide-react';
import { DatasetSummary } from '@/types';
import { ACCESS_KEY_STORAGE_KEY } from '@/lib/api';

export type TabType = 'overview' | 'data';

interface NavigationSidebarProps {
  activeTab: TabType;
  onTabChange: (tab: TabType) => void;
  dataset: DatasetSummary | null;
  authRequired?: boolean;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export const NavigationSidebar: React.FC<NavigationSidebarProps> = ({
  activeTab,
  onTabChange,
  dataset,
  authRequired = false,
  theme,
  onToggleTheme,
}) => {
  const isLight = theme === 'light';
  const loadedTables = dataset?.loaded_tables || [];
  const totalRowsAllTables = loadedTables.reduce((acc, t) => acc + t.row_count, 0);
  const suggestedRelCount = (dataset?.relationships || []).filter((r) => r.status === 'suggested').length;

  const [showKeyBox, setShowKeyBox] = useState(false);
  const [accessKey, setAccessKey] = useState('');
  const [keySaved, setKeySaved] = useState(false);

  useEffect(() => {
    setAccessKey(localStorage.getItem(ACCESS_KEY_STORAGE_KEY) || '');
  }, []);

  const handleSaveKey = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = accessKey.trim();
    if (trimmed) localStorage.setItem(ACCESS_KEY_STORAGE_KEY, trimmed);
    else localStorage.removeItem(ACCESS_KEY_STORAGE_KEY);
    setKeySaved(true);
    setTimeout(() => {
      setKeySaved(false);
      setShowKeyBox(false);
    }, 900);
  };

  const navItems: { id: TabType; label: string; icon: any }[] = [
    { id: 'overview', label: 'Analysis', icon: MessageSquareText },
    { id: 'data', label: 'Data & Joins', icon: Database },
  ];

  return (
    <aside
      className={`w-56 flex-shrink-0 h-screen flex flex-col justify-between select-none border-r transition-colors ${
        isLight
          ? 'bg-[#F3F2EE] border-[#E6E5E0] text-[#161614]'
          : 'bg-[#121417] border-[#22252A] text-[#F2F2EF]'
      }`}
    >
      {/* Brand + 2 Focused Views */}
      <div>
        <div
          className={`h-14 flex items-center gap-2.5 px-4 border-b ${
            isLight ? 'border-[#E6E5E0]' : 'border-[#22252A]'
          }`}
        >
          <span
            className={`w-5 h-5 rounded-sm flex items-center justify-center text-[11px] font-bold ${
              isLight ? 'bg-[#161614] text-[#FAFAF8]' : 'bg-[#F2F2EF] text-[#0E0F11]'
            }`}
          >
            Q
          </span>
          <span className="font-semibold text-[14px] tracking-tight">Quick Analysis</span>
        </div>

        <nav className="p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onTabChange(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] transition-colors ${
                  isActive
                    ? isLight
                      ? 'bg-white text-[#161614] font-medium border border-[#E6E5E0]'
                      : 'bg-[#1D2025] text-[#F2F2EF] font-medium border border-[#2C3038]'
                    : isLight
                    ? 'text-[#5C5B57] hover:text-[#161614] hover:bg-black/[0.03] border border-transparent'
                    : 'text-[#8E9299] hover:text-[#F2F2EF] hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon
                    className={`w-4 h-4 ${
                      isActive ? (isLight ? 'text-[#1D4ED8]' : 'text-[#3B82F6]') : 'opacity-70'
                    }`}
                  />
                  <span>{item.label}</span>
                </span>

                {item.id === 'data' && loadedTables.length > 0 && (
                  <span className="flex items-center gap-1.5 text-[11px] tabular-nums">
                    <span className="opacity-65">{loadedTables.length}</span>
                    {suggestedRelCount > 0 && (
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-[#C2410C]"
                        title={`${suggestedRelCount} join suggestion(s) to review`}
                      />
                    )}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Quiet Footer */}
      <div
        className={`p-3 border-t space-y-2 ${
          isLight ? 'border-[#E6E5E0]' : 'border-[#22252A]'
        }`}
      >
        {dataset && (
          <div
            className={`px-3 py-2 rounded-lg border text-[12px] ${
              isLight
                ? 'bg-[#FAFAF8] border-[#E6E5E0] text-[#5C5B57]'
                : 'bg-[#16181B] border-[#26292E] text-[#A0A3A9]'
            }`}
          >
            <div className={`font-medium truncate ${isLight ? 'text-[#161614]' : 'text-[#F2F2EF]'}`}>
              {loadedTables.length > 1
                ? `${loadedTables.length} tables loaded`
                : dataset.table_name || dataset.filename}
            </div>
            <div className="text-[11px] tabular-nums opacity-75 mt-0.5">
              {(loadedTables.length > 1 ? totalRowsAllTables : dataset.row_count).toLocaleString()} rows
              {loadedTables.length === 1 ? ` · ${dataset.column_count} cols` : ''}
            </div>
          </div>
        )}

        {/* On-demand API Key Popover (replaces full Settings page) */}
        {showKeyBox && (
          <form
            onSubmit={handleSaveKey}
            className={`p-2.5 rounded-lg border space-y-2 ${
              isLight ? 'bg-white border-[#E6E5E0]' : 'bg-[#16181B] border-[#26292E]'
            }`}
          >
            <div className="flex items-center justify-between text-[11px] font-medium">
              <span>API Access Key</span>
              <button type="button" onClick={() => setShowKeyBox(false)} className="opacity-55 hover:opacity-100">
                <X className="w-3 h-3" />
              </button>
            </div>
            <input
              type="password"
              value={accessKey}
              onChange={(e) => setAccessKey(e.target.value)}
              placeholder="X-API-Key..."
              className={`w-full px-2 py-1 rounded border text-[12px] font-mono focus:outline-none ${
                isLight
                  ? 'bg-[#FAFAF8] border-[#E6E5E0] text-[#161614]'
                  : 'bg-[#0E0F11] border-[#26292E] text-[#F2F2EF]'
              }`}
            />
            <button
              type="submit"
              className={`w-full py-1 rounded text-[11px] font-medium flex items-center justify-center gap-1 ${
                isLight ? 'bg-[#161614] text-[#FAFAF8]' : 'bg-[#F2F2EF] text-[#0E0F11]'
              }`}
            >
              {keySaved ? (
                <>
                  <Check className="w-3 h-3" />
                  <span>Saved</span>
                </>
              ) : (
                <span>Save key</span>
              )}
            </button>
          </form>
        )}

        <div className="flex items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={() => setShowKeyBox((v) => !v)}
            className={`flex-1 flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-[12px] transition-colors ${
              authRequired && !accessKey
                ? 'border-[#C2410C]/50 text-[#C2410C] dark:text-[#FB923C] bg-[#C2410C]/10'
                : isLight
                ? 'border-[#E6E5E0] bg-white text-[#5C5B57] hover:text-[#161614]'
                : 'border-[#26292E] bg-[#16181B] text-[#8E9299] hover:text-[#F2F2EF]'
            }`}
            title="Configure optional X-API-Key for protected deployments"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>{authRequired && !accessKey ? 'Key required' : 'API Key'}</span>
          </button>

          <button
            onClick={onToggleTheme}
            className={`p-2 rounded-lg border transition-colors ${
              isLight
                ? 'border-[#E6E5E0] bg-white text-[#5C5B57] hover:text-[#161614]'
                : 'border-[#26292E] bg-[#16181B] text-[#8E9299] hover:text-[#F2F2EF]'
            }`}
            title={isLight ? 'Switch to dark mode' : 'Switch to light mode'}
          >
            {isLight ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
    </aside>
  );
};
