import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

const TOKEN_KEY = '@token';
const USER_KEY = '@user';

async function readSecureToken() {
    try {
        return await SecureStore.getItemAsync(TOKEN_KEY);
    } catch (_) {
        return null;
    }
}

async function writeSecureToken(token) {
    await SecureStore.setItemAsync(TOKEN_KEY, token);
}

async function deleteSecureToken() {
    try {
        await SecureStore.deleteItemAsync(TOKEN_KEY);
    } catch (_) {}
}

export async function getStoredToken() {
    const secure = await readSecureToken();
    if (secure) return secure;
    const legacy = await AsyncStorage.getItem(TOKEN_KEY);
    if (!legacy) return null;
    try {
        await writeSecureToken(legacy);
        await AsyncStorage.removeItem(TOKEN_KEY);
    } catch (_) {
        return legacy;
    }
    return legacy;
}

export async function getStoredUser() {
    const raw = await AsyncStorage.getItem(USER_KEY);
    if (!raw) return null;
    try {
        return JSON.parse(raw);
    } catch (_) {
        return null;
    }
}

export async function saveSession(token, user) {
    if (token) {
        await writeSecureToken(token);
        await AsyncStorage.removeItem(TOKEN_KEY);
    }
    if (user) await AsyncStorage.setItem(USER_KEY, JSON.stringify(user));
}

export async function clearSession() {
    await deleteSecureToken();
    await AsyncStorage.multiRemove([TOKEN_KEY, USER_KEY]);
}

/** Сбрасываем сессию только при явном отказе сервера, не при обрыве сети. */
export function isAuthRejection(error) {
    const status = error?.response?.status;
    return status === 401 || status === 403;
}
