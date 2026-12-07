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
    <div
      className={
        embedded
          ? 'space-y-2.5 pt-4 border-t border-[#EDF0ED] dark:border-[#222D2A]'
          : 'space-y-3'
      }
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h4 className="text-xs sm:text-sm font-bold text-[#131B18] dark:text-white">
            {t(lang, 'reportHeaderPreviewTitle')}
          </h4>
          <p className="text-[11px] text-[#5C6863] dark:text-[#94A29C] leading-snug mt-0.5">
            {t(lang, 'reportHeaderPreviewDesc')}
          </p>
        </div>

        <div className="inline-flex items-center p-0.5 rounded-lg bg-[#F3F5F3] dark:bg-[#0F1513] border border-[#E3E7E4] dark:border-[#26312E] shrink-0">
          <button
            type="button"
            onClick={() => setPreviewLang('ar')}
            className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
              previewLang === 'ar'
                ? 'bg-[#059669] text-white'
                : 'text-[#5C6863] dark:text-[#94A29C] hover:text-[#131B18] dark:hover:text-white'
            }`}
          >
            العربية
          </button>
          <button
            type="button"
            onClick={() => setPreviewLang('fr')}
            className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
              previewLang === 'fr'
                ? 'bg-[#059669] text-white'
                : 'text-[#5C6863] dark:text-[#94A29C] hover:text-[#131B18] dark:hover:text-white'
            }`}
          >
            FR
          </button>
        </div>
      </div>

      {/* White A4 paper simulation surface so PDF colors & logos preview accurately in both light & dark app themes */}
      <div
        dir={isAr ? 'rtl' : 'ltr'}
        lang={previewLang}
        className="rounded-xl bg-white text-[#131B18] border border-[#DCE2DE] dark:border-[#2E3C37] p-4 shadow-xs overflow-hidden"
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {safeLogo && (
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl border border-slate-200 bg-white p-1 flex items-center justify-center shrink-0 overflow-hidden">
                <img
                  src={safeLogo}
                  alt={displayNameAr}
                  className="max-w-full max-h-full w-auto h-auto object-contain block"
                />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-[#059669] tracking-normal mb-0.5">
                {isAr ? (
                  <>
                    {arabicTitleSpan}
                    <span aria-hidden="true" className="text-slate-400 font-medium">|</span>
                    {frenchTitleSpan}
                  </>
                ) : (
                  <>
                    {frenchTitleSpan}
                    <span aria-hidden="true" className="text-slate-400 font-medium">|</span>
                    {arabicTitleSpan}
                  </>
                )}
              </div>
              <div dir="auto" className="text-base sm:text-lg font-bold text-[#131B18] leading-tight break-words">
                {displayNameAr}
              </div>
              {displayNameFr && (
                <div
                  dir="ltr"
                  className={`text-xs font-semibold text-slate-600 mt-0.5 leading-snug break-words ${
                    isAr ? 'text-right' : 'text-left'
                  }`}
                >
                  {displayNameFr}
                </div>
              )}
              {(displayPhone || displayAddress) && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 mt-1.5">
                  {displayPhone && (
                    <span dir="ltr" className="inline-flex items-center gap-1 font-num">
                      <Phone className="w-3 h-3 text-[#059669] shrink-0" />
                      <span>{displayPhone}</span>
                    </span>
                  )}
                  {displayPhone && displayAddress && (
                    <span aria-hidden="true" className="text-slate-300">
                      |
                    </span>
                  )}
                  {displayAddress && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-[#0D9488] shrink-0" />
                      <span className="break-words">{displayAddress}</span>
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div
            className={`shrink-0 ${
              isAr ? 'sm:text-left' : 'sm:text-right'
            } border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-100`}
          >
            <div className="text-xs sm:text-sm font-bold text-[#131B18]">{reportTitle}</div>
            <div
              dir="ltr"
              className="text-[11px] font-semibold font-num text-[#0D9488] mt-0.5"
            >
              {periodLabel}
            </div>
            <div
              dir={isAr ? 'rtl' : 'ltr'}
              className="text-[10px] text-slate-500 mt-0.5 inline-flex items-center gap-1"
            >
              <span lang={previewLang}>{isAr ? 'تاريخ الإصدار:' : 'Édité le :'}</span>
              <span dir="ltr" className="font-num">
                {issuedDate}
              </span>
            </div>
          </div>
        </div>

        {/* Elegant divider matching actual PDF report */}
        <div className="mt-3 flex items-center">
          <div className="h-[3px] w-20 bg-[#059669] rounded-full" />
          <div className="h-px flex-1 bg-slate-200" />
        </div>

        {/* Subtle placeholder rows representing accounting body below the divider */}
        <div className="mt-3 grid grid-cols-3 gap-2 opacity-60" aria-hidden="true">
          <div className="h-7 rounded-md bg-slate-100 border border-slate-200/80" />
          <div className="h-7 rounded-md bg-teal-50/70 border border-teal-200/60" />
          <div className="h-7 rounded-md bg-emerald-50/80 border border-emerald-200/70" />
        </div>
      </div>
    </div>
  );
};
