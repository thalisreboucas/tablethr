/**
 * Matriz simples em formato de tabela: transforma o modelo processado em
 * colunas planas (níveis de linha + medidas), avalia filtros (construtor e
 * fórmula), formatação condicional e exporta CSV.
 */

import {
    ColumnModel,
    ConditionalRule,
    FilterCondition,
    FilterGroup,
    FilterOperator,
    MatrixColumnConfig,
    MatrixColumnType,
    MatrixConfig,
    ProcessedModel,
    ProcessedRow
} from "../types/financialTypes";
import { TOTAL_ROW_ID } from "./matrixProcessor";

export type ValueKind = "text" | "number" | "date";

export interface TCol {
    id: string;
    label: string;
    /** Prefixo cinza no cabeçalho (ex.: período acima da medida). */
    group?: string;
    source: "level" | "data";
    level?: number;
    model?: ColumnModel;
    cfg: MatrixColumnConfig;
    type: Exclude<MatrixColumnType, "auto">;
    kind: ValueKind;
    /** Colunas da mesma medida em ordem (para variação e minigráfico). */
    series?: string[];
    /** Coluna anterior da mesma medida (variação). */
    prevId?: string;
}

export interface TValue {
    text: string;
    num: number | null;
    date: Date | null;
    /** Texto exibido já formatado (sem cor). */
    display: string;
    negative?: boolean;
    note?: string;
    adjusted?: boolean;
}

export interface TRow {
    id: string;
    row: ProcessedRow;
    values: Record<string, TValue>;
    search: string;
}

export interface TableData {
    columns: TCol[];
    rows: TRow[];
}

// ---------------------------------------------------------------------------
// Inferência
// ---------------------------------------------------------------------------

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/;
const BR_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

export function toDate(v: unknown): Date | null {
    if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
    if (typeof v !== "string") return null;
    const s = v.trim();
    if (ISO_DATE.test(s)) {
        const d = new Date(s);
        return isNaN(d.getTime()) ? null : d;
    }
    const m = BR_DATE.exec(s);
    if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
    return null;
}

export function toNumber(v: string): number | null {
    const s = v.trim().replace(/^R\$\s*/i, "").replace(/%$/, "");
    if (!s) return null;
    if (/^-?\d{1,3}(\.\d{3})*(,\d+)?$/.test(s) || /^-?\d+(,\d+)?$/.test(s)) return Number(s.replace(/\./g, "").replace(",", "."));
    if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
    return null;
}

const STATUS_NAME = /status|situa|flag|etapa|fase|estado/i;
const OWNER_NAME = /owner|respons|vendedor|usu[aá]rio|user|gestor|analista|consultor|dono/i;
const ID_VALUE = /^[A-Z#]{1,6}[-_]?\d{2,}$/;

function inferType(label: string, kind: ValueKind, samples: string[], source: "level" | "data"): Exclude<MatrixColumnType, "auto"> {
    if (kind === "date") return "date";
    if (kind === "number") return source === "data" ? "number" : "text";
    const filled = samples.filter(Boolean);
    if (filled.length && filled.every(s => ID_VALUE.test(s))) return "id";
    if (STATUS_NAME.test(label)) return "badge";
    if (OWNER_NAME.test(label)) return "avatar";
    const distinct = new Set(filled);
    if (source === "data" && distinct.size > 0 && distinct.size <= 6 && filled.every(s => s.length <= 18)) return "badge";
    return "text";
}

// ---------------------------------------------------------------------------
// Montagem
// ---------------------------------------------------------------------------

export function buildTable(model: ProcessedModel, config: MatrixConfig, locale: string): TableData {
    const leafRows = model.rows.filter(r => r.kind === "native" && !r.hasChildren && r.id !== TOTAL_ROW_ID && !r.hidden);
    const colIndex = new Map(model.columns.map((c, i) => [c.id, i]));
    const levelCount = leafRows.reduce((m, r) => Math.max(m, r.pathLabels?.length ?? 1), 1);
    const perMeasure = new Map<number, number>();
    model.columns.forEach(c => {
        if (c.kind === "data" && !c.derived && !c.isSubtotal) perMeasure.set(c.valueSourceIndex, (perMeasure.get(c.valueSourceIndex) ?? 0) + 1);
    });
    // Coluna Total só faz sentido quando a medida aparece em mais de uma coluna (ex.: meses).
    const dataCols = model.columns.filter(
        c =>
            (c.kind === "data" && (!c.derived || (c.derived.type === "total" && (perMeasure.get(c.valueSourceIndex) ?? 0) > 1))) ||
            // AV / AH / YoY ligados na barra: colunas de % ao lado do valor.
            (c.kind === "calculated" && ["av", "ah", "yoy", "dpl", "dplp", "dpy", "dpyp"].includes(c.derived?.type ?? ""))
    );

    const cols: TCol[] = [];
    for (let i = 0; i < levelCount; i++) {
        const id = `lvl:${i}`;
        const cfg = config.columns[id] ?? {};
        const raws = leafRows.map(r => r.pathValues?.[i]);
        const isDateLike = (v: unknown): boolean => v instanceof Date || (typeof v === "string" && toDate(v) !== null);
        const filledRaw = raws.filter(v => v !== undefined && v !== null && v !== "");
        const kind: ValueKind = filledRaw.length > 0 && filledRaw.every(isDateLike) ? "date" : raws.every(v => v === undefined || v === null || typeof v === "number") && raws.some(v => typeof v === "number") ? "number" : "text";
        const samples = leafRows.slice(0, 200).map(r => r.pathLabels?.[i] ?? (i === 0 ? r.label : ""));
        const label = cfg.label || model.rowLevelNames[i] || `Nível ${i + 1}`;
        const auto = inferType(label, kind, samples, "level");
        cols.push({ id, label, source: "level", level: i, cfg, type: cfg.type && cfg.type !== "auto" ? cfg.type : auto, kind });
    }

    dataCols.forEach(c => {
        const ci = model.columns.indexOf(c);
        const cfg = config.columns[c.id] ?? {};
        const texts = leafRows.slice(0, 200).map(r => r.cells[ci]?.textValue ?? "");
        const hasText = texts.some(Boolean);
        const hasNum = leafRows.some(r => r.cells[ci]?.display !== null && r.cells[ci]?.display !== undefined);
        const textIsDate = hasText && texts.filter(Boolean).every(t => toDate(t) !== null);
        const kind: ValueKind = hasNum ? "number" : textIsDate ? "date" : hasText ? "text" : "number";
        const parts = c.path.length ? c.path : [c.label];
        // Cabeçalho em dois andares: o último nível é o rótulo; os de cima viram o grupo (ex.: 2026 › janeiro).
        const label = cfg.label || parts[parts.length - 1];
        const group = parts.length > 1 ? parts.slice(0, -1).join(" · ") : undefined;
        const auto = inferType(label, kind, texts, "data");
        const dt = c.derived?.type;
        const fmtPercent =
            c.measureFormat?.type === "percent" || !!c.showAsPercent || (!!c.derived && dt !== "total" && dt !== "dpl" && dt !== "dpy");
        cols.push({
            id: c.id,
            label,
            group,
            source: "data",
            model: c,
            cfg,
            type: cfg.type && cfg.type !== "auto" ? cfg.type : kind === "number" && fmtPercent ? "percent" : auto,
            kind
        });
    });

    // Séries por medida (variação e minigráfico).
    const bySource = new Map<number, string[]>();
    cols.filter(c => c.source === "data" && c.model && !c.model.derived && !c.model.isSubtotal).forEach(c => {
        const k = c.model!.valueSourceIndex;
        bySource.set(k, [...(bySource.get(k) ?? []), c.id]);
    });
    cols.forEach(c => {
        if (c.source !== "data" || !c.model) return;
        const s = bySource.get(c.model.valueSourceIndex);
        if (!s) return;
        c.series = s;
        const at = s.indexOf(c.id);
        if (at > 0) c.prevId = s[at - 1];
    });

    const rows: TRow[] = leafRows.map(r => {
        const values: Record<string, TValue> = {};
        for (const c of cols) {
            if (c.source === "level") {
                const raw = r.pathValues?.[c.level!];
                const text = r.pathLabels?.[c.level!] ?? (c.level === 0 ? r.label : "");
                const date = c.kind === "date" ? toDate(raw) : null;
                const num = typeof raw === "number" ? raw : null;
                values[c.id] = { text, num, date, display: date ? date.toLocaleDateString(locale) : text };
            } else {
                const ci = colIndex.get(c.model!.id) ?? -1;
                const cell = r.cells[ci];
                const tv = cell?.textValue ?? "";
                const num = cell?.display ?? null;
                const date = c.kind === "date" ? toDate(tv) : null;
                values[c.id] = {
                    text: num !== null ? String(num) : tv,
                    num,
                    date,
                    display: date ? date.toLocaleDateString(locale) : cell?.text ?? "",
                    negative: num !== null && num < 0,
                    note: cell?.note,
                    adjusted: cell?.adjusted
                };
            }
        }
        const search = cols.map(c => values[c.id].display).join(" ").toLowerCase();
        return { id: r.id, row: r, values, search };
    });

    return { columns: cols, rows };
}

// ---------------------------------------------------------------------------
// Filtros
// ---------------------------------------------------------------------------

export const OPERATORS: Record<ValueKind, { op: FilterOperator; label: string }[]> = {
    text: [
        { op: "contains", label: "Contém" },
        { op: "notContains", label: "Não contém" },
        { op: "is", label: "É" },
        { op: "isNot", label: "Não é" },
        { op: "in", label: "É um de" },
        { op: "notIn", label: "Não é nenhum de" },
        { op: "isEmpty", label: "Está vazio" },
        { op: "isNotEmpty", label: "Não está vazio" }
    ],
    number: [
        { op: "eq", label: "Igual a" },
        { op: "neq", label: "Diferente de" },
        { op: "gt", label: "Maior que" },
        { op: "gte", label: "Maior ou igual" },
        { op: "lt", label: "Menor que" },
        { op: "lte", label: "Menor ou igual" },
        { op: "between", label: "Entre" },
        { op: "isEmpty", label: "Está vazio" },
        { op: "isNotEmpty", label: "Não está vazio" }
    ],
    date: [
        { op: "is", label: "É" },
        { op: "before", label: "Antes de" },
        { op: "after", label: "Depois de" },
        { op: "between", label: "Entre" },
        { op: "in", label: "Escolher datas" },
        { op: "isEmpty", label: "Está vazio" },
        { op: "isNotEmpty", label: "Não está vazio" }
    ]
};

export const NO_VALUE_OPS: FilterOperator[] = ["isEmpty", "isNotEmpty"];

const dayKey = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export { dayKey };

/** Testa uma condição num valor. */
export function testValue(v: TValue | undefined, kind: ValueKind, op: FilterOperator, value?: string, value2?: string, values?: string[]): boolean {
    const text = (v?.display ?? "").trim();
    const empty = !text && (v?.num === null || v?.num === undefined);
    if (op === "isEmpty") return empty;
    if (op === "isNotEmpty") return !empty;
    if (op === "in" || op === "notIn") {
        const set = new Set(values ?? []);
        const key = kind === "date" && v?.date ? dayKey(v.date) : text;
        const hit = set.has(key);
        return op === "in" ? hit : !hit;
    }
    if (kind === "number" || (v?.num !== null && v?.num !== undefined && toNumber(value ?? "") !== null && ["eq", "neq", "gt", "gte", "lt", "lte", "between"].includes(op))) {
        const n = v?.num ?? null;
        const a = toNumber(value ?? "");
        const b = toNumber(value2 ?? "");
        if (op === "neq") return n === null || a === null || n !== a;
        if (n === null || a === null) return false;
        switch (op) {
            case "eq":
            case "is":
                return n === a;
            case "gt":
                return n > a;
            case "gte":
                return n >= a;
            case "lt":
                return n < a;
            case "lte":
                return n <= a;
            case "between":
                return b === null ? n >= a : n >= Math.min(a, b) && n <= Math.max(a, b);
        }
    }
    if (kind === "date") {
        const d = v?.date;
        const a = toDate(value ?? "");
        const b = toDate(value2 ?? "");
        if (!d || !a) return op === "isNot";
        const dk = dayKey(d);
        switch (op) {
            case "is":
                return dk === dayKey(a);
            case "isNot":
                return dk !== dayKey(a);
            case "before":
                return dk < dayKey(a);
            case "after":
                return dk > dayKey(a);
            case "between":
                return b ? dk >= dayKey(a < b ? a : b) && dk <= dayKey(a < b ? b : a) : dk >= dayKey(a);
        }
    }
    const t = text.toLowerCase();
    const q = (value ?? "").trim().toLowerCase();
    switch (op) {
        case "contains":
            return t.includes(q);
        case "notContains":
            return !t.includes(q);
        case "is":
        case "eq":
            return t === q;
        case "isNot":
        case "neq":
            return t !== q;
        case "gt":
            return t > q;
        case "lt":
            return t < q;
        default:
            return true;
    }
}

export function testGroup(row: TRow, g: FilterGroup, colsById: Map<string, TCol>): boolean {
    const items = g.items.filter(i => i.kind === "group" || colsById.has(i.columnId));
    if (!items.length) return true;
    const res = (i: FilterCondition | FilterGroup): boolean =>
        i.kind === "group"
            ? testGroup(row, i, colsById)
            : testValue(row.values[i.columnId], colsById.get(i.columnId)!.kind, i.op, i.value, i.value2, i.values);
    return g.join === "and" ? items.every(res) : items.some(res);
}

export function countConditions(g?: FilterGroup): number {
    if (!g) return 0;
    return g.items.reduce((n, i) => n + (i.kind === "group" ? countConditions(i) : 1), 0);
}

export function testRule(v: TValue | undefined, kind: ValueKind, r: ConditionalRule): boolean {
    return testValue(v, kind, r.op, r.value, r.value2);
}

// ---------------------------------------------------------------------------
// Filtro por fórmula: [Coluna] > 100 AND ([Status] = "Pago" OR [Status] contém "atras")
// ---------------------------------------------------------------------------

type Tok = { t: "col" | "str" | "num" | "op" | "and" | "or" | "not" | "lp" | "rp"; v: string };

function tokenize(src: string): Tok[] {
    const out: Tok[] = [];
    let i = 0;
    while (i < src.length) {
        const ch = src[i];
        if (/\s/.test(ch)) {
            i++;
            continue;
        }
        if (ch === "[") {
            const j = src.indexOf("]", i);
            if (j < 0) throw new Error("Falta fechar o colchete ]");
            out.push({ t: "col", v: src.slice(i + 1, j).trim() });
            i = j + 1;
            continue;
        }
        if (ch === '"' || ch === "'") {
            const j = src.indexOf(ch, i + 1);
            if (j < 0) throw new Error("Falta fechar as aspas");
            out.push({ t: "str", v: src.slice(i + 1, j) });
            i = j + 1;
            continue;
        }
        if (ch === "(") {
            out.push({ t: "lp", v: ch });
            i++;
            continue;
        }
        if (ch === ")") {
            out.push({ t: "rp", v: ch });
            i++;
            continue;
        }
        const two = src.slice(i, i + 2);
        if (["!=", "<>", ">=", "<="].includes(two)) {
            out.push({ t: "op", v: two });
            i += 2;
            continue;
        }
        if (["=", ">", "<"].includes(ch)) {
            out.push({ t: "op", v: ch });
            i++;
            continue;
        }
        const num = /^-?\d+([.,]\d+)?/.exec(src.slice(i));
        if (num) {
            out.push({ t: "num", v: num[0] });
            i += num[0].length;
            continue;
        }
        const word = /^[A-Za-zÀ-ú_]+/.exec(src.slice(i));
        if (word) {
            const w = word[0].toLowerCase();
            if (w === "and" || w === "e") out.push({ t: "and", v: w });
            else if (w === "or" || w === "ou") out.push({ t: "or", v: w });
            else if (w === "not" || w === "nao" || w === "não") out.push({ t: "not", v: w });
            else if (w === "contains" || w === "contem" || w === "contém") out.push({ t: "op", v: "contains" });
            else out.push({ t: "str", v: word[0] });
            i += word[0].length;
            continue;
        }
        throw new Error(`Caractere inesperado: ${ch}`);
    }
    return out;
}

export type RowPredicate = (row: TRow) => boolean;

/** Compila a fórmula. Lança erro com mensagem em português se for inválida. */
export function compileFormula(src: string, columns: TCol[]): RowPredicate {
    const toks = tokenize(src);
    let p = 0;
    const byName = new Map<string, TCol>();
    columns.forEach(c => {
        byName.set(c.label.toLowerCase(), c);
        byName.set(c.id.toLowerCase(), c);
        if (c.group) byName.set(`${c.group} · ${c.label}`.toLowerCase(), c);
    });
    const peek = (): Tok | undefined => toks[p];
    const expect = (t: Tok["t"]): Tok => {
        const k = toks[p++];
        if (!k || k.t !== t) throw new Error("Fórmula incompleta");
        return k;
    };
    const opMap: Record<string, FilterOperator> = { "=": "is", "!=": "isNot", "<>": "isNot", ">": "gt", ">=": "gte", "<": "lt", "<=": "lte", contains: "contains" };

    const comparison = (): RowPredicate => {
        const k = peek();
        if (k?.t === "lp") {
            p++;
            const e = orExpr();
            expect("rp");
            return e;
        }
        if (k?.t === "not") {
            p++;
            const e = comparison();
            return r => !e(r);
        }
        const c = expect("col");
        const col = byName.get(c.v.toLowerCase());
        if (!col) throw new Error(`Coluna não encontrada: [${c.v}]`);
        const o = expect("op");
        const val = toks[p++];
        if (!val || (val.t !== "str" && val.t !== "num")) throw new Error("Falta o valor depois do operador");
        let op = opMap[o.v];
        if (col.kind === "number") {
            if (op === "is") op = "eq";
            if (op === "isNot") op = "neq";
        } else if (col.kind === "date") {
            if (op === "gt" || op === "gte") op = "after";
            if (op === "lt" || op === "lte") op = "before";
        }
        return r => testValue(r.values[col.id], col.kind, op, val.v);
    };
    const andExpr = (): RowPredicate => {
        let left = comparison();
        while (peek()?.t === "and") {
            p++;
            const l = left;
            const right = comparison();
            left = r => l(r) && right(r);
        }
        return left;
    };
    const orExpr = (): RowPredicate => {
        let left = andExpr();
        while (peek()?.t === "or") {
            p++;
            const l = left;
            const right = andExpr();
            left = r => l(r) || right(r);
        }
        return left;
    };
    if (!toks.length) return () => true;
    const fn = orExpr();
    if (p < toks.length) throw new Error("Sobrou texto no fim da fórmula");
    return fn;
}

// ---------------------------------------------------------------------------
// Selos
// ---------------------------------------------------------------------------

export const TONES: Record<string, { bg: string; fg: string; dot: string; label: string }> = {
    green: { bg: "#EAF6EE", fg: "#1E6B3A", dot: "#2E9E5B", label: "Verde" },
    red: { bg: "#FDECEC", fg: "#A12A2A", dot: "#D64545", label: "Vermelho" },
    yellow: { bg: "#FFF6DB", fg: "#8A6100", dot: "#D9A400", label: "Amarelo" },
    blue: { bg: "#EAF0FB", fg: "#273A76", dot: "#3C58B4", label: "Azul" },
    orange: { bg: "#FFEFE5", fg: "#A33F00", dot: "#FF5B00", label: "Laranja" },
    gray: { bg: "#F1F1F3", fg: "#55575E", dot: "#9A9CA3", label: "Cinza" },
    navy: { bg: "#E6EAF2", fg: "#05244F", dot: "#05244F", label: "Azul escuro" }
};

export function autoTone(value: string): string {
    const v = value
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase();
    if (/(^|\b)(pago|paid|ok|ativo|active|conclu|complet|aprovad|match$|recebid|entregue|sucesso|ganho)/.test(v)) return "green";
    if (/(vencid|overdue|atras|erro|error|not a match|cancel|reprov|perdid|bloque|inativ|falh)/.test(v)) return "red";
    if (/(a vencer|due|pendent|pending|missing|aguard|analise|revis|parcial)/.test(v)) return "yellow";
    if (/(enviad|sent|andamento|progress|deliver|transito|aberto|open)/.test(v)) return "blue";
    if (/(rascunho|draft|novo|new|sem )/.test(v)) return "gray";
    const keys = ["blue", "orange", "navy", "gray"];
    let h = 0;
    for (let i = 0; i < v.length; i++) h = (h * 31 + v.charCodeAt(i)) >>> 0;
    return keys[h % keys.length];
}

export function toneOf(value: string, cfg: MatrixColumnConfig): { bg: string; fg: string; dot: string } {
    const chosen = cfg.badgeColors?.[value];
    if (chosen && TONES[chosen]) return TONES[chosen];
    if (chosen && /^#/.test(chosen)) return { bg: `${chosen}1F`, fg: chosen, dot: chosen };
    return TONES[autoTone(value)];
}

export function initials(name: string): string {
    const parts = name
        .replace(/[^A-Za-zÀ-ú\s]/g, " ")
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    if (!parts.length) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function relativeTime(d: Date, now = new Date()): string {
    const diff = (now.getTime() - d.getTime()) / 1000;
    const fut = diff < 0;
    const s = Math.abs(diff);
    const fmt = (n: number, u: string): string => (fut ? `em ${n} ${u}` : `há ${n} ${u}`);
    if (s < 60) return fut ? "em instantes" : "agora";
    if (s < 3600) return fmt(Math.round(s / 60), "min");
    if (s < 86400) return fmt(Math.round(s / 3600), "h");
    if (s < 86400 * 30) return fmt(Math.round(s / 86400), Math.round(s / 86400) === 1 ? "dia" : "dias");
    if (s < 86400 * 365) return fmt(Math.round(s / (86400 * 30)), Math.round(s / (86400 * 30)) === 1 ? "mês" : "meses");
    return fmt(Math.round(s / (86400 * 365)), Math.round(s / (86400 * 365)) === 1 ? "ano" : "anos");
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

export function toCsv(columns: TCol[], rows: TRow[]): string {
    const esc = (s: string): string => (/[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    const head = columns.map(c => esc(c.group ? `${c.group} - ${c.label}` : c.label)).join(";");
    const body = rows.map(r =>
        columns
            .map(c => {
                const v = r.values[c.id];
                if (!v) return "";
                if (v.num !== null) return String(v.num).replace(".", ",");
                if (v.date) return v.date.toLocaleDateString("pt-BR");
                return esc(v.text);
            })
            .join(";")
    );
    return "﻿" + [head, ...body].join("\r\n");
}

