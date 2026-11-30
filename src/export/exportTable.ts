/**
 * Tabela neutra para exportar (Excel e PDF): cabeçalhos em níveis, linhas com
 * nível de recuo, negrito e tipo (grupo, total). Financeiro e Matriz montam esta
 * estrutura a partir do que está na tela.
 */

export type ExportKind = "text" | "number" | "percent";

export interface ExportColumn {
    /** Caminho do cabeçalho (ex.: ["2026", "janeiro"]); níveis iguais lado a lado viram célula mesclada. */
    header: string[];
    kind: ExportKind;
    /** Casas decimais (número ou %). */
    decimals?: number;
    /** Largura aproximada em caracteres. */
    width?: number;
}

export interface ExportRow {
    cells: (string | number | null)[];
    /** Recuo/nível de agrupamento (0 = topo). */
    level?: number;
    bold?: boolean;
    kind?: "row" | "group" | "total";
}

export interface ExportTable {
    title?: string;
    subtitle?: string;
    columns: ExportColumn[];
    rows: ExportRow[];
}

/** Troca caracteres que Excel/PDF não precisam (setas, símbolos) por texto simples. */
export function plainText(s: string): string {
    return s
        .replace(/[▲]\s?/g, "")
        .replace(/[▼]\s?/g, "")
        .replace(/›/g, ">")
        .replace(/x̄/g, "Média")
        .replace(/Σ\s?/g, "")
        .replace(/[—–]/g, "-")
        .trim();
}

/** Nome de arquivo seguro, mantendo acentos. */
export function safeFileName(name: string, ext: string): string {
    const base = (name || "tabela").replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, " ").trim().slice(0, 80) || "tabela";
    return `${base}.${ext}`;
}

/** Bytes → base64 (o Power BI pede base64 para .xlsx e .pdf). */
export function toBase64(bytes: Uint8Array): string {
    let bin = "";
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
        bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + step)));
    }
    return btoa(bin);
}

/** Tabela em texto separado por tabulação (cola direto no Excel). */
export function toTsv(t: ExportTable): string {
    const depth = Math.max(1, ...t.columns.map(c => c.header.length));
    const lines: string[] = [];
    for (let l = 0; l < depth; l++) lines.push(t.columns.map(c => plainText(c.header[l] ?? "")).join("\t"));
    for (const r of t.rows) {
        lines.push(
            r.cells
                .map((v, i) => {
                    if (v === null || v === undefined) return "";
                    if (typeof v === "number") {
                        const k = t.columns[i]?.kind;
                        const n = k === "percent" ? v * 100 : v;
                        return String(Math.round(n * 1e6) / 1e6).replace(".", ",") + (k === "percent" ? "%" : "");
                    }
                    const txt = plainText(String(v)).replace(/[\t\r\n]+/g, " ");
                    return i === 0 && r.level ? "  ".repeat(r.level) + txt : txt;
                })
                .join("\t")
        );
    }
    return lines.join("\r\n");
}
