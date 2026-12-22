/**
 * Períodos: reconhece ano e mês nos rótulos das colunas e nomes de meses.
 */

/** Separador dos caminhos de coluna (Ano › Mês › Medida). */
export const PATH_SEP = " › ";

export const MONTH_NAMES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const MON_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export function stripAccents(s: string): string {
    return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/**
 * Nomes de mês em vários idiomas (sem acento, minúsculos), índice 0 = janeiro.
 * pt, en, es, fr, de, it, nl. Abreviações (jan, feb, sept, janv, mrz, okt...) são
 * reconhecidas como começo de um desses nomes (mínimo 3 letras).
 */
const MONTH_WORDS: string[][] = [
    ["janeiro", "january", "enero", "janvier", "januar", "gennaio", "januari", "jaenner", "janner"],
    ["fevereiro", "february", "febrero", "fevrier", "februar", "febbraio", "februari"],
    ["marco", "march", "marzo", "mars", "marz", "maerz", "maart", "mrz"],
    ["abril", "april", "avril", "aprile"],
    ["maio", "may", "mayo", "mai", "maggio", "mei"],
    ["junho", "june", "junio", "juin", "juni", "giugno"],
    ["julho", "july", "julio", "juillet", "juli", "luglio"],
    ["agosto", "august", "aout", "augustus"],
    ["setembro", "september", "septiembre", "septembre", "settembre", "sept"],
    ["outubro", "october", "octubre", "octobre", "oktober", "ottobre"],
    ["novembro", "november", "noviembre", "novembre"],
    ["dezembro", "december", "diciembre", "decembre", "dezember", "dicembre"]
];

/** Palavra (ou abreviação) → mês. Abreviações ambíguas entre meses (ex.: "jui") ficam de fora. */
const MONTH_LOOKUP: Map<string, number> = (() => {
    const map = new Map<string, number>();
    const ambiguous = new Set<string>();
    MONTH_WORDS.forEach((words, m) =>
        words.forEach(w => {
            for (let n = 3; n <= w.length; n++) {
                const k = w.slice(0, n);
                if (ambiguous.has(k)) continue;
                const prev = map.get(k);
                if (prev === undefined) map.set(k, m);
                else if (prev !== m) {
                    // Nome completo ganha da abreviação de outro mês; se os dois forem abreviações, descarta.
                    const fullPrev = MONTH_WORDS[prev].includes(k);
                    const fullNow = n === w.length;
                    if (fullNow && !fullPrev) map.set(k, m);
                    else if (!(fullPrev && !fullNow)) {
                        map.delete(k);
                        ambiguous.add(k);
                    }
                }
            }
        })
    );
    return map;
})();

/** Mês de um texto já sem acento e minúsculo ("01 - janeiro", "Sept. 2026", "okt-26"), ou undefined. */
export function monthFromText(text: string): number | undefined {
    for (const word of text.split(/[^a-z]+/)) {
        if (word.length < 3) continue;
        const m = MONTH_LOOKUP.get(word);
        if (m !== undefined) return m;
    }
    return undefined;
}

/**
 * Detecta ano e mês nos rótulos da coluna. Aceita, entre outros:
 * ["2026","janeiro"], ["2026","01 - Janeiro"], ["2026","January"], ["2026","3"], "jan-26", "Jan/2026", "Sept 2026", "okt-26",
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
        const named = monthFromText(p);
        if (named !== undefined) {
            setMonth(named);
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
    // Outros idiomas (January, enero, Okt...): só quando o rótulo inteiro é o nome do mês.
    if (m < 0 && /^[a-z]+$/.test(norm)) m = MONTH_LOOKUP.get(norm) ?? -1;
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

/** Ano e mês no cabeçalho: em duas linhas, juntos numa linha só, ou só o mês. */
export type HeaderPeriod = "both" | "joined" | "month";

/** Textos do cabeçalho de uma coluna, de cima para baixo, no formato escolhido. */
export function headerLabels(path: string[], monthLabel: MonthLabelOptions | undefined, period: HeaderPeriod = "both"): string[] {
    const plain = path.map((p, i) => formatMonthLabel(p, monthLabel, path[i - 1]));
    if (period === "both" || !path.length) return plain;
    const isYear = /^\D{0,4}(19|20)\d{2}$/.test(path[0].trim()) && parsePeriod([path[0]]).month === undefined;
    const mi = path.findIndex((_, i) => parsePeriod(path.slice(0, i + 1)).month !== undefined);
    // "Total 2026" e "Média 2026" já dizem o ano.
    if (mi < 0) return isYear && /total|m[eé]dia/i.test(path[1] ?? "") ? plain.slice(1) : plain;
    // Colunas por dia ficam como vieram.
    if (/^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}$/.test(path[mi].trim())) return plain;
    const { year, month } = parsePeriod(path.slice(0, mi + 1));
    const word = (path[mi].match(/[A-Za-zÀ-ÿ]+/g) ?? []).find(w => monthFromText(w) !== undefined);
    const asData = !monthLabel || (monthLabel.style === "full" && !monthLabel.capitalize);
    const name =
        asData || (monthLabel.style === "full" && word && word.length <= 3)
            ? word ?? String((month as number) + 1).padStart(2, "0")
            : formatMonthLabel(MONTH_NAMES[month as number], { ...monthLabel, style: monthLabel.style === "shortYear" ? "short" : monthLabel.style });
    const label = period === "month" || year === undefined ? name : /^\d/.test(name) ? `${name}/${year}` : name.length <= 3 ? `${name}/${String(year).slice(2)}` : `${name} ${year}`;
    return plain.map((p, i) => (i === mi ? label : p)).slice(isYear && mi > 0 ? 1 : 0);
}

// ---------------------------------------------------------------------------
// Período digitado no filtro (formato "Texto")
// ---------------------------------------------------------------------------

/** Período disponível nos dados, como o filtro conhece (chave da coluna, ano e mês). */
export interface TypedPeriod {
    key: string;
    year?: number;
    month?: number;
}

/** Resultado no mesmo formato da seleção do filtro: anos, meses ou períodos exatos. */
export interface TypedSelection {
    years: number[];
    months: number[];
    keys?: string[];
}

const fullYear = (y: number): number => (y < 100 ? 2000 + y : y);

/** Um ponto do período: ano, mês, trimestre ou semestre (ano pode faltar). */
interface Point {
    year?: number;
    months?: number[];
}

function parsePoint(raw: string): Point | null {
    const t = raw.trim().replace(/\s+de\s+/g, " ");
    if (!t) return null;
    let m: RegExpExecArray | null;
    // Ano sozinho: 2026 ou 26
    if ((m = /^(\d{4})$/.exec(t))) return { year: +m[1] };
    // Trimestre: 1t2026, t1 2026, 1 tri 2026, q1/26, 1º trimestre 2026
    if ((m = /^(?:([1-4])\s*[ºo°]?\s*(?:t|tri|trim|trimestre)|(?:t|q)\s*([1-4]))\s*[/ ]?\s*(\d{2}|\d{4})?$/.exec(t))) {
        const q = +(m[1] ?? m[2]);
        return { year: m[3] ? fullYear(+m[3]) : undefined, months: [0, 1, 2].map(k => (q - 1) * 3 + k) };
    }
    // Semestre: 1s2026, s1 2026, 2º semestre 2026
    if ((m = /^(?:([12])\s*[ºo°]?\s*(?:s|sem|semestre)|s\s*([12]))\s*[/ ]?\s*(\d{2}|\d{4})?$/.exec(t))) {
        const s = +(m[1] ?? m[2]);
        return { year: m[3] ? fullYear(+m[3]) : undefined, months: [0, 1, 2, 3, 4, 5].map(k => (s - 1) * 6 + k) };
    }
    // Mês por número: 03/2026, 3/26, 2026-03, 2026/03
    if ((m = /^(\d{1,2})\s*[/.-]\s*(\d{4}|\d{2})$/.exec(t)) && +m[1] >= 1 && +m[1] <= 12) return { year: fullYear(+m[2]), months: [+m[1] - 1] };
    if ((m = /^(\d{4})\s*[/.-]\s*(\d{1,2})$/.exec(t)) && +m[2] >= 1 && +m[2] <= 12) return { year: +m[1], months: [+m[2] - 1] };
    // Mês por nome: mar, março, mar/2026, mar 26, mar-26
    if ((m = /^([a-z]{3,})\.?\s*(?:[/ .-]\s*(\d{4}|\d{2}))?$/.exec(t))) {
        const mo = monthFromText(m[1]);
        if (mo !== undefined) return { year: m[2] ? fullYear(+m[2]) : undefined, months: [mo] };
    }
    return null;
}

/**
 * Lê o período digitado no filtro. Aceita, entre outros:
 * "2026" · "2025, 2026" · "2024 a 2026" · "mar/2026" · "03/2026" · "jan-jun 2026" · "jan, mar 2026"
 * · "1T2026" · "2º semestre 2026" · "nov/2025 a fev/2026" · "todos" (ou vazio).
 * Sem ano, usa o último ano dos dados. Devolve null quando não entende.
 */
export function parsePeriodText(text: string, periods: TypedPeriod[]): TypedSelection | null {
    const r = readPeriodText(text, periods);
    if (!r || r.keys) return r;
    // Anos que não existem nos dados ficam de fora; se não sobrar nenhum, não entendeu.
    const have = new Set(periods.map(p => p.year));
    const ys = r.years.filter(y => have.has(y));
    if (r.years.length && !ys.length) return null;
    return { ...r, years: ys };
}

function readPeriodText(text: string, periods: TypedPeriod[]): TypedSelection | null {
    const t = stripAccents(text.toLowerCase()).trim();
    if (!t || /^(todos|tudo|todo o periodo|all)$/.test(t)) return { years: [], months: [] };
    const years = periods.map(p => p.year).filter((y): y is number => y !== undefined);
    if (!years.length) return null;
    const lastYear = Math.max(...years);
    // Ano no fim vale para os meses sem ano: "jan, mar 2026", "jan a jun 2026".
    const tail = /(?:^|[\s/,-])(\d{4})$/.exec(t);
    const tailYear = tail ? +tail[1] : undefined;

    // Intervalo: "a", "ate", "até" ou hífen entre dois pontos.
    const rangeParts = t.split(/\s+(?:a|ate)\s+|\s+-\s+|(?<=[a-z])-(?=[a-z])|(?<=\d{4})-(?=\d{4}$)/);
    if (rangeParts.length === 2) {
        let a = parsePoint(rangeParts[0]);
        const b = parsePoint(rangeParts[1]);
        if (!a && b && tailYear !== undefined) a = parsePoint(`${rangeParts[0]} ${tailYear}`);
        if (a && b) {
            const by = b.year ?? tailYear ?? lastYear;
            const ay = a.year ?? (a.months && b.months && a.months[0] > b.months[b.months.length - 1] ? by - 1 : by);
            // Só anos: 2024 a 2026
            if (!a.months && !b.months) {
                const [lo, hi] = ay <= by ? [ay, by] : [by, ay];
                const ys = years.filter((y, i, arr) => y >= lo && y <= hi && arr.indexOf(y) === i).sort((x, y) => y - x);
                return ys.length ? { years: ys, months: [] } : null;
            }
            const from = ay * 12 + (a.months ? a.months[0] : 0);
            const to = by * 12 + (b.months ? b.months[b.months.length - 1] : 11);
            if (from > to) return null;
            if (ay === by) {
                const ms: number[] = [];
                for (let k = from % 12; k <= to - by * 12; k++) ms.push(k);
                return { years: [by], months: ms };
            }
            const keys = periods.filter(p => p.year !== undefined && p.month !== undefined && p.year * 12 + p.month >= from && p.year * 12 + p.month <= to).map(p => p.key);
            return keys.length ? { years: [], months: [], keys } : null;
        }
    }

    // Lista: "2025, 2026" ou "jan, mar, jun 2026"
    const items = t.split(/\s*[,;]\s*|\s+e\s+/).filter(Boolean);
    const points: Point[] = [];
    for (const it of items) {
        const p = parsePoint(it) ?? (tailYear !== undefined ? parsePoint(`${it} ${tailYear}`) : null);
        if (!p) return null;
        points.push(p);
    }
    if (!points.length) return null;
    if (points.every(p => !p.months)) {
        const ys = [...new Set(points.map(p => p.year as number))].sort((x, y) => y - x);
        return { years: ys, months: [] };
    }
    const withYears = points.map(p => ({ year: p.year ?? tailYear ?? lastYear, months: p.months ?? [] }));
    const ys = [...new Set(withYears.map(p => p.year))];
    if (ys.length === 1) {
        const ms = [...new Set(withYears.flatMap(p => p.months))].sort((x, y) => x - y);
        return { years: ys, months: ms };
    }
    const wanted = new Set(withYears.flatMap(p => (p.months.length ? p.months : [...Array(12).keys()]).map(mo => p.year * 12 + mo)));
    const keys = periods.filter(p => p.year !== undefined && p.month !== undefined && wanted.has(p.year * 12 + p.month)).map(p => p.key);
    return keys.length ? { years: [], months: [], keys } : null;
}
