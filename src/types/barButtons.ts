/** Botões da barra que aparecem (painel "Botões da barra"). */
export interface BarButtons {
    views: boolean;
    years: boolean;
    months: boolean;
    periodMenu: boolean;
    rows: boolean;
    columns: boolean;
    total: boolean;
    average: boolean;
    position: boolean;
    av: boolean;
    ah: boolean;
    yoy: boolean;
    showAs: boolean;
    exportBtn: boolean;
    adjustments: boolean;
    save: boolean;
}

export const ALL_BUTTONS: BarButtons = {
    views: true,
    years: true,
    months: true,
    periodMenu: true,
    rows: true,
    columns: true,
    total: true,
    average: true,
    position: true,
    av: true,
    ah: true,
    yoy: true,
    showAs: true,
    exportBtn: true,
    adjustments: true,
    save: true,
};

/** Matriz: o que aparece na barra e no cabeçalho (painel "Matriz: barra e cabeçalho"). */
export interface MatrixUi {
    tabs: boolean;
    search: boolean;
    find: boolean;
    filter: boolean;
    totals: boolean;
    columns: boolean;
    chart: boolean;
    gear: boolean;
    groupBar: boolean;
    colSearch: boolean;
    subtitle: boolean;
    /** Cabeçalho da 1ª coluna: níveis (A › B › C), só o último, texto próprio ou vazio. */
    firstHeader: "levels" | "last" | "custom" | "none";
    headerText: string;
}

export const DEFAULT_MATRIX_UI: MatrixUi = {
    tabs: true,
    search: true,
    find: true,
    filter: true,
    totals: true,
    columns: true,
    chart: true,
    gear: true,
    groupBar: true,
    colSearch: true,
    subtitle: true,
    firstHeader: "levels",
    headerText: ""
};
