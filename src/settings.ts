/**
 * Painel de formatação nativo do Power BI.
 * Tema preto e branco por padrão, com opção "Demonstrativo" (financial statement).
 */

"use strict";

import powerbi from "powerbi-visuals-api";
import { BarButtons, MatrixUi } from "./types/barButtons";
import { BarColor, BarShape, PeriodButtonStyle, PeriodControl } from "./components/PeriodPicker";
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import {
    AnalysisOptions,
    ColumnOrder,
    OpenState,
    DEFAULT_THEME,
    GridDensity,
    HorizontalLines,
    BW_THEME,
    CARD_THEME,
    MINIMAL_THEME,
    STATEMENT_THEME,
    SpecTheme,
    StatementType,
    ThemeStyle,
    TotalColumnMode,
    TotalsPosition,
    AverageBase,
    ScenarioOptions,
    ShowAs,
    SettingCard,
    SettingSlice,
    VisualMode
} from "./types/financialTypes";

import FormattingSettingsCard = formattingSettings.SimpleCard;
import FormattingSettingsSlice = formattingSettings.Slice;
import FormattingSettingsModel = formattingSettings.Model;

const DENSITY_ITEMS: powerbi.IEnumMember[] = [
    { value: "compact", displayName: "Compacta" },
    { value: "normal", displayName: "Normal" },
    { value: "comfortable", displayName: "Confortável" }
];

const TYPE_ITEMS: powerbi.IEnumMember[] = [
    { value: "dre", displayName: "Financeiro (DRE / DFC)" },
    { value: "balance", displayName: "Balanço Patrimonial" },
    { value: "matrix", displayName: "Matriz simples" }
];

const THEME_ITEMS: powerbi.IEnumMember[] = [
    { value: "minimal", displayName: "Minimalista" },
    { value: "bw", displayName: "Preto e branco (cabeçalho escuro)" },
    { value: "statement", displayName: "Demonstrativo (financial statement)" },
    { value: "card", displayName: "Cartão (cantos arredondados)" }
];

const HLINES_ITEMS: powerbi.IEnumMember[] = [
    { value: "thin", displayName: "Finas" },
    { value: "zebra", displayName: "Zebrado" },
    { value: "none", displayName: "Sem linhas" }
];

const OPEN_ITEMS: powerbi.IEnumMember[] = [
    { value: "collapsed", displayName: "Tudo fechado" },
    { value: "expanded", displayName: "Tudo aberto" },
    { value: "level2", displayName: "Aberto até o 2º nível" },
    { value: "level3", displayName: "Aberto até o 3º nível" }
];

const DEC_ITEMS: powerbi.IEnumMember[] = [
    { value: "-1", displayName: "Padrão" },
    { value: "0", displayName: "0 (1.234)" },
    { value: "1", displayName: "1 (1.234,5)" },
    { value: "2", displayName: "2 (1.234,56)" },
    { value: "3", displayName: "3" },
    { value: "4", displayName: "4" }
];

const BVIEW_ITEMS: powerbi.IEnumMember[] = [
    { value: "sides", displayName: "Lado a lado (Ativo | Passivo)" },
    { value: "table", displayName: "Tabela por mês" }
];

const PCONTROL_ITEMS: powerbi.IEnumMember[] = [
    { value: "buttons", displayName: "Botões" },
    { value: "dropdown", displayName: "Lista suspensa" },
    { value: "calendar", displayName: "Calendário" },
    { value: "range", displayName: "Intervalo (De … até)" },
    { value: "text", displayName: "Texto (digitar o período)" }
];

const PSTYLE_ITEMS: powerbi.IEnumMember[] = [
    { value: "segmented", displayName: "Agrupados" },
    { value: "pills", displayName: "Arredondados" },
    { value: "underline", displayName: "Sublinhado" },
    { value: "pwr", displayName: "Azul PWR" },
    { value: "orange", displayName: "Laranja PWR" },
    { value: "soft", displayName: "Suave (bandeja)" },
    { value: "outline", displayName: "Contorno" },
    { value: "tabs", displayName: "Abas" },
    { value: "minimal", displayName: "Só texto" },
    { value: "dark", displayName: "Barra escura" }
];

const PCOLOR_ITEMS: powerbi.IEnumMember[] = [
    { value: "bw", displayName: "Preto e branco" },
    { value: "navy", displayName: "Azul PWR" },
    { value: "orange", displayName: "Laranja PWR" },
    { value: "dark", displayName: "Barra escura (azul)" }
];

const PSHAPE_ITEMS: powerbi.IEnumMember[] = [
    { value: "square", displayName: "Quadrados agrupados" },
    { value: "squares", displayName: "Quadrados soltos" },
    { value: "round", displayName: "Redondos (pílulas)" },
    { value: "roundgroup", displayName: "Redondos agrupados" },
    { value: "outline", displayName: "Contorno" },
    { value: "tray", displayName: "Bandeja" },
    { value: "tabs", displayName: "Abas" },
    { value: "underline", displayName: "Sublinhado" },
    { value: "text", displayName: "Só texto" }
];

const TPOS_ITEMS: powerbi.IEnumMember[] = [
    { value: "end", displayName: "Só no final (geral)" },
    { value: "year", displayName: "No fim de cada ano" },
    { value: "both", displayName: "Cada ano + geral no final" }
];

const ABASE_ITEMS: powerbi.IEnumMember[] = [
    { value: "months", displayName: "Meses com dados" },
    { value: "columns", displayName: "Colunas exibidas" }
];

const SHOWAS_ITEMS: powerbi.IEnumMember[] = [
    { value: "value", displayName: "Valor" },
    { value: "pctTotal", displayName: "% do total geral" },
    { value: "pctCol", displayName: "% da coluna" },
    { value: "pctRow", displayName: "% da linha" },
    { value: "pctParent", displayName: "% do grupo (linha-pai)" },
    { value: "ytd", displayName: "Acumulado no ano (YTD)" },
    { value: "mm3", displayName: "Média móvel 3 meses" }
];

const BLANK_ITEMS: powerbi.IEnumMember[] = [
    { value: "blank", displayName: "Em branco" },
    { value: "dash", displayName: "Traço (-)" },
    { value: "zero", displayName: "Zero (0)" }
];

const NEG_ITEMS: powerbi.IEnumMember[] = [
    { value: "parens", displayName: "Entre parênteses (1.234)" },
    { value: "minus", displayName: "Com sinal -1.234" }
];

const ORDER_ITEMS: powerbi.IEnumMember[] = [
    { value: "yearsDesc", displayName: "Ano mais recente primeiro (meses jan → dez)" },
    { value: "allDesc", displayName: "Mais recente primeiro (anos e meses)" },
    { value: "chrono", displayName: "Cronológica (mais antigo primeiro)" }
];

const HEADER_PERIOD_ITEMS: powerbi.IEnumMember[] = [
    { value: "both", displayName: "Ano em cima, mês embaixo" },
    { value: "joined", displayName: "Mês e ano juntos (jan/26)" },
    { value: "month", displayName: "Só o mês" }
];

const MONTH_LABEL_ITEMS: powerbi.IEnumMember[] = [
    { value: "full", displayName: "Nome completo (janeiro)" },
    { value: "short", displayName: "3 letras (jan)" },
    { value: "shortYear", displayName: "3 letras com ano (jan/26)" },
    { value: "number", displayName: "Número (01)" }
];

const TOTAL_ITEMS: powerbi.IEnumMember[] = [
    { value: "auto", displayName: "Automático pelo tipo" },
    { value: "none", displayName: "Não exibir" },
    { value: "sum", displayName: "Soma do período (DRE / DFC)" },
    { value: "last", displayName: "Último período (Balanço)" }
];

const AH_ITEMS: powerbi.IEnumMember[] = [
    { value: "previous", displayName: "Período anterior" },
    { value: "yoy", displayName: "Mesmo período do ano anterior (YoY)" }
];

const AVBASIS_ITEMS: powerbi.IEnumMember[] = [
    { value: "net", displayName: "Receita Líquida" },
    { value: "gross", displayName: "Receita Bruta" }
];

const DISPLAY_ITEMS: powerbi.IEnumMember[] = [
    { value: "columns", displayName: "Ao lado de cada coluna" },
    { value: "below", displayName: "Abaixo do valor" }
];

/** "R$" vira "R$ " (com espaço); vazio = sem prefixo. */
function prefixText(v: string): string {
    const t = v.replace(/\s+$/, "");
    return t ? `${t} ` : "";
}

function pick(items: powerbi.IEnumMember[], value: powerbi.IEnumMember | undefined, fallback: string): string {
    const v = String(value?.value ?? fallback);
    return items.some(i => i.value === v) ? v : fallback;
}

/** Cartão "Editar tabela": abre a tela de edição pelo painel de formatação. */
class EditorCardSettings extends FormattingSettingsCard {
    openEditor = new formattingSettings.ToggleSwitch({
        name: "openEditor",
        displayName: "Abrir tela de edição",
        value: false
    });

    editButton = new formattingSettings.ToggleSwitch({
        name: "editButton",
        displayName: "Botão Editar flutuante no visual",
        value: false
    });

    dataInfo = new formattingSettings.ToggleSwitch({
        name: "dataInfo",
        displayName: "Mostrar \"Dados recebidos\"",
        value: true
    });

    name: string = "editor";
    displayName: string = "Editar tabela";
    slices: Array<FormattingSettingsSlice> = [this.openEditor, this.editButton, this.dataInfo];
}

class LayoutCardSettings extends FormattingSettingsCard {
    statementType = new formattingSettings.ItemDropdown({
        name: "statementType",
        displayName: "Tipo de tabela",
        items: TYPE_ITEMS,
        value: TYPE_ITEMS[0]
    });

    codeHierarchy = new formattingSettings.ToggleSwitch({
        name: "codeHierarchy",
        displayName: "Níveis pelo código da conta (1 › 1.1 › 1.1.01)",
        value: false
    });

    codeInLabel = new formattingSettings.ToggleSwitch({
        name: "codeInLabel",
        displayName: "Mostrar o código no nome da conta",
        value: true
    });

    expandLevel = new formattingSettings.NumUpDown({
        name: "expandLevel",
        displayName: "Níveis abertos (legado)",
        value: 0
    });

    pageFilter = new formattingSettings.ToggleSwitch({
        name: "pageFilter",
        displayName: "Filtro de período vale para a página toda",
        value: false
    });

    rememberView = new formattingSettings.ToggleSwitch({
        name: "rememberView",
        displayName: "Lembrar a tela como eu deixei",
        value: true
    });

    openState = new formattingSettings.ItemDropdown({
        name: "openState",
        displayName: "Ao abrir o relatório",
        items: OPEN_ITEMS,
        value: OPEN_ITEMS[0]
    });

    groupYears = new formattingSettings.ToggleSwitch({
        name: "groupYears",
        displayName: "Abrir com colunas por Ano",
        value: false
    });

    yearsDescending = new formattingSettings.ToggleSwitch({
        name: "yearsDescending",
        displayName: "Anos do mais recente para o mais antigo",
        value: true
    });

    columnOrder = new formattingSettings.ItemDropdown({
        name: "columnOrder",
        displayName: "Ordem dos períodos",
        items: ORDER_ITEMS,
        value: ORDER_ITEMS[0]
    });

    headerPeriod = new formattingSettings.ItemDropdown({
        name: "headerPeriod",
        displayName: "Ano e mês no cabeçalho (Financeiro)",
        items: HEADER_PERIOD_ITEMS,
        value: HEADER_PERIOD_ITEMS[0]
    });

    monthLabel = new formattingSettings.ItemDropdown({
        name: "monthLabel",
        displayName: "Nome do mês nas colunas",
        items: MONTH_LABEL_ITEMS,
        value: MONTH_LABEL_ITEMS[0]
    });

    monthCapital = new formattingSettings.ToggleSwitch({
        name: "monthCapital",
        displayName: "Mês com inicial maiúscula (Janeiro / Jan)",
        value: false
    });

    periodPicker = new formattingSettings.ToggleSwitch({
        name: "periodPicker",
        displayName: "Filtro de Ano e Mês (pela Data)",
        value: true
    });

    showCharts = new formattingSettings.ToggleSwitch({
        name: "showCharts",
        displayName: "Gráficos (minigráficos e painel de gráfico)",
        value: true
    });

    balanceView = new formattingSettings.ItemDropdown({
        name: "balanceView",
        displayName: "Balanço: formato",
        items: BVIEW_ITEMS,
        value: BVIEW_ITEMS[0]
    });

    balanceKpis = new formattingSettings.ToggleSwitch({
        name: "balanceKpis",
        displayName: "Balanço: indicadores de liquidez",
        value: true
    });

    periodControl = new formattingSettings.ItemDropdown({
        name: "periodControl",
        displayName: "Filtro: formato",
        items: PCONTROL_ITEMS,
        value: PCONTROL_ITEMS[0]
    });

    /** Estilo antigo (lista única): só lido para converter relatórios antigos. */
    periodStyle = new formattingSettings.ItemDropdown({
        name: "periodStyle",
        displayName: "Estilo (antigo)",
        items: PSTYLE_ITEMS,
        value: PSTYLE_ITEMS[0],
        visible: false
    });

    periodColor = new formattingSettings.ItemDropdown({
        name: "periodColor",
        displayName: "Barra de cima: cores",
        items: PCOLOR_ITEMS,
        value: PCOLOR_ITEMS[0]
    });

    periodShape = new formattingSettings.ItemDropdown({
        name: "periodShape",
        displayName: "Barra de cima: formato dos botões",
        items: PSHAPE_ITEMS,
        value: PSHAPE_ITEMS[0]
    });

    barCollapsed = new formattingSettings.ToggleSwitch({
        name: "barCollapsed",
        displayName: "Barra de cima: começar minimizada",
        value: false
    });

    periodPresets = new formattingSettings.ToggleSwitch({
        name: "periodPresets",
        displayName: "Atalhos (ano atual, mês passado, trimestre...)",
        value: true
    });

    name: string = "layout";
    displayName: string = "Tipo de tabela";
    slices: Array<FormattingSettingsSlice> = [
        this.statementType,
        this.codeHierarchy,
        this.codeInLabel,
        this.rememberView,
        this.openState,
        this.groupYears,
        this.columnOrder,
        this.headerPeriod,
        this.monthLabel,
        this.monthCapital,
        this.periodPicker,
        this.pageFilter,
        this.showCharts,
        this.balanceView,
        this.balanceKpis,
        this.periodControl,
        this.periodColor,
        this.periodShape,
        this.periodPresets,
        this.barCollapsed
    ];
}

class TotalsCardSettings extends FormattingSettingsCard {
    matrixSkipTotals = new formattingSettings.ToggleSwitch({
        name: "matrixSkipTotals",
        displayName: "Matriz: Total não soma as linhas (=)",
        value: true
    });

    highlightTotals = new formattingSettings.ToggleSwitch({
        name: "highlightTotals",
        displayName: "Destacar linhas de total (=)",
        value: true
    });

    showGrandTotal = new formattingSettings.ToggleSwitch({
        name: "showGrandTotal",
        displayName: "Linha Total (total geral)",
        value: false
    });

    showColumnSubtotals = new formattingSettings.ToggleSwitch({
        name: "showColumnSubtotals",
        displayName: "Colunas de total do Power BI (ex.: Total do ano)",
        value: false
    });

    totalColumn = new formattingSettings.ItemDropdown({
        name: "totalColumn",
        displayName: "Coluna Total (total da linha)",
        items: TOTAL_ITEMS,
        value: TOTAL_ITEMS[0]
    });

    averageColumn = new formattingSettings.ToggleSwitch({
        name: "averageColumn",
        displayName: "Coluna Média (média dos períodos)",
        value: false
    });

    totalsPosition = new formattingSettings.ItemDropdown({
        name: "totalsPosition",
        displayName: "Total e Média: onde ficam",
        items: TPOS_ITEMS,
        value: TPOS_ITEMS[2]
    });

    averageBase = new formattingSettings.ItemDropdown({
        name: "averageBase",
        displayName: "Média: dividir por",
        items: ABASE_ITEMS,
        value: ABASE_ITEMS[0]
    });

    name: string = "totals";
    displayName: string = "Totais";
    slices: Array<FormattingSettingsSlice> = [
        this.highlightTotals,
        this.matrixSkipTotals,
        this.showGrandTotal,
        this.showColumnSubtotals,
        this.totalColumn,
        this.averageColumn,
        this.totalsPosition,
        this.averageBase
    ];
}

class AnalysisCardSettings extends FormattingSettingsCard {
    vertical = new formattingSettings.ToggleSwitch({ name: "vertical", displayName: "Análise vertical (%AV)", value: false });

    verticalBasis = new formattingSettings.ItemDropdown({
        name: "verticalBasis",
        displayName: "AV sobre",
        items: AVBASIS_ITEMS,
        value: AVBASIS_ITEMS[0]
    });

    verticalBase = new formattingSettings.TextInput({
        name: "verticalBase",
        displayName: "AV: outra linha base (opcional)",
        value: "",
        placeholder: "vazio = receita escolhida acima"
    });

    horizontal = new formattingSettings.ToggleSwitch({ name: "horizontal", displayName: "AH % (vs. período anterior)", value: false });

    yoy = new formattingSettings.ToggleSwitch({ name: "yoy", displayName: "YoY % (vs. mesmo mês do ano anterior)", value: false });

    horizontalMode = new formattingSettings.ItemDropdown({
        name: "horizontalMode",
        displayName: "Comparar com",
        items: AH_ITEMS,
        value: AH_ITEMS[0]
    });

    display = new formattingSettings.ItemDropdown({
        name: "display",
        displayName: "Exibir",
        items: DISPLAY_ITEMS,
        value: DISPLAY_ITEMS[0]
    });

    decimals = new formattingSettings.NumUpDown({ name: "decimals", displayName: "Casas decimais (%)", value: 1 });

    sameMonths = new formattingSettings.ToggleSwitch({
        name: "sameMonths",
        displayName: "Colunas por ano: AH / YoY com os mesmos meses",
        value: true
    });

    showAs = new formattingSettings.ItemDropdown({ name: "showAs", displayName: "Mostrar valores como", items: SHOWAS_ITEMS, value: SHOWAS_ITEMS[0] });

    showAsPicker = new formattingSettings.ToggleSwitch({
        name: "showAsPicker",
        displayName: "Seletor \"Mostrar\" na tabela (para quem vê o relatório)",
        value: true
    });
    showAsYtd = new formattingSettings.ToggleSwitch({ name: "showAsYtd", displayName: "Opção: Acumulado (YTD)", value: true });
    showAsPctTotal = new formattingSettings.ToggleSwitch({ name: "showAsPctTotal", displayName: "Opção: % do total", value: false });
    showAsPctCol = new formattingSettings.ToggleSwitch({ name: "showAsPctCol", displayName: "Opção: % da coluna", value: false });
    showAsPctRow = new formattingSettings.ToggleSwitch({ name: "showAsPctRow", displayName: "Opção: % da linha", value: false });
    showAsPctParent = new formattingSettings.ToggleSwitch({ name: "showAsPctParent", displayName: "Opção: % do grupo", value: false });
    showAsMm3 = new formattingSettings.ToggleSwitch({ name: "showAsMm3", displayName: "Opção: Média móvel 3m", value: false });

    cardAccounts = new formattingSettings.TextInput({ name: "cardAccounts", displayName: "Cartões: contas (separe com ; vazio = automático)", value: "", placeholder: "Receita Líquida; EBITDA" });

    neutralBand = new formattingSettings.NumUpDown({
        name: "neutralBand",
        displayName: "Faixa neutra das variações (± %, 0 = desligada)",
        value: 0
    });

    boldAnalysis = new formattingSettings.ToggleSwitch({
        name: "boldAnalysis",
        displayName: "Linha em negrito: AV / AH / YoY também",
        value: true
    });

    toggles = new formattingSettings.ToggleSwitch({
        name: "toggles",
        displayName: "Botões AV / AH / YoY na tabela (para quem vê o relatório)",
        value: true
    });

    name: string = "analysis";
    displayName: string = "Análises AV/AH/YoY";
    slices: Array<FormattingSettingsSlice> = [
        this.vertical,
        this.verticalBasis,
        this.verticalBase,
        this.horizontal,
        this.yoy,
        this.horizontalMode,
        this.display,
        this.decimals,
        this.sameMonths,
        this.showAs,
        this.showAsPicker,
        this.showAsYtd,
        this.showAsPctTotal,
        this.showAsPctCol,
        this.showAsPctRow,
        this.showAsPctParent,
        this.showAsMm3,
        this.cardAccounts,
        this.neutralBand,
        this.boldAnalysis,
        this.toggles
    ];
}

class GridCardSettings extends FormattingSettingsCard {
    themeStyle = new formattingSettings.ItemDropdown({
        name: "themeStyle",
        displayName: "Tema",
        items: THEME_ITEMS,
        value: THEME_ITEMS[0]
    });

    fontFamily = new formattingSettings.FontPicker({ name: "fontFamily", displayName: "Fonte", value: DEFAULT_THEME.fontFamily });

    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Tamanho da fonte", value: DEFAULT_THEME.fontSize });

    density = new formattingSettings.ItemDropdown({ name: "density", displayName: "Densidade", items: DENSITY_ITEMS, value: DENSITY_ITEMS[1] });

    showRowCodes = new formattingSettings.ToggleSwitch({
        name: "showRowCodes",
        displayName: "Exibir códigos (R1, R2...)",
        value: DEFAULT_THEME.showRowCodes
    });

    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Cor do texto", value: { value: DEFAULT_THEME.textColor } });
    backgroundColor = new formattingSettings.ColorPicker({ name: "backgroundColor", displayName: "Cor de fundo", value: { value: DEFAULT_THEME.backgroundColor } });
    headerBackground = new formattingSettings.ColorPicker({ name: "headerBackground", displayName: "Cabeçalho: fundo", value: { value: DEFAULT_THEME.headerBackground } });
    headerTextColor = new formattingSettings.ColorPicker({ name: "headerTextColor", displayName: "Cabeçalho: texto", value: { value: DEFAULT_THEME.headerTextColor } });
    gridLineColor = new formattingSettings.ColorPicker({ name: "gridLineColor", displayName: "Linhas de grade", value: { value: DEFAULT_THEME.gridLineColor } });
    kpiBackground = new formattingSettings.ColorPicker({ name: "kpiBackground", displayName: "Fundo das linhas KPI", value: { value: DEFAULT_THEME.kpiBackground } });
    accentColor = new formattingSettings.ColorPicker({ name: "accentColor", displayName: "Cor de destaque (faixas de total)", value: { value: DEFAULT_THEME.accentColor } });
    valuePrefix = new formattingSettings.TextInput({ name: "valuePrefix", displayName: "Prefixo dos valores (ex.: R$)", value: "", placeholder: "R$" });
    valueDecimals = new formattingSettings.ItemDropdown({ name: "valueDecimals", displayName: "Casas decimais dos valores", items: DEC_ITEMS, value: DEC_ITEMS[0] });
    negativeStyle = new formattingSettings.ItemDropdown({ name: "negativeStyle", displayName: "Negativos", items: NEG_ITEMS, value: NEG_ITEMS[0] });
    blankStyle = new formattingSettings.ItemDropdown({ name: "blankStyle", displayName: "Valores vazios", items: BLANK_ITEMS, value: BLANK_ITEMS[0] });
    negativeRed = new formattingSettings.ToggleSwitch({ name: "negativeRed", displayName: "Negativos em vermelho", value: true });
    negativeColor = new formattingSettings.ColorPicker({ name: "negativeColor", displayName: "Cor dos negativos", value: { value: DEFAULT_THEME.negativeColor } });
    horizontalLines = new formattingSettings.ItemDropdown({ name: "horizontalLines", displayName: "Linhas horizontais", items: HLINES_ITEMS, value: HLINES_ITEMS[0] });
    verticalLines = new formattingSettings.ToggleSwitch({ name: "verticalLines", displayName: "Linhas verticais", value: false });
    columnWidth = new formattingSettings.NumUpDown({ name: "columnWidth", displayName: "Largura das colunas (px)", value: DEFAULT_THEME.columnWidth });
    labelWidth = new formattingSettings.NumUpDown({ name: "labelWidth", displayName: "Largura da coluna de contas (px)", value: DEFAULT_THEME.labelWidth });
    headerUppercase = new formattingSettings.ToggleSwitch({ name: "headerUppercase", displayName: "Cabeçalho em caixa alta", value: false });

    name: string = "grid";
    displayName: string = "Grade financeira";
    slices: Array<FormattingSettingsSlice> = [
        this.themeStyle,
        this.fontFamily,
        this.fontSize,
        this.density,
        this.horizontalLines,
        this.verticalLines,
        this.columnWidth,
        this.labelWidth,
        this.headerUppercase,
        this.showRowCodes,
        this.textColor,
        this.backgroundColor,
        this.headerBackground,
        this.headerTextColor,
        this.gridLineColor,
        this.kpiBackground,
        this.accentColor,
        this.valuePrefix,
        this.valueDecimals,
        this.negativeStyle,
        this.blankStyle,
        this.negativeRed,
        this.negativeColor
    ];
}

class SubTotalsCardSettings extends FormattingSettingsCard {
    rowSubtotals = new formattingSettings.ToggleSwitch({ name: "rowSubtotals", displayName: "Subtotais de linha (consulta)", value: true });
    columnSubtotals = new formattingSettings.ToggleSwitch({ name: "columnSubtotals", displayName: "Subtotais de coluna (consulta)", value: false });

    name: string = "subTotals";
    displayName: string = "Subtotais";
    slices: Array<FormattingSettingsSlice> = [this.rowSubtotals, this.columnSubtotals];
}

class ScenarioCardSettings extends FormattingSettingsCard {
    ac = new formattingSettings.TextInput({ name: "ac", displayName: "Medida do Realizado (AC)", value: "", placeholder: "ex.: Realizado (vazio = desligado)" });
    pl = new formattingSettings.TextInput({ name: "pl", displayName: "Medida do Orçado / Plano (PL)", value: "", placeholder: "ex.: Orçado" });
    py = new formattingSettings.ToggleSwitch({ name: "py", displayName: "Comparar com o ano anterior (ΔPY)", value: false });
    showAbs = new formattingSettings.ToggleSwitch({ name: "showAbs", displayName: "Mostrar diferença em valor", value: true });
    showPct = new formattingSettings.ToggleSwitch({ name: "showPct", displayName: "Mostrar diferença em %", value: true });
    name: string = "scenarios";
    displayName: string = "Cenários";
    slices: Array<FormattingSettingsSlice> = [this.ac, this.pl, this.py, this.showAbs, this.showPct];
}

class ButtonsCardSettings extends FormattingSettingsCard {
    tableOnly = new formattingSettings.ToggleSwitch({ name: "tableOnly", displayName: "Só a tabela (esconder toda a barra)", value: false });
    viewerCustomize = new formattingSettings.ToggleSwitch({ name: "viewerCustomize", displayName: "Leitores podem personalizar (relatório publicado)", value: true });
    views = new formattingSettings.ToggleSwitch({ name: "views", displayName: "☰ Visões salvas", value: true });
    years = new formattingSettings.ToggleSwitch({ name: "years", displayName: "Ano", value: true });
    months = new formattingSettings.ToggleSwitch({ name: "months", displayName: "Meses (Jan … Dez)", value: true });
    periodMenu = new formattingSettings.ToggleSwitch({ name: "periodMenu", displayName: "Período ▾ (atalhos)", value: true });
    rows = new formattingSettings.ToggleSwitch({ name: "rows", displayName: "Linhas: Expandir / Recolher", value: true });
    columns = new formattingSettings.ToggleSwitch({ name: "columns", displayName: "Colunas: Mês / Ano", value: true });
    total = new formattingSettings.ToggleSwitch({ name: "total", displayName: "Σ Total", value: true });
    average = new formattingSettings.ToggleSwitch({ name: "average", displayName: "x̄ Média", value: true });
    position = new formattingSettings.ToggleSwitch({ name: "position", displayName: "Geral / Por ano / Ambos", value: true });
    av = new formattingSettings.ToggleSwitch({ name: "av", displayName: "AV %", value: true });
    ah = new formattingSettings.ToggleSwitch({ name: "ah", displayName: "AH %", value: true });
    yoy = new formattingSettings.ToggleSwitch({ name: "yoy", displayName: "YoY %", value: true });
    showAs = new formattingSettings.ToggleSwitch({ name: "showAs", displayName: "Valor / Acumulado", value: true });
    exportBtn = new formattingSettings.ToggleSwitch({ name: "exportBtn", displayName: "⤓ Excel (exportar)", value: true });
    adjustments = new formattingSettings.ToggleSwitch({ name: "adjustments", displayName: "✱ Com / Sem ajustes", value: true });
    insights = new formattingSettings.ToggleSwitch({ name: "insights", displayName: "Análise ▾ (cartões, cascata, ponte, comparar...)", value: true });
    accounts = new formattingSettings.ToggleSwitch({ name: "accounts", displayName: "⌕ Contas (buscar, esconder zeradas)", value: true });
    balanceToggle = new formattingSettings.ToggleSwitch({ name: "balanceToggle", displayName: "Balanço: Consolidado / Mês a mês", value: true });
    save = new formattingSettings.ToggleSwitch({ name: "save", displayName: "✓ Botão \"Salvar como padrão\" (desligado = não aparece)", value: false });
    name: string = "buttons";
    displayName: string = "Botões da barra";
    slices: Array<FormattingSettingsSlice> = [this.tableOnly, this.viewerCustomize, this.views, this.years, this.months, this.periodMenu, this.rows, this.columns, this.total, this.average, this.position, this.av, this.ah, this.yoy, this.showAs, this.insights, this.accounts, this.exportBtn, this.adjustments, this.balanceToggle, this.save];
}

class MatrixLookCardSettings extends FormattingSettingsCard {
    negativeStyle = new formattingSettings.ItemDropdown({ name: "negativeStyle", displayName: "Negativos", items: NEG_ITEMS, value: NEG_ITEMS[1] });
    negativeRed = new formattingSettings.ToggleSwitch({ name: "negativeRed", displayName: "Negativos em vermelho", value: true });
    negativeColor = new formattingSettings.ColorPicker({ name: "negativeColor", displayName: "Cor dos negativos", value: { value: "#C0392B" } });
    name: string = "matrixLook";
    displayName: string = "Matriz: números";
    slices: Array<FormattingSettingsSlice> = [this.negativeStyle, this.negativeRed, this.negativeColor];
}

const FIRSTH_ITEMS: powerbi.IEnumMember[] = [
    { value: "levels", displayName: "Níveis (Macro › Linha › Conta)" },
    { value: "last", displayName: "Só o último nível" },
    { value: "custom", displayName: "Texto próprio" },
    { value: "none", displayName: "Vazio" }
];

class MatrixUiCardSettings extends FormattingSettingsCard {
    tableOnly = new formattingSettings.ToggleSwitch({ name: "tableOnly", displayName: "Só a tabela (esconder barra, abas e rodapé)", value: false });
    footer = new formattingSettings.ToggleSwitch({ name: "footer", displayName: "Rodapé com paginação", value: true });
    viewerCustomize = new formattingSettings.ToggleSwitch({ name: "viewerCustomize", displayName: "Leitores podem personalizar (relatório publicado)", value: true });
    tabs = new formattingSettings.ToggleSwitch({ name: "tabs", displayName: "Botões Matriz / Tabela / Degraus", value: true });
    search = new formattingSettings.ToggleSwitch({ name: "search", displayName: "Buscar em tudo", value: true });
    find = new formattingSettings.ToggleSwitch({ name: "find", displayName: "⌕ Localizar", value: true });
    filter = new formattingSettings.ToggleSwitch({ name: "filter", displayName: "⚲ Filtro", value: true });
    totals = new formattingSettings.ToggleSwitch({ name: "totals", displayName: "Σ Totais", value: true });
    columns = new formattingSettings.ToggleSwitch({ name: "columns", displayName: "☷ Campos (colunas e agrupamento)", value: true });
    chart = new formattingSettings.ToggleSwitch({ name: "chart", displayName: "Gráfico", value: true });
    gear = new formattingSettings.ToggleSwitch({ name: "gear", displayName: "⚙ Opções", value: true });
    groupBar = new formattingSettings.ToggleSwitch({ name: "groupBar", displayName: "Faixa \"Agrupado por\"", value: true });
    colSearch = new formattingSettings.ToggleSwitch({ name: "colSearch", displayName: "Busca embaixo de cada cabeçalho", value: true });
    subtitle = new formattingSettings.ToggleSwitch({ name: "subtitle", displayName: "Subtítulo (nº de linhas e total)", value: true });
    firstHeader = new formattingSettings.ItemDropdown({ name: "firstHeader", displayName: "Cabeçalho da 1ª coluna", items: FIRSTH_ITEMS, value: FIRSTH_ITEMS[0] });
    headerText = new formattingSettings.TextInput({ name: "headerText", displayName: "Texto do cabeçalho (Texto próprio)", value: "", placeholder: "ex.: Banco / Conta" });
    name: string = "matrixUi";
    displayName: string = "Matriz: barra";
    slices: Array<FormattingSettingsSlice> = [this.tableOnly, this.footer, this.viewerCustomize, this.tabs, this.search, this.find, this.filter, this.totals, this.columns, this.chart, this.gear, this.groupBar, this.colSearch, this.subtitle, this.firstHeader, this.headerText];
}

export class VisualFormattingSettingsModel extends FormattingSettingsModel {
    editor = new EditorCardSettings();
    layout = new LayoutCardSettings();
    totals = new TotalsCardSettings();
    analysis = new AnalysisCardSettings();
    grid = new GridCardSettings();
    subTotals = new SubTotalsCardSettings();
    scenarios = new ScenarioCardSettings();
    buttons = new ButtonsCardSettings();
    matrixLook = new MatrixLookCardSettings();
    matrixUi = new MatrixUiCardSettings();
    cards = [this.editor, this.layout, this.buttons, this.totals, this.analysis, this.scenarios, this.grid, this.matrixLook, this.matrixUi, this.subTotals];

    /** Barra e cabeçalho da Matriz. */
    public get matrixUiOptions(): MatrixUi {
        const u = this.matrixUi;
        const on = (t: formattingSettings.ToggleSwitch): boolean => t.value !== false;
        return {
            tableOnly: u.tableOnly.value === true,
            footer: on(u.footer),
            viewerCustomize: on(u.viewerCustomize),
            tabs: on(u.tabs),
            search: on(u.search),
            find: on(u.find),
            filter: on(u.filter),
            totals: on(u.totals),
            columns: on(u.columns),
            chart: on(u.chart),
            gear: on(u.gear),
            groupBar: on(u.groupBar),
            colSearch: on(u.colSearch),
            subtitle: on(u.subtitle),
            firstHeader: pick(FIRSTH_ITEMS, u.firstHeader.value, "levels") as MatrixUi["firstHeader"],
            headerText: String(u.headerText.value ?? "")
        };
    }

    /** Negativos e cores da Matriz (independentes da Grade financeira). */
    public get matrixTheme(): { negativeStyle: "minus" | "parens"; negativeRed: boolean; negativeColor: string } {
        const m = this.matrixLook;
        return {
            negativeStyle: pick(NEG_ITEMS, m.negativeStyle.value, "minus") as "minus" | "parens",
            negativeRed: m.negativeRed.value !== false,
            negativeColor: m.negativeColor.value?.value || "#C0392B"
        };
    }

    /** Quais botões aparecem na barra (painel "Botões da barra"). */
    public get barButtons(): BarButtons {
        const b = this.buttons;
        const on = (t: formattingSettings.ToggleSwitch): boolean => t.value !== false;
        return {
            tableOnly: b.tableOnly.value === true,
            viewerCustomize: on(b.viewerCustomize),
            views: on(b.views),
            years: on(b.years),
            months: on(b.months),
            periodMenu: on(b.periodMenu),
            rows: on(b.rows),
            columns: on(b.columns),
            total: on(b.total),
            average: on(b.average),
            position: on(b.position),
            av: on(b.av),
            ah: on(b.ah),
            yoy: on(b.yoy),
            showAs: on(b.showAs),
            exportBtn: on(b.exportBtn),
            adjustments: on(b.adjustments),
            balanceToggle: on(b.balanceToggle),
            insights: on(b.insights),
            accounts: on(b.accounts),
            // Desligado por padrão: só aparece se for ligado no painel.
            save: b.save.value === true,
        };
    }

    public get showAs(): ShowAs {
        return pick(SHOWAS_ITEMS, this.analysis.showAs.value, "value") as ShowAs;
    }

    /** Opções do seletor "Mostrar" na tabela (null = sem seletor). Valor sempre aparece. */
    public get showAsChoices(): ShowAs[] | null {
        const a = this.analysis;
        if (a.showAsPicker.value === false) return null;
        const list: ShowAs[] = ["value"];
        if (a.showAsYtd.value !== false) list.push("ytd");
        if (a.showAsPctTotal.value) list.push("pctTotal");
        if (a.showAsPctCol.value) list.push("pctCol");
        if (a.showAsPctRow.value) list.push("pctRow");
        if (a.showAsPctParent.value) list.push("pctParent");
        if (a.showAsMm3.value) list.push("mm3");
        return list.length > 1 ? list : null;
    }

    public get neutralBand(): number {
        const n = Number(this.analysis.neutralBand.value);
        return Number.isFinite(n) && n > 0 ? Math.min(n, 100) : 0;
    }

    public get scenarioOptions(): ScenarioOptions | null {
        const ac = String(this.scenarios.ac.value ?? "").trim();
        if (!ac) return null;
        return {
            ac,
            pl: String(this.scenarios.pl.value ?? "").trim() || undefined,
            py: !!this.scenarios.py.value,
            showAbs: this.scenarios.showAbs.value !== false,
            showPct: this.scenarios.showPct.value !== false
        };
    }

    public get statementType(): StatementType {
        return pick(TYPE_ITEMS, this.layout.statementType.value, "dre") as StatementType;
    }

    public get mode(): VisualMode {
        return this.statementType === "matrix" ? "matrix" : "financial";
    }

    /** Níveis pelo código ligados e código escondido: o nome aparece sem "1.01 - ". */
    public get hideCodes(): boolean {
        return this.codeHierarchy && this.layout.codeInLabel.value === false;
    }

    public get codeHierarchy(): boolean {
        return this.mode === "financial" && !!this.layout.codeHierarchy.value;
    }

    /** Período, contas abertas, análises e filtros voltam como estavam ao trocar de página ou reabrir. */
    public get rememberView(): boolean {
        return this.layout.rememberView.value !== false;
    }

    public get openState(): OpenState {
        return pick(OPEN_ITEMS, this.layout.openState.value, "collapsed") as OpenState;
    }

    /** Nível aberto ao carregar: 1 = tudo fechado, 0 = tudo aberto. */
    public get expandLevel(): number {
        switch (this.openState) {
            case "expanded":
                return 0;
            case "level2":
                return 2;
            case "level3":
                return 3;
            default:
                return 1;
        }
    }

    public get groupYears(): boolean {
        return !!this.layout.groupYears.value;
    }

    public get yearsDescending(): boolean {
        return this.layout.yearsDescending.value !== false;
    }

    public get headerPeriod(): "both" | "joined" | "month" {
        return pick(HEADER_PERIOD_ITEMS, this.layout.headerPeriod.value, "both") as "both" | "joined" | "month";
    }

    public get monthLabel(): { style: "full" | "short" | "shortYear" | "number"; capitalize: boolean } {
        return {
            style: pick(MONTH_LABEL_ITEMS, this.layout.monthLabel.value, "full") as "full" | "short" | "shortYear" | "number",
            capitalize: !!this.layout.monthCapital.value
        };
    }

    public get columnOrder(): ColumnOrder {
        // Relatórios antigos com "anos do mais recente" desligado ficam cronológicos.
        if (this.layout.yearsDescending.value === false && this.layout.columnOrder.value?.value === "yearsDesc") return "chrono";
        return pick(ORDER_ITEMS, this.layout.columnOrder.value, "yearsDesc") as ColumnOrder;
    }

    public get openEditor(): boolean {
        return this.editor.openEditor.value === true;
    }

    public get editButton(): boolean {
        return this.editor.editButton.value === true;
    }

    public get dataInfo(): boolean {
        return this.editor.dataInfo.value !== false;
    }

    /** Relatório antigo: sem cor/formato salvos, mas com o estilo antigo → converte. */
    public legacyBar: { color?: BarColor; shape?: BarShape } | null = null;

    public get periodUi(): { control: PeriodControl; style: PeriodButtonStyle; color: BarColor; shape: BarShape; presets: boolean; years: boolean; months: boolean; collapsed: boolean } {
        const legacy = this.legacyBar;
        return {
            control: pick(PCONTROL_ITEMS, this.layout.periodControl.value, "buttons") as PeriodControl,
            style: pick(PSTYLE_ITEMS, this.layout.periodStyle.value, "segmented") as PeriodButtonStyle,
            color: legacy?.color ?? (pick(PCOLOR_ITEMS, this.layout.periodColor.value, "bw") as BarColor),
            shape: legacy?.shape ?? (pick(PSHAPE_ITEMS, this.layout.periodShape.value, "square") as BarShape),
            presets: this.layout.periodPresets.value !== false && this.buttons.periodMenu.value !== false,
            years: this.buttons.years.value !== false,
            months: this.buttons.months.value !== false,
            collapsed: this.layout.barCollapsed.value === true
        };
    }

    public get balanceView(): "sides" | "table" {
        return pick(BVIEW_ITEMS, this.layout.balanceView.value, "sides") as "sides" | "table";
    }

    public get showCharts(): boolean {
        return this.layout.showCharts.value !== false;
    }

    public get balanceKpis(): boolean {
        return this.layout.balanceKpis.value !== false;
    }

    public get periodPicker(): boolean {
        return !!this.layout.periodPicker.value;
    }

    public get matrixSkipTotals(): boolean {
        return this.totals.matrixSkipTotals.value !== false;
    }

    public get pageFilter(): boolean {
        return this.layout.pageFilter.value === true;
    }

    /** Contas dos cartões, separadas por ; (vazio = automático). */
    public get cardAccounts(): string {
        return String(this.analysis.cardAccounts.value ?? "");
    }

    public get highlightTotals(): boolean {
        return this.totals.highlightTotals.value !== false;
    }

    public get showGrandTotal(): boolean {
        return !!this.totals.showGrandTotal.value;
    }

    public get showColumnSubtotals(): boolean {
        return !!this.totals.showColumnSubtotals.value;
    }

    public get totalsPosition(): TotalsPosition {
        return pick(TPOS_ITEMS, this.totals.totalsPosition.value, "both") as TotalsPosition;
    }

    public get averageBase(): AverageBase {
        return pick(ABASE_ITEMS, this.totals.averageBase.value, "months") as AverageBase;
    }

    public get boldAnalysis(): boolean {
        return this.analysis.boldAnalysis.value !== false;
    }

    public get averageColumn(): boolean {
        return !!this.totals.averageColumn.value;
    }

    public get totalColumn(): TotalColumnMode {
        const chosen = pick(TOTAL_ITEMS, this.totals.totalColumn.value, "auto") as TotalColumnMode;
        if (chosen !== "auto") return chosen;
        // Automático: DRE e DFC somam o período, Balanço mostra o último saldo.
        switch (this.statementType) {
            case "balance":
                return "last";
            case "matrix":
                return "none";
            default:
                return "sum";
        }
    }

    public get analysisToggles(): boolean {
        return this.mode === "financial" && this.analysis.toggles.value !== false;
    }

    public get analysisOptions(): AnalysisOptions {
        const a = this.analysis;
        // Relatórios antigos: "AH no modo YoY" vira o YoY independente.
        const legacyYoy = !!a.horizontal.value && pick(AH_ITEMS, a.horizontalMode.value, "previous") === "yoy";
        return {
            vertical: !!a.vertical.value,
            verticalBase: String(a.verticalBase.value ?? ""),
            verticalBasis: pick(AVBASIS_ITEMS, a.verticalBasis.value, "net") as "net" | "gross",
            horizontal: !!a.horizontal.value && !legacyYoy,
            horizontalMode: "previous",
            yoy: !!a.yoy.value || legacyYoy,
            display: pick(DISPLAY_ITEMS, a.display.value, "columns") as AnalysisOptions["display"],
            decimals: Math.max(0, Math.min(3, Math.trunc(Number(a.decimals.value) || 0))),
            sameMonths: a.sameMonths.value !== false
        };
    }

    /**
     * O painel de formatação como lista simples, para o Editar mostrar em abas (estilo Deneb).
     * Usa os mesmos cartões e a mesma visibilidade do painel: o que some lá some aqui.
     */
    public toEditorSchema(): SettingCard[] {
        const SKIP = new Set(["openEditor", "expandLevel"]);
        const out: SettingCard[] = [];
        for (const card of this.cards as FormattingSettingsCard[]) {
            if (card.visible === false) continue;
            const slices: SettingSlice[] = [];
            for (const sl of card.slices ?? []) {
                const x = sl as unknown as { name: string; displayName?: string; visible?: boolean; value?: unknown; items?: powerbi.IEnumMember[]; options?: Record<string, { value?: number }> };
                if (x.visible === false || SKIP.has(x.name)) continue;
                const base = { name: x.name, displayName: String(x.displayName ?? x.name) };
                if (sl instanceof formattingSettings.ToggleSwitch) slices.push({ ...base, kind: "toggle", value: x.value !== false && !!x.value });
                else if (sl instanceof formattingSettings.ItemDropdown) {
                    const v = x.value as powerbi.IEnumMember | undefined;
                    slices.push({
                        ...base,
                        kind: "dropdown",
                        value: String(v?.value ?? ""),
                        items: (x.items ?? []).map(i => ({ value: String(i.value), displayName: String(i.displayName) }))
                    });
                } else if (sl instanceof formattingSettings.ColorPicker) {
                    slices.push({ ...base, kind: "color", value: String((x.value as { value?: string } | undefined)?.value ?? "#000000") });
                } else if (sl instanceof formattingSettings.NumUpDown) {
                    slices.push({ ...base, kind: "number", value: Number(x.value ?? 0), min: x.options?.minValue?.value, max: x.options?.maxValue?.value });
                } else if (sl instanceof formattingSettings.TextInput || sl instanceof formattingSettings.FontPicker) {
                    slices.push({ ...base, kind: "text", value: String(x.value ?? "") });
                }
            }
            if (slices.length) out.push({ name: card.name, displayName: card.displayName ?? card.name, slices });
        }
        return out;
    }

    /** Mostra só as opções que fazem sentido no modo/escolhas atuais. */
    public applyVisibility(): void {
        const financial = this.mode === "financial";
        this.layout.codeHierarchy.visible = financial;
        this.layout.codeInLabel.visible = financial && !!this.layout.codeHierarchy.value;
        this.layout.expandLevel.visible = false;
        this.grid.negativeColor.visible = this.grid.negativeRed.value !== false;
        const a = this.analysis;
        // Matriz simples não tem AV / AH / YoY.
        a.vertical.visible = financial;
        a.horizontal.visible = financial;
        a.yoy.visible = financial;
        a.toggles.visible = financial;
        a.horizontalMode.visible = false;
        if (!financial) {
            a.verticalBase.visible = false;
            a.verticalBasis.visible = false;
            a.horizontalMode.visible = false;
            a.display.visible = false;
            a.decimals.visible = false;
            return;
        }
        a.verticalBase.visible = !!a.vertical.value;
        a.verticalBasis.visible = !!a.vertical.value;
        const any = !!a.vertical.value || !!a.horizontal.value || !!a.yoy.value;
        a.display.visible = any;
        a.decimals.visible = any;
    }

    public toTheme(): SpecTheme {
        const g = this.grid;
        const style = pick(THEME_ITEMS, g.themeStyle.value, "minimal") as ThemeStyle;
        const palette: Partial<SpecTheme> =
            style === "statement" ? STATEMENT_THEME : style === "minimal" ? MINIMAL_THEME : style === "card" ? CARD_THEME : BW_THEME;
        const density = String(g.density.value?.value ?? "normal") as GridDensity;
        // No tema Demonstrativo, cores ainda no padrão P&B assumem a paleta do tema.
        const color = (v: { value: string } | undefined, key: keyof SpecTheme): string => {
            const bwDefault = DEFAULT_THEME[key] as string;
            const chosen = v && v.value ? v.value : bwDefault;
            if (chosen.toUpperCase() === bwDefault.toUpperCase()) {
                return (palette[key] as string | undefined) ?? chosen;
            }
            return chosen;
        };
        return {
            textColor: color(g.textColor.value, "textColor"),
            backgroundColor: color(g.backgroundColor.value, "backgroundColor"),
            headerBackground: color(g.headerBackground.value, "headerBackground"),
            headerTextColor: color(g.headerTextColor.value, "headerTextColor"),
            gridLineColor: color(g.gridLineColor.value, "gridLineColor"),
            kpiBackground: color(g.kpiBackground.value, "kpiBackground"),
            accentColor: color(g.accentColor.value, "accentColor"),
            negativeColor: color(g.negativeColor.value, "negativeColor"),
            fontSize: Math.max(8, Math.min(24, Number(g.fontSize.value) || DEFAULT_THEME.fontSize)),
            density: density === "compact" || density === "comfortable" ? density : "normal",
            showRowCodes: !!g.showRowCodes.value,
            style,
            horizontalLines: pick(HLINES_ITEMS, g.horizontalLines.value, "thin") as HorizontalLines,
            verticalLines: !!g.verticalLines.value,
            columnWidth: Math.max(50, Math.min(400, Number(g.columnWidth.value) || DEFAULT_THEME.columnWidth)),
            labelWidth: Math.max(120, Math.min(600, Number(g.labelWidth.value) || DEFAULT_THEME.labelWidth)),
            headerUppercase: !!g.headerUppercase.value,
            negativeStyle: pick(NEG_ITEMS, g.negativeStyle.value, "parens") as SpecTheme["negativeStyle"],
            negativeRed: g.negativeRed.value !== false,
            blankStyle: pick(BLANK_ITEMS, g.blankStyle.value, "blank") as SpecTheme["blankStyle"],
            fontFamily: String(g.fontFamily.value || DEFAULT_THEME.fontFamily).replace(/^["']|["']$/g, "").split(",")[0].trim().replace(/^["']|["']$/g, ""),
            valuePrefix: prefixText(String(g.valuePrefix.value ?? "")),
            valueDecimals: Number(pick(DEC_ITEMS, g.valueDecimals.value, "-1"))
        };
    }
}
