import React, { useEffect, useRef, useState } from 'react';
import {
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  Save,
  Store,
  Trash2,
} from 'lucide-react';
import { Badge, Button, FieldLabel, Notice, SectionHeader, btnClass, fieldClass } from '../components/FintechPrimitives';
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
    <div className="space-y-4 ph-enter">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <form onSubmit={handleSaveSettings} className="lg:col-span-7 ph-card overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-line-soft">
            <SectionHeader icon={Store} title={t(lang, 'pharmacySettingsTitle')} subtitle={t(lang, 'pharmacySettingsSubtitle')} />
          </div>

          {/* Logo */}
          <div className="p-4 sm:p-5 border-b border-line-soft">
            <div className="flex items-center gap-4">
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-[1.25rem] border border-line bg-white p-2 flex items-center justify-center shrink-0 overflow-hidden">
                {pharmacyLogo ? (
                  <img src={pharmacyLogo} alt={pharmacyName || t(lang, 'pharmacyLogoLabel')} className="max-w-full max-h-full w-auto h-auto object-contain block" />
                ) : (
                  <ImageIcon className="w-7 h-7 text-faint" />
                )}
              </div>
              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="text-[13px] font-semibold text-ink">{t(lang, 'pharmacyLogoLabel')}</span>
                  {pharmacyLogo && (
                    <Badge tone="brand">
                      <span dir="ltr" className="font-num">
                        {Math.max(1, Math.round(estimateDataUrlBytes(pharmacyLogo) / 1024))} KB
                      </span>
                    </Badge>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <label className={btnClass('night', 'sm', `cursor-pointer ${processingLogo ? 'opacity-60 pointer-events-none' : ''}`)}>
                    {processingLogo ? <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" /> : <ImagePlus className="w-3.5 h-3.5 text-accent" />}
                    <span>{pharmacyLogo ? t(lang, 'changeLogoBtn') : t(lang, 'uploadLogoBtn')}</span>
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
                    <Button variant="ghost" size="sm" icon={Trash2} disabled={processingLogo} onClick={() => void handleRemoveLogo()} className="!text-danger hover:!bg-danger-soft">
                      {t(lang, 'removeLogoBtn')}
                    </Button>
                  )}
                </div>
                <p className="text-[11.5px] text-muted leading-snug">{pharmacyLogo ? t(lang, 'logoFormatsHint') : t(lang, 'noLogoHint')}</p>
              </div>
            </div>
            {logoError && (
              <Notice tone="danger" role="alert" className="mt-3">
                {logoError}
              </Notice>
            )}
          </div>

          {/* Identity fields */}
          <div className="p-4 sm:p-5 space-y-4">
            <div>
              <FieldLabel htmlFor="set-name">{t(lang, 'pharmacyNameLabel')}</FieldLabel>
              <input id="set-name" type="text" maxLength={80} value={pharmacyName} onChange={(e) => setPharmacyName(e.target.value)} className={fieldClass('text-sm')} />
            </div>
            <div>
              <FieldLabel htmlFor="set-name-fr">{t(lang, 'pharmacyNameFrLabel')}</FieldLabel>
              <input
                id="set-name-fr"
                type="text"
                dir="ltr"
                maxLength={80}
                value={pharmacyNameFr}
                onChange={(e) => setPharmacyNameFr(e.target.value)}
                placeholder={t(lang, 'pharmacyNameFrPlaceholder')}
                className={fieldClass('text-sm')}
              />
            </div>
            <div className="grid grid-cols-[1fr_120px] sm:grid-cols-[1fr_160px] gap-3">
              <div>
                <FieldLabel htmlFor="set-phone">{t(lang, 'pharmacyPhoneLabel')}</FieldLabel>
                <input
                  id="set-phone"
                  type="text"
                  dir="ltr"
                  maxLength={40}
                  value={pharmacyPhone}
                  onChange={(e) => setPharmacyPhone(e.target.value)}
                  placeholder={t(lang, 'pharmacyPhonePlaceholder')}
                  className={fieldClass('text-sm font-num')}
                />
              </div>
              <div>
                <FieldLabel htmlFor="set-cur">{t(lang, 'currencyLabel')}</FieldLabel>
                <input id="set-cur" type="text" dir="ltr" maxLength={16} value={currency} onChange={(e) => setCurrency(e.target.value)} className={fieldClass('text-sm font-num font-semibold text-center')} />
              </div>
            </div>
            <div>
              <FieldLabel htmlFor="set-addr">{t(lang, 'pharmacyAddressLabel')}</FieldLabel>
              <input
                id="set-addr"
                type="text"
                maxLength={160}
                value={pharmacyAddress}
                onChange={(e) => setPharmacyAddress(e.target.value)}
                placeholder={t(lang, 'pharmacyAddressPlaceholder')}
                className={fieldClass('text-sm')}
              />
            </div>
          </div>

          <div className="px-4 sm:px-5 py-4 bg-surface-2/60 border-t border-line-soft flex justify-end">
            <Button type="submit" size="lg" disabled={savingSettings} className="w-full sm:w-auto">
              {savingSettings ? <Loader2 className="w-[18px] h-[18px] animate-spin" /> : <Save className="w-[18px] h-[18px]" />}
              {t(lang, 'saveSettings')}
            </Button>
          </div>
        </form>

        {/* Live report header preview */}
        <div className="lg:col-span-5 ph-card p-4 sm:p-5 lg:sticky lg:top-24">
          <ReportHeaderPreview
            lang={lang}
            pharmacyName={pharmacyName}
            pharmacyNameFr={pharmacyNameFr}
            pharmacyPhone={pharmacyPhone}
            pharmacyAddress={pharmacyAddress}
            pharmacyLogo={pharmacyLogo}
          />
        </div>
      </div>

      <SecuritySettingsCard lang={lang} settings={settings} onSaveSettings={onSaveSettings} onNotify={onNotify} onPinStateChange={onPinStateChange} />
    </div>
  );
};
