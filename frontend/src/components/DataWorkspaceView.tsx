'use client';

import React, { useState, useEffect } from 'react';
import { DatasetSummary } from '@/types';
import { DataExplorerView } from '@/components/DataExplorerView';
import { RelationshipsView } from '@/components/RelationshipsView';

interface DataWorkspaceViewProps {
  dataset: DatasetSummary | null;
  initialSection?: 'tables' | 'joins';
  onActivateTable: (tableName: string) => void;
  onDatasetUpdated: (updated: DatasetSummary) => void;
  onAskJoinInAnalysis: (prompt: string) => void;
  theme: 'light' | 'dark';
}

export const DataWorkspaceView: React.FC<DataWorkspaceViewProps> = ({
  dataset,
  initialSection = 'tables',
  onActivateTable,
  onDatasetUpdated,
  onAskJoinInAnalysis,
  theme,
}) => {
  const isLight = theme === 'light';
  const loadedTables = dataset?.loaded_tables || [];
  const relationships = dataset?.relationships || [];
  const confirmedCount = relationships.filter((r) => r.status === 'confirmed').length;
  const suggestedCount = relationships.filter((r) => r.status === 'suggested').length;

  const [section, setSection] = useState<'tables' | 'joins'>(initialSection);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden">
      {/* Unified Inspector Sub-Header */}
      <div
        className={`px-6 pt-4 pb-3 border-b flex flex-wrap items-center justify-between gap-3 ${
          isLight ? 'border-[#E6E5E0]' : 'border-[#22252A]'
        }`}
      >
        <div
          className={`inline-flex p-0.5 rounded-lg border ${
            isLight ? 'bg-[#F3F2EE] border-[#E6E5E0]' : 'bg-[#121417] border-[#26292E]'
          }`}
        >
          <button
            type="button"
            onClick={() => setSection('tables')}
            className={`px-3 py-1 rounded-md text-[12px] font-medium transition-colors ${
              section === 'tables'
                ? isLight
                  ? 'bg-white text-[#161614] border border-[#E6E5E0]'
                  : 'bg-[#22252A] text-[#F2F2EF]'
                : isLight
                ? 'text-[#6E6D68] hover:text-[#161614]'
                : 'text-[#8E9299] hover:text-[#F2F2EF]'
            }`}
          >
            Tables ({loadedTables.length})
          </button>

          {loadedTables.length >= 2 && (
            <button
              type="button"
              onClick={() => setSection('joins')}
              className={`px-3 py-1 rounded-md text-[12px] font-medium transition-colors flex items-center gap-1.5 ${
                section === 'joins'
                  ? isLight
                    ? 'bg-white text-[#161614] border border-[#E6E5E0]'
                    : 'bg-[#22252A] text-[#F2F2EF]'
                  : isLight
                  ? 'text-[#6E6D68] hover:text-[#161614]'
                  : 'text-[#8E9299] hover:text-[#F2F2EF]'
              }`}
            >
              <span>Joins ({confirmedCount})</span>
              {suggestedCount > 0 && (
                <span className="text-[11px] text-[#C2410C] dark:text-[#FB923C] tabular-nums">
                  +{suggestedCount}
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Section Content */}
      {section === 'tables' || loadedTables.length < 2 ? (
        <div className="flex-1 flex flex-col overflow-hidden p-6">
          <DataExplorerView
            dataset={dataset}
            onActivateTable={onActivateTable}
            theme={theme}
          />
        </div>
      ) : (
        <RelationshipsView
          dataset={dataset}
          onDatasetUpdated={onDatasetUpdated}
          onTestJoinInSql={(sql) => {
            // Translate join preview into a direct Analysis prompt
            const match = sql.match(/FROM "([^"]+)" a\n(\w+) JOIN "([^"]+)" b\n\s+ON a\."([^"]+)" = b\."([^"]+)"/);
            if (match) {
              onAskJoinInAnalysis(
                `Join ${match[1]} and ${match[3]} on ${match[4]} = ${match[5]} and summarize the top findings`
              );
            } else {
              onAskJoinInAnalysis('Summarize the joined tables and show top results');
            }
          }}
          theme={theme}
        />
      )}
    </div>
  );
};
