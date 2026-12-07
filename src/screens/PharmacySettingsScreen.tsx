import React, { useEffect, useRef, useState } from 'react';
import {
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  Save,
  Trash2,
} from 'lucide-react';
import { FintechCard } from '../components/FintechPrimitives';
import { ReportHeaderPreview } from '../components/ReportHeaderPreview';
import { SecuritySettingsCard } from '../components/SecuritySettingsCard';
import { t } from '../i18n/translations';
import { AppSettings, Lang } from '../types/accounting';
import { sanitizeText } from '../utils/accounting';
import {
  compressAndOptimizeLogo,
  estimateDataUrlBytes,
  isSupportedLogoFile,
  isValidLogoDataUrl,
} from '../utils/logoImage';

interface PharmacySettingsScreenProps {
  lang: Lang;
  settings: AppSettings;
  onSaveSettings: (partial: Partial<AppSettings>) => Promise<void>;
  onNotify: (type: 'success' | 'error', message: string) => void;
  onPinStateChange?: (enabled: boolean) => void;
}

export const PharmacySettingsScreen: React.FC<PharmacySettingsScreenProps> = ({
  lang,
  settings,
  onSaveSettings,
  onNotify,
  onPinStateChange,
}) => {
  const [pharmacyName, setPharmacyName] = useState(settings.pharmacyName);
  const [pharmacyNameFr, setPharmacyNameFr] = useState(settings.pharmacyNameFr ?? '');
  const [pharmacyPhone, setPharmacyPhone] = useState(settings.pharmacyPhone ?? '');
  const [pharmacyAddress, setPharmacyAddress] = useState(settings.pharmacyAddress ?? '');
  const [pharmacyLogo, setPharmacyLogo] = useState<string | null>(
    isValidLogoDataUrl(settings.pharmacyLogo) ? settings.pharmacyLogo : null
  );
  const [currency, setCurrency] = useState(settings.currency);
  const [processingLogo, setProcessingLogo] = useState(false);
  const [logoError, setLogoError] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const prevSettingsRef = useRef<AppSettings>(settings);

  // Sync fields only when persisted settings change externally (e.g. backup restore or rollback)
  useEffect(() => {
    const prev = prevSettingsRef.current;
    const next = settings;
    if (prev.pharmacyName !== next.pharmacyName) {
      setPharmacyName(next.pharmacyName);
    }
    if ((prev.pharmacyNameFr ?? '') !== (next.pharmacyNameFr ?? '')) {
      setPharmacyNameFr(next.pharmacyNameFr ?? '');
    }
    if ((prev.pharmacyPhone ?? '') !== (next.pharmacyPhone ?? '')) {
      setPharmacyPhone(next.pharmacyPhone ?? '');
    }
    if ((prev.pharmacyAddress ?? '') !== (next.pharmacyAddress ?? '')) {
      setPharmacyAddress(next.pharmacyAddress ?? '');
    }
    if ((prev.pharmacyLogo ?? null) !== (next.pharmacyLogo ?? null)) {
      setPharmacyLogo(isValidLogoDataUrl(next.pharmacyLogo) ? next.pharmacyLogo : null);
    }
    if (prev.currency !== next.currency) {
      setCurrency(next.currency);
    }
    prevSettingsRef.current = next;
  }, [settings]);

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoError('');

    if (!isSupportedLogoFile(file)) {
      setLogoError(t(lang, 'logoInvalidType'));
      if (logoInputRef.current) logoInputRef.current.value = '';
      return;
    }

    try {
      setProcessingLogo(true);
      const optimized = await compressAndOptimizeLogo(file);
      setPharmacyLogo(optimized.dataUrl);
      await onSaveSettings({ pharmacyLogo: optimized.dataUrl });
      onNotify('success', t(lang, 'logoSavedSuccess'));
    } catch {
      setLogoError(t(lang, 'logoProcessError'));
      onNotify('error', t(lang, 'logoProcessError'));
    } finally {
      setProcessingLogo(false);
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  };

  const handleRemoveLogo = async () => {
    if (processingLogo || savingSettings) return;
    setLogoError('');
    try {
      setProcessingLogo(true);
      setPharmacyLogo(null);
      await onSaveSettings({ pharmacyLogo: null });
      onNotify('success', t(lang, 'logoRemovedSuccess'));
    } catch {
      onNotify('error', t(lang, 'saveError'));
    } finally {
      setProcessingLogo(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingSettings) return;
    const cleanName = sanitizeText(pharmacyName, 80);
    const cleanNameFr = sanitizeText(pharmacyNameFr, 80);
    const cleanPhone = sanitizeText(pharmacyPhone, 40);
    const cleanAddress = sanitizeText(pharmacyAddress, 160);
    const cleanCur = sanitizeText(currency, 16);
    if (!cleanName || !cleanCur) {
      onNotify('error', t(lang, 'errEmptyField'));
      return;
    }
    try {
      setSavingSettings(true);
      await onSaveSettings({
        pharmacyName: cleanName,
        pharmacyNameFr: cleanNameFr,
        pharmacyPhone: cleanPhone,
        pharmacyAddress: cleanAddress,
        pharmacyLogo: isValidLogoDataUrl(pharmacyLogo) ? pharmacyLogo : null,
        currency: cleanCur,
      });
      onNotify('success', t(lang, 'saveSuccess'));
    } catch {
      onNotify('error', t(lang, 'saveError'));
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <form onSubmit={handleSaveSettings} className="lg:col-span-6">
          <FintechCard className="p-4 sm:p-5 space-y-4">
            <div className="space-y-0.5">
              <h2 className="text-sm sm:text-base font-bold text-[#131B18] dark:text-white">
                {t(lang, 'pharmacySettingsTitle')}
              </h2>
              <p className="text-[11px] text-[#5C6863] dark:text-[#94A29C] leading-snug">
                {t(lang, 'pharmacySettingsSubtitle')}
              </p>
            </div>

            {/* 1. Pharmacy Logo Management */}
            <div className="rounded-xl bg-[#F3F5F3] dark:bg-[#0F1513] border border-[#E3E7E4] dark:border-[#26312E] p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#131B18] dark:text-white">
                  {t(lang, 'pharmacyLogoLabel')}
                </span>
                {pharmacyLogo && (
                  <span
                    dir="ltr"
                    className="text-[11px] font-num font-semibold text-[#059669] dark:text-emerald-400"
                  >
                    {Math.max(1, Math.round(estimateDataUrlBytes(pharmacyLogo) / 1024))} KB
                  </span>
                )}
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-3.5">
                <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl border border-[#DCE2DE] dark:border-[#2E3C37] bg-white p-1.5 flex items-center justify-center shrink-0 overflow-hidden mx-auto sm:mx-0">
                  {pharmacyLogo ? (
                    <img
                      src={pharmacyLogo}
                      alt={pharmacyName || t(lang, 'pharmacyLogoLabel')}
                      className="max-w-full max-h-full w-auto h-auto object-contain block"
                    />
                  ) : (
                    <ImageIcon className="w-7 h-7 text-[#94A29C]" />
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <label
                      className={`min-h-[44px] px-3.5 rounded-xl bg-[#18221E] hover:bg-[#23312C] dark:bg-[#23312C] dark:hover:bg-[#2D3E38] text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                        processingLogo ? 'opacity-60 pointer-events-none' : ''
                      }`}
                    >
                      {processingLogo ? (
                        <Loader2 className="w-4 h-4 animate-spin text-[#10B981]" />
                      ) : (
                        <ImagePlus className="w-4 h-4 text-[#10B981]" />
                      )}
                      <span>
                        {pharmacyLogo ? t(lang, 'changeLogoBtn') : t(lang, 'uploadLogoBtn')}
                      </span>
                      <input
                        ref={logoInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                        onChange={(e) => void handleLogoFileChange(e)}
                        disabled={processingLogo}
                        className="sr-only"
                      />
                    </label>

                    {pharmacyLogo && (
                      <button
                        type="button"
                        disabled={processingLogo}
                        onClick={() => void handleRemoveLogo()}
                        className="min-h-[44px] px-3.5 rounded-xl border border-red-200 dark:border-red-800/70 bg-white dark:bg-[#131917] hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-60 text-red-600 dark:text-red-400 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{t(lang, 'removeLogoBtn')}</span>
                      </button>
                    )}
                  </div>

                  <p className="text-[11px] text-[#5C6863] dark:text-[#94A29C] leading-snug">
                    {pharmacyLogo ? t(lang, 'logoFormatsHint') : t(lang, 'noLogoHint')}
                  </p>

                  {logoError && (
                    <p className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                      {logoError}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* 2–6. Pharmacy Identity Fields */}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#5C6863] dark:text-[#94A29C] mb-1">
                  {t(lang, 'pharmacyNameLabel')}
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={pharmacyName}
                  onChange={(e) => setPharmacyName(e.target.value)}
                  className="w-full h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-[#059669]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5C6863] dark:text-[#94A29C] mb-1">
                  {t(lang, 'pharmacyNameFrLabel')}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  maxLength={80}
                  value={pharmacyNameFr}
                  onChange={(e) => setPharmacyNameFr(e.target.value)}
                  placeholder={t(lang, 'pharmacyNameFrPlaceholder')}
                  className="w-full h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-[#059669]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#5C6863] dark:text-[#94A29C] mb-1">
                    {t(lang, 'pharmacyPhoneLabel')}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    maxLength={40}
                    value={pharmacyPhone}
                    onChange={(e) => setPharmacyPhone(e.target.value)}
                    placeholder={t(lang, 'pharmacyPhonePlaceholder')}
                    className="w-full h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm font-num focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-[#059669]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#5C6863] dark:text-[#94A29C] mb-1">
                    {t(lang, 'currencyLabel')}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    maxLength={16}
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm font-num focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-[#059669]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5C6863] dark:text-[#94A29C] mb-1">
                  {t(lang, 'pharmacyAddressLabel')}
                </label>
                <input
                  type="text"
                  maxLength={160}
                  value={pharmacyAddress}
                  onChange={(e) => setPharmacyAddress(e.target.value)}
                  placeholder={t(lang, 'pharmacyAddressPlaceholder')}
                  className="w-full h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-[#059669]"
                />
              </div>
            </div>

            {/* 8. Save Changes */}
            <button
              type="submit"
              disabled={savingSettings}
              className="w-full sm:w-auto h-[44px] px-5 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.985] transition-all"
            >
              {savingSettings ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>{t(lang, 'saveSettings')}</span>
            </button>
          </FintechCard>
        </form>

        {/* 7. Live PDF Report Header Preview */}
        <FintechCard className="p-4 sm:p-5 lg:col-span-6">
          <ReportHeaderPreview
            lang={lang}
            pharmacyName={pharmacyName}
            pharmacyNameFr={pharmacyNameFr}
            pharmacyPhone={pharmacyPhone}
            pharmacyAddress={pharmacyAddress}
            pharmacyLogo={pharmacyLogo}
          />
        </FintechCard>
      </div>

      <SecuritySettingsCard
        lang={lang}
        settings={settings}
        onSaveSettings={onSaveSettings}
        onNotify={onNotify}
        onPinStateChange={onPinStateChange}
      />
    </div>
  );
};
