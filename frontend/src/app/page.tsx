'use client';

import React, { useState, useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowUp,
  ArrowRight,
  Paperclip,
  Code,
  Download,
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Layers,
  Loader2,
  Play,
} from 'lucide-react';
import { NavigationSidebar, TabType } from '@/components/NavigationSidebar';
import { TopNav } from '@/components/TopNav';
import { WelcomeCard } from '@/components/WelcomeCard';
import { AutoBriefCard } from '@/components/AutoBriefCard';
import { DataWorkspaceView } from '@/components/DataWorkspaceView';
import { DataChart } from '@/components/DataChart';
import { DatasetSummary, Message } from '@/types';
import {
  uploadDataset,
  getCurrentDataset,
  sendChatMessage,
  checkBackendHealth,
  activateTable,
  deleteTable,
  executeRawSql,
} from '@/lib/api';
import { exportMarkdownReport, exportPrintablePdfReport } from '@/lib/exportReport';

export default function Home() {
  const [activeTab, setActiveTab] = useState<TabType>('overview');
  const [dataSection, setDataSection] = useState<'tables' | 'joins'>('tables');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [dataset, setDataset] = useState<DatasetSummary | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [expandedSqlId, setExpandedSqlId] = useState<string | null>(null);
  const [expandedStepsId, setExpandedStepsId] = useState<string | null>(null);
  const [inlineSqlMap, setInlineSqlMap] = useState<Record<string, string>>({});
  const [inlineSqlError, setInlineSqlError] = useState<Record<string, string | null>>({});
  const [runningSqlId, setRunningSqlId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const savedTheme = localStorage.getItem('app-theme') as 'light' | 'dark' | null;
    if (savedTheme) {
      setTheme(savedTheme);
    }
  }, []);

  const toggleTheme = () => {
    const nextTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(nextTheme);
    localStorage.setItem('app-theme', nextTheme);
  };

  useEffect(() => {
    let interval: NodeJS.Timeout;

    async function check() {
      const status = await checkBackendHealth();
      setBackendOnline(status.online);
      setAuthRequired(status.authRequired);
      if (status.online && !dataset) {
        try {
          const current = await getCurrentDataset();
          if (current) {
            setDataset(current);
          }
        } catch {
          // No dataset loaded yet
        }
      }
    }

    check();
    interval = setInterval(check, 4000);
    return () => clearInterval(interval);
  }, [dataset]);

  useEffect(() => {
    if (activeTab === 'overview' && messages.length > 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isLoading, activeTab]);

  const handleFilesUpload = async (files: File[]) => {
    if (!files || files.length === 0) return;
    setIsUploading(true);
    const failedFiles: string[] = [];
    let latestSummary: DatasetSummary | null = null;
    try {
      for (const file of files) {
        try {
          latestSummary = await uploadDataset(file);
          setDataset(latestSummary);
        } catch (err: any) {
          failedFiles.push(`${file.name}: ${err.message || 'Upload failed'}`);
        }
      }

      if (latestSummary) {
        setActiveTab('overview');
      }

      if (failedFiles.length > 0) {
        alert(`Some files could not be uploaded:\n${failedFiles.join('\n')}`);
      }
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSelectTable = async (tableName: string) => {
    try {
      const summary = await activateTable(tableName);
      setDataset(summary);
    } catch (err: any) {
      alert(`Could not switch table: ${err.message}`);
    }
  };

  const handleRemoveTable = async (tableName: string) => {
    try {
      const updated = await deleteTable(tableName);
      setDataset(updated);
      if (!updated) {
        setMessages([]);
      }
    } catch (err: any) {
      alert(`Could not remove table: ${err.message}`);
    }
  };

  const handleLoadSample = async () => {
    const sampleCsv = `Order_ID,Order_Date,Customer_Name,Region,Category,Sub_Category,Sales,Quantity,Discount,Profit
CA-2024-1001,2024-01-15,Alice Smith,West,Technology,Phones,850.50,2,0.1,120.50
CA-2024-1002,2024-01-18,Bob Johnson,East,Furniture,Chairs,420.00,3,0.2,35.00
CA-2024-1003,2024-02-05,Charlie Brown,Central,Office Supplies,Binders,25.40,5,0.0,8.20
CA-2024-1004,2024-02-12,David Lee,West,Technology,Accessories,150.00,1,0.0,45.00
CA-2024-1005,2024-02-28,Emma Wilson,South,Furniture,Tables,780.00,2,0.3,-60.00
CA-2024-1006,2024-03-04,Frank Miller,East,Technology,Machines,1200.00,1,0.1,240.00
CA-2024-1007,2024-03-10,Grace Taylor,West,Office Supplies,Paper,45.60,4,0.0,18.50
CA-2024-1008,2024-03-22,Henry Anderson,South,Technology,Phones,950.00,2,0.0,190.00
CA-2024-1009,2024-04-02,Isabella Thomas,Central,Furniture,Bookcases,320.00,1,0.15,12.00
CA-2024-1010,2024-04-18,Jack Jackson,East,Technology,Accessories,85.00,2,0.0,22.00
CA-2024-1011,2024-05-01,Karen White,West,Furniture,Chairs,610.00,4,0.2,50.00
CA-2024-1012,2024-05-15,Liam Harris,Central,Office Supplies,Storage,180.00,3,0.1,28.00
CA-2024-1013,2024-06-03,Mia Martin,South,Technology,Phones,1100.00,2,0.1,165.00
CA-2024-1014,2024-06-20,Noah Clark,East,Furniture,Furnishings,95.00,5,0.0,30.00
CA-2024-1015,2024-07-08,Olivia Rodriguez,West,Technology,Copiers,1850.00,1,0.2,370.00`;

    const blob = new Blob([sampleCsv], { type: 'text/csv' });
    const sampleFile = new File([blob], 'sales_data.csv', { type: 'text/csv' });
    await handleFilesUpload([sampleFile]);
  };

  const handleLoadMultiTableSample = async () => {
    const salesCsv = `Order_ID,Order_Date,Customer_Name,Region,Category,Sub_Category,Sales,Quantity,Discount,Profit
CA-2024-1001,2024-01-15,Alice Smith,West,Technology,Phones,850.50,2,0.1,120.50
CA-2024-1002,2024-01-18,Bob Johnson,East,Furniture,Chairs,420.00,3,0.2,35.00
CA-2024-1003,2024-02-05,Charlie Brown,Central,Office Supplies,Binders,25.40,5,0.0,8.20
CA-2024-1004,2024-02-12,David Lee,West,Technology,Accessories,150.00,1,0.0,45.00
CA-2024-1005,2024-02-28,Emma Wilson,South,Furniture,Tables,780.00,2,0.3,-60.00
CA-2024-1006,2024-03-04,Frank Miller,East,Technology,Machines,1200.00,1,0.1,240.00
CA-2024-1007,2024-03-10,Grace Taylor,West,Office Supplies,Paper,45.60,4,0.0,18.50
CA-2024-1008,2024-03-22,Henry Anderson,South,Technology,Phones,950.00,2,0.0,190.00
CA-2024-1009,2024-04-02,Isabella Thomas,Central,Furniture,Bookcases,320.00,1,0.15,12.00
CA-2024-1010,2024-04-18,Jack Jackson,East,Technology,Accessories,85.00,2,0.0,22.00
CA-2024-1011,2024-05-01,Karen White,West,Furniture,Chairs,610.00,4,0.2,50.00
CA-2024-1012,2024-05-15,Liam Harris,Central,Office Supplies,Storage,180.00,3,0.1,28.00
CA-2024-1013,2024-06-03,Mia Martin,South,Technology,Phones,1100.00,2,0.1,165.00
CA-2024-1014,2024-06-20,Noah Clark,East,Furniture,Furnishings,95.00,5,0.0,30.00
CA-2024-1015,2024-07-08,Olivia Rodriguez,West,Technology,Copiers,1850.00,1,0.2,370.00`;

    const targetsCsv = `Region,Regional_Manager,Quarterly_Target,Headcount,Office_Location
West,Sophia Martinez,3000.00,14,San Francisco
East,Liam O'Connor,1600.00,10,New York
South,Maya Patel,2500.00,9,Austin
Central,Noah Williams,600.00,6,Chicago`;

    const file1 = new File([new Blob([salesCsv], { type: 'text/csv' })], 'sales_data.csv', {
      type: 'text/csv',
    });
    const file2 = new File([new Blob([targetsCsv], { type: 'text/csv' })], 'region_targets.csv', {
      type: 'text/csv',
    });
    await handleFilesUpload([file1, file2]);
  };

  const handleSendMessage = async (customText?: string) => {
    const text = (customText || input).trim();
    if (!text || isLoading) return;

    if (!dataset) {
      alert('Upload a dataset or load a sample first.');
      return;
    }

    const userMsg: Message = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setIsLoading(true);
    setActiveTab('overview');

    try {
      const history = messages.slice(-4).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const res = await sendChatMessage(dataset.dataset_id, text, history);

      const assistantMsg: Message = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: res.answer,
        sql_query: res.sql_query,
        query_result: res.query_result,
        chart: res.chart,
        steps: res.steps,
        suggestions: res.suggestions,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `error-${Date.now()}`,
          role: 'assistant',
          content: `Request failed: ${err.message || 'Could not reach the backend API.'}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRunInlineSql = async (msgId: string) => {
    const query = (inlineSqlMap[msgId] || '').trim();
    if (!query) return;
    setRunningSqlId(msgId);
    setInlineSqlError((prev) => ({ ...prev, [msgId]: null }));
    try {
      const res = await executeRawSql(query);
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== msgId) return m;
          const updatedChart =
            res.rows.length < 2
              ? undefined
              : m.chart && res.columns.length >= 2
              ? {
                  ...m.chart,
                  x_column: res.columns[0],
                  y_column: res.columns[1],
                  data: res.rows.slice(0, 50),
                }
              : m.chart;
          return {
            ...m,
            sql_query: query,
            query_result: res.rows.slice(0, 100),
            chart: updatedChart,
          };
        })
      );
    } catch (err: any) {
      setInlineSqlError((prev) => ({ ...prev, [msgId]: err.message || 'Query failed' }));
    } finally {
      setRunningSqlId(null);
    }
  };

  const handleDownloadCsv = (data: Record<string, any>[]) => {
    if (!data || data.length === 0) return;
    const headers = Object.keys(data[0]);
    const csvContent = [
      headers.join(','),
      ...data.map((row) =>
        headers
          .map((h) => {
            const val = row[h] === null || row[h] === undefined ? '' : String(row[h]);
            return `"${val.replace(/"/g, '""')}"`;
          })
          .join(',')
      ),
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'query_result.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const isLight = theme === 'light';
  const hasAnalysisMessages = messages.some((m) => m.role === 'user');

  return (
    <div
      className={`flex h-screen overflow-hidden transition-colors ${
        isLight ? 'bg-[#FAFAF8] text-[#161614]' : 'dark bg-[#0E0F11] text-[#F2F2EF]'
      }`}
    >
      <input
        type="file"
        multiple
        ref={fileInputRef}
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          if (files.length > 0) handleFilesUpload(files);
        }}
        accept=".csv,.xlsx,.xls,.parquet"
        className="hidden"
      />

      {/* Focused 2-Item Rail */}
      <NavigationSidebar
        activeTab={activeTab}
        onTabChange={(tab) => {
          if (tab === 'data') setDataSection('tables');
          setActiveTab(tab);
        }}
        dataset={dataset}
        authRequired={authRequired}
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      {/* Main Content Workspace */}
      <div className="flex-1 flex flex-col h-screen min-w-0 overflow-hidden">
        <TopNav
          dataset={dataset}
          isUploading={isUploading}
          onUploadClick={() => fileInputRef.current?.click()}
          onSelectTable={handleSelectTable}
          onRemoveTable={handleRemoveTable}
          onOpenRelationships={() => {
            setDataSection('joins');
            setActiveTab('data');
          }}
          onClearSession={() => setMessages([])}
          onExportPdf={() => exportPrintablePdfReport(dataset, messages)}
          onExportMarkdown={() => exportMarkdownReport(dataset, messages)}
          hasMessages={hasAnalysisMessages}
          theme={theme}
        />

        {backendOnline === false && (
          <div className="bg-[#C2410C] text-white text-[12px] px-6 py-2 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>
              Backend API is unreachable. Start the FastAPI server (<code className="font-mono">run_backend.bat</code>) to query data.
            </span>
          </div>
        )}

        <div className="flex-1 flex flex-col overflow-hidden relative">
          {/* VIEW 1: ANALYSIS NOTEBOOK */}
          {activeTab === 'overview' && (
            <div className="flex-1 flex flex-col h-full overflow-hidden">
              <div className="flex-1 overflow-y-auto px-6 py-8">
                {!dataset ? (
                  <WelcomeCard
                    onLoadSample={handleLoadSample}
                    onLoadMultiTableSample={handleLoadMultiTableSample}
                    onUploadClick={() => fileInputRef.current?.click()}
                    onFilesDropped={handleFilesUpload}
                    isUploading={isUploading}
                    theme={theme}
                  />
                ) : (
                  <div className="max-w-3xl mx-auto space-y-8 pb-6">
                    <AutoBriefCard
                      dataset={dataset}
                      onInvestigate={(prompt) => handleSendMessage(prompt)}
                      isLoading={isLoading}
                      compactDefault={false}
                      theme={theme}
                    />

                    {messages.map((msg) =>
                      msg.role === 'user' ? (
                        <div
                          key={msg.id}
                          className={`pt-6 border-t ${
                            isLight ? 'border-[#E6E5E0]' : 'border-[#22252A]'
                          }`}
                        >
                          <div className="flex items-baseline justify-between gap-4">
                            <h2
                              className={`text-[18px] font-semibold tracking-tight leading-snug ${
                                isLight ? 'text-[#161614]' : 'text-[#F2F2EF]'
                              }`}
                            >
                              {msg.content}
                            </h2>
                            <span
                              className={`text-[11px] tabular-nums flex-shrink-0 ${
                                isLight ? 'text-[#8A8882]' : 'text-[#6B6F76]'
                              }`}
                            >
                              {msg.timestamp}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <article key={msg.id} className="space-y-4">
                          {/* Multi-Step Proof Trail */}
                          {msg.steps && msg.steps.length > 1 && (
                            <div
                              className={`rounded-lg border text-[12px] ${
                                isLight
                                  ? 'bg-[#F3F2EE]/70 border-[#E6E5E0]'
                                  : 'bg-[#121417] border-[#26292E]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedStepsId(expandedStepsId === msg.id ? null : msg.id)
                                }
                                className="w-full px-3.5 py-2 flex items-center justify-between text-left"
                              >
                                <span className="flex items-center gap-2 font-medium">
                                  <Layers className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-[#3B82F6]" />
                                  <span>Investigated across {msg.steps.length} DuckDB queries</span>
                                </span>
                                {expandedStepsId === msg.id ? (
                                  <ChevronDown className="w-3.5 h-3.5 opacity-60" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5 opacity-60" />
                                )}
                              </button>

                              {expandedStepsId === msg.id && (
                                <div
                                  className={`px-3.5 pb-3 pt-2 border-t space-y-3 ${
                                    isLight ? 'border-[#E6E5E0]' : 'border-[#26292E]'
                                  }`}
                                >
                                  {msg.steps.map((step) => (
                                    <div key={step.step_number} className="space-y-1">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="font-medium">
                                          {step.step_number}. {step.title}
                                        </span>
                                        <span className="text-[11px] tabular-nums opacity-65">
                                          {step.row_count.toLocaleString()} rows
                                        </span>
                                      </div>
                                      <pre
                                        className={`p-2.5 rounded-md font-mono text-[11px] overflow-x-auto whitespace-pre-wrap border ${
                                          isLight
                                            ? 'bg-white border-[#E6E5E0] text-[#161614]'
                                            : 'bg-[#0E0F11] border-[#22252A] text-[#D1D5DB]'
                                        }`}
                                      >
                                        {step.sql_query}
                                      </pre>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          {/* Single-Value / Extrema Result Strip (no chart clutter) */}
                          {!msg.chart && msg.query_result && msg.query_result.length === 1 && (
                            <div
                              className={`rounded-lg border px-4 py-3 ${
                                isLight
                                  ? 'bg-white border-[#E6E5E0]'
                                  : 'bg-[#16181B] border-[#26292E]'
                              }`}
                            >
                              <div className="flex flex-wrap items-baseline gap-x-8 gap-y-3">
                                {Object.entries(msg.query_result[0]).map(([col, val]) => {
                                  const displayVal =
                                    val === null || val === undefined
                                      ? '—'
                                      : typeof val === 'number'
                                      ? val.toLocaleString(undefined, { maximumFractionDigits: 4 })
                                      : String(val);
                                  return (
                                    <div key={col} className="min-w-0">
                                      <div
                                        className={`text-[11px] font-medium tracking-wide ${
                                          isLight ? 'text-[#6E6D68]' : 'text-[#8E9299]'
                                        }`}
                                      >
                                        {col.replace(/_/g, ' ')}
                                      </div>
                                      <div
                                        className={`mt-0.5 text-[18px] font-semibold tracking-tight tabular-nums ${
                                          isLight ? 'text-[#161614]' : 'text-[#F2F2EF]'
                                        }`}
                                      >
                                        {displayVal}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* Grounded Analytical Narrative */}
                          <div
                            className={`analyst-prose text-[14px] ${
                              isLight ? 'text-[#262623]' : 'text-[#E2E4E9]'
                            }`}
                          >
                            <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                          </div>

                          {/* Visual Chart */}
                          {msg.chart && <DataChart chart={msg.chart} theme={theme} />}

                          {/* Evidence Footer + Inline Editable SQL Runner */}
                          {(msg.sql_query || (msg.query_result && msg.query_result.length > 0)) && (
                            <div className="space-y-2 pt-1">
                              <div
                                className={`flex flex-wrap items-center gap-4 text-[12px] ${
                                  isLight ? 'text-[#6E6D68]' : 'text-[#8E9299]'
                                }`}
                              >
                                {msg.sql_query && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (expandedSqlId === msg.id) {
                                        setExpandedSqlId(null);
                                      } else {
                                        setInlineSqlMap((prev) => ({
                                          ...prev,
                                          [msg.id]: prev[msg.id] ?? msg.sql_query!,
                                        }));
                                        setExpandedSqlId(msg.id);
                                      }
                                    }}
                                    className={`inline-flex items-center gap-1.5 font-medium transition-colors ${
                                      isLight ? 'hover:text-[#161614]' : 'hover:text-[#F2F2EF]'
                                    }`}
                                  >
                                    <Code className="w-3.5 h-3.5" />
                                    <span>{expandedSqlId === msg.id ? 'Hide SQL' : 'View / Edit SQL'}</span>
                                  </button>
                                )}

                                {msg.query_result && msg.query_result.length > 0 && (
                                  <>
                                    <span className="tabular-nums opacity-75">
                                      {msg.query_result.length.toLocaleString()}{' '}
                                      {msg.query_result.length === 1 ? 'row' : 'rows'} returned
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => handleDownloadCsv(msg.query_result!)}
                                      className={`inline-flex items-center gap-1.5 font-medium transition-colors ${
                                        isLight ? 'hover:text-[#161614]' : 'hover:text-[#F2F2EF]'
                                      }`}
                                    >
                                      <Download className="w-3.5 h-3.5" />
                                      <span>Export CSV</span>
                                    </button>
                                  </>
                                )}
                              </div>

                              {expandedSqlId === msg.id && msg.sql_query && (
                                <div
                                  className={`rounded-lg border overflow-hidden ${
                                    isLight ? 'border-[#DCDAD3] bg-[#161614]' : 'border-[#26292E] bg-[#0B0C0E]'
                                  }`}
                                >
                                  <textarea
                                    value={inlineSqlMap[msg.id] ?? msg.sql_query}
                                    onChange={(e) =>
                                      setInlineSqlMap((prev) => ({ ...prev, [msg.id]: e.target.value }))
                                    }
                                    rows={4}
                                    className="w-full p-3.5 bg-transparent text-[#ECECE8] font-mono text-[12px] leading-relaxed resize-y focus:outline-none"
                                  />
                                  <div className="px-3.5 py-2 border-t border-white/10 flex items-center justify-between gap-2">
                                    <span className="text-[11px] text-[#FB923C] font-mono truncate">
                                      {inlineSqlError[msg.id] || ''}
                                    </span>
                                    <button
                                      type="button"
                                      disabled={runningSqlId === msg.id}
                                      onClick={() => handleRunInlineSql(msg.id)}
                                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#F2F2EF] hover:bg-white text-[#0E0F11] text-[11px] font-medium disabled:opacity-40 flex-shrink-0"
                                    >
                                      <Play className="w-3 h-3 fill-current" />
                                      <span>{runningSqlId === msg.id ? 'Running...' : 'Re-run SQL'}</span>
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Follow-up Prompts */}
                          {msg.suggestions && msg.suggestions.length > 0 && (
                            <div
                              className={`pt-3 border-t space-y-1 ${
                                isLight ? 'border-[#EFEEE9]' : 'border-[#1E2025]'
                              }`}
                            >
                              {msg.suggestions.map((sug, i) => (
                                <button
                                  key={i}
                                  type="button"
                                  onClick={() => handleSendMessage(sug)}
                                  disabled={isLoading}
                                  className={`group flex items-center gap-2 py-1 text-left text-[13px] transition-colors disabled:opacity-40 ${
                                    isLight
                                      ? 'text-[#5C5B57] hover:text-[#1D4ED8]'
                                      : 'text-[#8E9299] hover:text-[#60A5FA]'
                                  }`}
                                >
                                  <ArrowRight className="w-3.5 h-3.5 opacity-45 group-hover:opacity-100 flex-shrink-0" />
                                  <span>{sug}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </article>
                      )
                    )}

                    {isLoading && (
                      <div
                        className={`flex items-center gap-2.5 text-[13px] py-2 ${
                          isLight ? 'text-[#6E6D68]' : 'text-[#8E9299]'
                        }`}
                      >
                        <Loader2 className="w-4 h-4 animate-spin text-[#1D4ED8] dark:text-[#3B82F6]" />
                        <span>Planning queries, executing in DuckDB, and grounding findings...</span>
                      </div>
                    )}

                    <div ref={messagesEndRef} />
                  </div>
                )}
              </div>

              {/* Clean Prompt Composer */}
              <div
                className={`px-6 py-4 border-t ${
                  isLight ? 'bg-[#FAFAF8] border-[#E6E5E0]' : 'bg-[#0E0F11] border-[#22252A]'
                }`}
              >
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSendMessage();
                  }}
                  className={`max-w-3xl mx-auto flex items-center gap-2 rounded-xl px-3 py-1.5 border transition-colors ${
                    isLight
                      ? 'bg-white border-[#DCDAD3] focus-within:border-[#161614]'
                      : 'bg-[#16181B] border-[#2A2E35] focus-within:border-[#6B6F76]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className={`p-1.5 transition-colors ${
                      isLight
                        ? 'text-[#8A8882] hover:text-[#161614]'
                        : 'text-[#6B6F76] hover:text-[#F2F2EF]'
                    }`}
                    title="Upload files"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>

                  <input
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    disabled={isLoading || !dataset}
                    placeholder={
                      !dataset
                        ? 'Upload data above to begin investigating...'
                        : (dataset.loaded_tables?.length || 1) > 1
                        ? `Ask a "why", comparison, or join question across all ${dataset.loaded_tables?.length} tables...`
                        : `Ask a question about ${dataset.table_name || dataset.filename}...`
                    }
                    className={`flex-1 bg-transparent px-1.5 py-2 text-[14px] focus:outline-none ${
                      isLight
                        ? 'text-[#161614] placeholder:text-[#8A8882]'
                        : 'text-[#F2F2EF] placeholder:text-[#6B6F76]'
                    }`}
                  />

                  <button
                    type="submit"
                    disabled={isLoading || !input.trim() || !dataset}
                    className={`p-2 rounded-lg transition-colors disabled:opacity-30 flex-shrink-0 ${
                      isLight
                        ? 'bg-[#161614] hover:bg-[#2C2C29] text-[#FAFAF8]'
                        : 'bg-[#F2F2EF] hover:bg-white text-[#0E0F11]'
                    }`}
                    title="Run analysis"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* VIEW 2: UNIFIED DATA & JOINS INSPECTOR */}
          {activeTab === 'data' && (
            <DataWorkspaceView
              dataset={dataset}
              initialSection={dataSection}
              onActivateTable={handleSelectTable}
              onDatasetUpdated={(updated) => setDataset(updated)}
              onAskJoinInAnalysis={(prompt) => handleSendMessage(prompt)}
              theme={theme}
            />
          )}
        </div>
      </div>
    </div>
  );
}
