import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, RefreshCw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { databasesApi } from '@/api/databases';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Panel } from '@/components/ui/Panel';
import { PermissionBanner } from '@/components/ui/PermissionBanner';
import { getApiErrorMessage } from '@/lib/errors';
import { formatDate, statusClass } from '@/lib/format';
import { grantTone } from '@/lib/grants';
import type { AccessLevel } from '@/lib/types';
import { useSessionStore } from '@/store/session';

const accessLevels: AccessLevel[] = ['discover', 'query', 'export', 'manage'];

export function DatabasesPage() {
  const queryClient = useQueryClient();
  const currentUser = useSessionStore((state) => state.currentUser);
  const activeDatabaseId = useSessionStore((state) => state.activeDatabaseId);
  const workspaceId = currentUser?.workspace_id ?? null;

  const [newConnector, setNewConnector] = useState({
    db_name: '',
    host: '',
    port: 5432,
    db_user: '',
    db_password: '',
  });
  const [grantUserId, setGrantUserId] = useState('');
  const [grantLevel, setGrantLevel] = useState<AccessLevel>('query');

  const databasesQuery = useQuery({
    queryKey: ['databases', workspaceId],
    enabled: Boolean(workspaceId),
    queryFn: async () => (await databasesApi.list()).data,
  });

  const activeDatabase = useMemo(
    () => (databasesQuery.data ?? []).find((database) => database.id === activeDatabaseId) ?? null,
    [activeDatabaseId, databasesQuery.data],
  );

  const grantsQuery = useQuery({
    queryKey: ['grants', workspaceId, activeDatabaseId],
    enabled: Boolean(activeDatabaseId && currentUser?.role === 'admin'),
    queryFn: async () => (await databasesApi.listGrants(activeDatabaseId!)).data,
  });

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['databases'] });
    await queryClient.invalidateQueries({ queryKey: ['grants'] });
  };

  const createConnector = useMutation({
    mutationFn: async () => {
      if (!newConnector.db_name.trim()) {
        throw new Error('Database name is required');
      }
      return databasesApi.create(newConnector);
    },
    onSuccess: async () => {
      toast.success('Connector created with manage grant');
      setNewConnector({ db_name: '', host: '', port: 5432, db_user: '', db_password: '' });
      await invalidate();
    },
    onError: (error: unknown) => toast.error(getApiErrorMessage(error, 'Connector creation failed')),
  });

  const rotateKey = useMutation({
    mutationFn: async (databaseId: number) => databasesApi.rotateKey(databaseId),
    onSuccess: () => toast.success('MCP key rotated'),
    onError: (error: unknown) => toast.error(getApiErrorMessage(error, 'Manage access required')),
  });

  const refreshCatalog = useMutation({
    mutationFn: async (databaseId: number) => databasesApi.refreshCatalog(databaseId),
    onSuccess: async () => {
      toast.success('Catalog refreshed');
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
    },
    onError: (error: unknown) => toast.error(getApiErrorMessage(error, 'Manage access required')),
  });

  const removeConnector = useMutation({
    mutationFn: async (databaseId: number) => databasesApi.remove(databaseId),
    onSuccess: async () => {
      toast.success('Connector deleted');
      await invalidate();
    },
    onError: (error: unknown) => toast.error(getApiErrorMessage(error, 'Manage access required')),
  });

  const createGrant = useMutation({
    mutationFn: async () => {
      const uid = Number(grantUserId);
      if (isNaN(uid) || uid <= 0) {
        throw new Error('Enter a valid numeric user ID');
      }
      return databasesApi.createGrant(activeDatabaseId!, {
        user_id: uid,
        access_level: grantLevel,
      });
    },
    onSuccess: async () => {
      toast.success('Access grant updated');
      setGrantUserId('');
      await invalidate();
    },
    onError: (error: unknown) => toast.error(getApiErrorMessage(error, 'Could not update grant')),
  });

  const updateGrant = useMutation({
    mutationFn: async (payload: { userId: number; accessLevel: AccessLevel }) =>
      databasesApi.updateGrant(activeDatabaseId!, payload.userId, { access_level: payload.accessLevel }),
    onSuccess: async () => {
      toast.success('Grant updated');
      await invalidate();
    },
    onError: (error: unknown) => toast.error(getApiErrorMessage(error, 'Admin role required')),
  });

  const deleteGrant = useMutation({
    mutationFn: async (userId: number) => databasesApi.deleteGrant(activeDatabaseId!, userId),
    onSuccess: async () => {
      toast.success('Access revoked');
      await invalidate();
    },
    onError: (error: unknown) => toast.error(getApiErrorMessage(error, 'Admin role required')),
  });

  return (
    <div className="layout-two-even">
      <div className="stack">
        <Panel title="Connectors" subtitle="Workspace databases visible under your access grants">
          {(databasesQuery.data ?? []).length ? (
            <div className="stack-sm">
              {databasesQuery.data?.map((database) => {
                const effectiveLevel = currentUser?.role === 'admin' ? 'manage' : database.access_level ?? null;
                return (
                  <div key={database.id} className="item-card">
                    <div className="item-card-head">
                      <div style={{ display: 'grid', gap: 4 }}>
                        <span className="health-row-left">
                          <span className={`status-dot ${statusClass(database.connection_status)}`} />
                          <span className="item-card-title">{database.name ?? database.db_name}</span>
                        </span>
                        <span className="item-card-meta">
                          <span>{database.host ?? 'localhost'}:{database.port ?? 5432}</span>
                          <span>Added {formatDate(database.created_at)}</span>
                        </span>
                      </div>
                      <Badge className={grantTone(effectiveLevel)}>{effectiveLevel ?? 'restricted'}</Badge>
                    </div>
                    <div className="toolbar">
                      <Button tone="secondary" size="sm" onClick={() => rotateKey.mutate(database.id)} disabled={rotateKey.isPending}>
                        <KeyRound size={16} strokeWidth={1.5} />
                        <span>{rotateKey.isPending ? 'Rotating' : 'Rotate key'}</span>
                      </Button>
                      <Button tone="secondary" size="sm" onClick={() => refreshCatalog.mutate(database.id)} disabled={refreshCatalog.isPending}>
                        <RefreshCw size={16} strokeWidth={1.5} />
                        <span>{refreshCatalog.isPending ? 'Refreshing' : 'Refresh catalog'}</span>
                      </Button>
                      <Button
                        tone="danger"
                        size="sm"
                        onClick={() => {
                          if (window.confirm(`Delete connector "${database.name ?? database.db_name}"?`)) {
                            removeConnector.mutate(database.id);
                          }
                        }}
                        disabled={removeConnector.isPending}
                      >
                        <Trash2 size={16} strokeWidth={1.5} />
                        <span>Delete</span>
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState
              title="No connectors"
              copy="Add a PostgreSQL database or request access from a workspace admin"
            />
          )}
        </Panel>

        <Panel title="Add connector" subtitle="Credentials are encrypted with Fernet at rest">
          {currentUser?.role !== 'admin' ? <PermissionBanner action="manage" /> : null}
          <form
            className="form-grid"
            onSubmit={(event) => {
              event.preventDefault();
              createConnector.mutate();
            }}
          >
            <div className="mini-grid">
              <div className="field">
                <label htmlFor="conn-db">Database name</label>
                <input id="conn-db" className="input" placeholder="analytics" value={newConnector.db_name} onChange={(event) => setNewConnector((state) => ({ ...state, db_name: event.target.value }))} />
              </div>
              <div className="field">
                <label htmlFor="conn-host">Host</label>
                <input id="conn-host" className="input" placeholder="localhost" value={newConnector.host} onChange={(event) => setNewConnector((state) => ({ ...state, host: event.target.value }))} />
              </div>
            </div>
            <div className="mini-grid">
              <div className="field">
                <label htmlFor="conn-port">Port</label>
                <input id="conn-port" className="input" type="number" value={newConnector.port} onChange={(event) => setNewConnector((state) => ({ ...state, port: Number(event.target.value) }))} />
              </div>
              <div className="field">
                <label htmlFor="conn-user">Database user</label>
                <input id="conn-user" className="input" placeholder="postgres" value={newConnector.db_user} onChange={(event) => setNewConnector((state) => ({ ...state, db_user: event.target.value }))} />
              </div>
            </div>
            <div className="field">
              <label htmlFor="conn-pass">Password</label>
              <input id="conn-pass" className="input" type="password" value={newConnector.db_password} onChange={(event) => setNewConnector((state) => ({ ...state, db_password: event.target.value }))} />
            </div>
            <Button type="submit" disabled={createConnector.isPending || currentUser?.role !== 'admin'}>
              {createConnector.isPending ? 'Creating' : 'Create connector'}
            </Button>
          </form>
        </Panel>
      </div>

      <div className="stack">
        <Panel
          title="Access grants"
          subtitle={activeDatabase ? `Per-user permissions on ${activeDatabase.name ?? activeDatabase.db_name}` : 'Select a connector to manage user grants'}
        >
          {currentUser?.role !== 'admin' ? (
            <PermissionBanner action="manage" />
          ) : !activeDatabase ? (
            <EmptyState title="No connector selected" copy="Choose a connector in the sidebar to edit its grants" />
          ) : (
            <>
              <div className="form-grid">
                <div className="mini-grid">
                  <div className="field">
                    <label htmlFor="grant-uid">User ID</label>
                    <input id="grant-uid" className="input" value={grantUserId} onChange={(event) => setGrantUserId(event.target.value)} placeholder="User ID" />
                  </div>
                  <div className="field">
                    <label htmlFor="grant-level">Access level</label>
                    <select id="grant-level" className="select" value={grantLevel} onChange={(event) => setGrantLevel(event.target.value as AccessLevel)}>
                      {accessLevels.map((level) => (
                        <option key={level} value={level}>{level}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <Button onClick={() => createGrant.mutate()} disabled={!grantUserId || isNaN(Number(grantUserId)) || createGrant.isPending}>
                  {createGrant.isPending ? 'Saving' : 'Set access level'}
                </Button>
              </div>

              {grantsQuery.data?.length ? (
                <div className="stack-sm">
                  {grantsQuery.data.map((grant) => (
                    <div key={grant.id} className="item-card">
                      <div className="item-card-head">
                        <div style={{ display: 'grid', gap: 4 }}>
                          <span className="item-card-title mono">User #{grant.user_id}</span>
                          <span className="item-card-meta">
                            <span>By #{grant.granted_by}</span>
                            <span>{formatDate(grant.updated_at)}</span>
                          </span>
                        </div>
                        <Button
                          tone="ghost"
                          size="sm"
                          onClick={() => {
                            if (window.confirm(`Revoke access for user #${grant.user_id}?`)) {
                              deleteGrant.mutate(grant.user_id);
                            }
                          }}
                          disabled={deleteGrant.isPending}
                        >
                          Revoke
                        </Button>
                      </div>
                      <select
                        aria-label={`Access level for user ${grant.user_id}`}
                        className="select"
                        value={grant.access_level}
                        onChange={(event) => updateGrant.mutate({ userId: grant.user_id, accessLevel: event.target.value as AccessLevel })}
                      >
                        {accessLevels.map((level) => (
                          <option key={level} value={level}>{level}</option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState title="No explicit grants" copy="Assign a user and access level for this connector" />
              )}
            </>
          )}
        </Panel>
      </div>
    </div>
  );
}
