'use client';

import React, { useState, useMemo } from 'react';
import {
  Check,
  X,
  Pencil,
  Trash2,
  Plus,
  RefreshCw,
  PauseCircle,
  Network,
  List,
  Play,
} from 'lucide-react';
import { DatasetSummary, RelationshipItem } from '@/types';
import { RelationshipGraph } from '@/components/RelationshipGraph';
import {
  createRelationship,
  updateRelationship,
  deleteRelationship,
  aiScanRelationships,
} from '@/lib/api';

interface RelationshipsViewProps {
  dataset: DatasetSummary | null;
  onDatasetUpdated: (updated: DatasetSummary) => void;
  onTestJoinInSql: (sql: string) => void;
  theme: 'light' | 'dark';
}

export const RelationshipsView: React.FC<RelationshipsViewProps> = ({
  dataset,
  onDatasetUpdated,
  onTestJoinInSql,
  theme,
}) => {
  const isLight = theme === 'light';
  const loadedTables = dataset?.loaded_tables || [];
  const relationships = dataset?.relationships || [];

  const [viewMode, setViewMode] = useState<'diagram' | 'list'>('diagram');
  const [tableFilter, setTableFilter] = useState<string>('all');
  const [isAdding, setIsAdding] = useState(false);

  const [newLeftTable, setNewLeftTable] = useState(loadedTables[0]?.table_name || '');
  const [newLeftCol, setNewLeftCol] = useState(loadedTables[0]?.columns[0] || '');
  const [newRightTable, setNewRightTable] = useState(loadedTables[1]?.table_name || loadedTables[0]?.table_name || '');
  const [newRightCol, setNewRightCol] = useState(loadedTables[1]?.columns[0] || '');
  const [newJoinType, setNewJoinType] = useState<'INNER' | 'LEFT' | 'RIGHT' | 'FULL'>('INNER');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLeftTable, setEditLeftTable] = useState('');
  const [editLeftCol, setEditLeftCol] = useState('');
  const [editRightTable, setEditRightTable] = useState('');
  const [editRightCol, setEditRightCol] = useState('');
  const [editJoinType, setEditJoinType] = useState('INNER');

  const [busyId, setBusyId] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const getColsForTable = (tableName: string): string[] => {
    return loadedTables.find((t) => t.table_name === tableName)?.columns || [];
  };

  const filteredRels = useMemo(() => {
    if (tableFilter === 'all') return relationships;
    return relationships.filter(
      (r) => r.left_table === tableFilter || r.right_table === tableFilter
    );
  }, [relationships, tableFilter]);

  const confirmed = filteredRels.filter((r) => r.status === 'confirmed');
  const suggested = filteredRels.filter((r) => r.status === 'suggested');

  if (!dataset || loadedTables.length < 2) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
        <p className="text-[14px] font-medium">Upload at least 2 tables to inspect joins</p>
        <p className={`text-[13px] mt-1 max-w-md ${isLight ? 'text-[#6E6D68]' : 'text-[#8E9299]'}`}>
          Quick Analysis detects verified keys automatically and flags similar data across differently named columns without auto-joining them.
        </p>
      </div>
    );
  }

  const openAddForm = () => {
    const t0 = loadedTables[0];
    const t1 = loadedTables[1] || loadedTables[0];
    setNewLeftTable(t0.table_name);
    setNewLeftCol(t0.columns[0] || '');
    setNewRightTable(t1.table_name);
    setNewRightCol(t1.columns[0] || '');
    setNewJoinType('INNER');
    setErrorMsg(null);
    setIsAdding(true);
  };

  const handleAddRelationship = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBusyId('add');
    try {
      const updated = await createRelationship({
        left_table: newLeftTable,
        left_col: newLeftCol,
        right_table: newRightTable,
        right_col: newRightCol,
        join_type: newJoinType,
        status: 'confirmed',
      });
      onDatasetUpdated(updated);
      setIsAdding(false);
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not add relationship');
    } finally {
      setBusyId(null);
    }
  };

  const startEditing = (rel: RelationshipItem) => {
    setEditingId(rel.id);
    setEditLeftTable(rel.left_table);
    setEditLeftCol(rel.left_col);
    setEditRightTable(rel.right_table);
    setEditRightCol(rel.right_col);
    setEditJoinType(rel.join_type || 'INNER');
    setErrorMsg(null);
  };

  const handleSaveEdit = async (relId: string) => {
    setErrorMsg(null);
    setBusyId(relId);
    try {
      const updated = await updateRelationship(relId, {
        left_table: editLeftTable,
        left_col: editLeftCol,
        right_table: editRightTable,
        right_col: editRightCol,
        join_type: editJoinType,
      });
      onDatasetUpdated(updated);
      setEditingId(null);
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not update relationship');
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusChange = async (relId: string, status: 'confirmed' | 'suggested') => {
    setErrorMsg(null);
    setBusyId(relId);
    try {
      const updated = await updateRelationship(relId, { status });
      onDatasetUpdated(updated);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to update status');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (relId: string) => {
    setErrorMsg(null);
    setBusyId(relId);
    try {
      const updated = await deleteRelationship(relId);
      onDatasetUpdated(updated);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to delete relationship');
    } finally {
      setBusyId(null);
    }
  };

  const handleAiScan = async () => {
    setErrorMsg(null);
    setNotice(null);
    setIsScanning(true);
    try {
      const res = await aiScanRelationships();
      onDatasetUpdated(res.dataset);
      setNotice(
        res.added_count > 0
          ? `Found ${res.added_count} new suggestion${res.added_count === 1 ? '' : 's'} across differently named columns (held for review, not joined yet).`
          : 'No additional cross-table matches found.'
      );
    } catch (err: any) {
      setErrorMsg(err.message || 'AI relationship scan failed');
    } finally {
      setIsScanning(false);
    }
  };

  const selectCls = `px-2 py-1 rounded-md border font-mono text-[12px] focus:outline-none ${
    isLight
      ? 'bg-white border-[#E6E5E0] text-[#161614]'
      : 'bg-[#121417] border-[#26292E] text-[#F2F2EF]'
  }`;

  const renderTableRows = (items: RelationshipItem[]) =>
    items.map((rel) => {
      const isEditing = editingId === rel.id;
      const isBusy = busyId === rel.id;
      const pct = Math.round((rel.overlap_ratio || 0) * 100);

      if (isEditing) {
        return (
          <tr key={rel.id} className={isLight ? 'bg-[#FAFAF8]' : 'bg-[#121417]'}>
            <td colSpan={4} className="px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={editLeftTable}
                  onChange={(e) => {
                    setEditLeftTable(e.target.value);
                    setEditLeftCol(getColsForTable(e.target.value)[0] || '');
                  }}
                  className={selectCls}
                >
                  {loadedTables.map((t) => (
                    <option key={t.table_name} value={t.table_name}>
                      {t.table_name}
                    </option>
                  ))}
                </select>
                <select value={editLeftCol} onChange={(e) => setEditLeftCol(e.target.value)} className={selectCls}>
                  {getColsForTable(editLeftTable).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select value={editJoinType} onChange={(e) => setEditJoinType(e.target.value)} className={selectCls}>
                  <option value="INNER">INNER</option>
                  <option value="LEFT">LEFT</option>
                  <option value="RIGHT">RIGHT</option>
                  <option value="FULL">FULL</option>
                </select>
                <select
                  value={editRightTable}
                  onChange={(e) => {
                    setEditRightTable(e.target.value);
                    setEditRightCol(getColsForTable(e.target.value)[0] || '');
                  }}
                  className={selectCls}
                >
                  {loadedTables.map((t) => (
                    <option key={t.table_name} value={t.table_name}>
                      {t.table_name}
                    </option>
                  ))}
                </select>
                <select value={editRightCol} onChange={(e) => setEditRightCol(e.target.value)} className={selectCls}>
                  {getColsForTable(editRightTable).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>

                <div className="flex items-center gap-1.5 ml-auto">
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    className="px-2.5 py-1 text-[12px] opacity-65 hover:opacity-100"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleSaveEdit(rel.id)}
                    className={`px-3 py-1 rounded-md text-[12px] font-medium ${
                      isLight ? 'bg-[#161614] text-[#FAFAF8]' : 'bg-[#F2F2EF] text-[#0E0F11]'
                    }`}
                  >
                    Save
                  </button>
                </div>
              </div>
            </td>
          </tr>
        );
      }

      const previewSql = `SELECT a.*, b.*\nFROM "${rel.left_table}" a\n${rel.join_type} JOIN "${rel.right_table}" b\n  ON a."${rel.left_col}" = b."${rel.right_col}"\nLIMIT 25;`;

      return (
        <tr
          key={rel.id}
          title={rel.reason}
          className={`transition-colors ${
            isLight ? 'hover:bg-[#FAFAF8]' : 'hover:bg-white/[0.02]'
          }`}
        >
          <td className="px-4 py-2.5 font-mono text-[12px]">
            <span className="font-semibold">{rel.left_table}</span>
            <span className="opacity-45">.</span>
            <span className={isLight ? 'text-[#1D4ED8]' : 'text-[#60A5FA]'}>{rel.left_col}</span>
            <span className="mx-2 opacity-40">→</span>
            <span className="font-semibold">{rel.right_table}</span>
            <span className="opacity-45">.</span>
            <span className={isLight ? 'text-[#1D4ED8]' : 'text-[#60A5FA]'}>{rel.right_col}</span>
          </td>
          <td className="px-3 py-2.5 font-mono text-[11px] opacity-70">{rel.join_type}</td>
          <td className="px-3 py-2.5 font-mono text-[11px] tabular-nums opacity-70">{pct}%</td>
          <td className="px-4 py-2.5 text-right whitespace-nowrap">
            <div className="inline-flex items-center gap-1">
              {rel.status === 'suggested' ? (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleStatusChange(rel.id, 'confirmed')}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium mr-1 ${
                    isLight ? 'bg-[#161614] text-[#FAFAF8]' : 'bg-[#F2F2EF] text-[#0E0F11]'
                  }`}
                >
                  <Check className="w-3 h-3" />
                  <span>Confirm</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onTestJoinInSql(previewSql)}
                    className="p-1.5 rounded opacity-60 hover:opacity-100"
                    title="Analyze this join in Analysis"
                  >
                    <Play className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleStatusChange(rel.id, 'suggested')}
                    className="p-1.5 rounded opacity-60 hover:opacity-100"
                    title="Pause join"
                  >
                    <PauseCircle className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={isBusy}
                onClick={() => startEditing(rel)}
                className="p-1.5 rounded opacity-60 hover:opacity-100"
                title="Edit"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleDelete(rel.id)}
                className="p-1.5 rounded opacity-60 hover:opacity-100 hover:text-[#C2410C]"
                title="Remove"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </td>
        </tr>
      );
    });

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden p-6 space-y-4">
      {/* Single Compact Action Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <div
            className={`inline-flex p-0.5 rounded-lg border ${
              isLight ? 'bg-[#F3F2EE] border-[#E6E5E0]' : 'bg-[#121417] border-[#26292E]'
            }`}
          >
            <button
              type="button"
              onClick={() => setViewMode('diagram')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[12px] font-medium transition-colors ${
                viewMode === 'diagram'
                  ? isLight
                    ? 'bg-white text-[#161614] border border-[#E6E5E0]'
                    : 'bg-[#22252A] text-[#F2F2EF]'
                  : 'opacity-65 hover:opacity-100'
              }`}
            >
              <Network className="w-3.5 h-3.5" />
              <span>Map</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[12px] font-medium transition-colors ${
                viewMode === 'list'
                  ? isLight
                    ? 'bg-white text-[#161614] border border-[#E6E5E0]'
                    : 'bg-[#22252A] text-[#F2F2EF]'
                  : 'opacity-65 hover:opacity-100'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>List</span>
            </button>
          </div>

          {viewMode === 'list' && (
            <select
              value={tableFilter}
              onChange={(e) => setTableFilter(e.target.value)}
              className={selectCls}
            >
              <option value="all">All tables ({relationships.length})</option>
              {loadedTables.map((t) => (
                <option key={t.table_name} value={t.table_name}>
                  {t.table_name}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleAiScan}
            disabled={isScanning}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[12px] font-medium transition-colors ${
              isLight
                ? 'bg-white border-[#E6E5E0] text-[#5C5B57] hover:text-[#161614]'
                : 'bg-[#16181B] border-[#26292E] text-[#A0A3A9] hover:text-[#F2F2EF]'
            }`}
          >
            {isScanning && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
            <span>{isScanning ? 'Scanning...' : 'Scan different names'}</span>
          </button>

          <button
            type="button"
            onClick={openAddForm}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors ${
              isLight
                ? 'bg-[#161614] hover:bg-[#2C2C29] text-[#FAFAF8]'
                : 'bg-[#F2F2EF] hover:bg-white text-[#0E0F11]'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add join</span>
          </button>
        </div>
      </div>

      {/* Inline Notices */}
      {errorMsg && (
        <div className="px-3.5 py-2 rounded-lg border border-[#C2410C]/30 bg-[#C2410C]/10 text-[#C2410C] dark:text-[#FB923C] text-[12px] flex items-center justify-between">
          <span>{errorMsg}</span>
          <button onClick={() => setErrorMsg(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {notice && (
        <div
          className={`px-3.5 py-2 rounded-lg border text-[12px] flex items-center justify-between ${
            isLight
              ? 'bg-white border-[#E6E5E0] text-[#161614]'
              : 'bg-[#16181B] border-[#26292E] text-[#F2F2EF]'
          }`}
        >
          <span>{notice}</span>
          <button onClick={() => setNotice(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Compact Add Join Inline Form */}
      {isAdding && (
        <form
          onSubmit={handleAddRelationship}
          className={`p-3.5 rounded-xl border flex flex-wrap items-center gap-2 text-[12px] ${
            isLight ? 'bg-white border-[#161614]/30' : 'bg-[#16181B] border-[#3A3E47]'
          }`}
        >
          <select
            value={newLeftTable}
            onChange={(e) => {
              setNewLeftTable(e.target.value);
              setNewLeftCol(getColsForTable(e.target.value)[0] || '');
            }}
            className={selectCls}
          >
            {loadedTables.map((t) => (
              <option key={t.table_name} value={t.table_name}>
                {t.table_name}
              </option>
            ))}
          </select>
          <select value={newLeftCol} onChange={(e) => setNewLeftCol(e.target.value)} className={selectCls}>
            {getColsForTable(newLeftTable).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select value={newJoinType} onChange={(e) => setNewJoinType(e.target.value as any)} className={selectCls}>
            <option value="INNER">INNER JOIN</option>
            <option value="LEFT">LEFT JOIN</option>
            <option value="RIGHT">RIGHT JOIN</option>
            <option value="FULL">FULL JOIN</option>
          </select>
          <select
            value={newRightTable}
            onChange={(e) => {
              setNewRightTable(e.target.value);
              setNewRightCol(getColsForTable(e.target.value)[0] || '');
            }}
            className={selectCls}
          >
            {loadedTables.map((t) => (
              <option key={t.table_name} value={t.table_name}>
                {t.table_name}
              </option>
            ))}
          </select>
          <select value={newRightCol} onChange={(e) => setNewRightCol(e.target.value)} className={selectCls}>
            {getColsForTable(newRightTable).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5 ml-auto">
            <button type="button" onClick={() => setIsAdding(false)} className="px-2.5 py-1 opacity-65 hover:opacity-100">
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyId === 'add'}
              className={`px-3 py-1 rounded-md font-medium ${
                isLight ? 'bg-[#161614] text-[#FAFAF8]' : 'bg-[#F2F2EF] text-[#0E0F11]'
              }`}
            >
              Save
            </button>
          </div>
        </form>
      )}

      {/* Main Content: Focused Map OR Single-Row Table */}
      {viewMode === 'diagram' ? (
        <RelationshipGraph
          tables={loadedTables}
          relationships={relationships}
          onConfirm={(relId) => handleStatusChange(relId, 'confirmed')}
          onPause={(relId) => handleStatusChange(relId, 'suggested')}
          onEditInList={(rel) => {
            setViewMode('list');
            startEditing(rel);
          }}
          onDelete={handleDelete}
          onTestJoin={onTestJoinInSql}
          theme={theme}
        />
      ) : (
        <div className="flex-1 overflow-y-auto space-y-5">
          {suggested.length > 0 && (
            <div
              className={`rounded-xl border overflow-hidden ${
                isLight ? 'bg-white border-[#C2410C]/35' : 'bg-[#16181B] border-[#FB923C]/35'
              }`}
            >
              <div
                className={`px-4 py-2.5 border-b text-[12px] font-medium text-[#C2410C] dark:text-[#FB923C] ${
                  isLight ? 'bg-[#FFF7ED]/70 border-[#C2410C]/20' : 'bg-[#C2410C]/10 border-[#FB923C]/20'
                }`}
              >
                Needs Review — Similar Data Detected, Not Joined Yet ({suggested.length})
              </div>
              <table className="w-full text-left">
                <tbody className={`divide-y ${isLight ? 'divide-[#EFEEE9]' : 'divide-[#22252A]'}`}>
                  {renderTableRows(suggested)}
                </tbody>
              </table>
            </div>
          )}

          <div
            className={`rounded-xl border overflow-hidden ${
              isLight ? 'bg-white border-[#E6E5E0]' : 'bg-[#16181B] border-[#26292E]'
            }`}
          >
            <div
              className={`px-4 py-2.5 border-b text-[12px] font-medium ${
                isLight ? 'bg-[#F3F2EE] border-[#E6E5E0]' : 'bg-[#121417] border-[#26292E]'
              }`}
            >
              Active Joins ({confirmed.length})
            </div>
            {confirmed.length > 0 ? (
              <table className="w-full text-left">
                <thead
                  className={`border-b text-[11px] ${
                    isLight ? 'border-[#EFEEE9] text-[#6E6D68]' : 'border-[#22252A] text-[#8E9299]'
                  }`}
                >
                  <tr>
                    <th className="px-4 py-2 font-medium">Connection</th>
                    <th className="px-3 py-2 font-medium">Type</th>
                    <th className="px-3 py-2 font-medium">Overlap</th>
                    <th className="px-4 py-2 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${isLight ? 'divide-[#EFEEE9]' : 'divide-[#22252A]'}`}>
                  {renderTableRows(confirmed)}
                </tbody>
              </table>
            ) : (
              <div className="p-6 text-[13px] opacity-55 text-center">
                No active joins for this filter.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
