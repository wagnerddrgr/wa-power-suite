export interface CountryInfo {
  ddi: string; // digits only, e.g. "55"
  code: string; // ISO-2
  name: string; // PT-BR name
}

// Comprehensive E.164 calling codes sorted lazily by length on lookup
export const COUNTRIES: CountryInfo[] = [
  { ddi: '55', code: 'BR', name: 'Brasil' },
  { ddi: '351', code: 'PT', name: 'Portugal' },
  { ddi: '1', code: 'US', name: 'Estados Unidos / Canadá' },
  { ddi: '54', code: 'AR', name: 'Argentina' },
  { ddi: '598', code: 'UY', name: 'Uruguai' },
  { ddi: '595', code: 'PY', name: 'Paraguai' },
  { ddi: '56', code: 'CL', name: 'Chile' },
  { ddi: '57', code: 'CO', name: 'Colômbia' },
  { ddi: '51', code: 'PE', name: 'Peru' },
  { ddi: '591', code: 'BO', name: 'Bolívia' },
  { ddi: '593', code: 'EC', name: 'Equador' },
  { ddi: '58', code: 'VE', name: 'Venezuela' },
  { ddi: '52', code: 'MX', name: 'México' },
  { ddi: '34', code: 'ES', name: 'Espanha' },
  { ddi: '44', code: 'GB', name: 'Reino Unido' },
  { ddi: '33', code: 'FR', name: 'França' },
  { ddi: '49', code: 'DE', name: 'Alemanha' },
  { ddi: '39', code: 'IT', name: 'Itália' },
  { ddi: '31', code: 'NL', name: 'Países Baixos' },
  { ddi: '32', code: 'BE', name: 'Bélgica' },
  { ddi: '41', code: 'CH', name: 'Suíça' },
  { ddi: '43', code: 'AT', name: 'Áustria' },
  { ddi: '353', code: 'IE', name: 'Irlanda' },
  { ddi: '46', code: 'SE', name: 'Suécia' },
  { ddi: '47', code: 'NO', name: 'Noruega' },
  { ddi: '45', code: 'DK', name: 'Dinamarca' },
  { ddi: '358', code: 'FI', name: 'Finlândia' },
  { ddi: '48', code: 'PL', name: 'Polônia' },
  { ddi: '420', code: 'CZ', name: 'República Tcheca' },
  { ddi: '36', code: 'HU', name: 'Hungria' },
  { ddi: '40', code: 'RO', name: 'Romênia' },
  { ddi: '30', code: 'GR', name: 'Grécia' },
  { ddi: '380', code: 'UA', name: 'Ucrânia' },
  { ddi: '7', code: 'RU', name: 'Rússia / Cazaquistão' },
  { ddi: '90', code: 'TR', name: 'Turquia' },
  { ddi: '972', code: 'IL', name: 'Israel' },
  { ddi: '971', code: 'AE', name: 'Emirados Árabes Unidos' },
  { ddi: '966', code: 'SA', name: 'Arábia Saudita' },
  { ddi: '974', code: 'QA', name: 'Catar' },
  { ddi: '965', code: 'KW', name: 'Kuwait' },
  { ddi: '968', code: 'OM', name: 'Omã' },
  { ddi: '973', code: 'BH', name: 'Bahrein' },
  { ddi: '962', code: 'JO', name: 'Jordânia' },
  { ddi: '961', code: 'LB', name: 'Líbano' },
  { ddi: '20', code: 'EG', name: 'Egito' },
  { ddi: '212', code: 'MA', name: 'Marrocos' },
  { ddi: '213', code: 'DZ', name: 'Argélia' },
  { ddi: '216', code: 'TN', name: 'Tunísia' },
  { ddi: '27', code: 'ZA', name: 'África do Sul' },
  { ddi: '244', code: 'AO', name: 'Angola' },
  { ddi: '258', code: 'MZ', name: 'Moçambique' },
  { ddi: '238', code: 'CV', name: 'Cabo Verde' },
  { ddi: '245', code: 'GW', name: 'Guiné-Bissau' },
  { ddi: '239', code: 'ST', name: 'São Tomé e Príncipe' },
  { ddi: '234', code: 'NG', name: 'Nigéria' },
  { ddi: '233', code: 'GH', name: 'Gana' },
  { ddi: '254', code: 'KE', name: 'Quênia' },
  { ddi: '255', code: 'TZ', name: 'Tanzânia' },
  { ddi: '256', code: 'UG', name: 'Uganda' },
  { ddi: '251', code: 'ET', name: 'Etiópia' },
  { ddi: '221', code: 'SN', name: 'Senegal' },
  { ddi: '225', code: 'CI', name: 'Costa do Marfim' },
  { ddi: '237', code: 'CM', name: 'Camarões' },
  { ddi: '81', code: 'JP', name: 'Japão' },
  { ddi: '82', code: 'KR', name: 'Coreia do Sul' },
  { ddi: '86', code: 'CN', name: 'China' },
  { ddi: '852', code: 'HK', name: 'Hong Kong' },
  { ddi: '853', code: 'MO', name: 'Macau' },
  { ddi: '886', code: 'TW', name: 'Taiwan' },
  { ddi: '91', code: 'IN', name: 'Índia' },
  { ddi: '92', code: 'PK', name: 'Paquistão' },
  { ddi: '880', code: 'BD', name: 'Bangladesh' },
  { ddi: '94', code: 'LK', name: 'Sri Lanka' },
  { ddi: '977', code: 'NP', name: 'Nepal' },
  { ddi: '66', code: 'TH', name: 'Tailândia' },
  { ddi: '84', code: 'VN', name: 'Vietnã' },
  { ddi: '62', code: 'ID', name: 'Indonésia' },
  { ddi: '60', code: 'MY', name: 'Malásia' },
  { ddi: '65', code: 'SG', name: 'Singapura' },
  { ddi: '63', code: 'PH', name: 'Filipinas' },
  { ddi: '61', code: 'AU', name: 'Austrália' },
  { ddi: '64', code: 'NZ', name: 'Nova Zelândia' },
  { ddi: '670', code: 'TL', name: 'Timor-Leste' },
  { ddi: '506', code: 'CR', name: 'Costa Rica' },
  { ddi: '507', code: 'PA', name: 'Panamá' },
  { ddi: '502', code: 'GT', name: 'Guatemala' },
  { ddi: '503', code: 'SV', name: 'El Salvador' },
  { ddi: '504', code: 'HN', name: 'Honduras' },
  { ddi: '505', code: 'NI', name: 'Nicarágua' },
  { ddi: '53', code: 'CU', name: 'Cuba' },
  { ddi: '509', code: 'HT', name: 'Haiti' },
  { ddi: '592', code: 'GY', name: 'Guiana' },
  { ddi: '597', code: 'SR', name: 'Suriname' },
  { ddi: '594', code: 'GF', name: 'Guiana Francesa' },
  { ddi: '501', code: 'BZ', name: 'Belize' },
  { ddi: '352', code: 'LU', name: 'Luxemburgo' },
  { ddi: '354', code: 'IS', name: 'Islândia' },
  { ddi: '355', code: 'AL', name: 'Albânia' },
  { ddi: '356', code: 'MT', name: 'Malta' },
  { ddi: '357', code: 'CY', name: 'Chipre' },
  { ddi: '359', code: 'BG', name: 'Bulgária' },
  { ddi: '370', code: 'LT', name: 'Lituânia' },
  { ddi: '371', code: 'LV', name: 'Letônia' },
  { ddi: '372', code: 'EE', name: 'Estônia' },
  { ddi: '373', code: 'MD', name: 'Moldávia' },
  { ddi: '374', code: 'AM', name: 'Armênia' },
  { ddi: '375', code: 'BY', name: 'Bielorrússia' },
  { ddi: '376', code: 'AD', name: 'Andorra' },
  { ddi: '377', code: 'MC', name: 'Mônaco' },
  { ddi: '381', code: 'RS', name: 'Sérvia' },
  { ddi: '382', code: 'ME', name: 'Montenegro' },
  { ddi: '385', code: 'HR', name: 'Croácia' },
  { ddi: '386', code: 'SI', name: 'Eslovênia' },
  { ddi: '387', code: 'BA', name: 'Bósnia e Herzegovina' },
  { ddi: '389', code: 'MK', name: 'Macedônia do Norte' },
  { ddi: '421', code: 'SK', name: 'Eslováquia' },
  { ddi: '423', code: 'LI', name: 'Liechtenstein' },
  { ddi: '98', code: 'IR', name: 'Irã' },
  { ddi: '964', code: 'IQ', name: 'Iraque' },
  { ddi: '963', code: 'SY', name: 'Síria' },
  { ddi: '967', code: 'YE', name: 'Iêmen' },
  { ddi: '970', code: 'PS', name: 'Palestina' },
  { ddi: '93', code: 'AF', name: 'Afeganistão' },
  { ddi: '95', code: 'MM', name: 'Mianmar' },
  { ddi: '960', code: 'MV', name: 'Maldivas' },
  { ddi: '975', code: 'BT', name: 'Butão' },
  { ddi: '976', code: 'MN', name: 'Mongólia' },
  { ddi: '855', code: 'KH', name: 'Camboja' },
  { ddi: '856', code: 'LA', name: 'Laos' },
  { ddi: '673', code: 'BN', name: 'Brunei' },
  { ddi: '992', code: 'TJ', name: 'Tajiquistão' },
  { ddi: '993', code: 'TM', name: 'Turcomenistão' },
  { ddi: '994', code: 'AZ', name: 'Azerbaijão' },
  { ddi: '995', code: 'GE', name: 'Geórgia' },
  { ddi: '996', code: 'KG', name: 'Quirguistão' },
  { ddi: '998', code: 'UZ', name: 'Uzbequistão' },
  { ddi: '218', code: 'LY', name: 'Líbia' },
  { ddi: '220', code: 'GM', name: 'Gâmbia' },
  { ddi: '222', code: 'MR', name: 'Mauritânia' },
  { ddi: '223', code: 'ML', name: 'Mali' },
  { ddi: '224', code: 'GN', name: 'Guiné' },
  { ddi: '226', code: 'BF', name: 'Burkina Faso' },
  { ddi: '227', code: 'NE', name: 'Níger' },
  { ddi: '228', code: 'TG', name: 'Togo' },
  { ddi: '229', code: 'BJ', name: 'Benim' },
  { ddi: '230', code: 'MU', name: 'Maurícia' },
  { ddi: '231', code: 'LR', name: 'Libéria' },
  { ddi: '232', code: 'SL', name: 'Serra Leoa' },
  { ddi: '235', code: 'TD', name: 'Chade' },
  { ddi: '236', code: 'CF', name: 'República Centro-Africana' },
  { ddi: '240', code: 'GQ', name: 'Guiné Equatorial' },
  { ddi: '241', code: 'GA', name: 'Gabão' },
  { ddi: '242', code: 'CG', name: 'Congo' },
  { ddi: '243', code: 'CD', name: 'RD Congo' },
  { ddi: '248', code: 'SC', name: 'Seicheles' },
  { ddi: '249', code: 'SD', name: 'Sudão' },
  { ddi: '250', code: 'RW', name: 'Ruanda' },
  { ddi: '252', code: 'SO', name: 'Somália' },
  { ddi: '253', code: 'DJ', name: 'Djibuti' },
  { ddi: '257', code: 'BI', name: 'Burundi' },
  { ddi: '260', code: 'ZM', name: 'Zâmbia' },
  { ddi: '261', code: 'MG', name: 'Madagascar' },
  { ddi: '263', code: 'ZW', name: 'Zimbábue' },
  { ddi: '264', code: 'NA', name: 'Namíbia' },
  { ddi: '265', code: 'MW', name: 'Malaui' },
  { ddi: '266', code: 'LS', name: 'Lesoto' },
  { ddi: '267', code: 'BW', name: 'Botsuana' },
  { ddi: '268', code: 'SZ', name: 'Essuatíni' },
  { ddi: '269', code: 'KM', name: 'Comores' },
  { ddi: '291', code: 'ER', name: 'Eritreia' },
  { ddi: '297', code: 'AW', name: 'Aruba' },
  { ddi: '299', code: 'GL', name: 'Groenlândia' },
  { ddi: '675', code: 'PG', name: 'Papua-Nova Guiné' },
  { ddi: '679', code: 'FJ', name: 'Fiji' },
  { ddi: '685', code: 'WS', name: 'Samoa' },
  { ddi: '689', code: 'PF', name: 'Polinésia Francesa' },
  { ddi: '850', code: 'KP', name: 'Coreia do Norte' },
  { ddi: '966', code: 'SA', name: 'Arábia Saudita' }
];

// Deduplicate and sort longest DDI first for prefix matching
const SORTED_COUNTRIES = Array.from(
  new Map(COUNTRIES.map((c) => [c.ddi, c])).values()
).sort((a, b) => b.ddi.length - a.ddi.length);

export interface ParsedPhoneCountry {
  normalized: string;
  ddi: string;
  countryCode: string;
  countryName: string;
  formatted: string;
}

export function normalizePhoneDigits(raw: string): string {
  const withoutJid = String(raw || '').split('@')[0].split(':')[0];
  return withoutJid.replace(/\D/g, '');
}

export function parsePhoneCountry(rawPhone: string): ParsedPhoneCountry {
  const normalized = normalizePhoneDigits(rawPhone);
  if (!normalized || normalized.length < 7) {
    return {
      normalized,
      ddi: '',
      countryCode: 'UN',
      countryName: 'Desconhecido',
      formatted: normalized
    };
  }

  for (const country of SORTED_COUNTRIES) {
    if (normalized.startsWith(country.ddi) && normalized.length >= country.ddi.length + 6) {
      return {
        normalized,
        ddi: country.ddi,
        countryCode: country.code,
        countryName: country.name,
        formatted: `+${country.ddi} ${normalized.slice(country.ddi.length)}`
      };
    }
  }

  return {
    normalized,
    ddi: '',
    countryCode: 'UN',
    countryName: 'Desconhecido',
    formatted: `+${normalized}`
  };
}

export function getCountryByDdi(ddi: string): CountryInfo | undefined {
  const clean = ddi.replace(/\D/g, '');
  return SORTED_COUNTRIES.find((c) => c.ddi === clean);
}
