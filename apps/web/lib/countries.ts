// New file (Brief 14 C, R10-C1/C2/C4). No analogue: the app's only country lists are the 14-name arrays in
// app/dashboard/admin/buildings/_components/constants.ts and branch/new/page.tsx, which this does not replace.
// One full list, keyed internally by ISO-2 code. A country is STORED as its English name (R10-C2 default (a)), exactly
// as Company.country and Address.country hold it today; the code and the map centre are lookups only.

export type Country = {
  /** ISO 3166-1 alpha-2. Internal key only, never stored. */
  iso: string;
  /** The English name: the value forms store. */
  name: string;
  /** International dial code, digits only, no plus. */
  dial: string;
  /** Map centre and the zoom that frames the whole country. */
  lat: number;
  lng: number;
  zoom: number;
};

export const DEFAULT_COUNTRY_NAME = "Somalia";

// iso, name, dial, lat, lng, zoom
const RAW: [string, string, string, number, number, number][] = [
  ["AF", "Afghanistan", "93", 33.9, 67.7, 5], ["AL", "Albania", "355", 41.15, 20.17, 7], ["DZ", "Algeria", "213", 28.0, 2.6, 5],
  ["AD", "Andorra", "376", 42.55, 1.6, 10], ["AO", "Angola", "244", -11.2, 17.9, 5], ["AG", "Antigua and Barbuda", "1268", 17.06, -61.8, 9],
  ["AR", "Argentina", "54", -38.4, -63.6, 4], ["AM", "Armenia", "374", 40.07, 45.04, 7], ["AU", "Australia", "61", -25.3, 133.8, 4],
  ["AT", "Austria", "43", 47.5, 14.55, 7], ["AZ", "Azerbaijan", "994", 40.14, 47.58, 7], ["BS", "Bahamas", "1242", 25.03, -77.4, 7],
  ["BH", "Bahrain", "973", 26.07, 50.56, 10], ["BD", "Bangladesh", "880", 23.7, 90.4, 7], ["BB", "Barbados", "1246", 13.19, -59.54, 10],
  ["BY", "Belarus", "375", 53.7, 27.95, 6], ["BE", "Belgium", "32", 50.5, 4.47, 7], ["BZ", "Belize", "501", 17.19, -88.5, 8],
  ["BJ", "Benin", "229", 9.3, 2.3, 6], ["BT", "Bhutan", "975", 27.5, 90.4, 8], ["BO", "Bolivia", "591", -16.3, -63.6, 5],
  ["BA", "Bosnia and Herzegovina", "387", 43.9, 17.7, 7], ["BW", "Botswana", "267", -22.3, 24.7, 6], ["BR", "Brazil", "55", -14.2, -51.9, 4],
  ["BN", "Brunei", "673", 4.54, 114.7, 9], ["BG", "Bulgaria", "359", 42.7, 25.5, 7], ["BF", "Burkina Faso", "226", 12.24, -1.56, 6],
  ["BI", "Burundi", "257", -3.37, 29.9, 8], ["CV", "Cabo Verde", "238", 16.0, -24.0, 8], ["KH", "Cambodia", "855", 12.57, 104.99, 7],
  ["CM", "Cameroon", "237", 7.4, 12.35, 6], ["CA", "Canada", "1", 56.1, -106.3, 3], ["CF", "Central African Republic", "236", 6.6, 20.9, 6],
  ["TD", "Chad", "235", 15.45, 18.7, 5], ["CL", "Chile", "56", -35.7, -71.5, 4], ["CN", "China", "86", 35.9, 104.2, 4],
  ["CO", "Colombia", "57", 4.57, -74.3, 5], ["KM", "Comoros", "269", -11.65, 43.3, 9], ["CG", "Congo", "242", -0.23, 15.8, 6],
  ["CD", "Democratic Republic of the Congo", "243", -4.04, 21.76, 5], ["CR", "Costa Rica", "506", 9.75, -83.75, 7], ["CI", "Cote d'Ivoire", "225", 7.54, -5.55, 6],
  ["HR", "Croatia", "385", 45.1, 15.2, 7], ["CU", "Cuba", "53", 21.5, -77.8, 6], ["CY", "Cyprus", "357", 35.13, 33.43, 8],
  ["CZ", "Czechia", "420", 49.8, 15.5, 7], ["DK", "Denmark", "45", 56.3, 9.5, 6], ["DJ", "Djibouti", "253", 11.8, 42.6, 8],
  ["DM", "Dominica", "1767", 15.4, -61.37, 10], ["DO", "Dominican Republic", "1809", 18.7, -70.2, 7], ["EC", "Ecuador", "593", -1.83, -78.2, 6],
  ["EG", "Egypt", "20", 26.8, 30.8, 5], ["SV", "El Salvador", "503", 13.8, -88.9, 8], ["GQ", "Equatorial Guinea", "240", 1.65, 10.27, 8],
  ["ER", "Eritrea", "291", 15.2, 39.8, 7], ["EE", "Estonia", "372", 58.6, 25.0, 7], ["SZ", "Eswatini", "268", -26.5, 31.5, 9],
  ["ET", "Ethiopia", "251", 9.15, 40.5, 5], ["FJ", "Fiji", "679", -17.7, 178.1, 7], ["FI", "Finland", "358", 64.0, 26.0, 5],
  ["FR", "France", "33", 46.6, 2.2, 5], ["GA", "Gabon", "241", -0.8, 11.6, 6], ["GM", "Gambia", "220", 13.44, -15.3, 8],
  ["GE", "Georgia", "995", 42.3, 43.4, 7], ["DE", "Germany", "49", 51.2, 10.4, 6], ["GH", "Ghana", "233", 7.95, -1.0, 6],
  ["GR", "Greece", "30", 39.07, 21.8, 6], ["GD", "Grenada", "1473", 12.12, -61.68, 10], ["GT", "Guatemala", "502", 15.8, -90.2, 7],
  ["GN", "Guinea", "224", 9.95, -9.7, 6], ["GW", "Guinea-Bissau", "245", 11.8, -15.2, 8], ["GY", "Guyana", "592", 4.86, -58.93, 6],
  ["HT", "Haiti", "509", 18.97, -72.3, 8], ["HN", "Honduras", "504", 15.2, -86.2, 7], ["HU", "Hungary", "36", 47.2, 19.5, 7],
  ["IS", "Iceland", "354", 64.96, -19.0, 6], ["IN", "India", "91", 20.6, 78.96, 4], ["ID", "Indonesia", "62", -0.8, 113.9, 4],
  ["IR", "Iran", "98", 32.4, 53.7, 5], ["IQ", "Iraq", "964", 33.2, 43.7, 6], ["IE", "Ireland", "353", 53.4, -8.2, 7],
  ["IL", "Israel", "972", 31.0, 34.85, 7], ["IT", "Italy", "39", 41.9, 12.6, 5], ["JM", "Jamaica", "1876", 18.1, -77.3, 8],
  ["JP", "Japan", "81", 36.2, 138.25, 5], ["JO", "Jordan", "962", 30.6, 36.2, 7], ["KZ", "Kazakhstan", "7", 48.0, 66.9, 4],
  ["KE", "Kenya", "254", 0.02, 37.9, 6], ["KI", "Kiribati", "686", 1.87, -157.4, 6], ["KW", "Kuwait", "965", 29.3, 47.5, 9],
  ["KG", "Kyrgyzstan", "996", 41.2, 74.8, 6], ["LA", "Laos", "856", 19.86, 102.5, 6], ["LV", "Latvia", "371", 56.9, 24.6, 7],
  ["LB", "Lebanon", "961", 33.85, 35.86, 8], ["LS", "Lesotho", "266", -29.6, 28.2, 8], ["LR", "Liberia", "231", 6.43, -9.43, 7],
  ["LY", "Libya", "218", 26.3, 17.2, 5], ["LI", "Liechtenstein", "423", 47.17, 9.55, 11], ["LT", "Lithuania", "370", 55.2, 23.9, 7],
  ["LU", "Luxembourg", "352", 49.8, 6.1, 9], ["MG", "Madagascar", "261", -18.8, 46.9, 5], ["MW", "Malawi", "265", -13.25, 34.3, 6],
  ["MY", "Malaysia", "60", 4.2, 102.0, 6], ["MV", "Maldives", "960", 3.2, 73.2, 7], ["ML", "Mali", "223", 17.6, -4.0, 5],
  ["MT", "Malta", "356", 35.94, 14.4, 10], ["MH", "Marshall Islands", "692", 7.13, 171.2, 7], ["MR", "Mauritania", "222", 21.0, -10.9, 5],
  ["MU", "Mauritius", "230", -20.3, 57.55, 9], ["MX", "Mexico", "52", 23.6, -102.6, 4], ["FM", "Micronesia", "691", 6.9, 158.2, 6],
  ["MD", "Moldova", "373", 47.4, 28.4, 8], ["MC", "Monaco", "377", 43.74, 7.42, 13], ["MN", "Mongolia", "976", 46.9, 103.8, 5],
  ["ME", "Montenegro", "382", 42.7, 19.4, 8], ["MA", "Morocco", "212", 31.8, -7.1, 5], ["MZ", "Mozambique", "258", -18.7, 35.5, 5],
  ["MM", "Myanmar", "95", 21.9, 95.96, 5], ["NA", "Namibia", "264", -22.96, 18.5, 5], ["NR", "Nauru", "674", -0.52, 166.93, 12],
  ["NP", "Nepal", "977", 28.4, 84.1, 7], ["NL", "Netherlands", "31", 52.1, 5.3, 7], ["NZ", "New Zealand", "64", -40.9, 174.9, 5],
  ["NI", "Nicaragua", "505", 12.87, -85.2, 7], ["NE", "Niger", "227", 17.6, 8.1, 5], ["NG", "Nigeria", "234", 9.1, 8.7, 6],
  ["KP", "North Korea", "850", 40.3, 127.5, 6], ["MK", "North Macedonia", "389", 41.6, 21.7, 8], ["NO", "Norway", "47", 64.5, 11.5, 4],
  ["OM", "Oman", "968", 21.5, 55.9, 6], ["PK", "Pakistan", "92", 30.4, 69.3, 5], ["PW", "Palau", "680", 7.5, 134.6, 9],
  ["PS", "Palestine", "970", 31.95, 35.2, 8], ["PA", "Panama", "507", 8.54, -80.8, 7], ["PG", "Papua New Guinea", "675", -6.3, 143.96, 6],
  ["PY", "Paraguay", "595", -23.4, -58.4, 6], ["PE", "Peru", "51", -9.2, -75.0, 5], ["PH", "Philippines", "63", 12.9, 121.8, 5],
  ["PL", "Poland", "48", 51.9, 19.1, 6], ["PT", "Portugal", "351", 39.4, -8.2, 6], ["QA", "Qatar", "974", 25.35, 51.2, 9],
  ["RO", "Romania", "40", 45.9, 24.97, 6], ["RU", "Russia", "7", 61.5, 105.3, 3], ["RW", "Rwanda", "250", -1.94, 29.9, 8],
  ["KN", "Saint Kitts and Nevis", "1869", 17.36, -62.78, 10], ["LC", "Saint Lucia", "1758", 13.9, -60.97, 10], ["VC", "Saint Vincent and the Grenadines", "1784", 13.25, -61.2, 10],
  ["WS", "Samoa", "685", -13.76, -172.1, 9], ["SM", "San Marino", "378", 43.94, 12.46, 12], ["ST", "Sao Tome and Principe", "239", 0.19, 6.61, 9],
  ["SA", "Saudi Arabia", "966", 23.9, 45.1, 5], ["SN", "Senegal", "221", 14.5, -14.45, 7], ["RS", "Serbia", "381", 44.0, 21.0, 7],
  ["SC", "Seychelles", "248", -4.68, 55.5, 9], ["SL", "Sierra Leone", "232", 8.46, -11.8, 7], ["SG", "Singapore", "65", 1.35, 103.8, 11],
  ["SK", "Slovakia", "421", 48.7, 19.7, 7], ["SI", "Slovenia", "386", 46.15, 14.99, 8], ["SB", "Solomon Islands", "677", -9.6, 160.2, 6],
  ["SO", "Somalia", "252", 5.15, 46.2, 5], ["ZA", "South Africa", "27", -30.6, 22.9, 5], ["KR", "South Korea", "82", 35.9, 127.8, 7],
  ["SS", "South Sudan", "211", 6.9, 31.3, 6], ["ES", "Spain", "34", 40.46, -3.75, 5], ["LK", "Sri Lanka", "94", 7.87, 80.77, 7],
  ["SD", "Sudan", "249", 12.9, 30.2, 5], ["SR", "Suriname", "597", 3.9, -56.0, 7], ["SE", "Sweden", "46", 60.1, 18.6, 4],
  ["CH", "Switzerland", "41", 46.8, 8.2, 7], ["SY", "Syria", "963", 34.8, 38.99, 7], ["TW", "Taiwan", "886", 23.7, 121.0, 7],
  ["TJ", "Tajikistan", "992", 38.9, 71.3, 7], ["TZ", "Tanzania", "255", -6.4, 34.9, 6], ["TH", "Thailand", "66", 15.9, 100.99, 5],
  ["TL", "Timor-Leste", "670", -8.87, 125.7, 8], ["TG", "Togo", "228", 8.6, 0.8, 7], ["TO", "Tonga", "676", -21.2, -175.2, 9],
  ["TT", "Trinidad and Tobago", "1868", 10.7, -61.2, 9], ["TN", "Tunisia", "216", 33.9, 9.5, 6], ["TR", "Turkiye", "90", 39.0, 35.2, 5],
  ["TM", "Turkmenistan", "993", 38.97, 59.56, 6], ["TV", "Tuvalu", "688", -8.5, 179.2, 8], ["UG", "Uganda", "256", 1.37, 32.3, 7],
  ["UA", "Ukraine", "380", 48.4, 31.2, 5], ["AE", "United Arab Emirates", "971", 23.4, 53.8, 7], ["GB", "United Kingdom", "44", 54.0, -2.5, 5],
  ["US", "United States", "1", 39.8, -98.6, 3], ["UY", "Uruguay", "598", -32.5, -55.8, 6], ["UZ", "Uzbekistan", "998", 41.4, 64.6, 5],
  ["VU", "Vanuatu", "678", -15.4, 166.96, 7], ["VA", "Vatican City", "379", 41.9, 12.45, 14], ["VE", "Venezuela", "58", 6.4, -66.6, 5],
  ["VN", "Vietnam", "84", 14.06, 108.3, 5], ["YE", "Yemen", "967", 15.55, 48.5, 6], ["ZM", "Zambia", "260", -13.1, 27.85, 6],
  ["ZW", "Zimbabwe", "263", -19.0, 29.15, 6],
];

/** Somalia first (the default), then A to Z. */
export const COUNTRIES: Country[] = RAW.map(([iso, name, dial, lat, lng, zoom]) => ({ iso, name, dial, lat, lng, zoom })).sort((a, b) =>
  a.name === DEFAULT_COUNTRY_NAME ? -1 : b.name === DEFAULT_COUNTRY_NAME ? 1 : a.name.localeCompare(b.name),
);

/** Looks a country up by its stored English name (case-insensitive). Unknown or empty names give undefined. */
export function findCountry(name: string | null | undefined): Country | undefined {
  const n = (name ?? "").trim().toLowerCase();
  return n ? COUNTRIES.find((c) => c.name.toLowerCase() === n) : undefined;
}

/** The plus-prefixed dial code of a country name, or "" when the name is not in the list. */
export function dialCodeFor(name: string | null | undefined): string {
  const c = findCountry(name);
  return c ? `+${c.dial}` : "";
}
