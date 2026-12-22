/**
 * Financial Studio & Matrix Grid — modelo de tipos.
 * Autor: Thalis Rebouças
 */

import powerbi from "powerbi-visuals-api";
import ISelectionId = powerbi.visuals.ISelectionId;

// ---------------------------------------------------------------------------
// Formato numérico
// ---------------------------------------------------------------------------

export type NumberFormatType =
    | "auto"
    | "number"
    | "percent"
    | "thousands"
    | "millions"
    | "billions"
    | "compact";

export type NegativeStyle = "minus" | "parens";

export interface NumberFormatSpec {
    type: NumberFormatType;
    decimals: number;
    negative: NegativeStyle;
    prefix?: string;
    suffix?: string;
}

// ---------------------------------------------------------------------------
// Estilo contábil / IBCS
// ---------------------------------------------------------------------------

export type RowStylePreset = "normal" | "subtotal" | "kpi" | "total" | "section";

export type SignFlipMode = "none" | "display" | "calculation";

export interface DeviationRule {
    enabled: boolean;
    positiveColor: string;
    negativeColor: string;
}

export interface RowStyle {
    preset: RowStylePreset;
    indent?: number;
    /** Espaço extra à esquerda do nome, em px (somado ao recuo por nível). */
    indentPx?: number;
    bold?: boolean;
    italic?: boolean;
    textColor?: string;
    backgroundColor?: string;
    format?: NumberFormatSpec;
    deviation?: DeviationRule;
    signFlip?: SignFlipMode;
    /** Como a linha entra na coluna Total do período (ex.: saldo inicial = primeiro mês). */
    totalMode?: RowTotalMode;
    /** Bordas da linha. */
    borderTop?: BorderStyle;
    borderBottom?: BorderStyle;
    /** Letra da linha. */
    fontSize?: number;
    fontFamily?: string;
    /** Prefixo (ex.: R$) e casas decimais desta linha. */
    prefix?: string;
    decimals?: number;
    /** Negativos desta linha (sobrepõe o padrão da tabela). */
    negativeStyle?: NegativeStyle;
    negativeRed?: boolean;
    negativeColor?: string;
    /** Como mostrar valores vazios nesta linha. */
    blankStyle?: BlankStyle;
}

/** Valor vazio: em branco, traço ou zero. */
export type BlankStyle = "blank" | "dash" | "zero";

/** Fontes disponíveis (as mesmas do Power BI). */
export const FONT_FAMILIES = [
    "Segoe UI",
    "Segoe UI Semibold",
    "Segoe UI Light",
    "Arial",
    "Calibri",
    "Verdana",
    "Tahoma",
    "Trebuchet MS",
    "Georgia",
    "Cambria",
    "Times New Roman",
    "Courier New",
    "Consolas",
    "DIN"
];

export type BorderStyle = "none" | "thin" | "thick" | "double";

export type RowTotalMode = "sum" | "first" | "last" | "average";

export interface ColumnStyle {
    format?: NumberFormatSpec;
    width?: number;
    deviation?: DeviationRule;
    hidden?: boolean;
    alias?: string;
}

// ---------------------------------------------------------------------------
// Linhas
// ---------------------------------------------------------------------------

export type RowKind = "native" | "calculated" | "separator" | "header";

/** Definição persistida de uma linha (nativa ou criada pelo usuário). */
export interface RowDefinition {
    id: string;
    kind: RowKind;
    /** Nome exibido (para linhas nativas funciona como alias). */
    label?: string;
    /** Fórmula para linhas calculadas. */
    formula?: string;
    /** Código fixo para linhas calculadas (F1, F2...). */
    code?: string;
    hidden?: boolean;
    /** Esconde as sub-contas desta linha (ela vira uma linha final, sem setinha). */
    hideChildren?: boolean;
    /**
     * Linha só informativa (ex.: ponto de equilíbrio): aparece na tabela, mas fica fora
     * dos intervalos das fórmulas (SUM(R1:R20)) e não altera as contas de baixo.
     * Quem precisar dela ainda pode citá-la direto pelo código ou nome.
     */
    informative?: boolean;
    /**
     * Linha criada dentro de uma conta (macro ou linha): aparece como filha dela e, sem fórmula,
     * o valor digitado soma na conta mãe, nos níveis acima e nos totais "(=)".
     */
    parentId?: string;
    style?: RowStyle;
    /** Balanço lado a lado: em qual bloco a conta aparece (vazio = pelo nome). */
    bsSide?: BalanceSide | "none";
}

/** Blocos do Balanço Patrimonial. */
export type BalanceSide = "asset" | "liability" | "equity";

// ---------------------------------------------------------------------------
// Colunas calculadas
// ---------------------------------------------------------------------------

export interface CalculatedColumnDefinition {
    id: string;
    code: string;
    label: string;
    /** Fórmula avaliada linha a linha. Vazia = coluna apenas para micro-gráfico. */
    formula: string;
    /** Coluna base usada por [CurrentRow] e por referências de linha. */
    baseColumnId?: string;
    /** Rótulo do super-cabeçalho (grupo). */
    group?: string;
}

// ---------------------------------------------------------------------------
// Micro-visualizações
// ---------------------------------------------------------------------------

export type MicroChartType = "none" | "bullet" | "sparkline" | "databar" | "badge";
export type SparklineType = "line" | "area" | "column" | "winloss";

export interface MicroChartConfig {
    columnId: string;
    type: MicroChartType;
    /** Bullet: coluna do realizado. */
    actualColumnId?: string;
    /** Bullet: coluna da meta. */
    targetColumnId?: string;
    /** Sparkline: colunas que formam a série (vazio = todas as colunas de dados). */
    seriesColumnIds?: string[];
    sparklineType?: SparklineType;
    /** Mostrar o valor numérico ao lado do gráfico. */
    showValue?: boolean;
    positiveColor?: string;
    negativeColor?: string;
    /** Badge: inverter semântica (queda é boa, ex.: custos). */
    invertSemantic?: boolean;
}

export interface MasterDetailConfig {
    enabled: boolean;
    /** Vazio = todas as linhas com valores. */
    rowIds: string[];
}

// ---------------------------------------------------------------------------
// Spec (JSON exportável estilo Deneb)
// ---------------------------------------------------------------------------

export type GridDensity = "compact" | "normal" | "comfortable";

/** Matriz comum (igual à nativa) ou grade financeira com Studio. */
export type VisualMode = "matrix" | "financial";

export type AnalysisDisplay = "below" | "columns";
export type HorizontalMode = "previous" | "yoy";
/** Alterações de totais vindas dos botões (linha Total, coluna Total, coluna Média). */
export interface TotalsPatch {
    row?: boolean;
    column?: boolean;
    average?: boolean;
    position?: TotalsPosition;
    averageBase?: AverageBase;
    /** Colunas por ano ao abrir (salva em Tipo de tabela). */
    groupYears?: boolean;
    /** Mostrar valores como (salva em Análises). */
    showAs?: ShowAs;
}

export type TotalsPosition = "end" | "year" | "both";
/** Mostrar valor como: absoluto, % (do total, linha, coluna, grupo-pai), acumulado no ano, média móvel 3. */
export type ShowAs = "value" | "pctTotal" | "pctRow" | "pctCol" | "pctParent" | "ytd" | "mm3";
/** Cenários (IBCS): medida do Realizado (AC) e do Plano (PL), por nome. */
export interface ScenarioOptions {
    ac: string;
    pl?: string;
    /** Comparar o Realizado com o ano anterior (ΔPY). */
    py?: boolean;
    showAbs?: boolean;
    showPct?: boolean;
}
export type AverageBase = "months" | "columns";

export type TotalColumnMode = "none" | "sum" | "last" | "auto";
export type ThemeStyle = "minimal" | "bw" | "statement" | "card";
export type HorizontalLines = "none" | "thin" | "zebra";

export interface AnalysisOptions {
    /** Análise vertical (% sobre a linha base). */
    vertical: boolean;
    /** Nome ou código da linha base da AV (vazio = primeira linha com valores). */
    verticalBase: string;
    /** Base da AV quando nenhuma linha foi escolhida: Receita Líquida (padrão) ou Receita Bruta. */
    verticalBasis?: "net" | "gross";
    /** Análise horizontal (variação % contra mês anterior ou ano anterior). */
    horizontal: boolean;
    /** Legado: modo antigo de uma única análise horizontal. */
    horizontalMode: HorizontalMode;
    /** Variação contra o mesmo período do ano anterior (independente do AH). */
    yoy: boolean;
    display: AnalysisDisplay;
    decimals: number;
    /** Colunas por ano: AH / YoY comparam só os meses que existem nos dois anos. */
    sameMonths?: boolean;
}

export interface ProcessOptions {
    mode: VisualMode;
    /** Uso interno: cálculo auxiliar por mês (não repete o cálculo auxiliar). */
    innerMonthly?: boolean;
    /** Agrupa as colunas de mês em colunas de ano, dentro do visual (sem drill do Power BI). */
    groupYears?: boolean;
    /** Monta a árvore de contas a partir do código (1 › 1.1 › 1.1.01). */
    codeHierarchy: boolean;
    /** Com os níveis pelo código: mostra o nome sem o código ("Ativo Circulante" em vez de "1.01 - Ativo Circulante"). */
    hideCodes?: boolean;
    showGrandTotal?: boolean;
    /** Linhas de total "(=)" sem estilo escolhido aparecem como Subtotal (negrito e linha em cima). */
    highlightTotals?: boolean;
    showColumnSubtotals?: boolean;
    totalColumn?: TotalColumnMode;
    /** Coluna Média (média dos períodos visíveis), independente da coluna Total. */
    averageColumn?: boolean;
    /** Onde ficam Total e Média: só no final (geral), no fim de cada ano, ou os dois. */
    totalsPosition?: TotalsPosition;
    /** Média: divide pelos meses com dados (padrão) ou pelas colunas exibidas. */
    averageBase?: AverageBase;
    /** Negrito da linha vale também para AV / AH / YoY. */
    boldAnalysis?: boolean;
    /** Mostrar valor como (% do total, acumulado…). */
    showAs?: ShowAs;
    /** Variações AH/YoY/Δ menores que isto (em %, ex.: 2) ficam neutras. 0 = desligado. */
    neutralBand?: number;
    /** Real × Plano × Ano anterior. */
    scenarios?: ScenarioOptions | null;
    /** Anos fechados nas colunas (um ano vira uma coluna; os outros continuam por mês). */
    collapsedYears?: number[];
    analysis?: AnalysisOptions;
    /** Períodos visíveis (seletor de período). null = todos. */
    visiblePeriods?: string[] | null;
    /** Aplica provisões/modificações manuais (false = ver sem ajustes). */
    applyAdjustments?: boolean;
    /** Cenário de simulação aplicado por cima da Base. */
    simulation?: SimulationId;
    /** Completa os meses que faltam até dezembro. */
    projection?: ProjectionMode;
    /** Matriz: a linha Total não soma as linhas "(=)", que já são somas de outras. */
    totalSkipsTotals?: boolean;
    /** Agrupa colunas de Data em Ano › Mês: soma (DRE/DFC) ou último valor (Balanço). */
    monthGrouping?: "sum" | "last" | null;
    /** Exibe os anos do mais recente para o mais antigo. */
    yearsDescending?: boolean;
    /** Ordem das colunas de período. */
    columnOrder?: ColumnOrder;
    /** Nome do mês no cabeçalho: janeiro · jan · jan/26 · 01. */
    monthLabel?: { style: "full" | "short" | "shortYear" | "number"; capitalize: boolean };
    /** Ano e mês no cabeçalho: duas linhas, juntos ou só o mês. */
    headerPeriod?: "both" | "joined" | "month";
}

export interface PeriodInfo {
    key: string;
    label: string;
    group: string;
    /** Ano detectado na coluna (2023, "jan-26", 15/01/2023...). */
    year?: number;
    /** Mês detectado (0 = janeiro). */
    month?: number;
}

/** Como as contas aparecem ao abrir o relatório. */
export type OpenState = "collapsed" | "expanded" | "level2" | "level3";

/** yearsDesc: 2026 (jan→dez), 2025…  ·  allDesc: dez/26, nov/26…  ·  chrono: jan/18 → dez/26 */
export type ColumnOrder = "yearsDesc" | "allDesc" | "chrono";

export type StatementType = "matrix" | "dre" | "balance" | "cashflow";

export interface SpecTheme {
    textColor: string;
    backgroundColor: string;
    headerBackground: string;
    headerTextColor: string;
    gridLineColor: string;
    accentColor: string;
    kpiBackground: string;
    fontSize: number;
    density: GridDensity;
    showRowCodes: boolean;
    style: ThemeStyle;
    negativeColor: string;
    /** Linhas horizontais entre as linhas da tabela. */
    horizontalLines: HorizontalLines;
    /** Linhas verticais entre as colunas. */
    verticalLines: boolean;
    /** Largura padrão das colunas de valor (px). */
    columnWidth: number;
    /** Largura da coluna de contas (px). */
    labelWidth: number;
    /** Cabeçalho em caixa alta. */
    headerUppercase: boolean;
    /** Negativos entre parênteses (1.234) ou com sinal -1.234 (vale para a tabela toda). */
    negativeStyle: NegativeStyle;
    /** Pintar os negativos com a cor de negativos. */
    negativeRed: boolean;
    /** Valores vazios: em branco, "-" ou 0. */
    blankStyle?: BlankStyle;
    /** Fonte da tabela. */
    fontFamily: string;
    /** Prefixo dos valores (ex.: "R$ "). Não vale para percentuais. */
    valuePrefix: string;
    /** Casas decimais dos valores (-1 = manter o formato). */
    valueDecimals: number;
    /** Barra de botões (ANO, meses, Expandir, Total, AV %...). Vazio = painel de formatação. */
    bar?: BarAppearance;
    /** Fundo, transparência e borda do visual inteiro. */
    frame?: FrameAppearance;
}

/** Cores prontas da barra (iguais às do painel de formatação). */
export type BarColorName = "bw" | "navy" | "orange" | "dark";
export type BarShapeName = "square" | "squares" | "round" | "roundgroup" | "outline" | "tray" | "tabs" | "underline" | "text";

/** Aparência da barra de botões, salva no modelo (Editar › Geral e Aparência). */
export interface BarAppearance {
    color?: BarColorName;
    shape?: BarShapeName;
    /** Fundo da barra e transparência (0 = opaco, 100 = transparente). */
    background?: string;
    backgroundTransparency?: number;
    /** Botões: fundo, texto e transparência do fundo. */
    buttonBackground?: string;
    buttonText?: string;
    buttonTransparency?: number;
    /** Botão ligado (ativo). */
    activeBackground?: string;
    activeText?: string;
    /** Borda dos botões. */
    borderColor?: string;
    borderWidth?: number;
    radius?: number;
}

/** Fundo e borda do visual (inclui a tabela). */
export interface FrameAppearance {
    background?: string;
    /** 0 = opaco, 100 = transparente. */
    backgroundTransparency?: number;
    /** Transparência do fundo da tabela (0–100). */
    tableTransparency?: number;
    borderColor?: string;
    borderWidth?: number;
    radius?: number;
}

export interface FinancialSpec {
    $schema: "financial-studio/v1";
    version: number;
    /** Ordem de exibição (ids de linhas nativas e criadas). */
    order: string[];
    rows: Record<string, RowDefinition>;
    calculatedColumns: CalculatedColumnDefinition[];
    columnStyles: Record<string, ColumnStyle>;
    microCharts: MicroChartConfig[];
    masterDetail: MasterDetailConfig;
    theme: SpecTheme;
    defaultFormat: NumberFormatSpec;
    /** Quantos níveis do plano de contas exibir (0 = todos, 1 = só Macro...). */
    maxLevel: number;
    /** Abrir o relatório com todas as contas recolhidas. */
    startCollapsed?: boolean;
    /** Provisões e valores modificados manualmente (marcados com *). */
    adjustments: Adjustment[];
    /** Alertas por regra: a célula que bate na regra fica marcada. */
    alerts?: AlertRule[];
    /** Observações em células de valor (aparecem ao passar o mouse). */
    notes: CellNote[];
    /** Cores pintadas em células específicas. */
    cellStyles?: CellPaint[];
    /**
     * Composição definida à mão de um total "(=)" que vem dos dados (tela de cálculo):
     * linhas que entram, com o sinal. Substitui a descoberta automática para essa linha.
     */
    totals?: Record<string, TotalComposition>;
}

export interface TotalComposition {
    sources: { id: string; sign: 1 | -1 }[];
}

export interface CellPaint {
    rowId: string;
    columnId: string;
    background?: string;
    color?: string;
    bold?: boolean;
}

export interface CellNote {
    rowId: string;
    columnId: string;
    text: string;
}

/** add = provisão (soma), set = substitui o valor, pct = ajusta em %. */
export type AdjustmentKind = "add" | "set" | "pct";

export interface Adjustment {
    id: string;
    rowId: string;
    columnId: string;
    kind: AdjustmentKind;
    value: number;
    note?: string;
    /** Cenário da simulação (ausente = Base, vale em todos). */
    scenario?: SimulationId;
}

/** Cenários de simulação: cada um soma os próprios ajustes por cima dos da Base. */
export type SimulationId = "opt" | "pes";
export const SIMULATIONS: { id: SimulationId; label: string }[] = [
    { id: "opt", label: "Otimista" },
    { id: "pes", label: "Pessimista" }
];

/** Projeção até dezembro: orçado, mesmo mês do ano anterior ou média dos últimos meses. */
export type ProjectionMode = "plan" | "lastYear" | "avg3" | "avg6" | "avg12";

/** lt/gt: valor abaixo/acima · avlt/avgt: peso sobre a receita (%) · var: mudança contra o mês anterior (%). */
export interface AlertRule {
    id: string;
    rowId: string;
    op: "lt" | "gt" | "avlt" | "avgt" | "var";
    value: number;
}

// ---------------------------------------------------------------------------
// Modelo processado (saída do matrixProcessor)
// ---------------------------------------------------------------------------

export type FormulaErrorCode =
    | "#REF!"
    | "#CIRC!"
    | "#DIV/0!"
    | "#VALUE!"
    | "#NAME?"
    | "#ERROR!";

export interface CellValue {
    /** Valor usado nos cálculos (já com inversão "calculation"). */
    raw: number | null;
    /** Valor exibido (com inversão "display"). */
    display: number | null;
    error?: FormulaErrorCode;
    text: string;
    color?: string;
    /** Valor com provisão/modificação manual (mostra *). */
    adjusted?: boolean;
    /** Valor original antes dos ajustes. */
    original?: number | null;
    /** Observação escrita na célula. */
    note?: string;
    /** Valor de texto vindo de uma medida que não é número (ex.: Status). */
    textValue?: string;
    /** Cor só desta célula (pintada no Studio). */
    background?: string;
    bold?: boolean;
    /** Variação dentro da faixa neutra (cinza, sem destaque). */
    neutral?: boolean;
    /** Linha secundária exibida abaixo do valor (%AV · %AH). */
    sub?: string;
    subColor?: string;
}

export interface ColumnModel {
    /** Coluna escondida com o mês anterior (medida "AH: valor do mês anterior"): só a AH usa. */
    prevAux?: boolean;
    id: string;
    code: string;
    label: string;
    kind: "data" | "calculated";
    /** Caminho dos cabeçalhos (super-cabeçalhos + rótulo). */
    path: string[];
    valueSourceIndex: number;
    formula?: string;
    baseColumnId?: string;
    style: ColumnStyle;
    microChart?: MicroChartConfig;
    /** Formato vindo da medida no modelo do Power BI. */
    measureFormat?: NumberFormatSpec;
    /** Coluna de subtotal/total vinda do Power BI. */
    isSubtotal?: boolean;
    /** Chave do período (sem o nível de medida), usada pelo seletor de período. */
    periodKey?: string;
    /** Quantos meses a coluna representa (ano agrupado = meses com dados; mês = 1). */
    monthCount?: number;
    /** Nota curta no cabeçalho (ex.: "jan–nov" num ano incompleto). */
    headerNote?: string;
    /** Mês projetado (não é realizado). */
    projected?: boolean;
    /** Nó da coluna no Power BI (drill-through por célula). */
    matrixNode?: powerbi.DataViewMatrixNode;
    /** Ano › Mês completos (drill-through por célula). */
    matrixNodes?: powerbi.DataViewMatrixNode[];
    /** Mês agrupado a partir de dias: um caminho por dia. */
    matrixNodeSets?: powerbi.DataViewMatrixNode[][];
    /** Coluna derivada gerada pelo visual (AV, AH ou total do período). */
    derived?: {
        type: "av" | "ah" | "yoy" | "total" | "dpl" | "dplp" | "dpy" | "dpyp";
        sourceId?: string;
        mode?: TotalColumnMode | "average";
        year?: number;
    };
    /** Cenário IBCS da medida: Realizado, Plano ou Ano anterior. */
    scenario?: "ac" | "pl" | "py";
    /** "Mostrar como" em %: a coluna passa a mostrar percentuais. */
    showAsPercent?: boolean;
}

export interface HeaderCell {
    label: string;
    colSpan: number;
    rowSpan: number;
    columnId?: string;
}

export interface ProcessedRow {
    id: string;
    kind: RowKind;
    code: string;
    label: string;
    nativeLabel?: string;
    depth: number;
    parentId?: string;
    hasChildren: boolean;
    hidden: boolean;
    formula?: string;
    style: Required<Pick<RowStyle, "preset" | "indent" | "bold" | "italic" | "signFlip">> & RowStyle;
    cells: CellValue[];
    selectionId?: ISelectionId;
    /** Nó da linha no Power BI (drill-through por célula). */
    matrixNode?: powerbi.DataViewMatrixNode;
    matrixNodes?: powerbi.DataViewMatrixNode[];
    /** Rótulo e valor original de cada nível de linha (layout tabular). */
    pathLabels?: string[];
    pathValues?: powerbi.PrimitiveValue[];
    hasValues: boolean;
    /** Preset vindo do campo rowStyleField do dataset. */
    datasetPreset?: RowStylePreset;
}

export interface ProcessedModel {
    /** Nome de cada medida (índice = valueSourceIndex). */
    measureNames?: string[];
    /** Colunas visíveis, na ordem exibida. */
    columns: ColumnModel[];
    /** Todas as colunas, inclusive ocultas (para o Studio e o motor). */
    allColumns: ColumnModel[];
    headerRows: HeaderCell[][];
    /** Nome do mês no cabeçalho (também usado na exportação). */
    monthLabel?: { style: "full" | "short" | "shortYear" | "number"; capitalize: boolean };
    headerPeriod?: "both" | "joined" | "month";
    rows: ProcessedRow[];
    rowLevelNames: string[];
    /** Campos de cada nível das colunas (diagnóstico). */
    columnLevelNames?: string[];
    isEmpty: boolean;
    warnings: string[];
    /** O Power BI não mandou os subtotais de linha: os grupos foram somados pelo visual. */
    rowSubtotalsMissing?: boolean;
    /** Períodos disponíveis para o seletor (ordem das colunas). */
    periods: PeriodInfo[];
    /** Com colunas por ano: os meses que o filtro oferece (ausente = os mesmos de periods). */
    filterPeriods?: PeriodInfo[];
    /** Agrupar colunas por Ano: "available" = há meses para agrupar; "grouped" = agrupado agora. */
    yearGroup?: "available" | "grouped";
    /** Anos fechados nas colunas (os demais por mês). */
    collapsedYears?: number[];
    /** Modo "Mostrar como" aplicado. */
    showAs?: ShowAs;
    /** Exibe a linha secundária (AV/AH abaixo do valor). */
    stacked: boolean;
    /** Existem provisões / valores modificados. */
    hasAdjustments?: boolean;
    /** Linha usada como 100% da AV (fallback: pediu Líquida e não achou, usou a Bruta). */
    avBase?: { id: string; label: string; basis: "net" | "gross" | "custom"; fallback?: boolean };
    /** Destacar as linhas de total "(=)" (a Matriz usa pelo nome). */
    highlightTotals?: boolean;
    /** Totalizadores "(=)" descobertos pelos números (recebem os ajustes). */
    totalizers?: { id: string; kind: "sum" | "running" | "lag"; sources: string[]; signs?: number[]; manual?: boolean }[];
    /** Quantas análises aparecem abaixo do valor (para alargar a coluna). */
    stackedCount?: number;
    /** Quantidade de níveis do plano de contas (antes do filtro de níveis). */
    levelCount: number;
}

// ---------------------------------------------------------------------------
// Valores padrão
// ---------------------------------------------------------------------------

export const DEFAULT_FORMAT: NumberFormatSpec = {
    type: "number",
    decimals: 0,
    negative: "parens"
};

export const DEFAULT_THEME: SpecTheme = {
    textColor: "#000000",
    backgroundColor: "#FFFFFF",
    headerBackground: "#FFFFFF",
    headerTextColor: "#6B6B6B",
    gridLineColor: "#EDEDED",
    accentColor: "#000000",
    kpiBackground: "#F6F6F6",
    fontSize: 12,
    density: "normal",
    showRowCodes: false,
    style: "minimal",
    negativeColor: "#C0392B",
    horizontalLines: "thin",
    verticalLines: false,
    columnWidth: 112,
    labelWidth: 280,
    headerUppercase: false,
    negativeStyle: "parens",
    negativeRed: true,
    blankStyle: "blank",
    fontFamily: "Segoe UI",
    valuePrefix: "",
    valueDecimals: -1
};

/** Paleta do tema "Minimalista" (é o padrão). */
export const MINIMAL_THEME: Partial<SpecTheme> = {};

/** Paleta do tema "Preto e branco" (cabeçalho escuro). */
export const BW_THEME: Partial<SpecTheme> = {
    headerBackground: "#000000",
    headerTextColor: "#FFFFFF",
    gridLineColor: "#D9D9D9",
    kpiBackground: "#EDEDED"
};

/** Paleta do tema "Cartão" (estilo SaaS: cantos arredondados, cabeçalho cinza-claro). */
export const CARD_THEME: Partial<SpecTheme> = {
    headerBackground: "#FAFAFA",
    headerTextColor: "#6B6D74",
    gridLineColor: "#F0F0F2",
    kpiBackground: "#F7F7F8",
    textColor: "#1F2024",
    accentColor: "#111111"
};

/** Paleta do tema "Demonstrativo" (estilo financial statement). */
export const STATEMENT_THEME: Partial<SpecTheme> = {
    textColor: "#273A76",
    backgroundColor: "#FFFFFF",
    headerBackground: "#FFFFFF",
    headerTextColor: "#5B6B8C",
    gridLineColor: "#E6EAF0",
    accentColor: "#05244F",
    kpiBackground: "#EAF0F7",
    negativeColor: "#C0392B"
};

export function createEmptySpec(): FinancialSpec {
    return {
        $schema: "financial-studio/v1",
        version: 1,
        order: [],
        rows: {},
        calculatedColumns: [],
        columnStyles: {},
        microCharts: [],
        masterDetail: { enabled: false, rowIds: [] },
        theme: { ...DEFAULT_THEME },
        defaultFormat: { ...DEFAULT_FORMAT },
        maxLevel: 0,
        adjustments: [],
        notes: []
    };
}

// ---------------------------------------------------------------------------
// Matriz simples: filtros, ordenação e gráficos
// ---------------------------------------------------------------------------

export type FilterOp = "gt" | "lt" | "between" | "eq" | "nonzero" | "top" | "bottom";

export interface ColumnFilter {
    op: FilterOp;
    a?: number;
    b?: number;
}

export interface SortState {
    columnId: string;
    dir: "asc" | "desc";
}

export type MatrixView = "table" | "chart" | "both";
export type MatrixChartType = "bar" | "column" | "line";

/** Gráfico do painel da Matriz. */
export type MatrixChartKind = "bar" | "column" | "line" | "area" | "donut" | "pie" | "kpi" | "cards";
export interface MatrixChartDef {
    id: string;
    type: MatrixChartKind;
    title?: string;
    /** Coluna de valor (número). */
    valueId?: string;
    /** Por: coluna de texto, ou "__period" (evolução pelos períodos). */
    byId?: string;
    /** Quantos itens (0 = todos). */
    top?: number;
    /** Tamanho no painel: largura (1, 2 ou 3 colunas) e altura (P, M, G). */
    w?: 1 | 2 | 3;
    h?: "s" | "m" | "l";
    /** Cartões: base do valor (último mês com dados, acumulado no ano ou total). */
    basis?: "last" | "ytd" | "total";
    /** Cartões: comparar com o mês anterior, o mesmo período do ano anterior, ambos ou nada. */
    compare?: "prev" | "py" | "both" | "none";
    /** Cartões: conta de custo (cair é bom: ▼ fica escuro e ▲ vermelho). */
    invert?: boolean;
    /** Cartões: minigráfico da evolução. */
    spark?: boolean;
}
export type MatrixChartLayout = "top" | "right" | "left" | "bottom" | "charts";
export interface MatrixChartTemplate {
    id: string;
    name: string;
    /** Usado quando a Matriz ainda não tem gráficos. */
    isDefault?: boolean;
    charts: MatrixChartDef[];
    layout: MatrixChartLayout;
}
export interface MatrixLayoutTemplate {
    id: string;
    name: string;
    cfg: Partial<MatrixConfig>;
}

// ---------------------------------------------------------------------------
// Matriz simples em formato de tabela (estilo SaaS)
// ---------------------------------------------------------------------------

export type MatrixColumnType =
    | "auto"
    | "text"
    | "id"
    | "number"
    | "currency"
    | "percent"
    | "badge"
    | "avatar"
    | "delta"
    | "progress"
    | "databar"
    | "sparkline"
    | "bullet"
    | "date";

export type FilterOperator =
    | "contains"
    | "notContains"
    | "is"
    | "isNot"
    | "isEmpty"
    | "isNotEmpty"
    | "in"
    | "notIn"
    | "eq"
    | "neq"
    | "gt"
    | "gte"
    | "lt"
    | "lte"
    | "between"
    | "before"
    | "after";

export interface FilterCondition {
    kind: "cond";
    id: string;
    columnId: string;
    op: FilterOperator;
    value?: string;
    value2?: string;
    values?: string[];
}

export interface FilterGroup {
    kind: "group";
    id: string;
    join: "and" | "or";
    items: (FilterCondition | FilterGroup)[];
}

/** Formatação condicional: se a condição bater, aplica a cor. */
export interface ConditionalRule {
    id: string;
    op: FilterOperator;
    value?: string;
    value2?: string;
    color?: string;
    background?: string;
    bold?: boolean;
}

export interface MatrixColumnConfig {
    type?: MatrixColumnType;
    label?: string;
    /** Ícone no cabeçalho: "svg:<nome>" (ícones do visual) ou um emoji / símbolo. */
    icon?: string;
    width?: number;
    align?: "left" | "center" | "right";
    pinned?: boolean;
    hidden?: boolean;
    decimals?: number;
    prefix?: string;
    suffix?: string;
    /** Selo: cor de cada valor (tom da paleta ou #hex). */
    badgeColors?: Record<string, string>;
    /** Data: normal, relativa (há 2 h) ou vermelha quando vencida. */
    dateMode?: "date" | "relative" | "overdue";
    /** Barra de progresso: valor que vale 100% (vazio = maior da coluna). */
    progressMax?: number;
    /** Bullet: meta vinda de outra coluna (ex.: Budget) ou de um valor fixo. */
    targetColumnId?: string;
    targetValue?: number;
    rules?: ConditionalRule[];
    /** Mapa de calor (cor de fundo pela intensidade do valor). */
    heatmap?: boolean;
    /** Ícones ▲ ▼ antes do número. */
    icons?: boolean;
    /** Cálculo da coluna na Matriz: % da coluna, % do grupo, acumulado ou ranking. */
    calc?: "pctCol" | "pctGroup" | "running" | "rank";
    /** Destaca valores fora do padrão da coluna (mais de 2 desvios da média). */
    outliers?: boolean;
}

/** Visão salva: aparece como chip com a contagem de linhas. */
export interface SavedView {
    id: string;
    name: string;
    filter?: FilterGroup;
    formula?: string;
}

export type MatrixDensity = "s" | "m" | "l";

export interface MatrixConfig {
    /** Tabela (níveis de linha viram colunas) ou árvore (layout anterior). */
    layout: "table" | "tree";
    title: string;
    showSubtitle: boolean;
    /** Linhas por página (0 = rolagem contínua). */
    pageSize: number;
    density: MatrixDensity;
    showCheckboxes: boolean;
    showExport: boolean;
    expandable: boolean;
    showTotalRow: boolean;
    /** Matriz = linhas agrupadas pelos níveis (com subtotais); Tabela = linhas soltas. */
    display?: "matrix" | "table" | "stepped";
    /** Desliga todos os gráficos da Matriz (painel, minigráficos, cartões). */
    showCharts?: boolean;
    /** Caixa de busca embaixo de cada cabeçalho. */
    columnSearch?: boolean;
    /** Subtotais nas linhas de grupo (Matriz). */
    groupSubtotals?: boolean;
    /** Como os subtotais dos grupos e a linha Total agregam: soma (padrão), média, mínimo, máximo, primeiro, último ou contagem. */
    subtotalAgg?: "sum" | "avg" | "min" | "max" | "first" | "last" | "count";
    /** Repete os rótulos dos grupos (ex.: Banco, Conta) em cada linha. */
    repeatLabels?: boolean;
    /** Paginação no rodapé (falso = todas as linhas, com rolagem, sem rodapé). */
    paging?: boolean;
    /** Bordas da tabela: mínimas (só cabeçalho e total), linhas (padrão) ou grade. */
    borders?: "minimal" | "rows" | "grid";
    /** Esconde linhas e colunas de número em que tudo é zero ou vazio. */
    hideZeros?: boolean;
    /** Quebra o texto das células em várias linhas (altura automática). */
    wrapText?: boolean;
    /** Coluna com o número da linha (1, 2, 3...). */
    rowNumbers?: boolean;
    /** Subtotal do grupo: na linha do grupo (topo) ou numa linha "Total ..." embaixo. */
    subtotalPos?: "top" | "bottom";
    /** Linha Total: no rodapé ou fixa no topo. */
    totalPos?: "bottom" | "top";
    /** Agrupar linhas por estas colunas (em ordem). Vazio/ausente = níveis do campo Linhas. */
    groupBy?: string[] | null;
    /** Gráfico de análise: ranking por dimensão ou evolução por período. */
    insight?: { kind?: "rank" | "trend"; valueId?: string; byId?: string };
    /** Gráficos criados pelos ícones (barras, rosca...). */
    charts?: MatrixChartDef[];
    /** Onde ficam os gráficos em relação à tabela. */
    chartLayout?: MatrixChartLayout;
    /** Modelos de gráfico salvos pelo usuário (como o "Salvar como modelo" do Excel). */
    chartTemplates?: MatrixChartTemplate[];
    /** Painel de gráficos minimizado (só a barra com o título). */
    chartsMinimized?: boolean;
    /** Painel em edição (ícones, layout, modelos). Falso = só os gráficos prontos. */
    chartsEditing?: boolean;
    /** Modelos da Matriz: configuração inteira salva com um nome. */
    layoutTemplates?: MatrixLayoutTemplate[];
    columns: Record<string, MatrixColumnConfig>;
    views: SavedView[];
    view: MatrixView;
    chartType: MatrixChartType;
    /** Coluna usada no gráfico (vazio = primeira coluna). */
    chartColumnId: string;
    /** Nível de linha mostrado no gráfico (0 = primeiro nível). */
    chartLevel: number;
    /** Quantos itens no gráfico. */
    chartTop: number;
    /** Gráficos dentro das colunas (barra, seta, tendência). */
    microCharts: MicroChartConfig[];
    /** Ordem das colunas arrastadas pelo usuário (ids). */
    columnOrder?: string[];
    /** Escala dos números: inteiro, mil ou milhões. */
    numberScale?: "none" | "thousands" | "millions";
    /** Top N + Outros (0 = desligado). */
    topN?: number;
}

export const DEFAULT_MATRIX_CONFIG: MatrixConfig = {
    layout: "table",
    title: "",
    showSubtitle: true,
    pageSize: 25,
    density: "m",
    showCheckboxes: true,
    showExport: true,
    expandable: true,
    showTotalRow: true,
    display: "matrix",
    showCharts: true,
    columnSearch: true,
    columns: {},
    views: [],
    view: "table",
    chartType: "bar",
    chartColumnId: "",
    chartLevel: 0,
    chartTop: 10,
    microCharts: []
};

// ---------------------------------------------------------------------------
// Painel de formatação dentro do Editar (abas, estilo Deneb)
// ---------------------------------------------------------------------------

export type SettingKind = "toggle" | "dropdown" | "color" | "number" | "text";

/** Uma opção do painel de formatação, como o Editar mostra. */
export interface SettingSlice {
    name: string;
    displayName: string;
    kind: SettingKind;
    value: string | number | boolean;
    items?: { value: string; displayName: string }[];
    min?: number;
    max?: number;
}

/** Um cartão do painel (vira uma aba no Editar). */
export interface SettingCard {
    /** objectName no capabilities.json. */
    name: string;
    displayName: string;
    slices: SettingSlice[];
}
