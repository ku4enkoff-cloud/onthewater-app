import axios from 'axios';
import { API_BASE } from './config';
import { getStoredToken } from '../auth/sessionStorage';

export const api = axios.create({ baseURL: API_BASE, timeout: 10000 });

api.interceptors.request.use(async (config) => {
    const token = await getStoredToken();
    if (token) config.headers.Authorization = `Bearer ${token}`;
    // FormData: не задавать Content-Type — клиент сам подставит multipart/form-data с boundary
    if (config.data && typeof FormData !== 'undefined' && config.data instanceof FormData) {
        delete config.headers['Content-Type'];
    }
    return config;
}, (err) => Promise.reject(err));

api.interceptors.response.use(
    (r) => r,
    (err) => {
        /* 401 при /auth/me обрабатывает AuthContext (очистка @token); отдельный log только путает в консоли. */
        return Promise.reject(err);
    }
);
