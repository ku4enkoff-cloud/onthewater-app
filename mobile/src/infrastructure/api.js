import axios from 'axios';
import { API_BASE } from './config';
import { getStoredToken } from '../shared/auth/sessionStorage';

export const api = axios.create({
    baseURL: API_BASE,
    timeout: 10000,
});

api.interceptors.request.use(async (config) => {
    const token = await getStoredToken();
    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
}, (error) => {
    return Promise.reject(error);
});

api.interceptors.response.use(
    (response) => response,
    (error) => Promise.reject(error)
);
