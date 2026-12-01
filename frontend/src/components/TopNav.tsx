'use client';

import React from 'react';
import {
  Upload,
  FileDown,
  Printer,
  Plus,
  X,
  ArrowRight,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import { DatasetSummary } from '@/types';

interface TopNavProps {
  dataset: DatasetSummary | null;
  isUploading: boolean;
  onUploadClick: () => void;
  onSelectTable?: (tableName: string) => void;
  onRemoveTable?: (tableName: string) => void;
  onOpenRelationships?: () => void;
  onClearSession?: () => void;
  onExportPdf?: () => void;
  onExportMarkdown?: () => void;
  hasMessages?: boolean;
  theme: 'light' | 'dark';
}

export const TopNav: React.FC<TopNavProps> = ({
  dataset,
  isUploading,
  onUploadClick,
  onSelectTable,
  onRemoveTable,
  onOpenRelationships,
  onClearSession,
  onExportPdf,
  onExportMarkdown,
  hasMessages,
  theme,
}) => {
  const isLight = theme === 'light';
  const loadedTables = dataset?.loaded_tables || [];
  const relationships = dataset?.relationships || [];
  const confirmedRels = relationships.filter((r) => r.status === 'confirmed');
  const suggestedRels = relationships.filter((r) => r.status === 'suggested');
  const totalRows = loadedTables.reduce((acc, t) => acc + t.row_count, 0);

  return (
    <div className="z-20">
      <header
        className={`h-14 px-6 flex items-center justify-between border-b transition-colors ${
          isLight
            ? 'bg-[#FAFAF8] border-[#E6E5E0]'
            : 'bg-[#0E0F11] border-[#22252A]'
        }`}
      >
        {/* Left: Quiet Context Summary */}
        <div className="flex items-center gap-3 min-w-0">
          <h1
            className={`text-[14px] font-semibold tracking-tight truncate ${
              isLight ? 'text-[#161614]' : 'text-[#F2F2EF]'
            }`}
          >
            {!dataset
              ? 'New Investigation'
              : loadedTables.length > 1
              ? `${loadedTables.length} tables · ${totalRows.toLocaleString()} rows`
              : `${dataset.filename} · ${dataset.row_count.toLocaleString()} rows`}
          </h1>

          {loadedTables.length >= 2 && onOpenRelationships && (
            <button
              type="button"
              onClick={onOpenRelationships}
              className={`hidden md:inline-flex items-center gap-1.5 text-[12px] px-2.5 py-1 rounded-md border transition-colors ${
                isLight
                  ? 'border-[#E6E5E0] bg-white text-[#5C5B57] hover:text-[#161614] hover:border-[#CFCBC4]'
                  : 'border-[#26292E] bg-[#16181B] text-[#A0A3A9] hover:text-[#F2F2EF] hover:border-[#3A3E47]'
              }`}
              title="Inspect or edit table relationships"
            >
              <span className="tabular-nums">
                {confirmedRels.length} join{confirmedRels.length === 1 ? '' : 's'}
              </span>
              {suggestedRels.length > 0 && (
                <span className="text-[#C2410C] dark:text-[#FB923C] font-medium tabular-nums">
                  · {suggestedRels.length} to review
                </span>
              )}
              <ArrowRight className="w-3 h-3 opacity-60" />
            </button>
          )}
        </div>

        {/* Right: Minimal Actions */}
        <div className="flex items-center gap-2">
          {hasMessages && onClearSession && (
            <button
              onClick={onClearSession}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[12px] font-medium border transition-colors ${
                isLight
                  ? 'bg-white border-[#E6E5E0] text-[#5C5B57] hover:text-[#161614] hover:border-[#CFCBC4]'
                  : 'bg-[#16181B] border-[#26292E] text-[#A0A3A9] hover:text-[#F2F2EF] hover:border-[#3A3E47]'
              }`}
              title="Clear investigation thread"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          )}

          {hasMessages && onExportPdf && (
            <button
              onClick={onExportPdf}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[12px] font-medium border transition-colors ${
                isLight
                  ? 'bg-white border-[#E6E5E0] text-[#5C5B57] hover:text-[#161614] hover:border-[#CFCBC4]'
                  : 'bg-[#16181B] border-[#26292E] text-[#A0A3A9] hover:text-[#F2F2EF] hover:border-[#3A3E47]'
              }`}
              title="Print or save memo as PDF"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>
          )}

          {hasMessages && onExportMarkdown && (
            <button
              onClick={onExportMarkdown}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[12px] font-medium border transition-colors ${
                isLight
                  ? 'bg-white border-[#E6E5E0] text-[#5C5B57] hover:text-[#161614] hover:border-[#CFCBC4]'
                  : 'bg-[#16181B] border-[#26292E] text-[#A0A3A9] hover:text-[#F2F2EF] hover:border-[#3A3E47]'
              }`}
              title="Download Markdown memo"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>.md</span>
            </button>
          )}

          <button
            onClick={onUploadClick}
            disabled={isUploading}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors disabled:opacity-50 ${
              isLight
                ? 'bg-[#161614] hover:bg-[#2C2C29] text-[#FAFAF8]'
                : 'bg-[#F2F2EF] hover:bg-white text-[#0E0F11]'
            }`}
          >
            {isUploading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            <span>{loadedTables.length > 0 ? 'Add Data' : 'Upload Data'}</span>
          </button>
        </div>
      </header>

      {/* Compact Loaded Tables Strip */}
      {loadedTables.length > 0 && (
        <div
          className={`px-6 py-2 border-b flex items-center gap-1.5 overflow-x-auto text-[12px] ${
            isLight
              ? 'bg-[#F3F2EE]/70 border-[#E6E5E0]'
              : 'bg-[#121417]/80 border-[#22252A]'
          }`}
        >
          <span
            className={`text-[11px] font-medium mr-1 flex-shrink-0 ${
              isLight ? 'text-[#8A8882]' : 'text-[#6B6F76]'
            }`}
          >
            Tables
          </span>

          {loadedTables.map((tbl) => {
            const isActive =
              dataset?.table_name === tbl.table_name ||
              dataset?.dataset_id === tbl.table_name;
            return (
              <div
                key={tbl.table_name}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border font-mono text-[11px] flex-shrink-0 transition-colors ${
                  isActive
                    ? isLight
                      ? 'bg-white border-[#1D4ED8]/40 text-[#1D4ED8] font-medium'
                      : 'bg-[#1D2025] border-[#3B82F6]/50 text-[#60A5FA] font-medium'
                    : isLight
                    ? 'bg-transparent border-transparent text-[#5C5B57] hover:bg-white hover:border-[#E6E5E0]'
                    : 'bg-transparent border-transparent text-[#8E9299] hover:bg-[#16181B] hover:border-[#26292E]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectTable && onSelectTable(tbl.table_name)}
                  className="flex items-center gap-1.5 text-left"
                  title={`Set ${tbl.table_name} (${tbl.filename}) as active focus table`}
                >
                  <span>{tbl.table_name}</span>
                  <span className="tabular-nums opacity-60">{tbl.row_count.toLocaleString()}</span>
                </button>
                {onRemoveTable && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveTable(tbl.table_name);
                    }}
                    className="opacity-45 hover:opacity-100 hover:text-[#C2410C] transition-opacity"
                    title={`Remove ${tbl.table_name}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={onUploadClick}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] flex-shrink-0 transition-colors ${
              isLight
                ? 'text-[#8A8882] hover:text-[#161614]'
                : 'text-[#6B6F76] hover:text-[#F2F2EF]'
            }`}
            title="Upload additional tables"
          >
            <Plus className="w-3 h-3" />
            <span>Add</span>
          </button>
        </div>
      )}
    </div>
  );
};
