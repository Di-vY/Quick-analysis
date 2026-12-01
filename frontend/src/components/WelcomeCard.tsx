'use client';

import React, { useState } from 'react';
import { Upload, ArrowUpRight, Loader2 } from 'lucide-react';

interface WelcomeCardProps {
  onLoadSample: () => void;
  onLoadMultiTableSample?: () => void;
  onUploadClick: () => void;
  onFilesDropped?: (files: File[]) => void;
  isUploading: boolean;
  theme: 'light' | 'dark';
}

export const WelcomeCard: React.FC<WelcomeCardProps> = ({
  onLoadSample,
  onLoadMultiTableSample,
  onUploadClick,
  onFilesDropped,
  isUploading,
  theme,
}) => {
  const isLight = theme === 'light';
  const [isDragging, setIsDragging] = useState(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (isUploading) return;
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0 && onFilesDropped) {
      onFilesDropped(files);
    }
  };

  return (
    <div className="max-w-2xl w-full mx-auto pt-12 pb-16 px-2 space-y-8">
      {/* Editorial Headline — Direct, Human, Zero Marketing Fluff */}
      <div className="space-y-3">
        <h2
          className={`text-[28px] leading-[1.2] font-semibold tracking-tight ${
            isLight ? 'text-[#161614]' : 'text-[#F2F2EF]'
          }`}
        >
          Ask your data why, not just what.
        </h2>
        <p
          className={`text-[15px] leading-relaxed max-w-xl ${
            isLight ? 'text-[#5C5B57]' : 'text-[#A0A3A9]'
          }`}
        >
          Upload one or more CSV, Excel, or Parquet files. Quick Analysis profiles anomalies right away,
          plans multi-step DuckDB queries, and writes grounded answers backed by exact numbers.
        </p>
      </div>

      {/* Tactile Upload Surface */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        onClick={() => !isUploading && onUploadClick()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !isUploading) onUploadClick();
        }}
        className={`rounded-xl border border-dashed p-8 transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
          isDragging
            ? isLight
              ? 'border-[#1D4ED8] bg-[#EFF6FF]/60'
              : 'border-[#3B82F6] bg-[#1D4ED8]/10'
            : isLight
            ? 'border-[#D5D3CC] bg-white hover:border-[#161614]/40'
            : 'border-[#2E323A] bg-[#16181B] hover:border-[#4B505C]'
        }`}
      >
        <div className="space-y-1">
          <div
            className={`text-[14px] font-medium flex items-center gap-2 ${
              isLight ? 'text-[#161614]' : 'text-[#F2F2EF]'
            }`}
          >
            {isUploading ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#1D4ED8]" />
            ) : (
              <Upload className="w-4 h-4 opacity-75" />
            )}
            <span>{isUploading ? 'Ingesting and profiling tables...' : 'Drop files here or click to browse'}</span>
          </div>
          <p className={`text-[12px] ${isLight ? 'text-[#8A8882]' : 'text-[#6B6F76]'}`}>
            Supports .csv, .xlsx, .xls, and .parquet · Up to 25 tables per workspace (50 MB each)
          </p>
        </div>

        <span
          className={`inline-flex items-center justify-center px-4 py-2 rounded-lg text-[13px] font-medium flex-shrink-0 ${
            isLight
              ? 'bg-[#161614] text-[#FAFAF8]'
              : 'bg-[#F2F2EF] text-[#0E0F11]'
          }`}
        >
          Select files
        </span>
      </div>

      {/* Quiet Sample Starting Points */}
      <div
        className={`pt-4 border-t flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px] ${
          isLight ? 'border-[#E6E5E0] text-[#5C5B57]' : 'border-[#22252A] text-[#A0A3A9]'
        }`}
      >
        <span className={isLight ? 'text-[#8A8882]' : 'text-[#6B6F76]'}>Or start with sample data:</span>
        <button
          type="button"
          onClick={onLoadSample}
          disabled={isUploading}
          className={`inline-flex items-center gap-1 font-medium hover:underline underline-offset-4 disabled:opacity-50 ${
            isLight ? 'text-[#161614]' : 'text-[#F2F2EF]'
          }`}
        >
          <span>Retail sales (1 table)</span>
          <ArrowUpRight className="w-3.5 h-3.5 opacity-60" />
        </button>

        {onLoadMultiTableSample && (
          <button
            type="button"
            onClick={onLoadMultiTableSample}
            disabled={isUploading}
            className={`inline-flex items-center gap-1 font-medium hover:underline underline-offset-4 disabled:opacity-50 ${
              isLight ? 'text-[#1D4ED8]' : 'text-[#60A5FA]'
            }`}
          >
            <span>Sales + Regional targets (2-table join)</span>
            <ArrowUpRight className="w-3.5 h-3.5 opacity-70" />
          </button>
        )}
      </div>
    </div>
  );
};
