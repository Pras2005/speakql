import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { workflowApi } from '@/api/workflow';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Panel } from '@/components/ui/Panel';
import { getApiErrorMessage } from '@/lib/errors';
import { formatDate, prettyJson } from '@/lib/format';
import type { GovernedQueryResponse } from '@/lib/types';
import { useSessionStore } from '@/store/session';

export function WorkflowPage() {
  const queryClient = useQueryClient();
  const currentUser = useSessionStore((state) => state.currentUser);
  const activeDatabaseId = useSessionStore((state) => state.activeDatabaseId);
  const workspaceId = currentUser?.workspace_id ?? null;

  const [draft, setDraft] = useState({
    name: 'Top customers revenue',
    sql: "SELECT c.full_name, c.email, SUM(o.amount) AS total_spent FROM customers c JOIN orders o ON c.id = o.customer_id WHERE o.status = 'completed' GROUP BY c.full_name, c.email ORDER BY total_spent DESC LIMIT 10;",
    prompt: 'Show top customers by completed order revenue',
    description: 'Governed revenue breakdown by customer',
    tags: 'revenue,customers',
  });
  const [replayResponse, setReplayResponse] = useState<GovernedQueryResponse | null>(null);

  const queriesQuery = useQuery({
    queryKey: ['workflows', workspaceId],
    enabled: Boolean(workspaceId),
    queryFn: async () => (await workflowApi.list()).data,
  });

  const createMutation = useMutation({
    mutationFn: async () => workflowApi.create(draft),
    onSuccess: async () => {
      toast.success('Query saved');
      await queryClient.invalidateQueries({ queryKey: ['workflows'] });
    },
    onError: (error: unknown) => toast.error(getApiErrorMessage(error, 'Could not save query draft')),
  });

  const submitMutation = useMutation({
    mutationFn: async (queryId: number) => workflowApi.submit(queryId),
    onSuccess: async () => {
      toast.success('Submitted for review');
      await queryClient.invalidateQueries({ queryKey: ['workflows'] });
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error, 'Could not submit query for review'));
    },
  });

  const replayMutation = useMutation({
    mutationFn: async (queryId: number) => {
      if (!activeDatabaseId) {
        throw new Error('Select a database in the sidebar before replaying');
      }
      return (await workflowApi.replay(queryId, activeDatabaseId)).data;
    },
    onSuccess: (data) => {
      setReplayResponse(data);
      if (data.status === 'approval_required' || data.status === 'pending_approval') {
        toast.message('Replay routed to approval queue');
      } else if (data.status === 'denied' || data.status === 'error' || data.status === 'timeout' || data.error) {
        toast.error(data.error || `Replay blocked (${data.status})`);
      } else {
        toast.success('Replay completed through governance');
      }
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error, 'Replay failed'));
    },
  });

  return (
    <div className="layout-two-even">
      <div className="stack">
        <Panel title="Saved queries" subtitle="Versioned SQL assets with review states and snapshot replay">
          {queriesQuery.data?.length ? (
            <div className="stack-sm">
              {queriesQuery.data.map((query) => (
                <div key={query.id} className="item-card">
                  <div className="item-card-head">
                    <div style={{ display: 'grid', gap: 4 }}>
                      <span className="item-card-title">{query.name}</span>
                      {query.description ? (
                        <span className="text-muted" style={{ fontSize: 13 }}>{query.description}</span>
                      ) : null}
                    </div>
                    <Badge className={query.status === 'approved' ? 'tag-positive' : query.status === 'submitted' ? 'tag-warn' : ''}>
                      {query.status}
                    </Badge>
                  </div>
                  <div className="code-box"><pre>{query.sql}</pre></div>
                  <div className="item-card-meta">
                    <span>{query.visibility}</span>
                    <span>Updated {formatDate(query.updated_at)}</span>
                  </div>
                  <div className="toolbar">
                    <Button
                      tone="secondary"
                      size="sm"
                      onClick={() => submitMutation.mutate(query.id)}
                      disabled={submitMutation.isPending || query.status !== 'draft'}
                    >
                      {submitMutation.isPending ? 'Submitting' : 'Submit for review'}
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => replayMutation.mutate(query.id)}
                      disabled={!activeDatabaseId || replayMutation.isPending}
                    >
                      {replayMutation.isPending ? 'Replaying' : 'Replay on active database'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="No saved queries" copy="Save a SQL draft to enable peer review, replay, and reports" />
          )}
        </Panel>
      </div>

      <div className="stack">
        <Panel title="Replay output" subtitle="Governed replay result and explainability">
          {replayResponse ? (
            <div className="stack-sm">
              <div className="verdict-banner">
                <span className="gate-item active">
                  <span className={`status-dot ${replayResponse.status === 'success' ? 'status-ok' : 'status-degraded'}`} />
                  <span className="mono">
                    {replayResponse.status} · Risk {replayResponse.explainability.risk_metadata.score.toFixed(2)} · Conf {replayResponse.explainability.confidence_score.toFixed(2)}
                  </span>
                </span>
                <Badge>{replayResponse.result?.length ?? 0} rows</Badge>
              </div>
              <div className="code-box">
                <pre>{prettyJson(replayResponse)}</pre>
              </div>
            </div>
          ) : (
            <EmptyState title="No replay output" copy="Replay any saved query to inspect its governed response" />
          )}
        </Panel>

        <Panel title="New query draft" subtitle="Capture SQL with prompt context and tags">
          <form className="form-grid" onSubmit={(event) => { event.preventDefault(); createMutation.mutate(); }}>
            <div className="field">
              <label htmlFor="draft-name">Query name</label>
              <input id="draft-name" className="input" value={draft.name} onChange={(event) => setDraft((state) => ({ ...state, name: event.target.value }))} />
            </div>
            <div className="field">
              <label htmlFor="draft-prompt">Prompt</label>
              <input id="draft-prompt" className="input" value={draft.prompt} onChange={(event) => setDraft((state) => ({ ...state, prompt: event.target.value }))} />
            </div>
            <div className="field">
              <label htmlFor="draft-sql">SQL</label>
              <textarea id="draft-sql" className="textarea sql-input" value={draft.sql} onChange={(event) => setDraft((state) => ({ ...state, sql: event.target.value }))} />
            </div>
            <div className="mini-grid">
              <div className="field">
                <label htmlFor="draft-desc">Description</label>
                <input id="draft-desc" className="input" value={draft.description} onChange={(event) => setDraft((state) => ({ ...state, description: event.target.value }))} />
              </div>
              <div className="field">
                <label htmlFor="draft-tags">Tags</label>
                <input id="draft-tags" className="input" value={draft.tags} onChange={(event) => setDraft((state) => ({ ...state, tags: event.target.value }))} />
              </div>
            </div>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Saving' : 'Save query'}
            </Button>
          </form>
        </Panel>
      </div>
    </div>
  );
}
