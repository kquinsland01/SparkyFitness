import { useTranslation } from 'react-i18next';
export function useTierLabels() {
  const { t } = useTranslation();
  return {
    optimal: t('labs.report.optimal', 'Optimal'),
    good: t('labs.report.good', 'Good'),
    fair: t('labs.report.fair', 'Fair'),
    gap: t('labs.report.gap', 'No matching range'),
    outside: t('labs.report.outside', 'Outside reported ranges'),
  };
}
