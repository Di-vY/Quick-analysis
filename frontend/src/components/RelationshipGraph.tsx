'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  Check,
  PauseCircle,
  Pencil,
  Trash2,
  ArrowRight,
  X,
  Play,
  Layers,
  Focus,
} from 'lucide-react';
import { RelationshipItem, TableMetadata } from '@/types';

interface RelationshipGraphProps {
  tables: TableMetadata[];
  relationships: RelationshipItem[];
  onConfirm: (relId: string) => void;
  onPause: (relId: string) => void;
  onEditInList: (rel: RelationshipItem) => void;
  onDelete: (relId: string) => void;
  onTestJoin: (sql: string) => void;
  theme: 'light' | 'dark';
}

export const RelationshipGraph: React.FC<RelationshipGraphProps> = ({
  tables,
  relationships,
  onConfirm,
  onPause,
  onEditInList,
  onDelete,
  onTestJoin,
  theme,
}) => {
  const isLight = theme === 'light';

  const activeRels = useMemo(
    () => relationships.filter((r) => r.status === 'confirmed' || r.status === 'suggested'),
    [relationships]
  );

  // Per-table stats for the left table index
  const tableStats = useMemo(() => {
    const map: Record<string, { confirmed: number; suggested: number; total: number }> = {};
    tables.forEach((t) => {
      map[t.table_name] = { confirmed: 0, suggested: 0, total: 0 };
    });
    activeRels.forEach((r) => {
      [r.left_table, r.right_table].forEach((tn) => {
        if (!map[tn]) return;
        map[tn].total += 1;
        if (r.status === 'confirmed') map[tn].confirmed += 1;
        else map[tn].suggested += 1;
      });
    });
    return map;
  }, [tables, activeRels]);

  // Sort tables in the left sidebar by most connected first so hub tables are immediately obvious
  const sortedTables = useMemo(() => {
    return [...tables].sort((a, b) => {
      const diff = (tableStats[b.table_name]?.total || 0) - (tableStats[a.table_name]?.total || 0);
      if (diff !== 0) return diff;
      return a.table_name.localeCompare(b.table_name);
    });
  }, [tables, tableStats]);

  const [focusedTable, setFocusedTable] = useState<string>(sortedTables[0]?.table_name || '');
  const [mapMode, setMapMode] = useState<'focus' | 'overview'>('focus');
  const [hoveredOverviewTable, setHoveredOverviewTable] = useState<string | null>(null);
  const [selectedRelId, setSelectedRelId] = useState<string | null>(null);

  useEffect(() => {
    if (!focusedTable || !tables.some((t) => t.table_name === focusedTable)) {
      setFocusedTable(sortedTables[0]?.table_name || '');
    }
  }, [tables, sortedTables, focusedTable]);

  const selectedRel = useMemo(
    () => activeRels.find((r) => r.id === selectedRelId) || null,
    [activeRels, selectedRelId]
  );

  // Direct relationships for the focused table (guaranteed zero crossings!)
  const focusedLinks = useMemo(() => {
    if (!focusedTable) return [];
    return activeRels
      .filter((r) => r.left_table === focusedTable || r.right_table === focusedTable)
      .map((r) => {
        const isLeft = r.left_table === focusedTable;
        return {
          rel: r,
          focusCol: isLeft ? r.left_col : r.right_col,
          otherTable: isLeft ? r.right_table : r.left_table,
          otherCol: isLeft ? r.right_col : r.left_col,
          role: isLeft ? ('parent' as const) : ('child' as const),
        };
      })
      .sort((a, b) => {
        if (a.rel.status !== b.rel.status) return a.rel.status === 'confirmed' ? -1 : 1;
        return a.otherTable.localeCompare(b.otherTable);
      });
  }, [activeRels, focusedTable]);

  // Layout geometry for Focused Map (Left = Focused Table, Right = Clean Vertical Stack of Connected Tables)
  const focusLayout = useMemo(() => {
    const leftX = 36;
    const rightX = 470;
    const cardW = 224;
    const rowStep = 76;
    const topPad = 36;
    const totalNeighbors = Math.max(focusedLinks.length, 1);
    const canvasH = Math.max(360, topPad * 2 + totalNeighbors * rowStep);
    const centerCardH = 112;
    const centerY = Math.max(topPad, (canvasH - centerCardH) / 2);

    const neighbors = focusedLinks.map((link, idx) => {
      const y = topPad + idx * rowStep;
      return {
        ...link,
        x: rightX,
        y,
        anchorY: y + 29,
      };
    });

    return {
      width: rightX + cardW + 48,
      height: canvasH,
      leftX,
      centerY,
      centerAnchorY: centerY + centerCardH / 2,
      cardW,
      centerCardH,
      neighbors,
    };
  }, [focusedLinks]);

  // Layout geometry for Full Schema Overview (2 clean horizontal tiers: Primary Key Hubs on top, Linked Tables below)
  const overviewLayout = useMemo(() => {
    const parentTables = new Set(activeRels.filter((r) => r.status === 'confirmed').map((r) => r.left_table));
    const childOnlyTables = sortedTables.filter((t) => !parentTables.has(t.table_name));
    const hubTables = sortedTables.filter((t) => parentTables.has(t.table_name));

    const topTier = hubTables.length > 0 ? hubTables : sortedTables.slice(0, Math.ceil(sortedTables.length / 2));
    const bottomTier = hubTables.length > 0 ? childOnlyTables : sortedTables.slice(Math.ceil(sortedTables.length / 2));

    const nodeW = 168;
    const nodeH = 54;
    const gapX = 28;
    const padX = 32;
    const topY = 44;
    const bottomY = 260;

    const maxCols = Math.max(topTier.length, bottomTier.length, 1);
    const width = Math.max(760, padX * 2 + maxCols * (nodeW + gapX) - gapX);

    const nodes: Record<string, { x: number; y: number; tier: 'top' | 'bottom' }> = {};
    const topRowWidth = topTier.length * (nodeW + gapX) - gapX;
    const topStart = Math.max(padX, (width - topRowWidth) / 2);
    topTier.forEach((t, i) => {
      nodes[t.table_name] = { x: topStart + i * (nodeW + gapX), y: topY, tier: 'top' };
    });

    const botRowWidth = bottomTier.length * (nodeW + gapX) - gapX;
    const botStart = Math.max(padX, (width - botRowWidth) / 2);
    bottomTier.forEach((t, i) => {
      nodes[t.table_name] = { x: botStart + i * (nodeW + gapX), y: bottomY, tier: 'bottom' };
    });

    return { width, height: bottomTier.length > 0 ? bottomY + nodeH + 64 : topY + nodeH + 64, nodeW, nodeH, nodes };
  }, [sortedTables, activeRels]);

  const focusedTableMeta = tables.find((t) => t.table_name === focusedTable);

  return (
    <div className="flex-1 flex flex-col lg:flex-row gap-4 min-h-[460px] overflow-hidden">
      {/* Left: Clean Scannable Table Index */}
      <aside
        className={`w-full lg:w-52 flex-shrink-0 rounded-xl border flex flex-col overflow-hidden ${
          isLight ? 'bg-white border-[#E6E5E0]' : 'bg-[#16181B] border-[#26292E]'
        }`}
      >
        <div
          className={`px-3.5 py-2.5 border-b text-[11px] font-medium flex items-center justify-between ${
            isLight ? 'border-[#EFEEE9] text-[#6E6D68]' : 'border-[#22252A] text-[#8E9299]'
          }`}
        >
          <span>Tables ({tables.length})</span>
          <span>Joins</span>
        </div>

        <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5 max-h-48 lg:max-h-none">
          {sortedTables.map((t) => {
            const st = tableStats[t.table_name] || { confirmed: 0, suggested: 0, total: 0 };
            const isSelected = focusedTable === t.table_name;
            return (
              <button
                key={t.table_name}
                type="button"
                onClick={() => {
                  setFocusedTable(t.table_name);
                  setSelectedRelId(null);
                  setMapMode('focus');
                }}
                className={`w-full px-2.5 py-1.5 rounded-lg text-left text-[12px] flex items-center justify-between gap-2 transition-colors ${
                  isSelected
                    ? isLight
                      ? 'bg-[#F3F2EE] text-[#161614] font-medium'
                      : 'bg-[#22252A] text-[#F2F2EF] font-medium'
                    : isLight
                    ? 'text-[#5C5B57] hover:bg-[#FAFAF8] hover:text-[#161614]'
                    : 'text-[#8E9299] hover:bg-white/[0.03] hover:text-[#F2F2EF]'
                }`}
              >
                <span className="font-mono truncate">{t.table_name}</span>
                <span className="flex items-center gap-1.5 text-[11px] tabular-nums flex-shrink-0">
                  <span className={st.confirmed > 0 ? 'opacity-75' : 'opacity-35'}>{st.confirmed}</span>
                  {st.suggested > 0 && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-[#C2410C]"
                      title={`${st.suggested} unreviewed suggestion(s)`}
                    />
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Right: Clutter-Free Visual Map Canvas */}
      <div
        className={`flex-1 rounded-xl border flex flex-col overflow-hidden relative ${
          isLight ? 'bg-white border-[#E6E5E0]' : 'bg-[#16181B] border-[#26292E]'
        }`}
      >
        {/* Minimal Canvas Top Strip */}
        <div
          className={`px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 text-[12px] ${
            isLight ? 'border-[#EFEEE9] bg-[#FAFAF8]' : 'border-[#22252A] bg-[#121417]'
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`inline-flex p-0.5 rounded-md border ${
                isLight ? 'bg-[#F3F2EE] border-[#E6E5E0]' : 'bg-[#0E0F11] border-[#26292E]'
              }`}
            >
              <button
                type="button"
                onClick={() => setMapMode('focus')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                  mapMode === 'focus'
                    ? isLight
                      ? 'bg-white text-[#161614] border border-[#E6E5E0]'
                      : 'bg-[#22252A] text-[#F2F2EF]'
                    : 'opacity-65 hover:opacity-100'
                }`}
              >
                <Focus className="w-3 h-3" />
                <span>Focused</span>
              </button>
              <button
                type="button"
                onClick={() => setMapMode('overview')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                  mapMode === 'overview'
                    ? isLight
                      ? 'bg-white text-[#161614] border border-[#E6E5E0]'
                      : 'bg-[#22252A] text-[#F2F2EF]'
                    : 'opacity-65 hover:opacity-100'
                }`}
              >
                <Layers className="w-3 h-3" />
                <span>All Tables</span>
              </button>
            </div>

            {mapMode === 'focus' && focusedTable && (
              <span className="text-[12px] opacity-70 tabular-nums">
                <span className="font-mono font-medium opacity-100">{focusedTable}</span> ·{' '}
                {focusedLinks.length} connection{focusedLinks.length === 1 ? '' : 's'}
              </span>
            )}
            {mapMode === 'overview' && (
              <span className="text-[12px] opacity-65">
                Hover a table to trace its joins · Click to focus
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 text-[11px] opacity-70">
            <span className="flex items-center gap-1.5">
              <span className="w-4 h-0.5 bg-[#1D4ED8] dark:bg-[#3B82F6] inline-block" />
              <span>Active</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-4 h-0 border-t-2 border-dashed border-[#C2410C] dark:border-[#FB923C] inline-block" />
              <span>Suggested</span>
            </span>
          </div>
        </div>

        {/* Canvas Body */}
        <div
          className="flex-1 overflow-auto relative"
          onClick={() => setSelectedRelId(null)}
        >
          {mapMode === 'focus' ? (
            focusedLinks.length === 0 ? (
              <div className="h-full min-h-[300px] flex flex-col items-center justify-center p-8 text-center">
                <p className="text-[14px] font-medium font-mono">{focusedTable}</p>
                <p className={`text-[13px] mt-1 max-w-sm ${isLight ? 'text-[#6E6D68]' : 'text-[#8E9299]'}`}>
                  This table has no detected or manual joins yet. Use <strong>Add join</strong> or{' '}
                  <strong>Scan different names</strong> above to connect it.
                </p>
              </div>
            ) : (
              <div
                style={{
                  width: focusLayout.width,
                  height: focusLayout.height,
                  position: 'relative',
                }}
                className="mx-auto"
              >
                {/* Clean Fan-Out Bezier SVG Lines (Zero Crossings Guaranteed) */}
                <svg
                  width={focusLayout.width}
                  height={focusLayout.height}
                  className="absolute inset-0 pointer-events-none"
                >
                  {focusLayout.neighbors.map((n) => {
                    const x1 = focusLayout.leftX + focusLayout.cardW;
                    const y1 = focusLayout.centerAnchorY;
                    const x2 = n.x;
                    const y2 = n.anchorY;
                    const dx = (x2 - x1) * 0.48;
                    const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;

                    const isConfirmed = n.rel.status === 'confirmed';
                    const isSelected = selectedRelId === n.rel.id;
                    const stroke = isSelected
                      ? '#1D4ED8'
                      : isConfirmed
                      ? isLight
                        ? '#1D4ED8'
                        : '#3B82F6'
                      : isLight
                      ? '#C2410C'
                      : '#FB923C';

                    const label =
                      n.focusCol.toLowerCase() === n.otherCol.toLowerCase()
                        ? n.focusCol
                        : `${n.focusCol} → ${n.otherCol}`;
                    // Place label cleanly near the neighbor end (t=0.72) so parallel fan lines NEVER collide!
                    const t = 0.72;
                    const mt = 1 - t;
                    const lx =
                      mt * mt * mt * x1 +
                      3 * mt * mt * t * (x1 + dx) +
                      3 * mt * t * t * (x2 - dx) +
                      t * t * t * x2;
                    const ly =
                      mt * mt * mt * y1 +
                      3 * mt * mt * t * y1 +
                      3 * mt * t * t * y2 +
                      t * t * t * y2;
                    const pillW = Math.max(72, label.length * 6.8 + 20);

                    return (
                      <g key={n.rel.id}>
                        <path
                          d={d}
                          fill="none"
                          stroke="transparent"
                          strokeWidth={14}
                          className="pointer-events-auto cursor-pointer"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedRelId(n.rel.id);
                          }}
                        />
                        <path
                          d={d}
                          fill="none"
                          stroke={stroke}
                          strokeWidth={isSelected ? 2.6 : 1.75}
                          strokeDasharray={isConfirmed ? undefined : '5 4'}
                          opacity={selectedRelId && !isSelected ? 0.3 : 0.9}
                        />
                        <circle cx={x1} cy={y1} r={3.5} fill={stroke} />
                        <circle cx={x2} cy={y2} r={3.5} fill={stroke} />

                        <g
                          transform={`translate(${lx}, ${ly})`}
                          className="pointer-events-auto cursor-pointer"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedRelId(n.rel.id);
                          }}
                        >
                          <rect
                            x={-pillW / 2}
                            y={-11}
                            width={pillW}
                            height={22}
                            rx={6}
                            fill={isSelected ? stroke : isLight ? '#FFFFFF' : '#16181B'}
                            stroke={stroke}
                            strokeWidth={1.1}
                          />
                          <text
                            textAnchor="middle"
                            dominantBaseline="central"
                            fontSize="11"
                            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                            fontWeight="500"
                            fill={isSelected ? '#FFFFFF' : isLight ? '#161614' : '#F2F2EF'}
                          >
                            {label}
                          </text>
                        </g>
                      </g>
                    );
                  })}
                </svg>

                {/* Left: Focused Table Card */}
                {focusedTableMeta && (
                  <div
                    style={{
                      position: 'absolute',
                      left: focusLayout.leftX,
                      top: focusLayout.centerY,
                      width: focusLayout.cardW,
                      minHeight: focusLayout.centerCardH,
                    }}
                    className={`rounded-xl border p-4 flex flex-col justify-between ${
                      isLight
                        ? 'bg-[#FAFAF8] border-[#161614] text-[#161614]'
                        : 'bg-[#1D2025] border-[#F2F2EF]/60 text-[#F2F2EF]'
                    }`}
                  >
                    <div>
                      <div className="text-[11px] opacity-60">Focused table</div>
                      <div className="font-mono text-[14px] font-semibold mt-0.5 truncate">
                        {focusedTableMeta.table_name}
                      </div>
                      <div className="text-[11px] opacity-65 tabular-nums mt-0.5">
                        {focusedTableMeta.row_count.toLocaleString()} rows · {focusedTableMeta.column_count} cols
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1 mt-3">
                      {Array.from(new Set(focusedLinks.map((l) => l.focusCol)))
                        .slice(0, 4)
                        .map((col) => (
                          <span
                            key={col}
                            className={`font-mono text-[10px] px-1.5 py-0.5 rounded border ${
                              isLight
                                ? 'bg-white border-[#E6E5E0] text-[#1D4ED8]'
                                : 'bg-[#121417] border-[#2C3038] text-[#60A5FA]'
                            }`}
                          >
                            {col}
                          </span>
                        ))}
                    </div>
                  </div>
                )}

                {/* Right: Connected Neighbor Table Cards */}
                {focusLayout.neighbors.map((n) => {
                  const meta = tables.find((t) => t.table_name === n.otherTable);
                  const isSuggested = n.rel.status === 'suggested';
                  const isSelected = selectedRelId === n.rel.id;

                  return (
                    <div
                      key={n.rel.id}
                      style={{
                        position: 'absolute',
                        left: n.x,
                        top: n.y,
                        width: focusLayout.cardW,
                        height: 58,
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedRelId(n.rel.id);
                      }}
                      className={`rounded-xl border px-3.5 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        isSelected
                          ? isLight
                            ? 'bg-[#EFF6FF]/60 border-[#1D4ED8]'
                            : 'bg-[#1D4ED8]/15 border-[#3B82F6]'
                          : isSuggested
                          ? isLight
                            ? 'bg-[#FFF7ED]/60 border-[#C2410C]/40 hover:border-[#C2410C]'
                            : 'bg-[#C2410C]/10 border-[#FB923C]/40 hover:border-[#FB923C]'
                          : isLight
                          ? 'bg-white border-[#E6E5E0] hover:border-[#161614]/40'
                          : 'bg-[#121417] border-[#26292E] hover:border-[#4B505C]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-[12px] font-semibold truncate">
                          {n.otherTable}
                        </div>
                        <div className="text-[11px] opacity-60 tabular-nums truncate">
                          {meta ? `${meta.row_count.toLocaleString()} rows` : ''} ·{' '}
                          {Math.round((n.rel.overlap_ratio || 0) * 100)}% overlap
                        </div>
                      </div>

                      <div className="flex items-center gap-1 flex-shrink-0">
                        {isSuggested ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onConfirm(n.rel.id);
                            }}
                            className="px-2 py-1 rounded-md bg-[#161614] dark:bg-[#F2F2EF] text-[#FAFAF8] dark:text-[#0E0F11] text-[10px] font-medium"
                            title="Confirm this join"
                          >
                            Confirm
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setFocusedTable(n.otherTable);
                              setSelectedRelId(null);
                            }}
                            className={`p-1 rounded-md text-[11px] opacity-60 hover:opacity-100 ${
                              isLight ? 'hover:bg-[#F3F2EE]' : 'hover:bg-[#22252A]'
                            }`}
                            title={`Focus on ${n.otherTable}`}
                          >
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            /* Clean 2-Tier Full Schema Overview (Hover highlights only connected links — zero label soup!) */
            <div
              style={{
                width: overviewLayout.width,
                height: overviewLayout.height,
                position: 'relative',
              }}
              className="mx-auto"
            >
              <svg
                width={overviewLayout.width}
                height={overviewLayout.height}
                className="absolute inset-0 pointer-events-none"
              >
                {activeRels.map((r) => {
                  const a = overviewLayout.nodes[r.left_table];
                  const b = overviewLayout.nodes[r.right_table];
                  if (!a || !b) return null;

                  const x1 = a.x + overviewLayout.nodeW / 2;
                  const y1 = a.tier === 'top' ? a.y + overviewLayout.nodeH : a.y;
                  const x2 = b.x + overviewLayout.nodeW / 2;
                  const y2 = b.tier === 'bottom' ? b.y : b.y + overviewLayout.nodeH;

                  const midY = a.tier !== b.tier ? (y1 + y2) / 2 : a.tier === 'top' ? y1 + 42 : y1 - 42;
                  const d = `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;

                  const isHighlighted =
                    !hoveredOverviewTable ||
                    r.left_table === hoveredOverviewTable ||
                    r.right_table === hoveredOverviewTable;
                  const isConfirmed = r.status === 'confirmed';
                  const stroke = isConfirmed
                    ? isLight
                      ? '#1D4ED8'
                      : '#3B82F6'
                    : isLight
                    ? '#C2410C'
                    : '#FB923C';

                  return (
                    <path
                      key={r.id}
                      d={d}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={hoveredOverviewTable && isHighlighted ? 2.2 : 1.3}
                      strokeDasharray={isConfirmed ? undefined : '5 4'}
                      opacity={hoveredOverviewTable ? (isHighlighted ? 0.95 : 0.1) : 0.38}
                      style={{ transition: 'opacity 150ms ease' }}
                    />
                  );
                })}
              </svg>

              {sortedTables.map((t) => {
                const pos = overviewLayout.nodes[t.table_name];
                if (!pos) return null;
                const st = tableStats[t.table_name] || { confirmed: 0, suggested: 0, total: 0 };
                const isHovered = hoveredOverviewTable === t.table_name;
                const isConnectedToHover =
                  !hoveredOverviewTable ||
                  isHovered ||
                  activeRels.some(
                    (r) =>
                      (r.left_table === hoveredOverviewTable && r.right_table === t.table_name) ||
                      (r.right_table === hoveredOverviewTable && r.left_table === t.table_name)
                  );

                return (
                  <button
                    key={t.table_name}
                    type="button"
                    onMouseEnter={() => setHoveredOverviewTable(t.table_name)}
                    onMouseLeave={() => setHoveredOverviewTable(null)}
                    onClick={() => {
                      setFocusedTable(t.table_name);
                      setMapMode('focus');
                    }}
                    style={{
                      position: 'absolute',
                      left: pos.x,
                      top: pos.y,
                      width: overviewLayout.nodeW,
                      height: overviewLayout.nodeH,
                      opacity: isConnectedToHover ? 1 : 0.25,
                      transition: 'opacity 150ms ease, border-color 150ms ease',
                    }}
                    className={`rounded-xl border px-3 py-2 text-left flex flex-col justify-center ${
                      isHovered
                        ? isLight
                          ? 'bg-white border-[#1D4ED8]'
                          : 'bg-[#1D2025] border-[#3B82F6]'
                        : isLight
                        ? 'bg-[#FAFAF8] border-[#E6E5E0]'
                        : 'bg-[#121417] border-[#26292E]'
                    }`}
                  >
                    <div className="font-mono text-[12px] font-semibold truncate">{t.table_name}</div>
                    <div className="text-[10px] opacity-60 tabular-nums mt-0.5">
                      {t.row_count.toLocaleString()} rows · {st.confirmed} join{st.confirmed === 1 ? '' : 's'}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Clean Bottom Inspector Bar (appears only when clicking a specific connection) */}
        {selectedRel && (
          <div
            onClick={(e) => e.stopPropagation()}
            className={`px-4 py-3 border-t flex flex-wrap items-center justify-between gap-3 text-[12px] ${
              isLight ? 'bg-[#FAFAF8] border-[#E6E5E0]' : 'bg-[#121417] border-[#26292E]'
            }`}
          >
            <div className="space-y-0.5 min-w-0">
              <div className="font-mono font-medium flex items-center gap-1.5 flex-wrap">
                <span>
                  {selectedRel.left_table}.{selectedRel.left_col}
                </span>
                <span className="opacity-50">{selectedRel.join_type} JOIN</span>
                <span>
                  {selectedRel.right_table}.{selectedRel.right_col}
                </span>
                <span className="text-[11px] opacity-60 tabular-nums ml-1">
                  ({Math.round((selectedRel.overlap_ratio || 0) * 100)}% overlap)
                </span>
              </div>
              {selectedRel.reason && (
                <div className="text-[11px] opacity-65 truncate max-w-2xl">{selectedRel.reason}</div>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-shrink-0">
              {selectedRel.status === 'suggested' ? (
                <button
                  type="button"
                  onClick={() => onConfirm(selectedRel.id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium ${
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
                    onClick={() =>
                      onTestJoin(
                        `SELECT a.*, b.*\nFROM "${selectedRel.left_table}" a\n${selectedRel.join_type} JOIN "${selectedRel.right_table}" b\n  ON a."${selectedRel.left_col}" = b."${selectedRel.right_col}"\nLIMIT 25;`
                      )
                    }
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium ${
                      isLight
                        ? 'bg-white border-[#E6E5E0] hover:border-[#161614]/40'
                        : 'bg-[#16181B] border-[#26292E] hover:border-[#4B505C]'
                    }`}
                  >
                    <Play className="w-3 h-3" />
                    <span>Analyze join</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onPause(selectedRel.id)}
                    className={`p-1.5 rounded-md border opacity-70 hover:opacity-100 ${
                      isLight ? 'border-[#E6E5E0]' : 'border-[#26292E]'
                    }`}
                    title="Pause join"
                  >
                    <PauseCircle className="w-3.5 h-3.5" />
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => onEditInList(selectedRel)}
                className={`p-1.5 rounded-md border opacity-70 hover:opacity-100 ${
                  isLight ? 'border-[#E6E5E0]' : 'border-[#26292E]'
                }`}
                title="Edit join"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  onDelete(selectedRel.id);
                  setSelectedRelId(null);
                }}
                className="p-1.5 rounded-md text-[#C2410C] dark:text-[#FB923C] hover:bg-[#C2410C]/10"
                title="Remove join"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setSelectedRelId(null)}
                className="p-1 opacity-50 hover:opacity-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
