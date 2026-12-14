// Deployment-configured only. Never build a customer link from login parameters.
export function customerSite(value: string | undefined, ownerOrigin: string): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
        url.origin === new URL(ownerOrigin).origin) return null;
    return url.href;
  } catch { return null; }
}

export const bands = ['under_1s', '1_to_3s', '3_to_5s', '5s_or_more'] as const;
type Band = typeof bands[number];
type Counts = { starts: number; completions: number };
export const optIn = 'mc:owner:timing-enabled';
const key = (band: Band) => 'mc:owner:timing:' + band;
export function speedBand(ms: number): Band {
  return bands[ms < 1000 ? 0 : ms < 3000 ? 1 : ms < 5000 ? 2 : 3];
}
export function readBand(storage: Storage, band: Band): Counts {
  const raw = JSON.parse(storage.getItem(key(band)) || 'null');
  if (Number.isSafeInteger(raw?.starts) && Number.isSafeInteger(raw?.completions)
    && raw.starts >= raw.completions && raw.completions >= 0)
    return { starts: raw.starts, completions: raw.completions };
  return { starts: 0, completions: 0 };
}
export function setTiming(storage: Storage, enabled: boolean) {
  if (enabled) storage.setItem(optIn, '1');
  else {
    storage.removeItem(optIn);
    for (const band of bands) storage.removeItem(key(band));
  }
}
export function loginStarted(ms: number, getStorage = () => window.localStorage): () => void {
  // Off by default. Storage failures must never block login or a redirect.
  try {
    const storage = getStorage();
    if (storage.getItem(optIn) !== '1' || !Number.isFinite(ms) || ms < 0) return () => {};
    const band = speedBand(ms);
    const current = readBand(storage, band);
    storage.setItem(key(band), JSON.stringify({ ...current, starts: current.starts + 1 }));
    let done = false;
    return () => {
      if (done) return;
      done = true;
      try {
        if (storage.getItem(optIn) !== '1') return;
        const latest = readBand(storage, band);
        if (latest.completions < latest.starts)
          storage.setItem(key(band), JSON.stringify({ ...latest, completions: latest.completions + 1 }));
      } catch { /* browser storage may be disabled */ }
    };
  } catch { return () => {}; }
}
export function timingCsv(storage: Storage) {
  return ['band,starts,completions', ...bands.map(band => {
    const { starts, completions } = readBand(storage, band);
    return [band, starts, completions].join(',');
  })].join('\n') + '\n';
}
