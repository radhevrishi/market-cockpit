// zzz1428 — the briefing as a small, real-text PDF (the header's PDF button photographs the whole page instead).
import { briefingSections, timeText, type HomeState } from './home-state';
/** The PDF's built-in font has no ₹, arrows or typographic minus. */
export const pdfText = (s: string): string => s.replace(/₹/g, 'Rs ').replace(/[−–—]/g, '-').replace(/→/g, 'to').replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[^\x20-\x7E\u00A0-\u00FF€]/g, '');
export async function buildBriefing(s: HomeState) {
  const [{ default: JsPDF }, { default: table }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const d = new JsPDF({ unit: 'pt', format: 'a4' }); let y = 48;
  d.setFont('helvetica', 'bold'); d.setFontSize(17); d.text('Market Cockpit briefing', 40, y);
  d.setFont('helvetica', 'normal'); d.setFontSize(10); d.setTextColor(90); y += 16; d.text(pdfText(`As read ${timeText(s.at)}, Kassel time. Research support, not financial advice.`), 40, y); y += 16;
  for (const x of briefingSections(s)) {
    if (y > 740) { d.addPage(); y = 48; }
    d.setFont('helvetica', 'bold'); d.setFontSize(12); d.setTextColor(15); d.text(pdfText(x.title), 40, y);
    if (x.note) { d.setFont('helvetica', 'normal'); d.setFontSize(9); d.setTextColor(110); d.text(pdfText(x.note), 555, y, { align: 'right' }); }
    table(d, { startY: y + 5, margin: { left: 40, right: 40 }, body: x.rows.map((r) => r.map(pdfText)), theme: 'plain', styles: { fontSize: 9.5, cellPadding: { top: 2, bottom: 2, left: 0, right: 8 }, textColor: 30, overflow: 'linebreak' }, columnStyles: { 0: { fontStyle: x.rows[0]?.length > 1 ? 'bold' : 'normal', ...(x.rows[0]?.length > 1 ? { cellWidth: 105 } : {}) } }, didParseCell: (c) => { c.cell.styles.lineWidth = { bottom: 0.3 } as any; c.cell.styles.lineColor = 215; } });
    y = (d as any).lastAutoTable.finalY + 20;
  }
  return d;
}
export async function saveBriefing(s: HomeState): Promise<void> { (await buildBriefing(s)).save(`Market-Cockpit-briefing-${s.day}.pdf`); }
