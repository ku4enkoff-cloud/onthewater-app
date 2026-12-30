import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  headers: { 'Content-Type': 'application/json', 'X-OTW-Admin': '1' },
  withCredentials: true,
});

api.interceptors.request.use((config) => {
  config.headers['X-OTW-Admin'] = '1';
  // FormData: не задавать Content-Type — браузер подставит multipart/form-data с boundary
  if (config.data instanceof FormData) {
    delete config.headers['Content-Type'];
    delete config.headers['content-type'];
  }
  return config;
});

api.interceptors.response.use(
  (r) => r,
  (err) => {
    if (err.response?.status === 401) {
      sessionStorage.removeItem('admin_session');
      sessionStorage.removeItem('admin_user');
      localStorage.removeItem('admin_token');
      localStorage.removeItem('admin_user');
      window.location.href = '/';
    }
    return Promise.reject(err);
  }
);

export default api;

export function getToken() {
  return sessionStorage.getItem('admin_session') === '1' ? 'cookie' : null;
}

export function getUser() {
  try {
    return JSON.parse(sessionStorage.getItem('admin_user') || 'null');
  } catch {
    return null;
  }
}

export function setAuth(_token, user) {
  localStorage.removeItem('admin_token');
  localStorage.removeItem('admin_user');
  sessionStorage.setItem('admin_session', '1');
  sessionStorage.setItem('admin_user', JSON.stringify(user));
}

export async function logout() {
  try {
    await api.post('/auth/logout');
  } catch {
    /* cookie could already be invalid */
  }
  sessionStorage.removeItem('admin_session');
  sessionStorage.removeItem('admin_user');
  localStorage.removeItem('admin_token');
  localStorage.removeItem('admin_user');
}
