import { jsPDF } from 'jspdf';
import autoTable, { CellDef, RowInput } from 'jspdf-autotable';
import {
  AppSettings,
  BankAppEntry,
  BankAppMeta,
  DailyRecord,
  Lang,
  ReportPeriod,
} from '../types/accounting';
import {
  AnalyticsSummary,
  DateRange,
  EmployeeMonthSummary,
  PartnerSummary,
  formatDateDisplay,
  formatMoney,
  formatMonthDisplay,
  getTodayISO,
} from './accounting';
import { triggerAnchorDownload } from './fileSave';
import { isValidLogoDataUrl } from './logoImage';
import {
  buildBankingReportModel,
  buildDailyReportModel,
  buildPeriodReportRows,
} from './reportModel';

// Backward-compatible re-export (HTML header preview used by settings/tests).
export { buildReportHeaderHtml } from './reportHeaderHtml';

/**
 * PDF reports drawn as REAL text & tables (jsPDF + jspdf-autotable):
 *  - searchable / copyable text, small files (no full-page screenshots)
 *  - embedded IBM Plex Sans Arabic (OFL) with Arabic shaping + RTL bidi
 *  - long reports paginate cleanly: table headers repeat on every page,
 *    rows are never split across pages, every page is numbered.
 */

// ==========================================
// Fonts
// ==========================================

export interface PdfFontData {
  regular: string; // base64 TTF
  bold: string; // base64 TTF
}

let fontPromise: Promise<PdfFontData> | null = null;
let fontLoader: () => Promise<PdfFontData> = defaultFontLoader;

/** Tests (Node) provide the fonts from disk. */
export function setPdfFontLoader(loader: () => Promise<PdfFontData>): void {
  fontLoader = loader;
  fontPromise = null;
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function defaultFontLoader(): Promise<PdfFontData> {
  const base = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  const load = async (file: string) => {
    const res = await fetch(`${base}fonts/${file}`);
    if (!res.ok) throw new Error('PDF_FONT_LOAD_FAILED');
    return arrayBufferToBase64(await res.arrayBuffer());
  };
  const [regular, bold] = await Promise.all([
    load('IBMPlexSansArabic-Regular.ttf'),
    load('IBMPlexSansArabic-Bold.ttf'),
  ]);
  return { regular, bold };
}

function getFonts(): Promise<PdfFontData> {
  if (!fontPromise) {
    fontPromise = fontLoader().catch((err) => {
      fontPromise = null;
      throw err;
    });
  }
  return fontPromise;
}

const FONT = 'PlexArabic';

// ==========================================
// Layout constants & palette (same identity as the previous reports)
// ==========================================

const PAGE_W = 210;
const PAGE_H = 297;
const M = 12; // side margin
const TOP = 14;
const BOTTOM = 18;

type RGB = [number, number, number];
const C = {
  // "Qistas" v4 identity: deep ink, petrol (cash box), cobalt (bank apps),
  // copper (expenses). Colours only: no figure is computed here.
  ink: [15, 36, 38] as RGB,
  dark: [15, 36, 38] as RGB,
  darker: [7, 67, 74] as RGB,
  muted: [94, 112, 114] as RGB,
  faint: [149, 163, 164] as RGB,
  border: [220, 226, 225] as RGB,
  line: [233, 237, 236] as RGB,
  headBg: [11, 92, 102] as RGB, // petrol band
  softBg: [240, 243, 242] as RGB,
  zebra: [247, 249, 248] as RGB,
  emerald: [11, 92, 102] as RGB, // cash (petrol)
  emeraldDark: [7, 67, 74] as RGB,
  emeraldBg: [227, 239, 240] as RGB,
  emeraldBorder: [176, 212, 216] as RGB,
  teal: [62, 91, 214] as RGB, // bank apps (cobalt)
  tealBg: [237, 240, 252] as RGB,
  tealBorder: [196, 206, 245] as RGB,
  amber: [176, 96, 42] as RGB, // expenses (copper)
  amberBg: [250, 240, 231] as RGB,
  amberBorder: [234, 205, 180] as RGB,
  gold: [194, 123, 62] as RGB, // copper rule under the header band
  mint: [95, 192, 200] as RGB,
  onDarkSoft: [214, 232, 234] as RGB,
  onDarkFaint: [160, 196, 200] as RGB,
  white: [255, 255, 255] as RGB,
};

type Tone = 'neutral' | 'teal' | 'emerald' | 'amber';
const TONES: Record<Tone, { bg: RGB; border: RGB; label: RGB; value: RGB; accent: RGB }> = {
  neutral: { bg: C.white, border: C.border, label: C.muted, value: C.ink, accent: C.faint },
  teal: { bg: C.tealBg, border: C.tealBorder, label: C.teal, value: C.teal, accent: C.teal },
  emerald: { bg: C.emeraldBg, border: C.emeraldBorder, label: C.emeraldDark, value: C.emeraldDark, accent: C.emerald },
  amber: { bg: C.amberBg, border: C.amberBorder, label: C.amber, value: C.amber, accent: C.amber },
};

const ARABIC_RE = /[؀-ۿݐ-ݿࢠ-ࣿ]/;

/** Options matching what jspdf-autotable passes: input already in visual order. */
const VISUAL_TEXT_OPTS = {
  isInputVisual: false,
  isOutputVisual: undefined,
  isInputRtl: false,
  isOutputRtl: undefined,
  isSymmetricSwapping: false,
} as unknown as Record<string, unknown>;

interface BidiEngine {
  setOptions: (o: Record<string, unknown>) => void;
  doBidiReorder: (text: string) => string;
}

// ==========================================
// Writer
// ==========================================

class PdfWriter {
  readonly doc: jsPDF;
  readonly lang: Lang;
  readonly rtl: boolean;
  y = TOP;
  private bidi: BidiEngine;

  constructor(doc: jsPDF, lang: Lang) {
    this.doc = doc;
    this.lang = lang;
    this.rtl = lang === 'ar';
    const Engine = (jsPDF as unknown as { __bidiEngine__: new (o: Record<string, unknown>) => BidiEngine }).__bidiEngine__;
    this.bidi = new Engine({});
  }

  /** Logical → visual (shaped Arabic, RTL reordered, mirrored brackets). */
  v(text: string): string {
    const s = String(text ?? '');
    if (!ARABIC_RE.test(s)) return s;
    const shaped = (this.doc as unknown as { processArabic: (t: string) => string }).processArabic(s);
    this.bidi.setOptions({
      isInputVisual: false,
      isInputRtl: true,
      isOutputVisual: true,
      isOutputRtl: false,
      isSymmetricSwapping: true,
    });
    return this.bidi.doBidiReorder(shaped);
  }

  /** Wraps in LOGICAL order first, so multi-line Arabic keeps its line order. */
  vWrap(text: string, maxWidth: number, fontSize?: number): string[] {
    const prev = this.doc.getFontSize();
    if (fontSize) this.doc.setFontSize(fontSize);
    const lines = this.doc.splitTextToSize(String(text ?? ''), maxWidth) as string[];
    if (fontSize) this.doc.setFontSize(prev);
    return lines.map((l) => this.v(l));
  }

  get startX(): number {
    return this.rtl ? PAGE_W - M : M;
  }
  get endX(): number {
    return this.rtl ? M : PAGE_W - M;
  }
  get startAlign(): 'left' | 'right' {
    return this.rtl ? 'right' : 'left';
  }
  get endAlign(): 'left' | 'right' {
    return this.rtl ? 'left' : 'right';
  }

  setFont(size: number, bold = false, color: RGB = C.ink): void {
    this.doc.setFont(FONT, bold ? 'bold' : 'normal');
    this.doc.setFontSize(size);
    this.doc.setTextColor(...color);
  }

  text(
    str: string | string[],
    x: number,
    y: number,
    opts: { size?: number; bold?: boolean; color?: RGB; align?: 'left' | 'right' | 'center' } = {}
  ): void {
    this.setFont(opts.size ?? 10, opts.bold, opts.color ?? C.ink);
    const content = Array.isArray(str) ? str : this.v(str);
    this.doc.text(content, x, y, { ...VISUAL_TEXT_OPTS, align: opts.align ?? 'left' } as never);
  }

  ensureSpace(height: number): void {
    if (this.y + height > PAGE_H - BOTTOM) {
      this.doc.addPage();
      this.y = TOP;
    }
  }

  // ---------------- Header ----------------

  async header(settings: AppSettings, title: string, subtitle: string): Promise<void> {
    const doc = this.doc;
    const logo = await prepareLogo(settings.pharmacyLogo);
    const logoSize = 18;
    const topY = this.y;

    const nameAr = (settings.pharmacyName || '').trim() || 'محاسب الصيدلية';
    const nameFr = (settings.pharmacyNameFr || '').trim();
    const phone = (settings.pharmacyPhone || '').trim();
    const address = (settings.pharmacyAddress || '').trim();
    const contactItems = [phone, address].filter(Boolean);
    const titleLines = this.vWrap(title, 72, 12.5);

    // Measure first so the band can be drawn behind the text.
    const leftH = 3.5 + 6.5 + (nameFr ? 5.5 : 0) + (contactItems.length ? 5 : 0);
    const rightH = 4 + titleLines.length * 5.4 + 5.5;
    const contentH = Math.max(leftH, rightH, logo ? logoSize : 0);
    const bandBottom = topY + contentH + 6;

    doc.setFillColor(...C.dark);
    doc.rect(0, 0, PAGE_W, bandBottom, 'F');
    doc.setFillColor(...C.darker);
    doc.rect(0, bandBottom - 1.2, PAGE_W, 1.2, 'F');
    doc.setFillColor(...C.gold);
    const accentX = this.rtl ? PAGE_W - M - 36 : M;
    doc.rect(accentX, bandBottom - 1.2, 36, 1.2, 'F');

    let textStart = this.startX;
    if (logo) {
      const lx = this.rtl ? PAGE_W - M - logoSize : M;
      doc.setFillColor(...C.white);
      doc.roundedRect(lx, topY, logoSize, logoSize, 3, 3, 'F');
      try {
        const props = doc.getImageProperties(logo.dataUrl);
        const ratio = Math.min((logoSize - 3) / props.width, (logoSize - 3) / props.height);
        const w = props.width * ratio;
        const h = props.height * ratio;
        doc.addImage(logo.dataUrl, logo.format, lx + (logoSize - w) / 2, topY + (logoSize - h) / 2, w, h);
      } catch {
        // invalid image: header still renders without it
      }
      textStart = this.rtl ? lx - 4.5 : lx + logoSize + 4.5;
    }

    const sa = this.startAlign;
    let ty = topY + 3.5;
    this.text(this.rtl ? 'محاسب الصيدلية | Comptable de Pharmacie' : 'Comptable de Pharmacie | محاسب الصيدلية', textStart, ty, {
      size: 7.5,
      bold: true,
      color: C.gold,
      align: sa,
    });
    ty += 6.5;
    this.text(nameAr, textStart, ty, { size: 15.5, bold: true, color: C.white, align: sa });
    if (nameFr) {
      ty += 5.5;
      this.text(nameFr, textStart, ty, { size: 10, bold: true, color: C.onDarkSoft, align: sa });
    }
    // Each contact item is drawn on its own so a Latin phone number is never
    // reordered by the surrounding Arabic address (e.g. "+222…" → "…222+").
    if (contactItems.length > 0) {
      ty += 5;
      let cx = textStart;
      contactItems.forEach((item, idx) => {
        const visual = this.v(item);
        this.text([visual], cx, ty, { size: 8.5, color: C.onDarkFaint, align: sa });
        const wItem = this.doc.getTextWidth(visual);
        cx = this.rtl ? cx - wItem : cx + wItem;
        if (idx < contactItems.length - 1) {
          const sep = '  |  ';
          this.text([sep], cx, ty, { size: 8.5, color: C.onDarkFaint, align: sa });
          const wSep = this.doc.getTextWidth(sep);
          cx = this.rtl ? cx - wSep : cx + wSep;
        }
      });
    }

    // Title block at the end side
    const ea = this.endAlign;
    this.text(titleLines, this.endX, topY + 4, { size: 12.5, bold: true, color: C.white, align: ea });
    const subY = topY + 4 + titleLines.length * 5.4;
    this.text(subtitle, this.endX, subY, { size: 9.5, bold: true, color: C.mint, align: ea });
    const issued = `${this.lang === 'ar' ? 'تاريخ الإصدار:' : 'Édité le :'} ${formatDateDisplay(getTodayISO())}`;
    this.text(issued, this.endX, subY + 5.5, { size: 8, color: C.onDarkFaint, align: ea });

    this.y = bandBottom + 7;
  }

  // ---------------- KPI cards ----------------

  kpis(items: Array<{ label: string; value: string; tone?: Tone }>, cols: number): void {
    const gap = 3;
    const cardW = (PAGE_W - 2 * M - gap * (cols - 1)) / cols;
    const cardH = 16;
    const rows = Math.ceil(items.length / cols);
    this.ensureSpace(rows * (cardH + gap));
    items.forEach((item, i) => {
      const row = Math.floor(i / cols);
      const col = i % cols;
      const x = this.rtl ? PAGE_W - M - (col + 1) * cardW - col * gap : M + col * (cardW + gap);
      const y = this.y + row * (cardH + gap);
      const tone = TONES[item.tone ?? 'neutral'];
      this.doc.setFillColor(...tone.bg);
      this.doc.setDrawColor(...tone.border);
      this.doc.setLineWidth(0.3);
      this.doc.roundedRect(x, y, cardW, cardH, 2, 2, 'FD');
      this.doc.setFillColor(...tone.accent);
      this.doc.rect(this.rtl ? x + cardW - 1.4 : x, y + 2.5, 1.4, cardH - 5, 'F');
      const tx = this.rtl ? x + cardW - 4.5 : x + 4.5;
      this.text(item.label, tx, y + 5.5, { size: 8, bold: true, color: tone.label, align: this.startAlign });
      this.text(item.value, tx, y + 12.2, { size: 12, bold: true, color: tone.value, align: this.startAlign });
    });
    this.y += rows * (cardH + gap) + 2;
  }

  sectionTitle(text: string): void {
    this.ensureSpace(14);
    this.doc.setFillColor(...C.emerald);
    this.doc.rect(this.rtl ? PAGE_W - M - 1.2 : M, this.y - 0.6, 1.2, 4.6, 'F');
    const tx = this.rtl ? PAGE_W - M - 3.2 : M + 3.2;
    this.text(text, tx, this.y + 3, { size: 11, bold: true, color: C.dark, align: this.startAlign });
    this.y += 6.5;
  }

  paragraph(text: string, opts: { size?: number; color?: RGB; box?: boolean } = {}): void {
    const size = opts.size ?? 8.5;
    const width = PAGE_W - 2 * M - (opts.box ? 6 : 0);
    const lines = this.vWrap(text, width, size);
    const lineH = size * 0.5;
    const h = lines.length * lineH + (opts.box ? 5 : 1);
    this.ensureSpace(h + 2);
    if (opts.box) {
      this.doc.setFillColor(...C.softBg);
      this.doc.setDrawColor(...C.border);
      this.doc.setLineWidth(0.25);
      this.doc.roundedRect(M, this.y, PAGE_W - 2 * M, h, 1.5, 1.5, 'FD');
    }
    this.doc.setLineHeightFactor(1.45);
    const x = opts.box ? (this.rtl ? PAGE_W - M - 3 : M + 3) : this.startX;
    this.text(lines, x, this.y + (opts.box ? 4.2 : 3), { size, color: opts.color ?? C.muted, align: this.startAlign });
    this.y += h + 3;
  }

  /** Dark total band (cash + bank = total). */
  totalBand(label: string, equation: string, value: string): void {
    this.ensureSpace(20);
    const h = 16;
    this.doc.setFillColor(...C.dark);
    this.doc.roundedRect(M, this.y, PAGE_W - 2 * M, h, 2, 2, 'F');
    const sx = this.rtl ? PAGE_W - M - 4 : M + 4;
    const ex = this.rtl ? M + 4 : PAGE_W - M - 4;
    this.text(label, sx, this.y + 6.5, { size: 10, bold: true, color: C.white, align: this.startAlign });
    this.text(equation, sx, this.y + 12, { size: 8.5, color: C.onDarkFaint, align: this.startAlign });
    this.text(value, ex, this.y + 10, { size: 14, bold: true, color: C.white, align: this.endAlign });
    this.y += h + 4;
  }

  // ---------------- Tables ----------------

  table(spec: {
    head: string[];
    body: Array<Array<string | number | null>>;
    foot?: Array<string | number | null>;
    /** per column: 'text' | 'money' | 'center' */
    kinds: Array<'text' | 'money' | 'center'>;
    /** fixed widths in mm (undefined = auto). Text columns should have a width for correct wrapping. */
    widths?: Array<number | undefined>;
    fontSize?: number;
    highlightLastColumn?: boolean;
  }): void {
    const fontSize = spec.fontSize ?? 8.5;
    const padding = 1.8;
    const n = spec.head.length;
    const order = Array.from({ length: n }, (_, i) => (this.rtl ? n - 1 - i : i));

    const halignFor = (kind: 'text' | 'money' | 'center'): 'left' | 'right' | 'center' =>
      kind === 'center' ? 'center' : kind === 'money' ? (this.rtl ? 'left' : 'right') : this.rtl ? 'right' : 'left';

    const fmt = (val: string | number | null, col: number): string | string[] => {
      if (val === null || val === undefined) return '—';
      if (typeof val === 'number') return spec.kinds[col] === 'money' ? formatMoney(val) : String(val);
      const w = spec.widths?.[col];
      if (spec.kinds[col] === 'text' && w) {
        return this.vWrap(val, w - 2 * padding - 0.8, fontSize).join('\n');
      }
      return this.v(val);
    };

    const mapRow = (row: Array<string | number | null>, isHead = false): CellDef[] =>
      order.map((col) => ({
        content: isHead ? this.v(String(row[col] ?? '')) : (fmt(row[col], col) as string),
        styles: { halign: halignFor(spec.kinds[col]) },
      }));

    const columnStyles: Record<number, { cellWidth?: number; fontStyle?: 'bold' }> = {};
    order.forEach((col, visualIdx) => {
      const w = spec.widths?.[col];
      columnStyles[visualIdx] = {};
      if (w) columnStyles[visualIdx].cellWidth = w;
      if (spec.highlightLastColumn && col === n - 1) columnStyles[visualIdx].fontStyle = 'bold';
    });

    this.ensureSpace(20);
    autoTable(this.doc, {
      startY: this.y,
      head: [mapRow(spec.head, true)],
      body: spec.body.map((r) => mapRow(r)) as RowInput[],
      foot: spec.foot ? [mapRow(spec.foot)] : undefined,
      theme: 'grid',
      margin: { left: M, right: M, top: TOP, bottom: BOTTOM },
      showHead: 'everyPage',
      showFoot: 'lastPage',
      rowPageBreak: 'avoid',
      tableWidth: PAGE_W - 2 * M,
      columnStyles,
      styles: {
        font: FONT,
        fontStyle: 'normal',
        fontSize,
        cellPadding: padding,
        lineColor: C.line,
        lineWidth: 0.15,
        textColor: C.ink,
        overflow: 'linebreak',
        valign: 'middle',
      },
      headStyles: { fillColor: C.headBg, textColor: C.white, fontStyle: 'bold', lineColor: C.headBg },
      footStyles: { fillColor: C.emeraldBg, textColor: C.dark, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: C.zebra },
    });
    this.y = ((this.doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? this.y) + 6;
  }

  /** Page numbers + discreet footer on every page (drawn once all content exists). */
  finalize(): void {
    const total = this.doc.getNumberOfPages();
    for (let i = 1; i <= total; i += 1) {
      this.doc.setPage(i);
      this.doc.setDrawColor(...C.line);
      this.doc.setLineWidth(0.3);
      this.doc.line(M, PAGE_H - 11, PAGE_W - M, PAGE_H - 11);
      this.text(`${i} / ${total}`, PAGE_W / 2, PAGE_H - 6, { size: 8.5, color: C.faint, align: 'center' });
      this.text('محاسب الصيدلية | Comptable de Pharmacie', this.endX, PAGE_H - 6, {
        size: 7,
        color: C.faint,
        align: this.endAlign,
      });
    }
  }
}

// ==========================================
// Helpers
// ==========================================

async function prepareLogo(
  dataUrl: string | null | undefined
): Promise<{ dataUrl: string; format: 'PNG' | 'JPEG' } | null> {
  if (!isValidLogoDataUrl(dataUrl)) return null;
  const mime = dataUrl.slice(5, dataUrl.indexOf(';')).toLowerCase();
  if (mime === 'image/png') return { dataUrl, format: 'PNG' };
  if (mime === 'image/jpeg' || mime === 'image/jpg') return { dataUrl, format: 'JPEG' };
  // WebP → PNG through a canvas (browser only); without canvas the logo is skipped.
  if (typeof document === 'undefined') return null;
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('logo'));
      img.src = dataUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return { dataUrl: canvas.toDataURL('image/png'), format: 'PNG' };
  } catch {
    return null;
  }
}

/**
 * jsPDF shapes Arabic automatically on every text() call. We shape + reorder
 * ourselves (needed for correct RTL tables), and a SECOND automatic pass on
 * the already-visual text wrongly forms lam-alef ligatures ("المالي" → "الملاي").
 * The automatic hook is therefore not subscribed for our documents only
 * (subscriptions are copied from jsPDF.API.events at construction time).
 */
function createDocWithoutAutoArabic(): jsPDF {
  const api = jsPDF.API as unknown as { events: Array<[string, unknown]>; processArabic?: unknown };
  const events = api.events;
  const removed: Array<{ index: number; entry: [string, unknown] }> = [];
  for (let i = events.length - 1; i >= 0; i -= 1) {
    if (events[i][0] === 'preProcessText' && events[i][1] === api.processArabic) {
      removed.push({ index: i, entry: events[i] });
      events.splice(i, 1);
    }
  }
  try {
    return new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  } finally {
    for (const { index, entry } of removed.reverse()) events.splice(index, 0, entry);
  }
}

async function createWriter(lang: Lang): Promise<PdfWriter> {
  const fonts = await getFonts();
  const doc = createDocWithoutAutoArabic();
  doc.addFileToVFS('PlexArabic-Regular.ttf', fonts.regular);
  doc.addFont('PlexArabic-Regular.ttf', FONT, 'normal');
  doc.addFileToVFS('PlexArabic-Bold.ttf', fonts.bold);
  doc.addFont('PlexArabic-Bold.ttf', FONT, 'bold');
  doc.setFont(FONT, 'normal');
  doc.setLanguage(lang === 'ar' ? 'ar' : 'fr');
  return new PdfWriter(doc, lang);
}

function money(amount: number, currency: string): string {
  return `${formatMoney(amount)} ${currency}`;
}

function finish(w: PdfWriter, filename: string, title: string): PdfResult {
  w.finalize();
  w.doc.setProperties({ title, creator: 'محاسب الصيدلية | Comptable de Pharmacie' });
  return { blob: w.doc.output('blob'), filename, pageCount: w.doc.getNumberOfPages() };
}

export interface PdfResult {
  blob: Blob;
  filename: string;
  pageCount: number;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  triggerAnchorDownload(blob, filename);
}

export async function shareOrDownloadPdf(blob: Blob, filename: string, title: string): Promise<'shared' | 'downloaded'> {
  try {
    const file = new File([blob], filename, { type: 'application/pdf' });
    if (typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ title, files: [file] });
      return 'shared';
    }
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      return 'shared';
    }
  }
  triggerBlobDownload(blob, filename);
  return 'downloaded';
}

// ==========================================
// Reports
// ==========================================

export async function generateDailyPdfReport(options: {
  date: string;
  record: DailyRecord | null;
  bankEntries: BankAppEntry[];
  bankApps?: BankAppMeta[];
  settings: AppSettings;
  lang: Lang;
}): Promise<PdfResult> {
  const { date, record, bankEntries, bankApps, settings, lang } = options;
  const ar = lang === 'ar';
  const cur = settings.currency;
  const model = buildDailyReportModel(date, record, bankEntries, bankApps, lang);
  const w = await createWriter(lang);
  const title = ar ? 'التقرير المالي اليومي' : 'Rapport financier quotidien';

  await w.header(settings, title, `${ar ? 'تاريخ التقرير:' : 'Date :'} ${formatDateDisplay(date)}`);

  w.kpis(
    [
      { label: ar ? 'الموجود بالأمس' : "Solde d'hier", value: money(model.yesterday, cur) },
      { label: ar ? 'الموجود الآن' : 'Solde actuel', value: money(model.current, cur) },
      { label: ar ? 'نتيجة البيع النقدي' : 'Ventes espèces', value: money(model.cashSales, cur), tone: 'teal' },
      { label: ar ? 'إجمالي مبيعات اليوم' : 'Recette totale du jour', value: money(model.grandTotal, cur), tone: 'emerald' },
    ],
    2
  );

  if (record) {
    w.paragraph(
      ar
        ? `الموجود الآن + المصاريف − الموجود بالأمس = نتيجة البيع النقدي: ${formatMoney(model.current)} + ${formatMoney(model.expenses)} − ${formatMoney(model.yesterday)} = ${formatMoney(model.cashSales)} ${cur}`
        : `Solde actuel + Dépenses − Solde d'hier = Ventes espèces : ${formatMoney(model.current)} + ${formatMoney(model.expenses)} − ${formatMoney(model.yesterday)} = ${formatMoney(model.cashSales)} ${cur}`,
      { size: 8.5, color: C.teal }
    );
  } else {
    w.paragraph(ar ? 'لا يوجد سجل نقدي لهذا التاريخ؛ تظهر الحركات البنكية فقط.' : 'Aucun enregistrement de caisse pour cette date ; seules les opérations bancaires apparaissent.', {
      size: 8.5,
      color: C.amber,
    });
  }

  w.sectionTitle(ar ? 'تفاصيل المصاريف اليومية' : 'Détail des dépenses quotidiennes');
  const expenses = record?.expenses ?? [];
  w.table({
    head: ['#', ar ? 'البيان' : 'Libellé', `${ar ? 'المبلغ' : 'Montant'} (${cur})`],
    kinds: ['center', 'text', 'money'],
    widths: [12, 120, undefined],
    body:
      expenses.length > 0
        ? expenses.map((e, i) => [i + 1, e.title, e.amount])
        : [['', ar ? 'لا توجد مصاريف مسجلة' : 'Aucune dépense enregistrée', null]],
    foot: ['', ar ? 'إجمالي المصاريف' : 'Total des dépenses', model.expenses],
  });

  w.sectionTitle(ar ? 'التطبيقات البنكية (منفصلة عن الصندوق النقدي)' : 'Applications bancaires (séparées de la caisse espèces)');
  w.table({
    head: [ar ? 'التطبيق' : 'Application', `${ar ? 'الحصيلة' : 'Montant'} (${cur})`],
    kinds: ['text', 'money'],
    widths: [120, undefined],
    body: model.bankRows.map((r) => [r.label, r.amount]),
    foot: [ar ? 'مجموع التطبيقات البنكية' : 'Total applications bancaires', model.bankTotal],
  });

  w.totalBand(
    ar ? 'إجمالي مبيعات اليوم (النقدي + التطبيقات البنكية)' : 'Recette totale du jour (Espèces + Apps bancaires)',
    `${formatMoney(model.cashSales)} + ${formatMoney(model.bankTotal)} = ${formatMoney(model.grandTotal)} ${cur}`,
    money(model.grandTotal, cur)
  );

  return finish(w, `pharmacy-daily-${date}.pdf`, title);
}

const PERIOD_LABELS: Record<ReportPeriod, { ar: string; fr: string }> = {
  daily: { ar: 'التقرير اليومي', fr: 'Rapport quotidien' },
  weekly: { ar: 'التقرير المالي لآخر 7 أيام', fr: 'Rapport financier des 7 derniers jours' },
  calendarWeek: { ar: 'التقرير المالي الأسبوعي (أسبوع تقويمي)', fr: 'Rapport financier hebdomadaire (semaine calendaire)' },
  monthly: { ar: 'التقرير المالي الشهري', fr: 'Rapport financier mensuel' },
  yearly: { ar: 'التقرير المالي السنوي', fr: 'Rapport financier annuel' },
  custom: { ar: 'التقرير المالي لفترة مخصصة', fr: 'Rapport financier personnalisé' },
};

export async function generatePeriodPdfReport(options: {
  period: ReportPeriod;
  summary: AnalyticsSummary;
  bankApps?: BankAppMeta[];
  settings: AppSettings;
  lang: Lang;
}): Promise<PdfResult> {
  const { period, summary, bankApps, settings, lang } = options;
  const ar = lang === 'ar';
  const cur = settings.currency;
  const title = PERIOD_LABELS[period][lang];
  const rangeLabel = `${formatDateDisplay(summary.range.startDate)} → ${formatDateDisplay(summary.range.endDate)}`;
  const { rows, totals } = buildPeriodReportRows(summary);
  const w = await createWriter(lang);

  await w.header(settings, title, rangeLabel);
  w.kpis(
    [
      { label: ar ? 'إجمالي المبيعات النقدية' : 'Ventes espèces', value: money(totals.cashSales, cur) },
      { label: ar ? 'إجمالي التطبيقات البنكية' : 'Apps bancaires', value: money(totals.bankTotal, cur), tone: 'teal' },
      { label: ar ? 'إجمالي المبيعات الكلية' : 'Total ventes globales', value: money(totals.totalSales, cur), tone: 'emerald' },
      { label: ar ? 'إجمالي المصاريف المسجلة' : 'Dépenses enregistrées', value: money(totals.expenses, cur), tone: 'amber' },
      { label: ar ? 'متوسط المبيعات لكل يوم مسجل' : 'Moyenne par jour enregistré', value: money(summary.averageDailySales, cur) },
      {
        label: ar ? 'الأيام المسجلة (منها بسجل نقدي)' : 'Jours enregistrés (dont caisse)',
        value: `${totals.recordedDays} (${totals.cashDays})`,
      },
    ],
    3
  );
  w.paragraph(
    ar
      ? `الإجمالي = المبيعات النقدية + صافي التطبيقات البنكية. «—» = لا يوجد سجل نقدي في ذلك اليوم (حركات بنكية فقط) ولا تُختلق له قيم. المتوسط محسوب على ${totals.recordedDays} يومًا مسجلًا.`
      : `Total = ventes espèces + net bancaire. « — » = aucun enregistrement de caisse ce jour-là (bancaire uniquement), aucune valeur n'est inventée. Moyenne calculée sur ${totals.recordedDays} jours enregistrés.`,
    { size: 7.5 }
  );

  const banking = buildBankingReportModel(
    summary.days.flatMap((d) => d.bankEntries),
    summary.range,
    bankApps,
    lang
  );
  w.sectionTitle(ar ? 'حصيلة التطبيقات البنكية خلال الفترة' : 'Répartition des applications bancaires');
  w.table({
    head: [ar ? 'التطبيق' : 'Application', ar ? 'النسبة' : 'Part', `${ar ? 'الإجمالي' : 'Total'} (${cur})`],
    kinds: ['text', 'center', 'money'],
    widths: [100, 25, undefined],
    body: banking.apps.map((a) => [a.label, `${a.share}%`, a.amount]),
    foot: [ar ? 'المجموع' : 'Total', '100%', banking.total],
  });

  w.sectionTitle(ar ? 'سجل الأيام التفصيلي' : 'Détail quotidien de la période');
  w.table({
    head: [
      ar ? 'التاريخ' : 'Date',
      ar ? 'النقدي' : 'Espèces',
      ar ? 'البنكي' : 'Bancaire',
      ar ? 'المصاريف' : 'Dépenses',
      ar ? 'الإجمالي' : 'Total',
    ],
    kinds: ['center', 'money', 'money', 'money', 'money'],
    widths: [28, undefined, undefined, undefined, undefined],
    fontSize: 8,
    highlightLastColumn: true,
    body:
      rows.length > 0
        ? rows.map((r) => [
            formatDateDisplay(r.date),
            r.hasCashRecord ? r.cashSales : null,
            r.bankTotal,
            r.hasCashRecord ? r.expenses : null,
            r.totalSales,
          ])
        : [[ar ? 'لا توجد سجلات في هذه الفترة' : 'Aucune donnée pour cette période', null, null, null, null]],
    foot: [ar ? 'المجموع' : 'Total', totals.cashSales, totals.bankTotal, totals.expenses, totals.totalSales],
  });

  return finish(
    w,
    `pharmacy-${period}-${summary.range.startDate}_${summary.range.endDate}.pdf`,
    title
  );
}

export async function generateEmployeePdfReport(options: {
  summary: EmployeeMonthSummary;
  settings: AppSettings;
  lang: Lang;
}): Promise<PdfResult> {
  const { summary, settings, lang } = options;
  const ar = lang === 'ar';
  const cur = settings.currency;
  const title = ar ? `كشف راتب العامل: ${summary.employee.name}` : `Fiche de paie : ${summary.employee.name}`;
  const w = await createWriter(lang);
  await w.header(
    settings,
    title,
    `${ar ? 'الشهر المحاسبي:' : 'Mois :'} ${formatMonthDisplay(summary.month, lang)} (${summary.month})`
  );
  w.kpis(
    [
      { label: ar ? 'الراتب الشهري' : 'Salaire mensuel', value: money(summary.monthlySalary, cur) },
      { label: ar ? 'مجموع المدفوعات' : 'Total payé', value: money(summary.totalPaid, cur), tone: 'teal' },
      { label: ar ? 'المبلغ المتبقي' : 'Reste à payer', value: money(summary.remaining, cur), tone: 'amber' },
    ],
    3
  );
  w.table({
    head: ['#', ar ? 'التاريخ' : 'Date', ar ? 'ملاحظات' : 'Note', `${ar ? 'المبلغ' : 'Montant'} (${cur})`],
    kinds: ['center', 'center', 'text', 'money'],
    widths: [12, 28, 100, undefined],
    body:
      summary.payments.length > 0
        ? summary.payments.map((p, i) => [i + 1, formatDateDisplay(p.date), p.note || '-', p.amount])
        : [['', '', ar ? 'لا توجد دفعات مسجلة في هذا الشهر' : 'Aucun paiement ce mois-ci', null]],
    foot: ['', '', ar ? 'المجموع' : 'Total', summary.totalPaid],
  });
  return finish(w, `employee-${summary.month}-${summary.employee.id.slice(0, 8)}.pdf`, title);
}

export async function generatePartnerPdfReport(options: {
  summary: PartnerSummary;
  settings: AppSettings;
  lang: Lang;
}): Promise<PdfResult> {
  const { summary, settings, lang } = options;
  const ar = lang === 'ar';
  const cur = settings.currency;
  const title = ar ? `كشف حساب الشريك: ${summary.partner.name}` : `Compte associé : ${summary.partner.name}`;
  const w = await createWriter(lang);
  await w.header(settings, title, ar ? 'دفتر الشركاء المستقل' : 'Registre indépendant des associés');
  w.kpis(
    [
      { label: ar ? 'إجمالي المدفوعات' : 'Total versements', value: money(summary.totalDeposits, cur), tone: 'emerald' },
      { label: ar ? 'إجمالي المسحوبات' : 'Total retraits', value: money(summary.totalWithdrawals, cur), tone: 'amber' },
      { label: ar ? 'الصافي (المدفوعات − المسحوبات)' : 'Solde net (Versements − Retraits)', value: money(summary.netBalance, cur) },
    ],
    3
  );
  w.table({
    head: [
      '#',
      ar ? 'التاريخ' : 'Date',
      ar ? 'النوع' : 'Type',
      ar ? 'البيان' : 'Note',
      `${ar ? 'المبلغ' : 'Montant'} (${cur})`,
    ],
    kinds: ['center', 'center', 'center', 'text', 'money'],
    widths: [12, 26, 28, 80, undefined],
    body:
      summary.transactions.length > 0
        ? summary.transactions.map((tx, i) => [
            i + 1,
            formatDateDisplay(tx.date),
            tx.type === 'deposit' ? (ar ? 'مدفوع (إيداع)' : 'Versement') : ar ? 'مسحوب' : 'Retrait',
            tx.note || '-',
            tx.amount,
          ])
        : [['', '', '', ar ? 'لا توجد حركات مسجلة' : 'Aucune opération enregistrée', null]],
  });
  return finish(w, `partner-${summary.partner.id.slice(0, 8)}.pdf`, title);
}

export async function generateBankingAppsPdfReport(options: {
  period: ReportPeriod;
  range: DateRange;
  bankEntries: BankAppEntry[];
  bankApps?: BankAppMeta[];
  settings: AppSettings;
  lang: Lang;
}): Promise<PdfResult> {
  const { period, range, bankEntries, bankApps, settings, lang } = options;
  const ar = lang === 'ar';
  const cur = settings.currency;
  const model = buildBankingReportModel(bankEntries, range, bankApps, lang);
  const labelById = new Map(model.apps.map((a) => [a.appId, a.label]));
  const title = ar ? 'تقرير التطبيقات البنكية المستقل' : 'Rapport indépendant des applications bancaires';
  const w = await createWriter(lang);

  await w.header(settings, title, `${formatDateDisplay(range.startDate)} → ${formatDateDisplay(range.endDate)}`);
  w.kpis(
    [
      { label: ar ? 'إجمالي التطبيقات البنكية' : 'Total applications bancaires', value: money(model.total, cur), tone: 'teal' },
      { label: ar ? 'المتوسط لكل يوم نشط' : 'Moyenne par jour actif', value: money(model.averagePerActiveDay, cur) },
      { label: ar ? 'أعلى تطبيق بنكي' : 'Application principale', value: model.topApp?.label ?? '-' },
      { label: ar ? 'الحركات / الأيام النشطة' : 'Opérations / Jours actifs', value: `${model.entries.length} / ${model.activeDays}` },
    ],
    2
  );

  w.sectionTitle(ar ? 'ملخص كل تطبيق بنكي' : 'Synthèse par application bancaire');
  w.table({
    head: [ar ? 'التطبيق' : 'Application', ar ? 'الحركات' : 'Opérations', ar ? 'النسبة' : 'Part', `${ar ? 'الإجمالي' : 'Total'} (${cur})`],
    kinds: ['text', 'center', 'center', 'money'],
    widths: [90, 25, 25, undefined],
    body: model.apps.map((a) => [a.label, a.count, `${a.share}%`, a.amount]),
    foot: [ar ? 'المجموع' : 'Total', model.entries.length, '100%', model.total],
  });

  w.sectionTitle(ar ? 'سجل العمليات البنكية التفصيلي' : 'Journal détaillé des opérations bancaires');
  w.table({
    head: ['#', ar ? 'التاريخ' : 'Date', ar ? 'التطبيق' : 'Application', ar ? 'ملاحظات' : 'Note', `${ar ? 'المبلغ' : 'Montant'} (${cur})`],
    kinds: ['center', 'center', 'text', 'text', 'money'],
    widths: [12, 26, 48, 60, undefined],
    fontSize: 8,
    body:
      model.entries.length > 0
        ? model.entries.map((e, i) => [i + 1, formatDateDisplay(e.date), labelById.get(e.appId) ?? e.appId, e.note || '-', e.amount])
        : [['', '', ar ? 'لا توجد حركات بنكية في هذه الفترة' : 'Aucune opération bancaire sur cette période', '', null]],
    foot: ['', '', ar ? 'المجموع' : 'Total', '', model.total],
  });

  w.paragraph(
    ar
      ? 'ملاحظة محاسبية: أرصدة التطبيقات البنكية مفصولة تمامًا عن معادلة الصندوق النقدي ولا تؤثر في حساب نتيجة البيع النقدي. المبالغ أعلاه هي صافي المبيعات البنكية المسجلة لكل يوم وليست الرصيد الكامل للحساب.'
      : 'Note comptable : les paiements bancaires restent strictement séparés de la formule de caisse espèces. Les montants ci-dessus sont les ventes bancaires nettes saisies par jour, et non le solde complet du compte.',
    { box: true }
  );

  return finish(w, `pharmacy-banking-${period}-${range.startDate}_${range.endDate}.pdf`, title);
}
