import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileSearch, Play, Terminal } from 'lucide-react';
import { toast } from 'sonner';

import { agentApi } from '@/api/agent';
import { databasesApi } from '@/api/databases';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Panel } from '@/components/ui/Panel';
import { PermissionBanner } from '@/components/ui/PermissionBanner';
import { getApiErrorMessage } from '@/lib/errors';
import { formatDate, prettyJson } from '@/lib/format';
import { canAccess, getEffectiveAccessLevel } from '@/lib/grants';
import type { ExplainabilityPayload, SchemaVisualization } from '@/lib/types';
import { useSessionStore } from '@/store/session';

function renderResultCell(value: unknown) {
  if (value === null || value === undefined) {
    return <span className="cell-null">NULL</span>;
  }
  if (typeof value === 'object') {
    return <span className="mono">{JSON.stringify(value)}</span>;
  }
  const text = String(value);
  if (text === '[REDACTED]') {
    return <span className="cell-redacted">[REDACTED]</span>;
  }
  if (text.includes('****')) {
    return <span className="cell-masked">{text}</span>;
  }
  return text;
}

export function WorkbenchPage() {
  const queryClient = useQueryClient();
  const currentUser = useSessionStore((state) => state.currentUser);
  const activeDatabaseId = useSessionStore((state) => state.activeDatabaseId);

  const [prompt, setPrompt] = useState('Show top 5 customers by total completed order revenue');
  const [sql, setSql] = useState('');
  const [result, setResult] = useState<Record<string, unknown>[] | null>(null);
  const [verdictStatus, setVerdictStatus] = useState<string | null>(null);
  const [explainability, setExplainability] = useState<ExplainabilityPayload | null>(null);
  const [showRawExplain, setShowRawExplain] = useState(false);

  const workspaceId = currentUser?.workspace_id ?? null;
  const databasesQuery = useQuery({
    queryKey: ['databases', workspaceId],
    enabled: Boolean(workspaceId),
    queryFn: async () => (await databasesApi.list()).data,
  });

  const activeDatabase = (databasesQuery.data ?? []).find((item) => item.id === activeDatabaseId) ?? null;
  const accessLevel = getEffectiveAccessLevel(activeDatabase, currentUser);
  const canDiscover = canAccess(accessLevel, 'discover');
  const canQuery = canAccess(accessLevel, 'query');
  const canExport = canAccess(accessLevel, 'export');
  const canManage = canAccess(accessLevel, 'manage');

  const historyQuery = useQuery({
    queryKey: ['query-history', workspaceId, activeDatabaseId],
    enabled: Boolean(activeDatabaseId),
    queryFn: async () => (await databasesApi.history(activeDatabaseId!)).data,
  });

  const schemaQuery = useQuery({
    queryKey: ['schema', workspaceId, activeDatabaseId],
    enabled: Boolean(activeDatabaseId && canDiscover),
    queryFn: async () => (await agentApi.schema(activeDatabaseId!)).data,
  });

  const parsedSchema = useMemo<SchemaVisualization | null>(() => {
    const raw: unknown = schemaQuery.data;
    if (!raw) return null;
    if (typeof raw === 'string') {
      try {
        return JSON.parse(raw) as SchemaVisualization;
      } catch {
        return null;
      }
    }
    if (typeof raw === 'object') {
      return raw as SchemaVisualization;
    }
    return null;
  }, [schemaQuery.data]);

  const schemaTables = useMemo(
    () => Object.entries(parsedSchema?.tables ?? {}),
    [parsedSchema],
  );

  const refreshHistory = () =>
    queryClient.invalidateQueries({ queryKey: ['query-history', workspaceId, activeDatabaseId] });

  const generateMutation = useMutation({
    mutationFn: async () =>
      (
        await agentApi.generate({
          prompt,
          db_id: activeDatabaseId!,
          provider_type: 'gemini',
        })
      ).data,
    onSuccess: (data) => {
      setSql(data.raw_sql);
      void refreshHistory();
      toast.success(data.message ?? 'SQL draft generated');
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error, 'SQL generation failed'));
    },
  });

  const executeMutation = useMutation({
    mutationFn: async () =>
      (await agentApi.execute({ raw_sql: sql, db_id: activeDatabaseId!, original_prompt: prompt })).data,
    onSuccess: (data) => {
      setResult(data.result ?? null);
      setExplainability(data.explainability ?? null);
      setVerdictStatus(data.status);
      void refreshHistory();
      if (data.status === 'approval_required' || data.status === 'pending_approval') {
        const ticket = data.approval_id ? ` #${data.approval_id}` : '';
        toast.message(`Routed to approval queue${ticket}`);
      } else if (data.status === 'denied' || data.status === 'error' || data.status === 'timeout' || data.error) {
        toast.error(data.error || `Execution blocked (${data.status})`);
      } else {
        toast.success('Query executed through governance');
      }
    },
    onError: (error: unknown) => {
      void refreshHistory();
      toast.error(getApiErrorMessage(error, 'Query execution failed'));
    },
  });

  const explainMutation = useMutation({
    mutationFn: async () =>
      (await agentApi.explain({ raw_sql: sql, db_id: activeDatabaseId!, original_prompt: prompt })).data,
    onSuccess: (data) => {
      setResult(data.result ?? null);
      setExplainability(data.explainability ?? null);
      setVerdictStatus(data.status);
      void refreshHistory();
      if (data.status === 'approval_required' || data.status === 'pending_approval') {
        toast.message('Routed to approval queue');
      } else if (data.error) {
        toast.error(data.error);
      } else {
        toast.success('Execution plan returned');
      }
    },
    onError: (error: unknown) => {
      void refreshHistory();
      toast.error(getApiErrorMessage(error, 'Explain plan failed'));
    },
  });

  const exportMutation = useMutation({
    mutationFn: async () =>
      (await agentApi.exportCsv({ raw_sql: sql, db_id: activeDatabaseId!, original_prompt: prompt })).data,
    onSuccess: (blob) => {
      const url = window.URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${activeDatabase?.name ?? 'export'}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => window.URL.revokeObjectURL(url), 100);
      void refreshHistory();
      toast.success('CSV export downloaded');
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error, 'Export failed'));
    },
  });

  const capabilityItems = useMemo(
    () => [
      { label: 'schema', active: canDiscover },
      { label: 'query', active: canQuery },
      { label: 'export', active: canExport },
      { label: 'manage', active: canManage },
    ],
    [canDiscover, canExport, canManage, canQuery],
  );

  const riskScore = explainability?.risk_metadata?.score ?? 0;
  const confScore = explainability?.confidence_score ?? 0;
  const riskTone = riskScore >= 0.7 ? 'danger' : riskScore >= 0.4 ? 'warn' : 'ok';
  const verdictTone =
    verdictStatus === 'denied' || verdictStatus === 'blocked' || verdictStatus === 'error'
      ? 'tag-danger'
      : verdictStatus === 'approval_required' || verdictStatus === 'pending_approval'
        ? 'tag-warn'
        : 'tag-positive';

  return (
    <div className="content-grid">
      <div className="gate-bar" aria-label="Active connector grants and gate status">
        <div className="gate-bar-left">
          <span className="gate-item active">
            <span>Connector</span>
            <strong className="mono">{activeDatabase ? activeDatabase.name ?? activeDatabase.db_name : 'none'}</strong>
          </span>
          {capabilityItems.map((item) => (
            <span key={item.label} className={`gate-item ${item.active ? 'active' : ''}`}>
              <span className={`status-dot ${item.active ? 'status-ok' : 'status-unknown'}`} />
              <span>{item.label}</span>
            </span>
          ))}
        </div>

        <div className="gate-bar-right">
          {explainability ? (
            <span className="gate-item active">
              <span
                className={`status-dot ${
                  verdictTone === 'tag-danger'
                    ? 'status-offline'
                    : verdictTone === 'tag-warn'
                      ? 'status-degraded'
                      : 'status-ok'
                }`}
              />
              <span>
                {verdictStatus === 'approval_required' || verdictStatus === 'pending_approval'
                  ? 'Approval required'
                  : explainability.policy_outcome.allowed
                    ? 'AST pass'
                    : 'Policy denied'}{' '}
                · Risk {riskScore.toFixed(2)} · Conf {confScore.toFixed(2)}
              </span>
            </span>
          ) : (
            <span className="gate-item">
              <span className="status-dot status-unknown" />
              <span>Awaiting query</span>
            </span>
          )}
        </div>
      </div>

      <div className="layout-two">
        <div className="stack">
          <Panel
            title="Query editor"
            subtitle={activeDatabase ? `Target connector: ${activeDatabase.name ?? activeDatabase.db_name}` : 'Select a database in the sidebar'}
            actions={
              <div className="toolbar">
                <Button onClick={() => generateMutation.mutate()} disabled={!activeDatabaseId || !canQuery || generateMutation.isPending}>
                  <Terminal size={16} strokeWidth={1.5} />
                  <span>{generateMutation.isPending ? 'Generating' : 'Generate'}</span>
                </Button>
                <Button tone="secondary" onClick={() => executeMutation.mutate()} disabled={!activeDatabaseId || !canQuery || !sql || executeMutation.isPending}>
                  <Play size={16} strokeWidth={1.5} />
                  <span>{executeMutation.isPending ? 'Running' : 'Execute'}</span>
                </Button>
                <Button tone="secondary" onClick={() => explainMutation.mutate()} disabled={!activeDatabaseId || !canQuery || !sql || explainMutation.isPending}>
                  <FileSearch size={16} strokeWidth={1.5} />
                  <span>{explainMutation.isPending ? 'Explaining' : 'Explain'}</span>
                </Button>
                <Button tone="secondary" onClick={() => exportMutation.mutate()} disabled={!activeDatabaseId || !canExport || !sql || exportMutation.isPending}>
                  <Download size={16} strokeWidth={1.5} />
                  <span>{exportMutation.isPending ? 'Exporting' : 'Export CSV'}</span>
                </Button>
              </div>
            }
          >
            {!activeDatabase ? (
              <EmptyState
                title="No database selected"
                copy="Choose a connector from the sidebar to run queries"
              />
            ) : null}
            {activeDatabase && !canQuery ? <PermissionBanner action="query" /> : null}
            {activeDatabase && canQuery && !canExport ? <PermissionBanner action="export" /> : null}
            <div className="form-grid" style={{ opacity: canQuery ? 1 : 0.55 }}>
              <div className="field">
                <label htmlFor="prompt">Prompt</label>
                <textarea
                  id="prompt"
                  className="textarea"
                  placeholder="Describe the data you need"
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="sql">SQL draft</label>
                <textarea
                  id="sql"
                  className="textarea sql-input"
                  placeholder="SELECT ..."
                  value={sql}
                  onChange={(event) => setSql(event.target.value)}
                />
              </div>
            </div>
          </Panel>

          <Panel
            title="Results"
            subtitle={result ? `${result.length} row${result.length === 1 ? '' : 's'} returned` : 'Masked rows and query plans appear here'}
          >
            {result?.length ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      {Object.keys(result[0]).map((key) => (
                        <th key={key}>{key}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.map((row, index) => (
                      <tr key={index}>
                        {Object.entries(row).map(([key, value]) => (
                          <td key={key}>{renderResultCell(value)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                title={canQuery ? 'No results yet' : 'Query access required'}
                copy={canQuery ? 'Execute or explain a SQL draft to view rows' : 'Schema discovery remains available with a discover grant'}
              />
            )}
          </Panel>
        </div>

        <div className="stack">
          <Panel
            title="Governance verdict"
            subtitle="AST outcome, risk, and confidence"
            actions={
              explainability ? (
                <Button tone="ghost" size="sm" onClick={() => setShowRawExplain((prev) => !prev)}>
                  {showRawExplain ? 'Structured' : 'Raw JSON'}
                </Button>
              ) : null
            }
          >
            {explainability ? (
              showRawExplain ? (
                <div className="code-box">
                  <pre>{prettyJson(explainability)}</pre>
                </div>
              ) : (
                <div className="verdict-grid">
                  <div className="verdict-banner">
                    <span className="text-secondary" style={{ fontSize: 13 }}>
                      {explainability.policy_outcome.reason}
                    </span>
                    <Badge className={verdictTone}>
                      {verdictStatus === 'approval_required' || verdictStatus === 'pending_approval'
                        ? 'approval required'
                        : explainability.policy_outcome.allowed
                          ? 'allowed'
                          : 'denied'}
                    </Badge>
                  </div>

                  <div className="verdict-meters">
                    <div className="meter-box">
                      <div className="meter-head">
                        <span>Risk score</span>
                        <span className="meter-value">{riskScore.toFixed(2)}</span>
                      </div>
                      <div className="meter-track">
                        <div
                          className={`meter-fill ${riskTone}`}
                          style={{ width: `${Math.min(100, Math.round(riskScore * 100))}%` }}
                        />
                      </div>
                    </div>

                    <div className="meter-box">
                      <div className="meter-head">
                        <span>Confidence</span>
                        <span className="meter-value">{confScore.toFixed(2)}</span>
                      </div>
                      <div className="meter-track">
                        <div
                          className={`meter-fill ${confScore >= 0.7 ? 'ok' : 'warn'}`}
                          style={{ width: `${Math.min(100, Math.round(confScore * 100))}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {explainability.risk_metadata.flags.length ? (
                    <div className="verdict-section">
                      <span className="verdict-section-label">Risk flags</span>
                      <div className="tag-list">
                        {explainability.risk_metadata.flags.map((flag) => (
                          <Badge key={flag} className="tag-warn">{flag}</Badge>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <div className="verdict-section">
                    <span className="verdict-section-label">Tables referenced</span>
                    <div className="tag-list">
                      {explainability.tables_referenced.length ? (
                        explainability.tables_referenced.map((tbl) => (
                          <Badge key={tbl}>{tbl}</Badge>
                        ))
                      ) : (
                        <span className="text-muted mono" style={{ fontSize: 12 }}>None</span>
                      )}
                    </div>
                  </div>
                </div>
              )
            ) : (
              <EmptyState title="No verdict yet" copy="Run or explain SQL to inspect policy and risk gates" />
            )}
          </Panel>

          <Panel title="Schema explorer" subtitle="Live PostgreSQL tables and columns">
            {canDiscover ? (
              schemaQuery.isLoading ? (
                <div className="actor-meta">Loading schema</div>
              ) : schemaTables.length ? (
                <div className="schema-tree">
                  {schemaTables.map(([tableName, info]) => {
                    const columns = info.structure?.columns ?? [];
                    return (
                      <div key={tableName} className="schema-table-card">
                        <div className="schema-table-head">
                          <span>{tableName}</span>
                          <span className="text-muted">{columns.length} cols</span>
                        </div>
                        <div className="schema-col-list">
                          {columns.map((col) => (
                            <div key={col.name} className="schema-col-row">
                              <span className="schema-col-name">
                                <span>{col.name}</span>
                                {col.primary_key ? <Badge className="tag-accent">PK</Badge> : null}
                              </span>
                              <span className="schema-col-type">{col.type}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <EmptyState title="Schema empty" copy="No tables discovered on this connector" />
              )
            ) : (
              <PermissionBanner action="discover" />
            )}
          </Panel>

          <Panel title="Recent history" subtitle="Latest workspace activity on this connector">
            {historyQuery.isLoading ? (
              <div className="actor-meta">Loading history</div>
            ) : historyQuery.data?.length ? (
              <div className="stack-sm">
                {historyQuery.data.slice(0, 5).map((item) => (
                  <div key={item.id} className="item-card">
                    <div className="item-card-head">
                      <Badge className={item.status === 'success' ? 'tag-positive' : 'tag-danger'}>
                        {item.status}
                      </Badge>
                      <span className="mono text-muted" style={{ fontSize: 12 }}>
                        {formatDate(item.timestamp)}
                      </span>
                    </div>
                    <p className="text-secondary" style={{ fontSize: 13 }}>
                      {item.prompt ?? item.raw_sql ?? 'No query text'}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState title="No query history" copy="Executed queries will appear here" />
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
