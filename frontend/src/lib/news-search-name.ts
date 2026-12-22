// zzz1445 — the name newspapers use: "Knowledge Marine & Engineering Works Limited" is searched without "Limited" and share-class words.
export function searchName(name: string): string {
  return name.replace(/&amp;/g, '&').replace(/\s*\([^)]*\)/g, '').replace(/[,.]?\s+(limited|ltd|pvt|private|plc|inc|corporation|corp)\b\.?/gi, '').replace(/\s+/g, ' ').trim();
}
