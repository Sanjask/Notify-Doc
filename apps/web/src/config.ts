// In dev the Vite proxy forwards /api + /auth to localhost:1234, so an empty
// API_BASE (same-origin relative URLs) is correct. In prod, VITE_API_URL
// should be the absolute backend URL, e.g. https://notify-api.onrender.com.
export const API_BASE: string = import.meta.env.VITE_API_URL ?? '';

export const WS_URL: string = import.meta.env.VITE_WS_URL ?? 'ws://localhost:1234';

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}
