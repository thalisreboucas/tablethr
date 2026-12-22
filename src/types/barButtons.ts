/** Botões da barra que aparecem (painel "Botões da barra"). */
export interface BarButtons {
    /** Esconde a barra inteira: fica só a tabela (como a Tabela/Matriz nativa do Power BI). */
    tableOnly: boolean;
    /** Relatório publicado: leitores podem mexer na barra (desligado = só a tabela e o filtro de período). */
    viewerCustomize: boolean;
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
    /** Balanço: botão Consolidado / Mês a mês. */
    balanceToggle?: boolean;
    /** Financeiro: menu Análise (cartões, cascata, ponte, comparar, projeção, cenários). */
    insights?: boolean;
    /** Financeiro: buscar conta, esconder zeradas e pequenas. */
    accounts?: boolean;
    save: boolean;
}

export const ALL_BUTTONS: BarButtons = {
    tableOnly: false,
    viewerCustomize: true,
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
    balanceToggle: true,
    insights: true,
    accounts: true,
    save: false,
};

/** Matriz: o que aparece na barra e no cabeçalho (painel "Matriz: barra e cabeçalho"). */
export interface MatrixUi {
    /** Só a tabela: sem título, abas, barra, "Agrupado por", busca por coluna, gráfico e rodapé. */
    tableOnly: boolean;
    /** Rodapé com contagem e paginação (desligado = todas as linhas com rolagem). */
    footer: boolean;
    /** Relatório publicado: leitores podem personalizar (desligado = só a tabela e Buscar). */
    viewerCustomize: boolean;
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
    tableOnly: false,
    footer: true,
    viewerCustomize: true,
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
