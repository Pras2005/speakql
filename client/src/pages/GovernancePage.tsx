import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { healthApi } from '@/api/databases';
import { governanceApi } from '@/api/governance';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Panel } from '@/components/ui/Panel';
import { PermissionBanner } from '@/components/ui/PermissionBanner';
import { getApiErrorMessage } from '@/lib/errors';
import { formatDate, prettyJson, statusClass } from '@/lib/format';
import { useSessionStore } from '@/store/session';

export function GovernancePage() {
  const queryClient = useQueryClient();
  const currentUser = useSessionStore((state) => state.currentUser);
  const workspaceId = currentUser?.workspace_id ?? null;
  const canGovern = currentUser?.role === 'admin' || currentUser?.role === 'compliance_admin';

  const [policyForm, setPolicyForm] = useState({
    name: 'Production guardrail',
    description: 'Block direct secrets access and cap row blast radius',
    priority: 0,
    rules: '{\n  "blocked_tables": ["secrets"],\n  "row_limit": 250\n}',
  });

  const [ruleForm, setRuleForm] = useState({
    table_name: 'customers',
    column_name: 'email',
    label: 'pii',
    masking_strategy: 'redact',
    priority: 10,
    restricted_roles: 'viewer',
  });

  const [denyReasons, setDenyReasons] = useState<Record<number, string>>({});

  const policiesQuery = useQuery({
    queryKey: ['policies', workspaceId],
    enabled: Boolean(workspaceId && canGovern),
    queryFn: async () => (await governanceApi.policies()).data,
  });
  const rulesQuery = useQuery({
    queryKey: ['sensitivity-rules', workspaceId],
    enabled: Boolean(workspaceId && canGovern),
    queryFn: async () => (await governanceApi.sensitivityRules()).data,
  });
  const approvalsQuery = useQuery({
    queryKey: ['approvals', workspaceId],
    enabled: Boolean(workspaceId && canGovern),
    queryFn: async () => (await governanceApi.pendingApprovals()).data,
  });
  const auditQuery = useQuery({
    queryKey: ['audit', workspaceId],
    enabled: Boolean(workspaceId && canGovern),
    queryFn: async () => (await governanceApi.auditLogs()).data,
  });
  const verificationQuery = useQuery({
    queryKey: ['audit-verification', workspaceId],
    enabled: Boolean(workspaceId && canGovern),
    queryFn: async () => (await governanceApi.verifyAudit()).data,
  });
  const healthQuery = useQuery({
    queryKey: ['connector-health', workspaceId],
    enabled: Boolean(workspaceId && canGovern),
    queryFn: async () => (await healthApi.list()).data,
  });

  const createPolicy = useMutation({
    mutationFn: async () => {
      let parsedRules: Record<string, unknown>;
      try {
        parsedRules = JSON.parse(policyForm.rules);
      } catch {
        throw new Error('Rules JSON is malformed');
      }
      return governanceApi.createPolicy({
        name: policyForm.name,
        description: policyForm.description,
        priority: policyForm.priority,
        rules: parsedRules,
      });
    },
    onSuccess: async () => {
      toast.success('Policy created');
      await queryClient.invalidateQueries({ queryKey: ['policies'] });
      await queryClient.invalidateQueries({ queryKey: ['audit'] });
    },
    onError: (error: unknown) => toast.error(getApiErrorMessage(error, 'Policy creation failed')),
  });

  const createRule = useMutation({
    mutationFn: async () =>
      governanceApi.createSensitivityRule({
        table_name: ruleForm.table_name,
        column_name: ruleForm.column_name,
        label: ruleForm.label,
        masking_strategy: ruleForm.masking_strategy,
        priority: ruleForm.priority,
        restricted_roles: ruleForm.restricted_roles.split(',').map((item) => item.trim()).filter(Boolean),
      }),
    onSuccess: async () => {
      toast.success('Sensitivity rule created');
      await queryClient.invalidateQueries({ queryKey: ['sensitivity-rules'] });
    },
    onError: (error: unknown) => toast.error(getApiErrorMessage(error, 'Rule creation failed')),
  });

  const approveMutation = useMutation({
    mutationFn: async (requestId: number) => governanceApi.approve(requestId),
    onSuccess: async () => {
      toast.success('Approval granted');
      await queryClient.invalidateQueries({ queryKey: ['approvals'] });
      await queryClient.invalidateQueries({ queryKey: ['audit'] });
      await queryClient.invalidateQueries({ queryKey: ['audit-verification'] });
    },
    onError: (error: unknown) => toast.error(getApiErrorMessage(error, 'Could not approve request')),
  });

  const denyMutation = useMutation({
    mutationFn: async ({ requestId, reason }: { requestId: number; reason: string }) =>
      governanceApi.deny(requestId, reason || 'Denied from governance console'),
    onSuccess: async () => {
      toast.success('Approval denied');
      await queryClient.invalidateQueries({ queryKey: ['approvals'] });
      await queryClient.invalidateQueries({ queryKey: ['audit'] });
      await queryClient.invalidateQueries({ queryKey: ['audit-verification'] });
    },
    onError: (error: unknown) => toast.error(getApiErrorMessage(error, 'Could not deny request')),
  });

  const refreshHealthMutation = useMutation({
    mutationFn: async (databaseId: number) => (await healthApi.refresh(databaseId)).data,
    onSuccess: async (data) => {
      toast.success(`${data.db_name}: ${data.status}`);
      await queryClient.invalidateQueries({ queryKey: ['connector-health'] });
      await queryClient.invalidateQueries({ queryKey: ['databases'] });
      await queryClient.invalidateQueries({ queryKey: ['audit'] });
      await queryClient.invalidateQueries({ queryKey: ['audit-verification'] });
    },
    onError: (error: unknown) => toast.error(getApiErrorMessage(error, 'Health check failed')),
  });

  if (!canGovern) {
    return (
      <Panel title="Restricted access" subtitle="Compliance or admin role required">
        <PermissionBanner action="manage" />
      </Panel>
    );
  }

  const isChainValid = verificationQuery.data?.is_valid;

  return (
    <div className="content-grid">
      <div className="stat-row">
        <div className="stat-card">
          <div className="stat-label">Audit chain integrity</div>
          <div className="stat-value-row">
            <span className={`stat-value ${isChainValid ? 'positive' : verificationQuery.data ? 'danger' : ''}`}>
              {isChainValid ? 'Valid' : verificationQuery.data ? 'Compromised' : 'Checking'}
            </span>
          </div>
          <div className="stat-meta">
            <span className="gate-item active">
              <span className={`status-dot ${isChainValid ? 'status-ok' : verificationQuery.data ? 'status-offline' : 'status-unknown'}`} />
              <span>
                {verificationQuery.data
                  ? `Verified ${formatDate(verificationQuery.data.timestamp)}`
                  : 'Verifying SHA-256 chain'}
              </span>
            </span>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Pending approvals</div>
          <div className="stat-value-row">
            <span className="stat-value">{approvalsQuery.data?.length ?? 0}</span>
          </div>
          <div className="stat-meta">Flagged queries awaiting review</div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Connector health</div>
          <div className="stat-value-row">
            <span className="stat-value">{healthQuery.data?.length ?? 0}</span>
            <span className="stat-meta">active connectors</span>
          </div>
          {healthQuery.data?.length ? (
            <div className="stack-sm">
              {healthQuery.data.map((item) => (
                <div key={item.id} className="health-row">
                  <span className="health-row-left">
                    <span className={`status-dot ${statusClass(item.status)}`} />
                    <span>{item.db_name}</span>
                    <span className="mono text-muted" style={{ fontSize: 12 }}>{item.status}</span>
                  </span>
                  <Button
                    tone="secondary"
                    size="sm"
                    onClick={() => refreshHealthMutation.mutate(item.id)}
                    disabled={refreshHealthMutation.isPending}
                  >
                    Check
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <div className="stat-meta">No workspace connectors registered</div>
          )}
        </div>
      </div>

      <div className="layout-two-even">
        <div className="stack">
          <Panel title="Approvals queue" subtitle="Review flagged queries before execution">
            {approvalsQuery.data?.length ? (
              <div className="stack-sm">
                {approvalsQuery.data.map((approval) => (
                  <div key={approval.id} className="item-card">
                    <div className="item-card-head">
                      <span className="item-card-title">Request #{approval.id}</span>
                      <Badge className="tag-warn">Risk {(approval.risk_score ?? 0).toFixed(2)}</Badge>
                    </div>
                    {approval.original_prompt ? (
                      <p className="text-secondary" style={{ fontSize: 13 }}>{approval.original_prompt}</p>
                    ) : null}
                    <div className="code-box">
                      <pre>{approval.sql_query}</pre>
                    </div>
                    <div className="item-card-meta">
                      <span>Connector #{approval.db_id}</span>
                      <span>{formatDate(approval.created_at)}</span>
                    </div>
                    <div className="field">
                      <label htmlFor={`deny-reason-${approval.id}`}>Denial reason</label>
                      <input
                        id={`deny-reason-${approval.id}`}
                        className="input"
                        placeholder="Optional reason for denial"
                        value={denyReasons[approval.id] ?? ''}
                        onChange={(event) => setDenyReasons((prev) => ({ ...prev, [approval.id]: event.target.value }))}
                      />
                    </div>
                    <div className="toolbar">
                      <Button size="sm" onClick={() => approveMutation.mutate(approval.id)} disabled={approveMutation.isPending}>
                        Approve
                      </Button>
                      <Button
                        tone="danger"
                        size="sm"
                        onClick={() => denyMutation.mutate({ requestId: approval.id, reason: denyReasons[approval.id] ?? '' })}
                        disabled={denyMutation.isPending}
                      >
                        Deny
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState title="No pending approvals" copy="High-risk and low-confidence queries appear here for review" />
            )}
          </Panel>

          <Panel title="Policies" subtitle="Active AST guardrails, blocked tables, and row caps">
            {policiesQuery.data?.length ? (
              <div className="stack-sm">
                {policiesQuery.data.map((policy) => (
                  <div key={policy.id} className="item-card">
                    <div className="item-card-head">
                      <span className="item-card-title">{policy.name}</span>
                      <Badge>priority {policy.priority}</Badge>
                    </div>
                    {policy.description ? (
                      <p className="text-secondary" style={{ fontSize: 13 }}>{policy.description}</p>
                    ) : null}
                    <div className="code-box">
                      <pre>{prettyJson(policy.rules_json)}</pre>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState title="No active policies" copy="Add AST rules and row limits for this workspace" />
            )}
          </Panel>

          <Panel title="Sensitivity rules" subtitle="Late-binding column masking applied after execution">
            {rulesQuery.data?.length ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Table</th>
                      <th>Column</th>
                      <th>Strategy</th>
                      <th>Roles</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rulesQuery.data.map((rule) => (
                      <tr key={rule.id}>
                        <td className="mono">{rule.table_name}</td>
                        <td className="mono">{rule.column_name}</td>
                        <td><Badge className="tag-warn">{rule.masking_strategy}</Badge></td>
                        <td className="mono text-secondary">{rule.restricted_roles.join(', ') || 'all'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState title="No sensitivity rules" copy="Define column-level redaction or partial masking rules" />
            )}
          </Panel>
        </div>

        <div className="stack">
          <Panel title="Audit ledger" subtitle="Cryptographically chained workspace events">
            {auditQuery.data?.events?.length ? (
              <div className="audit-scroll">
                {auditQuery.data.events.slice(0, 8).map((event) => (
                  <div key={event.id} className="item-card">
                    <div className="item-card-head">
                      <Badge className={event.event_type.includes('DENIED') ? 'tag-danger' : event.event_type.includes('APPROVAL') ? 'tag-warn' : 'tag-accent'}>
                        {event.event_type}
                      </Badge>
                      <span className="mono text-muted" style={{ fontSize: 12 }}>
                        {formatDate(event.created_at)}
                      </span>
                    </div>
                    {event.hash ? (
                      <div className="item-card-meta">
                        <span>sha256:{event.hash.slice(0, 12)}</span>
                        <span>prev:{event.previous_hash ? event.previous_hash.slice(0, 12) : 'GENESIS'}</span>
                      </div>
                    ) : null}
                    <div className="code-box">
                      <pre>{prettyJson(event.details ?? {})}</pre>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState title="No audit events" copy="Workspace executions and governance actions are logged here" />
            )}
          </Panel>

          <Panel title="Create policy" subtitle="Define workspace-level AST guardrails in JSON">
            <form className="form-grid" onSubmit={(event) => { event.preventDefault(); createPolicy.mutate(); }}>
              <div className="mini-grid">
                <div className="field">
                  <label htmlFor="policy-name">Name</label>
                  <input id="policy-name" className="input" value={policyForm.name} onChange={(event) => setPolicyForm((state) => ({ ...state, name: event.target.value }))} />
                </div>
                <div className="field">
                  <label htmlFor="policy-priority">Priority</label>
                  <input id="policy-priority" className="input" type="number" value={policyForm.priority} onChange={(event) => setPolicyForm((state) => ({ ...state, priority: Number(event.target.value) }))} />
                </div>
              </div>
              <div className="field">
                <label htmlFor="policy-desc">Description</label>
                <input id="policy-desc" className="input" value={policyForm.description} onChange={(event) => setPolicyForm((state) => ({ ...state, description: event.target.value }))} />
              </div>
              <div className="field">
                <label htmlFor="policy-rules">Rules JSON</label>
                <textarea id="policy-rules" className="textarea sql-input" value={policyForm.rules} onChange={(event) => setPolicyForm((state) => ({ ...state, rules: event.target.value }))} />
              </div>
              <Button type="submit" disabled={createPolicy.isPending}>
                {createPolicy.isPending ? 'Creating' : 'Create policy'}
              </Button>
            </form>
          </Panel>

          <Panel title="Create masking rule" subtitle="Bind a masking strategy to a table column">
            <form className="form-grid" onSubmit={(event) => { event.preventDefault(); createRule.mutate(); }}>
              <div className="mini-grid">
                <div className="field">
                  <label htmlFor="rule-table">Table name</label>
                  <input id="rule-table" className="input" value={ruleForm.table_name} onChange={(event) => setRuleForm((state) => ({ ...state, table_name: event.target.value }))} />
                </div>
                <div className="field">
                  <label htmlFor="rule-col">Column name</label>
                  <input id="rule-col" className="input" value={ruleForm.column_name} onChange={(event) => setRuleForm((state) => ({ ...state, column_name: event.target.value }))} />
                </div>
              </div>
              <div className="mini-grid">
                <div className="field">
                  <label htmlFor="rule-label">Classification</label>
                  <select id="rule-label" className="select" value={ruleForm.label} onChange={(event) => setRuleForm((state) => ({ ...state, label: event.target.value }))}>
                    <option value="pii">pii</option>
                    <option value="confidential">confidential</option>
                    <option value="internal">internal</option>
                    <option value="public">public</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="rule-strategy">Strategy</label>
                  <select id="rule-strategy" className="select" value={ruleForm.masking_strategy} onChange={(event) => setRuleForm((state) => ({ ...state, masking_strategy: event.target.value }))}>
                    <option value="redact">redact</option>
                    <option value="partial_mask">partial_mask</option>
                    <option value="hash">hash</option>
                    <option value="none">none</option>
                  </select>
                </div>
              </div>
              <div className="mini-grid">
                <div className="field">
                  <label htmlFor="rule-priority">Priority</label>
                  <input id="rule-priority" className="input" type="number" value={ruleForm.priority} onChange={(event) => setRuleForm((state) => ({ ...state, priority: Number(event.target.value) }))} />
                </div>
                <div className="field">
                  <label htmlFor="rule-roles">Restricted roles</label>
                  <input id="rule-roles" className="input" placeholder="viewer, analyst" value={ruleForm.restricted_roles} onChange={(event) => setRuleForm((state) => ({ ...state, restricted_roles: event.target.value }))} />
                </div>
              </div>
              <Button type="submit" disabled={createRule.isPending}>
                {createRule.isPending ? 'Creating' : 'Create rule'}
              </Button>
            </form>
          </Panel>
        </div>
      </div>
    </div>
  );
}
