'use client';

import React, { useState } from 'react';
import { ArrowRight, ChevronDown, ChevronRight, AlertCircle } from 'lucide-react';
import { DatasetSummary } from '@/types';

interface AutoBriefCardProps {
  dataset: DatasetSummary;
  onInvestigate: (prompt: string) => void;
  isLoading: boolean;
  compactDefault?: boolean;
  theme: 'light' | 'dark';
}

export const AutoBriefCard: React.FC<AutoBriefCardProps> = ({
  dataset,
  onInvestigate,
  isLoading,
  compactDefault = false,
  theme,
}) => {
  const isLight = theme === 'light';
  const [collapsed, setCollapsed] = useState(compactDefault);
  const brief = dataset.auto_brief;
  const suggestions = dataset.suggested_questions || [];

  if (!brief) return null;

  return (
    <section
      className={`rounded-xl border transition-colors ${
        isLight
          ? 'bg-white border-[#E6E5E0]'
          : 'bg-[#16181B] border-[#26292E]'
      }`}
    >
      {/* Header Row */}
      <div className="px-5 py-3.5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="flex items-center gap-2 text-left min-w-0"
        >
          {collapsed ? (
            <ChevronRight className="w-4 h-4 opacity-55 flex-shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 opacity-55 flex-shrink-0" />
          )}
          <div className="min-w-0">
            <span
              className={`text-[13px] font-semibold tracking-tight ${
                isLight ? 'text-[#161614]' : 'text-[#F2F2EF]'
              }`}
            >
              Dataset Brief
            </span>
            <span
              className={`ml-2.5 text-[12px] tabular-nums ${
                isLight ? 'text-[#6E6D68]' : 'text-[#8E9299]'
              }`}
            >
              {brief.headline}
            </span>
          </div>
        </button>

        {brief.anomalies.length > 0 && collapsed && (
          <span className="text-[11px] font-medium text-[#C2410C] dark:text-[#FB923C] tabular-nums flex-shrink-0">
            {brief.anomalies.length} finding{brief.anomalies.length === 1 ? '' : 's'}
          </span>
        )}
      </div>

      {!collapsed && (
        <div
          className={`border-t divide-y ${
            isLight
              ? 'border-[#E6E5E0] divide-[#EFEEE9]'
              : 'border-[#26292E] divide-[#22252A]'
          }`}
        >
          {/* Key Computed Figures */}
          {brief.highlights.length > 0 && (
            <div
              className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x ${
                isLight ? 'divide-[#EFEEE9]' : 'divide-[#22252A]'
              }`}
            >
              {brief.highlights.slice(0, 3).map((hl, idx) => (
                <div key={idx} className="px-5 py-4 space-y-1">
                  <div
                    className={`text-[12px] ${
                      isLight ? 'text-[#6E6D68]' : 'text-[#8E9299]'
                    }`}
                  >
                    {hl.label}
                  </div>
                  <div
                    className={`text-[20px] font-semibold tracking-tight tabular-nums ${
                      isLight ? 'text-[#161614]' : 'text-[#F2F2EF]'
                    }`}
                  >
                    {hl.value}
                  </div>
                  <div
                    className={`text-[12px] leading-snug tabular-nums ${
                      isLight ? 'text-[#8A8882]' : 'text-[#6B6F76]'
                    }`}
                  >
                    {hl.detail}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Anomalies & Data Quality Findings */}
          {brief.anomalies.length > 0 && (
            <div className="px-5 py-4 space-y-2.5">
              <div
                className={`text-[12px] font-medium ${
                  isLight ? 'text-[#5C5B57]' : 'text-[#A0A3A9]'
                }`}
              >
                Anomalies &amp; Data Quality
              </div>

              <div className="space-y-2">
                {brief.anomalies.map((an, idx) => (
                  <div
                    key={idx}
                    className={`pl-3.5 pr-3 py-2.5 rounded-r-lg border-l-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                      an.severity === 'warning'
                        ? isLight
                          ? 'border-[#C2410C] bg-[#FFF7ED]/70'
                          : 'border-[#EA580C] bg-[#C2410C]/10'
                        : isLight
                        ? 'border-[#1D4ED8] bg-[#FAFAF8]'
                        : 'border-[#3B82F6] bg-[#121417]'
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div
                        className={`text-[13px] font-medium flex items-center gap-1.5 ${
                          isLight ? 'text-[#161614]' : 'text-[#F2F2EF]'
                        }`}
                      >
                        {an.severity === 'warning' && (
                          <AlertCircle className="w-3.5 h-3.5 text-[#C2410C] dark:text-[#FB923C] flex-shrink-0" />
                        )}
                        <span>{an.title}</span>
                      </div>
                      <p
                        className={`text-[12px] tabular-nums ${
                          isLight ? 'text-[#5C5B57]' : 'text-[#8E9299]'
                        }`}
                      >
                        {an.detail}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={() => onInvestigate(an.investigate_prompt)}
                      className={`inline-flex items-center gap-1 text-[12px] font-medium px-2.5 py-1 rounded-md border flex-shrink-0 transition-colors disabled:opacity-40 ${
                        isLight
                          ? 'bg-white border-[#E6E5E0] text-[#161614] hover:border-[#161614]/40'
                          : 'bg-[#16181B] border-[#2C3038] text-[#F2F2EF] hover:border-[#4B505C]'
                      }`}
                    >
                      <span>Investigate</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Suggested Starting Questions */}
          {suggestions.length > 0 && (
            <div className="px-5 py-3.5 space-y-1.5">
              <div
                className={`text-[12px] font-medium ${
                  isLight ? 'text-[#6E6D68]' : 'text-[#8E9299]'
                }`}
              >
                Suggested questions
              </div>
              <div className="flex flex-col divide-y divide-transparent">
                {suggestions.map((q, i) => (
                  <button
                    key={i}
                    type="button"
                    disabled={isLoading}
                    onClick={() => onInvestigate(q)}
                    className={`group flex items-center justify-between py-1.5 text-left text-[13px] transition-colors disabled:opacity-40 ${
                      isLight
                        ? 'text-[#161614] hover:text-[#1D4ED8]'
                        : 'text-[#E5E5E0] hover:text-[#60A5FA]'
                    }`}
                  >
                    <span>{q}</span>
                    <ArrowRight className="w-3.5 h-3.5 opacity-35 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all flex-shrink-0 ml-3" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
