/**
 * Períodos: reconhece ano e mês nos rótulos das colunas e nomes de meses.
 */

/** Separador dos caminhos de coluna (Ano › Mês › Medida). */
export const PATH_SEP = " › ";

export const MONTH_NAMES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const MON_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

const MONTHS: Record<string, number> = {
    jan: 0, fev: 1, feb: 1, mar: 2, abr: 3, apr: 3, mai: 4, may: 4, jun: 5, jul: 6,
    ago: 7, aug: 7, set: 8, sep: 8, out: 9, oct: 9, nov: 10, dez: 11, dec: 11
};

export function stripAccents(s: string): string {
    return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

const MONTH_TOKEN = new RegExp(
    "(?:^|[^a-z])(jan|fev|feb|mar|abr|apr|mai|may|jun|jul|ago|aug|set|sep|out|oct|nov|dez|dec)" +
        "(?:eiro|uary|ereiro|ruary|co|ch|il|o|e|ho|y|sto|ust|embro|ember|t|ubro|ober)?\\.?(?=$|[^a-z])"
);

/**
 * Detecta ano e mês nos rótulos da coluna. Aceita, entre outros:
 * ["2026","janeiro"], ["2026","01 - Janeiro"], ["2026","3"], "jan-26", "Jan/2026",
 * "15/01/2026", "01/2026", "2026-01", "202601", "Mês 3", "FY2026".
 */
export function parsePeriod(parts: string[]): { year?: number; month?: number } {
    let year: number | undefined;
    let month: number | undefined;
    const setMonth = (m: number): void => {
        if (month === undefined && m >= 0 && m <= 11) month = m;
    };
    for (const raw of parts) {
        const p = stripAccents(String(raw).trim().toLowerCase());
        if (!p) continue;
        let m: RegExpExecArray | null;
        // dd/mm/aaaa
        if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(p))) {
            setMonth(Number(m[2]) - 1);
            year = year ?? Number(m[3]);
            continue;
        }
        // aaaa-mm, aaaa/mm
        if ((m = /^(\d{4})[/.-](\d{1,2})$/.exec(p))) {
            year = year ?? Number(m[1]);
            setMonth(Number(m[2]) - 1);
            continue;
        }
        // mm/aaaa, mm-aaaa
        if ((m = /^(\d{1,2})[/.-](\d{4})$/.exec(p))) {
            setMonth(Number(m[1]) - 1);
            year = year ?? Number(m[2]);
            continue;
        }
        // aaaamm
        if ((m = /^((?:19|20)\d{2})(0[1-9]|1[0-2])$/.exec(p))) {
            year = year ?? Number(m[1]);
            setMonth(Number(m[2]) - 1);
            continue;
        }
        // Nome do mês em qualquer posição: "janeiro", "01 - janeiro", "jan/26", "jan 2026"
        const name = MONTH_TOKEN.exec(p);
        if (name && MONTHS[name[1]] !== undefined) {
            setMonth(MONTHS[name[1]]);
            const y4 = /(?:^|\D)((?:19|20)\d{2})(?:\D|$)/.exec(p);
            if (y4) year = year ?? Number(y4[1]);
            else {
                const y2 = /[\s\-/'.](\d{2})$/.exec(p);
                if (y2) year = year ?? 2000 + Number(y2[1]);
            }
            continue;
        }
        // Ano de 4 dígitos ("2026", "FY2026", "Ano 2026")
        const y = /(?:^|\D)((?:19|20)\d{2})(?:\D|$)/.exec(p);
        if (y) {
            year = year ?? Number(y[1]);
            continue;
        }
        // Mês numérico: "3", "03", "Mês 3", "M03" (só quando há outro nível, ex.: Ano)
        if (parts.length > 1 && (m = /^(?:mes|m)?\s*0?([1-9]|1[0-2])$/.exec(p))) setMonth(Number(m[1]) - 1);
    }
    return { year, month };
}

const YEAR4 = /\b(19|20)(\d{2})\b/;
const YEAR2 = /([\-\/\s])(\d{2})$/;

/** Mesma chave de período, um ano antes (2026 → 2025, "janeiro-26" → "janeiro-25"). */
export function previousYearKey(key: string): string | null {
    if (YEAR4.test(key)) return key.replace(YEAR4, (_m, a: string, b: string) => String(Number(a + b) - 1));
    if (YEAR2.test(key)) {
        return key.replace(YEAR2, (_m, sep: string, yy: string) => `${sep}${String((Number(yy) + 99) % 100).padStart(2, "0")}`);
    }
    return null;
}

/** Como o nome do mês aparece no cabeçalho das colunas. */
export type MonthLabelStyle = "full" | "short" | "shortYear" | "number";
export interface MonthLabelOptions {
    style: MonthLabelStyle;
    capitalize: boolean;
}

const FULL_NORM = MONTH_NAMES.map(stripAccents);

/**
 * Reescreve um rótulo de mês ("janeiro" ou "jan") no estilo escolhido:
 * janeiro · jan · jan/26 · 01 (com ou sem a primeira letra maiúscula).
 * Rótulos que não são mês (ano, "Total 2026"...) voltam sem mudança.
 */
export function formatMonthLabel(label: string, opts: MonthLabelOptions | undefined, yearLabel?: string): string {
    if (!opts || (opts.style === "full" && !opts.capitalize)) return label;
    const norm = stripAccents(String(label).trim().toLowerCase().replace(/\.$/, ""));
    let m = FULL_NORM.indexOf(norm);
    if (m < 0) m = MON_SHORT.indexOf(norm);
    if (m < 0) return label;
    const cap = (t: string): string => (opts.capitalize ? t.charAt(0).toUpperCase() + t.slice(1) : t);
    switch (opts.style) {
        case "short":
            return cap(MON_SHORT[m]);
        case "shortYear": {
            const y = /(?:^|\D)((?:19|20)(\d{2}))(?:\D|$)/.exec(String(yearLabel ?? ""));
            return y ? `${cap(MON_SHORT[m])}/${y[2]}` : cap(MON_SHORT[m]);
        }
        case "number":
            return String(m + 1).padStart(2, "0");
        default:
            return cap(MONTH_NAMES[m]);
    }
}
