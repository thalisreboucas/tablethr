/**
 * Visões salvas: um conjunto nomeado de escolhas da barra (Total, Média, AV/AH/YoY,
 * Mostrar como, Mês/Ano) e das contas abertas. Uma delas pode ser a padrão ao abrir.
 */

import { ShowAs, TotalsPosition } from "./financialTypes";

export interface SavedViewPeriod {
    years: number[];
    months: number[];
    keys?: string[];
}

/** Estado próprio da Matriz guardado na visão (filtro, agrupamento, ordenação...). */
export interface MatrixViewState {
    filter?: unknown;
    formula?: string;
    groupBy?: string[] | null;
    groupsAllOpen?: boolean;
    collapsedGroups?: string[];
    display?: "matrix" | "table" | "stepped";
    sort?: { id: string; dir: "asc" | "desc" } | null;
    search?: string;
    hidden?: Record<string, boolean>;
}

export interface MatrixViewApi {
    get: () => MatrixViewState;
    set: (s: MatrixViewState) => void;
}

export interface SavedView {
    id: string;
    name: string;
    /** Abre com esta visão. */
    isDefault?: boolean;
    total: boolean;
    average: boolean;
    position: TotalsPosition;
    analysis: { vertical: boolean; horizontal: boolean; yoy: boolean };
    showAs: ShowAs;
    groupYears: boolean;
    collapsedYears?: number[];
    /** Contas abertas: "all" = todas, "none" = todas fechadas, lista = ids das contas abertas. */
    open: "all" | "none" | string[];
    /** Período guardado junto (opcional). */
    period?: SavedViewPeriod | null;
    /** Modo Matriz: filtro, agrupamento, ordenação, colunas ocultas. */
    matrix?: MatrixViewState;
    /** Visão antiga da Matriz (só filtro): não mexe em Total, análises etc. */
    filterOnly?: boolean;
}

/** Três visões prontas quando o relatório ainda não tem nenhuma salva. */
export const BUILTIN_VIEWS: SavedView[] = [
    {
        id: "builtin-mensal",
        name: "Mensal resumida",
        isDefault: false,
        total: true,
        average: false,
        position: "end",
        analysis: { vertical: false, horizontal: false, yoy: false },
        showAs: "value",
        groupYears: false,
        open: "none"
    },
    {
        id: "builtin-anual",
        name: "Anual",
        total: false,
        average: true,
        position: "end",
        analysis: { vertical: false, horizontal: false, yoy: true },
        showAs: "value",
        groupYears: true,
        open: "none"
    },
    {
        id: "builtin-analise",
        name: "Análise AV / AH",
        total: true,
        average: true,
        position: "end",
        analysis: { vertical: true, horizontal: true, yoy: false },
        showAs: "value",
        groupYears: false,
        open: "all"
    }
];

export function parseViews(text: string | undefined | null): SavedView[] | null {
    if (!text) return null;
    try {
        const v = JSON.parse(text);
        if (!Array.isArray(v)) return null;
        return v
            .filter(x => x && typeof x.id === "string" && typeof x.name === "string")
            .map(x => ({
                ...x,
                analysis: { vertical: !!x.analysis?.vertical, horizontal: !!x.analysis?.horizontal, yoy: !!x.analysis?.yoy },
                open: x.open === "all" || x.open === "none" || Array.isArray(x.open) ? x.open : "all"
            })) as SavedView[];
    } catch {
        return null;
    }
}

export function newViewId(): string {
    const n = new Uint32Array(1);
    window.crypto.getRandomValues(n);
    return "v" + Date.now().toString(36) + n[0].toString(36).slice(0, 4);
}
