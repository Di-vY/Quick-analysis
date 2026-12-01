'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { Database, Search, Download, RefreshCw, Check } from 'lucide-react';
import { DatasetSummary } from '@/types';
import { getTablePreview } from '@/lib/api';

interface DataExplorerViewProps {
  dataset: DatasetSummary | null;
  onActivateTable?: (tableName: string) => void;
  theme: 'light' | 'dark';
}

export const DataExplorerView: React.FC<DataExplorerViewProps> = ({
  dataset,
  onActivateTable,
  theme,
}) => {
  const isLight = theme === 'light';
  const loadedTables = dataset?.loaded_tables || [];
  const activeTableName = dataset?.table_name || dataset?.dataset_id || '';

  const [selectedTable, setSelectedTable] = useState<string>(activeTableName);
  const [rowLimit, setRowLimit] = useState<number>(50);
  const [viewedDataset, setViewedDataset] = useState<DatasetSummary | null>(dataset);
  const [isLoadingTable, setIsLoadingTable] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [rowFilter, setRowFilter] = useState('');
  const [activeTab, setActiveTab] = useState<'columns' | 'preview'>('preview');

  useEffect(() => {
    if (activeTableName && !loadedTables.some((t) => t.table_name === selectedTable)) {
      setSelectedTable(activeTableName);
    } else if (!selectedTable && activeTableName) {
      setSelectedTable(activeTableName);
    }
  }, [activeTableName, loadedTables, selectedTable]);

  useEffect(() => {
    if (!selectedTable) {
      setViewedDataset(dataset);
      return;
    }
    let cancelled = false;

    async function fetchPreview() {
      setIsLoadingTable(true);
      try {
        const res = await getTablePreview(selectedTable, rowLimit);
        if (!cancelled) setViewedDataset(res);
      } catch {
        if (!cancelled) setViewedDataset(dataset);
      } finally {
        if (!cancelled) setIsLoadingTable(false);
      }
    }

    fetchPreview();
    return () => {
      cancelled = true;
    };
  }, [selectedTable, rowLimit, dataset]);

  const current = viewedDataset || dataset;

  const filteredRows = useMemo(() => {
    if (!current?.preview_rows) return [];
    const q = rowFilter.trim().toLowerCase();
    if (!q) return current.preview_rows;
    return current.preview_rows.filter((row) =>
      Object.values(row).some((val) => val !== null && String(val).toLowerCase().includes(q))
    );
  }, [current, rowFilter]);

  if (!dataset || !current) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
        <Database className="w-7 h-7 opacity-35 mb-3" />
        <h3 className="text-[15px] font-semibold">No tables loaded</h3>
        <p className={`text-[13px] mt-1 max-w-sm ${isLight ? 'text-[#6E6D68]' : 'text-[#8E9299]'}`}>
          Upload a CSV, Excel, or Parquet file from the top bar to inspect its rows and column schema.
        </p>
      </div>
    );
  }

  const isViewingActive = (current.table_name || current.dataset_id) === activeTableName;
  const filteredColumns = current.columns.filter((c) =>
    c.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleExportCsv = () => {
    if (!filteredRows.length) return;
    const headers = current.columns.map((c) => c.name);
    const rows = filteredRows.map((row) =>
      headers
        .map((h) => {
          const val = row[h] === null || row[h] === undefined ? '' : String(row[h]);
          return `"${val.replace(/"/g, '""')}"`;
        })
        .join(',')
    );
    const blob = new Blob([[headers.join(','), ...rows].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${current.filename.replace(/\.[^/.]+$/, '')}_preview.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden space-y-4">
      {/* Header + Table Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-[16px] font-semibold tracking-tight font-mono">
            {current.table_name || current.filename}
          </h3>
          <p className={`text-[12px] tabular-nums mt-0.5 ${isLight ? 'text-[#6E6D68]' : 'text-[#8E9299]'}`}>
            {current.filename} · {current.row_count.toLocaleString()} rows · {current.column_count} columns
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {loadedTables.length > 1 && (
            <select
              value={selectedTable}
              onChange={(e) => setSelectedTable(e.target.value)}
              className={`px-3 py-1.5 rounded-lg border font-mono text-[12px] focus:outline-none ${
                isLight
                  ? 'bg-white border-[#E6E5E0] text-[#161614]'
                  : 'bg-[#16181B] border-[#26292E] text-[#F2F2EF]'
              }`}
            >
              {loadedTables.map((t) => (
                <option key={t.table_name} value={t.table_name}>
                  {t.table_name} ({t.row_count.toLocaleString()} rows)
                </option>
              ))}
            </select>
          )}

          {activeTab === 'preview' && (
            <select
              value={rowLimit}
              onChange={(e) => setRowLimit(Number(e.target.value))}
              className={`px-2.5 py-1.5 rounded-lg border text-[12px] focus:outline-none ${
                isLight
                  ? 'bg-white border-[#E6E5E0] text-[#5C5B57]'
                  : 'bg-[#16181B] border-[#26292E] text-[#A0A3A9]'
              }`}
            >
              <option value={25}>25 rows</option>
              <option value={50}>50 rows</option>
              <option value={100}>100 rows</option>
              <option value={200}>200 rows</option>
            </select>
          )}

          {!isViewingActive && onActivateTable && (
            <button
              type="button"
              onClick={() => onActivateTable(selectedTable)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors ${
                isLight
                  ? 'bg-[#161614] hover:bg-[#2C2C29] text-[#FAFAF8]'
                  : 'bg-[#F2F2EF] hover:bg-white text-[#0E0F11]'
              }`}
            >
              <Check className="w-3.5 h-3.5" />
              <span>Set focus</span>
            </button>
          )}

          <button
            onClick={handleExportCsv}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[12px] font-medium transition-colors ${
              isLight
                ? 'bg-white border-[#E6E5E0] text-[#5C5B57] hover:text-[#161614]'
                : 'bg-[#16181B] border-[#26292E] text-[#A0A3A9] hover:text-[#F2F2EF]'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Sub-Tabs + Search */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 border-b pb-2 ${
          isLight ? 'border-[#E6E5E0]' : 'border-[#22252A]'
        }`}
      >
        <div className="flex items-center gap-5 text-[13px]">
          <button
            onClick={() => setActiveTab('preview')}
            className={`pb-1.5 border-b-2 font-medium transition-colors ${
              activeTab === 'preview'
                ? isLight
                  ? 'border-[#161614] text-[#161614]'
                  : 'border-[#F2F2EF] text-[#F2F2EF]'
                : 'border-transparent opacity-60 hover:opacity-100'
            }`}
          >
            Rows ({filteredRows.length})
          </button>
          <button
            onClick={() => setActiveTab('columns')}
            className={`pb-1.5 border-b-2 font-medium transition-colors ${
              activeTab === 'columns'
                ? isLight
                  ? 'border-[#161614] text-[#161614]'
                  : 'border-[#F2F2EF] text-[#F2F2EF]'
                : 'border-transparent opacity-60 hover:opacity-100'
            }`}
          >
            Columns ({current.column_count})
          </button>
        </div>

        <div className="relative w-52">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 opacity-45" />
          <input
            type="text"
            value={activeTab === 'preview' ? rowFilter : searchQuery}
            onChange={(e) =>
              activeTab === 'preview' ? setRowFilter(e.target.value) : setSearchQuery(e.target.value)
            }
            placeholder={activeTab === 'preview' ? 'Filter visible rows...' : 'Filter columns...'}
            className={`w-full pl-8 pr-2.5 py-1 rounded-lg border text-[12px] focus:outline-none ${
              isLight
                ? 'bg-white border-[#E6E5E0] text-[#161614]'
                : 'bg-[#16181B] border-[#26292E] text-[#F2F2EF]'
            }`}
          />
        </div>
      </div>

      {/* Content */}
      <div
        className={`flex-1 overflow-auto rounded-xl border ${
          isLight ? 'bg-white border-[#E6E5E0]' : 'bg-[#16181B] border-[#26292E]'
        }`}
      >
        {isLoadingTable ? (
          <div className="h-48 flex items-center justify-center gap-2 text-[13px] opacity-60">
            <RefreshCw className="w-4 h-4 animate-spin" />
            <span>Loading {selectedTable}...</span>
          </div>
        ) : activeTab === 'preview' ? (
          <div className="min-w-full overflow-x-auto">
            <table className="w-full text-left text-[12px] tabular-nums">
              <thead
                className={`sticky top-0 z-10 border-b ${
                  isLight
                    ? 'bg-[#F3F2EE] border-[#E6E5E0] text-[#161614]'
                    : 'bg-[#121417] border-[#26292E] text-[#F2F2EF]'
                }`}
              >
                <tr>
                  <th className="px-4 py-2.5 w-10 font-normal opacity-50">#</th>
                  {current.columns.map((col) => (
                    <th key={col.name} className="px-4 py-2.5 whitespace-nowrap">
                      <div className="font-medium font-mono">{col.name}</div>
                      <div className="text-[10px] font-mono font-normal opacity-55">{col.data_type}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody
                className={`divide-y font-mono ${
                  isLight ? 'divide-[#EFEEE9]' : 'divide-[#22252A]'
                }`}
              >
                {filteredRows.map((row, idx) => (
                  <tr
                    key={idx}
                    className={isLight ? 'hover:bg-[#FAFAF8]' : 'hover:bg-white/[0.02]'}
                  >
                    <td className="px-4 py-2 opacity-45">{idx + 1}</td>
                    {current.columns.map((col) => (
                      <td key={col.name} className="px-4 py-2 whitespace-nowrap">
                        {row[col.name] === null ? (
                          <span className="opacity-35 italic">null</span>
                        ) : (
                          String(row[col.name])
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-4">
            <table className="w-full text-left text-[13px] tabular-nums">
              <thead
                className={`border-b text-[12px] ${
                  isLight ? 'border-[#E6E5E0] text-[#6E6D68]' : 'border-[#26292E] text-[#8E9299]'
                }`}
              >
                <tr>
                  <th className="py-2 pr-4 font-medium">Column</th>
                  <th className="py-2 pr-4 font-medium">Type</th>
                  <th className="py-2 pr-4 font-medium">Nulls</th>
                  <th className="py-2 font-medium">Sample values</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${isLight ? 'divide-[#EFEEE9]' : 'divide-[#22252A]'}`}>
                {filteredColumns.map((col) => (
                  <tr key={col.name}>
                    <td className="py-2.5 pr-4 font-mono font-medium">{col.name}</td>
                    <td className="py-2.5 pr-4 font-mono text-[12px] opacity-65">{col.data_type}</td>
                    <td className="py-2.5 pr-4 font-mono text-[12px]">
                      {col.null_count > 0 ? (
                        <span className="text-[#C2410C] dark:text-[#FB923C]">
                          {col.null_count.toLocaleString()}
                        </span>
                      ) : (
                        <span className="opacity-50">0</span>
                      )}
                    </td>
                    <td className="py-2.5 font-mono text-[12px] opacity-70 truncate max-w-md">
                      {col.sample_values?.slice(0, 3).join(', ') || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
