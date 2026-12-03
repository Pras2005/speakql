import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { catalogApi } from '@/api/catalog';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Panel } from '@/components/ui/Panel';
import { PermissionBanner } from '@/components/ui/PermissionBanner';
import { getApiErrorMessage } from '@/lib/errors';
import { useSessionStore } from '@/store/session';

export function CatalogPage() {
  const queryClient = useQueryClient();
  const currentUser = useSessionStore((state) => state.currentUser);
  const workspaceId = currentUser?.workspace_id ?? null;
  const canEdit = currentUser?.role === 'admin' || currentUser?.role === 'compliance_admin';

  const [newTerm, setNewTerm] = useState({ term: '', definition: '', maps_to_table: '', maps_to_column: '' });
  const [newMetric, setNewMetric] = useState({ name: '', sql_expression: '', description: '' });

  const entriesQuery = useQuery({
    queryKey: ['catalog', workspaceId],
    enabled: Boolean(workspaceId),
    queryFn: async () => (await catalogApi.entries()).data,
  });
  const glossaryQuery = useQuery({
    queryKey: ['glossary', workspaceId],
    enabled: Boolean(workspaceId),
    queryFn: async () => (await catalogApi.glossary()).data,
  });
  const metricsQuery = useQuery({
    queryKey: ['metrics', workspaceId],
    enabled: Boolean(workspaceId),
    queryFn: async () => (await catalogApi.metrics()).data,
  });

  const createTerm = useMutation({
    mutationFn: async () => {
      if (!newTerm.term.trim()) throw new Error('Glossary term is required');
      if (!newTerm.definition.trim()) throw new Error('Definition is required');
      return catalogApi.createGlossary({
        term: newTerm.term.trim(),
        definition: newTerm.definition.trim(),
        maps_to_table: newTerm.maps_to_table.trim() || undefined,
        maps_to_column: newTerm.maps_to_column.trim() || undefined,
      });
    },
    onSuccess: async () => {
      setNewTerm({ term: '', definition: '', maps_to_table: '', maps_to_column: '' });
      await queryClient.invalidateQueries({ queryKey: ['glossary'] });
      toast.success('Glossary term added');
    },
    onError: (error: unknown) =>
      toast.error(getApiErrorMessage(error, 'Compliance role required to add glossary terms')),
  });

  const createMetric = useMutation({
    mutationFn: async () => {
      if (!newMetric.name.trim()) throw new Error('Metric name is required');
      if (!newMetric.sql_expression.trim()) throw new Error('SQL expression is required');
      return catalogApi.createMetric({
        name: newMetric.name.trim(),
        sql_expression: newMetric.sql_expression.trim(),
        description: newMetric.description.trim() || undefined,
      });
    },
    onSuccess: async () => {
      setNewMetric({ name: '', sql_expression: '', description: '' });
      await queryClient.invalidateQueries({ queryKey: ['metrics'] });
      toast.success('Metric definition added');
    },
    onError: (error: unknown) =>
      toast.error(getApiErrorMessage(error, 'Compliance role required to add metrics')),
  });

  const publishTable = useMutation({
    mutationFn: async (entry: { db_id: number; table_name: string; description?: string | null }) =>
      catalogApi.publish({
        db_id: entry.db_id,
        table_name: entry.table_name,
        description: entry.description || `Published table: ${entry.table_name}`,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      toast.success('Table published');
    },
    onError: (error: unknown) => toast.error(getApiErrorMessage(error, 'Could not publish table')),
  });

  const certifyMetric = useMutation({
    mutationFn: async (metricId: number) => catalogApi.certifyMetric(metricId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['metrics'] });
      toast.success('Metric certified');
    },
    onError: (error: unknown) => toast.error(getApiErrorMessage(error, 'Could not certify metric')),
  });

  return (
    <div className="layout-two-even">
      <div className="stack">
        <Panel title="Catalog tables" subtitle="Published and discovered tables in the semantic layer">
          {entriesQuery.data?.length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Table</th>
                    <th>Description</th>
                    <th>Status</th>
                    {canEdit ? <th /> : null}
                  </tr>
                </thead>
                <tbody>
                  {entriesQuery.data.map((entry) => (
                    <tr key={entry.id}>
                      <td className="mono">{entry.table_name}</td>
                      <td className="text-secondary">{entry.description ?? 'No description'}</td>
                      <td>
                        <Badge className={entry.status === 'published' ? 'tag-positive' : ''}>
                          {entry.status}
                        </Badge>
                      </td>
                      {canEdit ? (
                        <td>
                          {entry.status !== 'published' ? (
                            <Button
                              tone="secondary"
                              size="sm"
                              onClick={() => publishTable.mutate(entry)}
                              disabled={publishTable.isPending}
                            >
                              Publish
                            </Button>
                          ) : null}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="No catalog entries" copy="Refresh a connector catalog to discover workspace tables" />
          )}
        </Panel>

        <Panel title="Business glossary" subtitle="Domain terms mapped to database tables and columns">
          {glossaryQuery.data?.length ? (
            <div className="stack-sm">
              {glossaryQuery.data.map((term) => (
                <div className="item-card" key={term.id}>
                  <div className="item-card-head">
                    <span className="item-card-title">{term.term}</span>
                    {term.maps_to_table ? (
                      <Badge>
                        {term.maps_to_table}
                        {term.maps_to_column ? `.${term.maps_to_column}` : ''}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="text-secondary" style={{ fontSize: 13 }}>{term.definition}</p>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="No glossary terms" copy="Define business vocabulary to ground SQL generation" />
          )}
        </Panel>
      </div>

      <div className="stack">
        <Panel title="Metrics" subtitle="Certified SQL expressions injected into the agent context">
          {metricsQuery.data?.length ? (
            <div className="stack-sm">
              {metricsQuery.data.map((metric) => (
                <div className="item-card" key={metric.id}>
                  <div className="item-card-head">
                    <span className="item-card-title">{metric.name}</span>
                    <div className="toolbar">
                      <Badge className={metric.status === 'certified' ? 'tag-positive' : ''}>
                        {metric.status}
                      </Badge>
                      {canEdit && metric.status !== 'certified' ? (
                        <Button
                          tone="secondary"
                          size="sm"
                          onClick={() => certifyMetric.mutate(metric.id)}
                          disabled={certifyMetric.isPending}
                        >
                          Certify
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  {metric.description ? (
                    <p className="text-secondary" style={{ fontSize: 13 }}>{metric.description}</p>
                  ) : null}
                  <div className="code-box"><pre>{metric.sql_expression}</pre></div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="No metrics" copy="Add SQL expressions to standardize KPI definitions" />
          )}
        </Panel>

        <Panel title="Add glossary term" subtitle="Map a business term to a table and column">
          {!canEdit ? <PermissionBanner action="manage" /> : null}
          <form className="form-grid" onSubmit={(event) => { event.preventDefault(); createTerm.mutate(); }}>
            <div className="field">
              <label htmlFor="term-name">Term</label>
              <input id="term-name" className="input" placeholder="ARR" value={newTerm.term} onChange={(event) => setNewTerm((state) => ({ ...state, term: event.target.value }))} />
            </div>
            <div className="field">
              <label htmlFor="term-def">Definition</label>
              <textarea id="term-def" className="textarea" placeholder="Annual recurring revenue" value={newTerm.definition} onChange={(event) => setNewTerm((state) => ({ ...state, definition: event.target.value }))} />
            </div>
            <div className="mini-grid">
              <div className="field">
                <label htmlFor="term-table">Table</label>
                <input id="term-table" className="input" placeholder="orders" value={newTerm.maps_to_table} onChange={(event) => setNewTerm((state) => ({ ...state, maps_to_table: event.target.value }))} />
              </div>
              <div className="field">
                <label htmlFor="term-col">Column</label>
                <input id="term-col" className="input" placeholder="amount" value={newTerm.maps_to_column} onChange={(event) => setNewTerm((state) => ({ ...state, maps_to_column: event.target.value }))} />
              </div>
            </div>
            <Button type="submit" disabled={!canEdit || createTerm.isPending || !newTerm.term.trim() || !newTerm.definition.trim()}>
              {createTerm.isPending ? 'Adding' : 'Add term'}
            </Button>
          </form>
        </Panel>

        <Panel title="Add metric" subtitle="Define a reusable SQL KPI expression">
          {!canEdit ? <PermissionBanner action="manage" /> : null}
          <form className="form-grid" onSubmit={(event) => { event.preventDefault(); createMetric.mutate(); }}>
            <div className="field">
              <label htmlFor="metric-name">Metric name</label>
              <input id="metric-name" className="input" placeholder="Net revenue" value={newMetric.name} onChange={(event) => setNewMetric((state) => ({ ...state, name: event.target.value }))} />
            </div>
            <div className="field">
              <label htmlFor="metric-sql">SQL expression</label>
              <textarea id="metric-sql" className="textarea sql-input" placeholder="SUM(amount)" value={newMetric.sql_expression} onChange={(event) => setNewMetric((state) => ({ ...state, sql_expression: event.target.value }))} />
            </div>
            <div className="field">
              <label htmlFor="metric-desc">Description</label>
              <input id="metric-desc" className="input" placeholder="Completed order revenue" value={newMetric.description} onChange={(event) => setNewMetric((state) => ({ ...state, description: event.target.value }))} />
            </div>
            <Button type="submit" disabled={!canEdit || createMetric.isPending || !newMetric.name.trim() || !newMetric.sql_expression.trim()}>
              {createMetric.isPending ? 'Adding' : 'Add metric'}
            </Button>
          </form>
        </Panel>
      </div>
    </div>
  );
}
