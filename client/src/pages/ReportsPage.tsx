import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { reportsApi } from '@/api/reports';
import { workflowApi } from '@/api/workflow';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Panel } from '@/components/ui/Panel';
import { getApiErrorMessage } from '@/lib/errors';
import { formatDate } from '@/lib/format';
import { useSessionStore } from '@/store/session';

export function ReportsPage() {
  const queryClient = useQueryClient();
  const currentUser = useSessionStore((state) => state.currentUser);
  const activeDatabaseId = useSessionStore((state) => state.activeDatabaseId);
  const workspaceId = currentUser?.workspace_id ?? null;

  const [payload, setPayload] = useState({
    name: 'Daily revenue digest',
    saved_query_id: 0,
    database_id: activeDatabaseId ?? 0,
    schedule_cron: '0 9 * * *',
    delivery_config: '{"email": ["ops@acme.io"]}',
    is_enabled: true,
  });

  const reportsQuery = useQuery({
    queryKey: ['reports', workspaceId],
    enabled: Boolean(workspaceId),
    queryFn: async () => (await reportsApi.list()).data,
  });

  const queriesQuery = useQuery({
    queryKey: ['workflows', workspaceId],
    enabled: Boolean(workspaceId),
    queryFn: async () => (await workflowApi.list()).data,
  });

  const createReport = useMutation({
    mutationFn: async () => {
      if (!payload.name.trim()) throw new Error('Report name is required');
      if (!payload.saved_query_id || Number(payload.saved_query_id) === 0) {
        throw new Error('Select a saved query');
      }
      const dbId = Number(payload.database_id || activeDatabaseId);
      if (!dbId) throw new Error('Select a target database connector');

      let parsedConfig: Record<string, unknown>;
      try {
        parsedConfig = JSON.parse(payload.delivery_config);
      } catch {
        throw new Error('Delivery config JSON is malformed');
      }

      return reportsApi.create({
        name: payload.name.trim(),
        saved_query_id: Number(payload.saved_query_id),
        database_id: dbId,
        schedule_cron: payload.schedule_cron.trim(),
        delivery_config: parsedConfig,
        is_enabled: payload.is_enabled,
      });
    },
    onSuccess: async () => {
      toast.success('Report created');
      await queryClient.invalidateQueries({ queryKey: ['reports'] });
    },
    onError: (error: unknown) => toast.error(getApiErrorMessage(error, 'Report creation failed')),
  });

  const runReport = useMutation({
    mutationFn: async (reportId: number) => {
      if (!activeDatabaseId) {
        throw new Error('Select a database in the sidebar before running');
      }
      return reportsApi.run(reportId, activeDatabaseId);
    },
    onSuccess: async () => {
      toast.success('Report run completed');
      await queryClient.invalidateQueries({ queryKey: ['reports'] });
    },
    onError: (error: unknown) => toast.error(getApiErrorMessage(error, 'Report run failed')),
  });

  return (
    <div className="layout-two-even">
      <div className="stack">
        <Panel title="Scheduled reports" subtitle="Automated query runs executed through workspace governance">
          {reportsQuery.data?.length ? (
            <div className="stack-sm">
              {reportsQuery.data.map((report) => (
                <div key={report.id} className="item-card">
                  <div className="item-card-head">
                    <span className="item-card-title">{report.name}</span>
                    <Badge className={report.is_enabled ? 'tag-positive' : ''}>
                      {report.is_enabled ? 'enabled' : 'disabled'}
                    </Badge>
                  </div>
                  <div className="item-card-meta">
                    <span>Connector #{report.database_id}</span>
                    <span>Query #{report.saved_query_id}</span>
                    <span>cron {report.schedule_cron}</span>
                    <span>Last run {formatDate(report.last_ran_at)}</span>
                  </div>
                  <div className="toolbar">
                    <Button
                      tone="secondary"
                      size="sm"
                      onClick={() => runReport.mutate(report.id)}
                      disabled={!activeDatabaseId || runReport.isPending}
                    >
                      {runReport.isPending ? 'Running' : 'Run now'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="No scheduled reports" copy="Bind a saved query to a schedule to automate delivery" />
          )}
        </Panel>
      </div>

      <div className="stack">
        <Panel title="Create report" subtitle="Bind a saved query and connector to a cron schedule">
          <form className="form-grid" onSubmit={(event) => { event.preventDefault(); createReport.mutate(); }}>
            <div className="field">
              <label htmlFor="report-name">Report name</label>
              <input id="report-name" className="input" value={payload.name} onChange={(event) => setPayload((state) => ({ ...state, name: event.target.value }))} />
            </div>
            <div className="field">
              <label htmlFor="report-query">Saved query</label>
              <select id="report-query" className="select" value={payload.saved_query_id} onChange={(event) => setPayload((state) => ({ ...state, saved_query_id: Number(event.target.value) }))}>
                <option value={0}>Select saved query</option>
                {queriesQuery.data?.map((query) => (
                  <option key={query.id} value={query.id}>{query.name}</option>
                ))}
              </select>
            </div>
            <div className="mini-grid">
              <div className="field">
                <label htmlFor="report-db">Database ID</label>
                <input id="report-db" className="input" value={payload.database_id || activeDatabaseId || ''} onChange={(event) => setPayload((state) => ({ ...state, database_id: Number(event.target.value) }))} placeholder="Database ID" />
              </div>
              <div className="field">
                <label htmlFor="report-cron">Cron schedule</label>
                <input id="report-cron" className="input mono" value={payload.schedule_cron} onChange={(event) => setPayload((state) => ({ ...state, schedule_cron: event.target.value }))} />
              </div>
            </div>
            <div className="field">
              <label htmlFor="report-config">Delivery config JSON</label>
              <textarea id="report-config" className="textarea sql-input" value={payload.delivery_config} onChange={(event) => setPayload((state) => ({ ...state, delivery_config: event.target.value }))} />
            </div>
            <Button type="submit" disabled={createReport.isPending}>
              {createReport.isPending ? 'Creating' : 'Create report'}
            </Button>
          </form>
        </Panel>
      </div>
    </div>
  );
}
