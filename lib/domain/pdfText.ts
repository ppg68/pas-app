// Le font standard dei PDF coprono solo WinAnsi. Prima di sostituire con "?" quello che non si può
// stampare, si convertono i caratteri che arrivano dal testo incollato da Word (a capo di Windows,
// tabulazioni, punti elenco, spazi invisibili, trattini particolari).
export function pdfClean(text: string): string {
  return String(text ?? "")
    .replace(/\r\n?|[\u2028\u2029\v\f]/g, "\n")
    .replace(/[\t\u2000-\u200A\u202F]/g, " ")
    .replace(/[\u00AD\u200B-\u200F\u2060\uFEFF]/g, "")
    .replace(/[\u2010-\u2012\u2212]/g, "-")
    .replace(/[\u2023\u2043\u2219\u25A0-\u25FF\uF000-\uF0FF]/g, "•")
    .replace(/[^\x20-\x7E\xA0-\xFF—–…‘’“”•€\n]/g, "?");
}
