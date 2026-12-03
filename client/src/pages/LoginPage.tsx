import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { authApi } from '@/api/auth';
import { BrandMark } from '@/components/shell/AppShell';
import { Button } from '@/components/ui/Button';
import { getApiErrorMessage } from '@/lib/errors';
import { useSessionStore } from '@/store/session';

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const setSessionToken = useSessionStore((state) => state.setSessionToken);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  const loginMutation = useMutation({
    mutationFn: async () => (await authApi.login({ username, password })).data,
    onSuccess: async (data) => {
      setSessionToken(data.access_token);
      await queryClient.invalidateQueries({ queryKey: ['session-bootstrap'] });
      navigate(location.state?.from ?? '/workbench', { replace: true });
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error, 'Invalid credentials or workspace membership'));
    },
  });

  return (
    <div className="auth-shell">
      <section className="auth-hero">
        <div className="auth-hero-inner">
          <div className="auth-brand">
            <BrandMark />
            <span className="brand-name">SpeakQL</span>
          </div>
          <h1 className="auth-title">Governed SQL for enterprise databases</h1>
          <p className="auth-copy">
            Generate, inspect, and execute queries through AST validation, column-level PII masking, human approval routing, and workspace-scoped audit logs.
          </p>
        </div>

        <div className="hero-preview" aria-label="Governed query execution preview">
          <div className="hero-preview-bar">
            <span className="gate-item active">
              <span className="status-dot status-ok" />
              <span>AST pass · Risk 0.10 · Conf 0.90</span>
            </span>
            <span>SHA-256 chain valid</span>
          </div>
          <div className="hero-preview-body">
            <div className="hero-preview-sql">
              SELECT full_name, email, ssn, region FROM public.customers WHERE tier = &apos;enterprise&apos; LIMIT 3;
            </div>
            <table className="hero-preview-table">
              <thead>
                <tr>
                  <th>full_name</th>
                  <th>email</th>
                  <th>ssn</th>
                  <th>region</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Aarav Sharma</td>
                  <td><span className="cell-masked">aa****io</span></td>
                  <td><span className="cell-redacted">[REDACTED]</span></td>
                  <td>APAC</td>
                </tr>
                <tr>
                  <td>Elena Rostova</td>
                  <td><span className="cell-masked">el****om</span></td>
                  <td><span className="cell-redacted">[REDACTED]</span></td>
                  <td>EMEA</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="auth-panel-wrap">
        <div className="auth-panel">
          <div className="auth-panel-head">
            <h2>Sign in</h2>
            <p>Enter your credentials to open your active workspace</p>
          </div>

          <form
            className="form-grid"
            onSubmit={(event) => {
              event.preventDefault();
              loginMutation.mutate();
            }}
          >
            <div className="field">
              <label htmlFor="username">Username</label>
              <input
                id="username"
                className="input"
                autoComplete="username"
                placeholder="Username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                className="input"
                type="password"
                autoComplete="current-password"
                placeholder="Password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
            <Button type="submit" disabled={loginMutation.isPending}>
              {loginMutation.isPending ? 'Signing in' : 'Enter workspace'}
            </Button>
          </form>

          <div className="link-row">
            <span>New to SpeakQL?</span>
            <Link to="/signup">Create an account</Link>
          </div>
        </div>
      </section>
    </div>
  );
}
