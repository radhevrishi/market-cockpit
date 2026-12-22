// zzz1424 — one place for the Theme Rotation board's cache key (a route file may not export it, and two copies drifted apart before).
// v25: India is measured against the Nifty 500 (was the Nifty 50).
export const THEME_ROTATION_KEY = (r: 'india' | 'us') => `theme-rotation:v25:${r}`;
