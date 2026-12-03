import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';

import { authApi } from '@/api/auth';
import { BrandMark } from '@/components/shell/AppShell';
import { Button } from '@/components/ui/Button';
import { getApiErrorMessage } from '@/lib/errors';

export function SignupPage() {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  const signupMutation = useMutation({
    mutationFn: async () => authApi.signup({ username, password }),
    onSuccess: () => {
      toast.success('Account created. Sign in to open your workspace');
      navigate('/login');
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error, 'Signup failed. Try a different username'));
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
          <h1 className="auth-title">Create a governed workspace</h1>
          <p className="auth-copy">
            New accounts start with a dedicated organization, default workspace, and admin role so you can connect PostgreSQL databases and configure policies right away.
          </p>
        </div>

        <div className="hero-preview" aria-label="Workspace bootstrap summary">
          <div className="hero-preview-bar">
            <span className="gate-item active">
              <span className="status-dot status-ok" />
              <span>Tenant bootstrap</span>
            </span>
            <span>PostgreSQL + Audit Vault</span>
          </div>
          <div className="hero-preview-body">
            <table className="hero-preview-table">
              <thead>
                <tr>
                  <th>Resource</th>
                  <th>Scope</th>
                  <th>Default access</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Organization</td>
                  <td>Isolated tenant</td>
                  <td>owner</td>
                </tr>
                <tr>
                  <td>Workspace</td>
                  <td>Default workspace</td>
                  <td>admin</td>
                </tr>
                <tr>
                  <td>Audit vault</td>
                  <td>SHA-256 chain</td>
                  <td>genesis sealed</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="auth-panel-wrap">
        <div className="auth-panel">
          <div className="auth-panel-head">
            <h2>Create account</h2>
            <p>Choose a username and password for your workspace admin account</p>
          </div>

          <form
            className="form-grid"
            onSubmit={(event) => {
              event.preventDefault();
              signupMutation.mutate();
            }}
          >
            <div className="field">
              <label htmlFor="signup-username">Username</label>
              <input
                id="signup-username"
                className="input"
                autoComplete="username"
                placeholder="Username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="signup-password">Password</label>
              <input
                id="signup-password"
                className="input"
                type="password"
                autoComplete="new-password"
                placeholder="Password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
            <Button type="submit" disabled={signupMutation.isPending}>
              {signupMutation.isPending ? 'Creating' : 'Create account'}
            </Button>
          </form>

          <div className="link-row">
            <span>Already have an account?</span>
            <Link to="/login">Sign in</Link>
          </div>
        </div>
      </section>
    </div>
  );
}
