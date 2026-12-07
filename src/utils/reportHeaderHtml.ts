import { AppSettings, Lang } from '../types/accounting';
import { escapeHtml, formatDateDisplay, formatMoney, getTodayISO } from './accounting';
import { isValidLogoDataUrl } from './logoImage';

/**
 * HTML version of the report header (used for the on-screen preview in the
 * pharmacy settings). PDF files themselves are now drawn as real text by
 * pdfExport.ts.
 */
export function numSpan(value: number, currency: string): string {
  return `<span style="font-family: 'IBM Plex Mono', monospace; direction: ltr; unicode-bidi: isolate; font-weight: 700;">${formatMoney(value)}</span> <span style="font-size: 11px; color: #64748b;">${escapeHtml(currency)}</span>`;
}

export function buildReportHeaderHtml(
  settings: AppSettings,
  lang: Lang,
  reportTitle: string,
  subtitle: string
): string {
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const endAlign = lang === 'ar' ? 'left' : 'right';

  const safeLogo = isValidLogoDataUrl(settings.pharmacyLogo) ? settings.pharmacyLogo : null;
  const nameAr = (settings.pharmacyName || '').trim() || 'محاسب الصيدلية';
  const nameFr = (settings.pharmacyNameFr || '').trim();
  const phone = (settings.pharmacyPhone || '').trim();
  const address = (settings.pharmacyAddress || '').trim();
  const issuedDate = formatDateDisplay(getTodayISO()); // local date (not UTC)

  const appArSpan = `<span dir="rtl" lang="ar" style="display: inline-block; unicode-bidi: isolate; letter-spacing: 0px; font-family: 'IBM Plex Sans Arabic', 'Cairo', sans-serif; line-height: 1.45;">محاسب الصيدلية</span>`;
  const appFrSpan = `<span dir="ltr" lang="fr" style="display: inline-block; unicode-bidi: isolate; letter-spacing: 0px; font-family: 'IBM Plex Sans Arabic', 'Cairo', sans-serif; line-height: 1.45;">Comptable de Pharmacie</span>`;
  const appSeparator = `<span aria-hidden="true" style="color: #94A3B8; font-weight: 500;">|</span>`;
  const appBadgeRow =
    lang === 'ar'
      ? `${appArSpan}${appSeparator}${appFrSpan}`
      : `${appFrSpan}${appSeparator}${appArSpan}`;

  const logoBlock = safeLogo
    ? `
      <div style="width: 64px; height: 64px; border-radius: 12px; border: 1px solid #E2E8F0; background: #FFFFFF; padding: 4px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; overflow: hidden;">
        <img src="${escapeHtml(safeLogo)}" alt="${escapeHtml(nameAr)}" style="max-width: 100%; max-height: 100%; width: auto; height: auto; object-fit: contain; display: block;" />
      </div>
    `
    : '';

  const phoneHtml = phone
    ? `<span style="display: inline-flex; align-items: center; gap: 4px; direction: ltr; unicode-bidi: isolate; letter-spacing: 0px;">
        <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#059669" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
        <span>${escapeHtml(phone)}</span>
      </span>`
    : '';

  const addressHtml = address
    ? `<span dir="auto" style="display: inline-flex; align-items: center; gap: 4px; letter-spacing: 0px;">
        <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#0D9488" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>
        <span>${escapeHtml(address)}</span>
      </span>`
    : '';

  const contactItems = [phoneHtml, addressHtml].filter(Boolean);
  const contactRow =
    contactItems.length > 0
      ? `<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; font-size: 11px; color: #475569; margin-top: 5px; line-height: 1.4; letter-spacing: 0px;">
          ${contactItems.join('<span style="color: #CBD5E1;">|</span>')}
        </div>`
      : '';

  return `
    <header dir="${dir}" lang="${lang}" style="background: #FFFFFF; color: #0F172A; padding: 4px 2px 0; margin-bottom: 18px; font-family: 'IBM Plex Sans Arabic', 'Cairo', sans-serif; letter-spacing: 0px;">
      <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 18px;">
        <div style="display: flex; align-items: center; gap: 14px; min-width: 0; flex: 1;">
          ${logoBlock}
          <div style="min-width: 0;">
            <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 11px; font-weight: 700; color: #059669; letter-spacing: 0px; margin-bottom: 3px;">
              ${appBadgeRow}
            </div>
            <div dir="auto" style="font-size: 19px; font-weight: 700; color: #131B18; line-height: 1.25; letter-spacing: 0px;">${escapeHtml(nameAr)}</div>
            ${
              nameFr
                ? `<div dir="ltr" lang="fr" style="font-size: 13px; font-weight: 600; color: #475569; margin-top: 2px; line-height: 1.3; letter-spacing: 0px; text-align: ${lang === 'ar' ? 'right' : 'left'};">${escapeHtml(nameFr)}</div>`
                : ''
            }
            ${contactRow}
          </div>
        </div>
        <div style="text-align: ${endAlign}; flex-shrink: 0; max-width: 260px; letter-spacing: 0px;">
          <div dir="${dir}" lang="${lang}" style="font-size: 14px; font-weight: 700; color: #131B18; line-height: 1.35; letter-spacing: 0px;">${escapeHtml(reportTitle)}</div>
          <div dir="${dir}" lang="${lang}" style="font-size: 12px; font-weight: 600; color: #0D9488; margin-top: 4px; letter-spacing: 0px;">${escapeHtml(subtitle)}</div>
          <div dir="${dir}" style="font-size: 10px; color: #64748B; margin-top: 4px; display: inline-flex; align-items: center; gap: 4px; letter-spacing: 0px;">
            <span lang="${lang}">${lang === 'ar' ? 'تاريخ الإصدار:' : 'Édité le :'}</span>
            <span dir="ltr" style="unicode-bidi: isolate; font-family: 'IBM Plex Mono', monospace;">${escapeHtml(issuedDate)}</span>
          </div>
        </div>
      </div>
      <div style="margin-top: 14px; display: flex; align-items: center;">
        <div style="height: 3px; width: 92px; background: #059669; border-radius: 99px;"></div>
        <div style="height: 1px; flex: 1; background: #CBD5E1;"></div>
      </div>
    </header>
  `;
}
