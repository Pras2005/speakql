import axios from 'axios';

import { clearToken, getToken } from '@/lib/auth';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? import.meta.env.VITE_API_URL ?? 'http://localhost:8000',
});

api.interceptors.request.use((config) => {
  const token = getToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Automatically clear stale tokens and redirect to login on 401,
// except for auth endpoints or when already on /login or /signup
// so login failure toasts remain visible.
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const reqUrl: string = error?.config?.url ?? '';
    const isAuthEndpoint = reqUrl.includes('/login') || reqUrl.includes('/signup');
    const isOnAuthPage = window.location.pathname === '/login' || window.location.pathname === '/signup';

    if (error.response?.status === 401 && !isAuthEndpoint && !isOnAuthPage) {
      clearToken();
      window.location.href = '/login';
    }
    return Promise.reject(error);
  },
);

export default api;
