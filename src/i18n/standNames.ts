import { SupportedLanguage } from '../types/navigation';

/**
 * Verified localized display names for major MSRTC Maharashtra & interstate bus stands.
 * IMPORTANT:
 * - Official identifiers (bus registration numbers, PNR numbers, route codes, trip codes)
 *   are NEVER passed through this helper and remain verbatim.
 * - Any bus stand not in this verified lookup table is returned unchanged without guessing.
 */
const VERIFIED_STAND_TRANSLATIONS: Record<
  string,
  Partial<Record<SupportedLanguage, string>>
> = {
  'vaijapur bus stand': {
    mr: 'वैजापूर बस स्थानक',
    hi: 'वैजापुर बस स्टैंड',
    gu: 'વૈજાપુર બસ સ્ટેન્ડ',
    kn: 'ವೈಜಾಪುರ ಬಸ್ ನಿಲ್ದಾಣ',
    te: 'వైజాపూర్ బస్ స్టాండ్',
  },
  vaijapur: {
    mr: 'वैजापूर',
    hi: 'वैजापुर',
    gu: 'વૈજાપુર',
    kn: 'ವೈಜಾಪುರ',
    te: 'వైజాపూర్',
  },
  'lasur bus stand': {
    mr: 'लासूर बस स्थानक',
    hi: 'लासूर बस स्टैंड',
    gu: 'લાસૂર બસ સ્ટેન્ડ',
    kn: 'ಲಾಸೂರು ಬಸ್ ನಿಲ್ದಾಣ',
    te: 'లాసూర్ బస్ స్టాండ్',
  },
  lasur: {
    mr: 'लासूर',
    hi: 'लासूर',
    gu: 'લાસૂર',
    kn: 'ಲಾಸೂರು',
    te: 'లాసూర్',
  },
  'gangapur bus stand': {
    mr: 'गंगापूर बस स्थानक',
    hi: 'गंगापुर बस स्टैंड',
    gu: 'ગંગાપુર બસ સ્ટેન્ડ',
    kn: 'ಗಂಗಾಪುರ ಬಸ್ ನಿಲ್ದಾಣ',
    te: 'గంగాపూర్ బస్ స్టాండ్',
  },
  gangapur: {
    mr: 'गंगापूर',
    hi: 'गंगापुर',
    gu: 'ગંગાપુર',
    kn: 'ಗಂಗಾಪುರ',
    te: 'గంగాపూర్',
  },
  'chhatrapati sambhajinagar': {
    mr: 'छत्रपती संभाजीनगर',
    hi: 'छत्रपति संभाजीनगर',
    gu: 'છત્રપતિ સંભાજીનગર',
    kn: 'ಛತ್ರಪತಿ ಸಂಭಾಜಿನಗರ',
    te: 'ఛత్రపతి శంభాజీనగర్',
  },
  'chhatrapati sambhajinagar central bus stand': {
    mr: 'छत्रपती संभाजीनगर मध्यवर्ती बस स्थानक',
    hi: 'छत्रपति संभाजीनगर केंद्रीय बस स्टैंड',
    gu: 'છત્રપતિ સંભાજીનગર સેન્ટ્રલ બસ સ્ટેન્ડ',
    kn: 'ಛತ್ರಪತಿ ಸಂಭಾಜಿನಗರ ಕೇಂದ್ರ ಬಸ್ ನಿಲ್ದಾಣ',
    te: 'ఛత్రపతి శంభాజీనగర్ సెంట్రల్ బస్ స్టాండ్',
  },
  'chhatrapati sambhajinagar bus stand': {
    mr: 'छत्रपती संभाजीनगर बस स्थानक',
    hi: 'छत्रपति संभाजीनगर बस स्टैंड',
    gu: 'છત્રપતિ સંભાજીનગર બસ સ્ટેન્ડ',
    kn: 'ಛತ್ರಪತಿ ಸಂಭಾಜಿನಗರ ಬಸ್ ನಿಲ್ದಾಣ',
    te: 'ఛత్రపతి శంభాజీనగర్ బస్ స్టాండ్',
  },
  ahmednagar: {
    mr: 'अहिल्यानगर (अहमदनगर)',
    hi: 'अहिल्यानगर (अहमदनगर)',
    gu: 'અહમદનગર',
    kn: 'ಅಹಮದ್‌ನಗರ',
    te: 'అహ్మద్‌నగర్',
  },
  'ahmednagar bus stand': {
    mr: 'अहमदनगर बस स्थानक',
    hi: 'अहमदनगर बस स्टैंड',
    gu: 'અહમદનગર બસ સ્ટેન્ડ',
    kn: 'ಅಹಮದ್‌ನಗರ ಬಸ್ ನಿಲ್ದಾಣ',
    te: 'అహ్మద్‌నగర్ బస్ స్టాండ్',
  },
  pune: {
    mr: 'पुणे',
    hi: 'पुणे',
    gu: 'પુણે',
    kn: 'ಪುಣೆ',
    te: 'పుణె',
  },
  'pune shivajinagar bus stand': {
    mr: 'पुणे शिवाजीनगर बस स्थानक',
    hi: 'पुणे शिवाजीनगर बस स्टैंड',
    gu: 'પુણે શિવાજીનગર બસ સ્ટેન્ડ',
    kn: 'ಪುಣೆ ಶಿವಾಜಿನಗರ ಬಸ್ ನಿಲ್ದಾಣ',
    te: 'పుణె శివాజీనగర్ బస్ స్టాండ్',
  },
  'pune swargate bus stand': {
    mr: 'पुणे स्वारगेट बस स्थानक',
    hi: 'पुणे स्वारगेट बस स्टैंड',
    gu: 'પુણે સ્વારગેટ બસ સ્ટેન્ડ',
    kn: 'ಪುಣೆ ಸ್ವಾರ್‌ಗೇಟ್ ಬಸ್ ನಿಲ್ದಾಣ',
    te: 'పుణె స్వార్‌గేట్ బస్ స్టాండ్',
  },
  'pune bus stand': {
    mr: 'पुणे बस स्थानक',
    hi: 'पुणे बस स्टैंड',
    gu: 'પુણે બસ સ્ટેન્ડ',
    kn: 'ಪುಣೆ ಬಸ್ ನಿಲ್ದಾಣ',
    te: 'పుణె బస్ స్టాండ్',
  },
  nashik: {
    mr: 'नाशिक',
    hi: 'नासिक',
    gu: 'નાસિક',
    kn: 'ನಾಸಿಕ್',
    te: 'నాసిక్',
  },
  'nashik bus stand': {
    mr: 'नाशिक बस स्थानक',
    hi: 'नासिक बस स्टैंड',
    gu: 'નાસિક બસ સ્ટેન્ડ',
    kn: 'ನಾಸಿಕ್ ಬಸ್ ನಿಲ್ದಾಣ',
    te: 'నాసిక్ బస్ స్టాండ్',
  },
  shirdi: {
    mr: 'शिर्डी',
    hi: 'शिरडी',
    gu: 'શિરડી',
    kn: 'ಶಿರಡಿ',
    te: 'షిర్డీ',
  },
  'shirdi bus stand': {
    mr: 'शिर्डी बस स्थानक',
    hi: 'शिरडी बस स्टैंड',
    gu: 'શિરડી બસ સ્ટેન્ડ',
    kn: 'ಶಿರಡಿ ಬಸ್ ನಿಲ್ದಾಣ',
    te: 'షిర్డీ బస్ స్టాండ్',
  },
  mumbai: {
    mr: 'मुंबई',
    hi: 'मुंबई',
    gu: 'મુંબઈ',
    kn: 'ಮುಂಬೈ',
    te: 'ముంబై',
  },
  'mumbai central bus stand': {
    mr: 'मुंबई सेंट्रल बस स्थानक',
    hi: 'मुंबई सेंट्रल बस स्टैंड',
    gu: 'મુંબઈ સેન્ટ્રલ બસ સ્ટેન્ડ',
    kn: 'ಮುಂಬೈ ಸೆಂಟ್ರಲ್ ಬಸ್ ನಿಲ್ದಾಣ',
    te: 'ముంబై సెంట್ರల్ బస్ స్టాండ్',
  },
  solapur: {
    mr: 'सोलापूर',
    hi: 'सोलापुर',
    gu: 'સોલાપુર',
    kn: 'ಸೋಲಾಪುರ',
    te: 'సోలాపూర్',
  },
  kolhapur: {
    mr: 'कोल्हापूर',
    hi: 'कोल्हापुर',
    gu: 'કોલ્હાપુર',
    kn: 'ಕೊಲ್ಹಾಪುರ',
    te: 'కొల్హాపూర్',
  },
  nagpur: {
    mr: 'नागपूर',
    hi: 'नागपुर',
    gu: 'નાગપુર',
    kn: 'ನಾಗ್ಪುರ',
    te: 'నాగ్‌పూర్',
  },
};

export function getLocalizedStandName(
  standName: string | null | undefined,
  language: SupportedLanguage
): string {
  if (!standName) return '';
  if (language === SupportedLanguage.English) {
    return standName;
  }
  const normalized = standName.trim().toLowerCase();
  const matched = VERIFIED_STAND_TRANSLATIONS[normalized]?.[language];
  return matched ?? standName;
}
