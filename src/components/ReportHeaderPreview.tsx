import React, { useState } from 'react';
import { MapPin, Phone } from 'lucide-react';
import { t } from '../i18n/translations';
import { Lang } from '../types/accounting';
import { formatDateDisplay } from '../utils/accounting';
import { isValidLogoDataUrl } from '../utils/logoImage';

interface ReportHeaderPreviewProps {
  lang: Lang;
  pharmacyName: string;
  pharmacyNameFr?: string;
  pharmacyPhone?: string;
  pharmacyAddress?: string;
  pharmacyLogo?: string | null;
  embedded?: boolean;
}

export const ReportHeaderPreview: React.FC<ReportHeaderPreviewProps> = ({
  lang,
  pharmacyName,
  pharmacyNameFr,
  pharmacyPhone,
  pharmacyAddress,
  pharmacyLogo,
  embedded = false,
}) => {
  const [previewLang, setPreviewLang] = useState<Lang>(lang);

  const displayNameAr = pharmacyName.trim() || 'محاسب الصيدلية';
  const displayNameFr = (pharmacyNameFr || '').trim();
  const displayPhone = (pharmacyPhone || '').trim();
  const displayAddress = (pharmacyAddress || '').trim();
  const safeLogo = isValidLogoDataUrl(pharmacyLogo) ? pharmacyLogo : null;

  const isAr = previewLang === 'ar';
  const reportTitle = t(previewLang, 'sampleReportTitle');
  const periodLabel = t(previewLang, 'sampleReportPeriod');
  const issuedDate = formatDateDisplay(new Date().toISOString().slice(0, 10));

  const arabicTitleSpan = (
    <span
      key="ar"
      dir="rtl"
      lang="ar"
      className="inline-block tracking-normal"
      style={{ unicodeBidi: 'isolate' }}
    >
      محاسب الصيدلية
    </span>
  );
  const frenchTitleSpan = (
    <span
      key="fr"
      dir="ltr"
      lang="fr"
      className="inline-block tracking-normal"
      style={{ unicodeBidi: 'isolate' }}
    >
      Comptable de Pharmacie
    </span>
  );

  return (
    <div className={embedded ? 'space-y-3 pt-4 border-t border-line-soft' : 'space-y-3.5'}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h4 className="text-[14px] font-semibold text-ink">{t(lang, 'reportHeaderPreviewTitle')}</h4>
          <p className="text-[11.5px] text-muted leading-snug mt-0.5">{t(lang, 'reportHeaderPreviewDesc')}</p>
        </div>
        <div className="inline-flex items-center p-1 rounded-xl bg-surface-2 border border-line-soft shrink-0">
          {(['ar', 'fr'] as const).map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => setPreviewLang(l)}
              aria-pressed={previewLang === l}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold transition-colors ${
                previewLang === l ? 'bg-surface text-ink shadow-[0_1px_3px_rgba(23,24,26,0.12)] dark:bg-surface-3' : 'text-muted hover:text-ink'
              }`}
            >
              {l === 'ar' ? 'العربية' : 'FR'}
            </button>
          ))}
        </div>
      </div>

      {/* A4 sheet simulation — mirrors the exported PDF header (same colours in light & dark app themes) */}
      <div dir={isAr ? 'rtl' : 'ltr'} lang={previewLang} className="rounded-2xl bg-white border border-line overflow-hidden shadow-[0_18px_40px_-28px_rgba(23,24,26,0.5)]">
        <div className="relative bg-[#16181B] px-4 pt-4 pb-5 text-white">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              {safeLogo && (
                <div className="w-14 h-14 rounded-xl bg-white p-1 flex items-center justify-center shrink-0 overflow-hidden">
                  <img src={safeLogo} alt={displayNameAr} className="max-w-full max-h-full w-auto h-auto object-contain block" />
                </div>
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold text-[#D8962C] mb-1">
                  {isAr ? (
                    <>
                      {arabicTitleSpan}
                      <span aria-hidden="true" className="opacity-60">|</span>
                      {frenchTitleSpan}
                    </>
                  ) : (
                    <>
                      {frenchTitleSpan}
                      <span aria-hidden="true" className="opacity-60">|</span>
                      {arabicTitleSpan}
                    </>
                  )}
                </div>
                <div dir="auto" className="text-[17px] font-semibold leading-tight break-words">
                  {displayNameAr}
                </div>
                {displayNameFr && (
                  <div dir="ltr" className={`text-[12px] font-medium text-[#DAD6CD] mt-0.5 leading-snug break-words ${isAr ? 'text-right' : 'text-left'}`}>
                    {displayNameFr}
                  </div>
                )}
                {(displayPhone || displayAddress) && (
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10.5px] text-[#A29E95] mt-1.5">
                    {displayPhone && (
                      <span dir="ltr" className="inline-flex items-center gap-1 font-num">
                        <Phone className="w-3 h-3 shrink-0" />
                        <span>{displayPhone}</span>
                      </span>
                    )}
                    {displayPhone && displayAddress && (
                      <span aria-hidden="true" className="opacity-60">
                        |
                      </span>
                    )}
                    {displayAddress && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3 shrink-0" />
                        <span className="break-words">{displayAddress}</span>
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className={`shrink-0 ${isAr ? 'sm:text-left' : 'sm:text-right'} border-t sm:border-t-0 border-white/10 pt-2 sm:pt-0`}>
              <div className="text-[13px] font-semibold">{reportTitle}</div>
              <div dir="ltr" className="text-[11px] font-semibold font-num text-[#3CC48E] mt-0.5">
                {periodLabel}
              </div>
              <div dir={isAr ? 'rtl' : 'ltr'} className="text-[10px] text-[#A29E95] mt-0.5 inline-flex items-center gap-1">
                <span lang={previewLang}>{isAr ? 'تاريخ الإصدار:' : 'Édité le :'}</span>
                <span dir="ltr" className="font-num">
                  {issuedDate}
                </span>
              </div>
            </div>
          </div>
          <span className="absolute bottom-0 inset-x-0 h-[3px] bg-[#0A0B0C]" aria-hidden="true" />
          <span className="absolute bottom-0 start-4 w-24 h-[3px] bg-[#D8962C]" aria-hidden="true" />
        </div>

        {/* body placeholders: KPI cards with coloured edge, as in the PDF */}
        <div className="p-4 grid grid-cols-3 gap-2" aria-hidden="true">
          {['#0E6B4F', '#3D4FB5', '#B0531C'].map((c) => (
            <div key={c} className="relative h-9 rounded-md bg-[#F7F5F0] border border-[#E5E1D8] overflow-hidden">
              <span className="absolute inset-y-1.5 start-0 w-1 rounded-e" style={{ backgroundColor: c }} />
            </div>
          ))}
          <div className="col-span-3 h-6 rounded-md bg-[#16181B]" />
          <div className="col-span-3 h-3 rounded bg-[#F7F5F0]" />
          <div className="col-span-3 h-3 rounded bg-[#FAF9F6]" />
        </div>
      </div>
    </div>
  );
};
