import type { UnitAffiliation, UnitEchelon } from "@ipb/shared";

export interface FinnishUnitType {
  key: string;
  finnishName: string;
  englishName: string;
  /** NATO APP-6C function ID (chars 5–10 of 15-char SIDC), exactly 6 chars */
  functionId: string;
  category: "combat" | "combat-support" | "css";
}

export const FINNISH_UNIT_TYPES: FinnishUnitType[] = [
  { key: "J",  finnishName: "Jalkaväki",       englishName: "Infantry",          functionId: "UCI---", category: "combat" },
  { key: "JV", finnishName: "Jääkäri",          englishName: "Light Infantry",    functionId: "UCI---", category: "combat" },
  { key: "P",  finnishName: "Panssari",         englishName: "Armor",             functionId: "UCR---", category: "combat" },
  { key: "PM", finnishName: "Panssarimekaan.",  englishName: "Mech. Infantry",    functionId: "UCM---", category: "combat" },
  { key: "T",  finnishName: "Tykistö",          englishName: "Artillery",         functionId: "UFC---", category: "combat" },
  { key: "KT", finnishName: "Kranaatinheit.",   englishName: "Mortar",            functionId: "UFB---", category: "combat" },
  { key: "TE", finnishName: "Tiedustelu",       englishName: "Reconnaissance",    functionId: "USR---", category: "combat" },
  { key: "PI", finnishName: "Pioneeri",         englishName: "Engineer",          functionId: "USE---", category: "combat-support" },
  { key: "IL", finnishName: "Ilmatorjunta",     englishName: "Air Defence",       functionId: "UCA---", category: "combat-support" },
  { key: "VS", finnishName: "Viesti",           englishName: "Signal",            functionId: "USC---", category: "combat-support" },
  { key: "H",  finnishName: "Huolto",           englishName: "Logistics",         functionId: "USS---", category: "css" },
  { key: "LP", finnishName: "Lääkintä",         englishName: "Medical",           functionId: "USM---", category: "css" },
];

export const ECHELON_LABELS: Record<UnitEchelon, string> = {
  team:      "Team",
  squad:     "Squad",
  platoon:   "Platoon",
  company:   "Company",
  battalion: "Battalion",
  brigade:   "Brigade",
  division:  "Division",
};

const AFFILIATION_CODE: Record<UnitAffiliation, string> = {
  friendly: "F",
  hostile:  "H",
  neutral:  "N",
  unknown:  "U",
};

const ECHELON_CODE: Record<UnitEchelon, string> = {
  team:      "A",
  squad:     "B",
  platoon:   "D",
  company:   "E",
  battalion: "F",
  brigade:   "H",
  division:  "I",
};

/**
 * Build a 15-character MIL-STD-2525C / APP-6C SIDC string.
 *
 * Format: S{AFF}GP{FUNC6}{ECH}----
 *   1:    S    (warfighting coding scheme)
 *   2:    F/H/N/U (affiliation)
 *   3:    G    (ground battle dimension)
 *   4:    P    (present status)
 *   5-10: functionId (6 chars, e.g. "UCI---")
 *   11:   echelon modifier (A-I)
 *   12-15: ---- (country/order-of-battle fields, unused)
 */
export function buildSidc(
  affiliation: UnitAffiliation,
  functionId: string,
  echelon: UnitEchelon,
): string {
  const aff = AFFILIATION_CODE[affiliation] ?? "U";
  const ech = ECHELON_CODE[echelon] ?? "-";
  const fn = functionId.padEnd(6, "-").substring(0, 6);
  return `S${aff}GP${fn}${ech}----`;
}

/** Affiliation display colour (CSS hex). */
export const AFFILIATION_COLOR: Record<UnitAffiliation, string> = {
  friendly: "#5b9bd5",
  hostile:  "#c0392b",
  neutral:  "#f0c040",
  unknown:  "#888888",
};

/** Affiliation emoji indicator for tooltips and lists. */
export const AFFILIATION_EMOJI: Record<UnitAffiliation, string> = {
  friendly: "🔵",
  hostile:  "🔴",
  neutral:  "🟡",
  unknown:  "⚪",
};
