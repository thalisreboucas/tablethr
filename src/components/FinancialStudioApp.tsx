/**
 * Componente raiz: grade no modo leitura, filtro de período pela Data e
 * Studio em modal (abre ao clicar em Editar, some ao fechar).
 */

import { barClassName, barVars, frameIsCustom, frameStyle } from "../engine/appearance";
import * as React from "react";
import {
    AnalysisOptions,
    CellValue,
    ColumnFilter,
    ColumnOrder,
    OpenState,
    MatrixConfig,
    MicroChartType,
    SortState,
    ColumnModel,
    FinancialSpec,
    PeriodInfo,
    ProcessedModel,
    ProcessedRow,
    SpecTheme,
    StatementType,
    TotalsPatch,
    TotalsPosition,
    AverageBase,
    ShowAs, SettingCard, SettingKind } from "../types/financialTypes";
import { cloneSpec, serializeSpec } from "../engine/specStore";
import { FinancialGrid } from "./FinancialGrid";
import { StudioEditor } from "./StudioEditor";
import { DEFAULT_PERIOD_UI, PeriodFilter, PeriodSelection, PeriodUi, defaultSelection, describeSelection, hasDatePeriods, visibleKeys } from "./PeriodPicker";
import { ColumnMenu, MatrixToolbar } from "./MatrixControls";
import { MatrixChart } from "./MatrixChart";
import { BalanceSheetView } from "./BalanceSheetView";
import { MatrixTable } from "./MatrixTable";
import { applyViewOps } from "../engine/viewOps";
import { QuickBar, QuickBarProps } from "./QuickBar";
import { ALL_BUTTONS, BarButtons, MatrixUi } from "../types/barButtons";
import { EXPORT_BLOCKED_MSG, ExportButton, copyText } from "./ExportButton";
import { exportFromModel } from "../export/fromModel";
import { buildXlsx } from "../export/xlsx";
import { buildPdf } from "../export/pdf";
import { safeFileName, toBase64, toTsv } from "../export/exportTable";
import { ViewsMenu } from "./ViewsMenu";
import { BUILTIN_VIEWS, MatrixViewApi, SavedView, newViewId } from "../types/savedViews";
import { ColumnGroupControl, DrillControl, DrillInfo, DrillRole, DrillType, RowExpandControl, hasDrill } from "./DrillControl";

export type { DrillInfo };

/** Liga/desliga AV, AH e YoY só na visualização (não salva no relatório). */
export type AnalysisOverride = Partial<Pick<AnalysisOptions, "vertical" | "horizontal" | "yoy" | "verticalBasis">>;

export interface HostBridge {
    process: (
        spec: FinancialSpec,
        visiblePeriods: string[] | null,
        analysisOverride?: AnalysisOverride | null,
        flags?: {
            adjustments: boolean;
            totalColumn?: boolean;
            averageColumn?: boolean;
            groupYears?: boolean;
            totalsPosition?: TotalsPosition;
            showAs?: ShowAs;
            collapsedYears?: number[];
        }
    ) => ProcessedModel;
    save: (spec: FinancialSpec) => void;
    setStatementType: (type: StatementType) => void;
    setColumnOrder: (order: ColumnOrder) => void;
    setOpenState: (state: OpenState) => void;
    setOpenEditor: (on: boolean) => void;
    setAnalysis: (patch: Partial<AnalysisOptions>) => void;
    saveMatrix: (config: MatrixConfig) => void;
    setTotals: (patch: TotalsPatch) => void;
    /** Grava a lista de visões salvas no relatório. */
    saveViews: (views: SavedView[]) => void;
    /** Desliga o selo "Dados recebidos" (painel Editar tabela). */
    hideDataInfo: () => void;
    /** Grava uma opção do painel de formatação (Editar › Configurações). */
    setSetting: (objectName: string, name: string, kind: SettingKind, value: string | number | boolean) => void;
    /** Liga "Subtotais de linha" (consulta) no relatório. */
    enableRowSubtotals?: () => void;
    /** Grava as larguras das colunas do Financeiro. */
    saveWidths: (widths: Record<string, number>) => void;
    select: (row: ProcessedRow, multi: boolean) => void;
    /** Seleciona várias linhas de uma vez (caixas de seleção da Matriz). Lista vazia limpa. */
    selectRows: (rows: ProcessedRow[]) => void;
    /** Exportar CSV: disponível só se o administrador permitir downloads. */
    canExport: () => Promise<boolean>;
    /** Baixa um arquivo: CSV em texto; Excel e PDF em base64. */
    exportFile: (content: string, fileName: string, kind?: "csv" | "xlsx" | "pdf") => void;
    /** Seleciona a célula (conta + mês): filtra o relatório e serve de alvo do drill-through. */
    selectCell: (row: ProcessedRow, col: ColumnModel, multi: boolean) => void;
    clearSelection: () => void;
    contextMenu: (row: ProcessedRow | null, x: number, y: number, col?: ColumnModel | null) => void;
    showTooltip: (row: ProcessedRow, col: ColumnModel | null, cell: CellValue | null, x: number, y: number) => void;
    hideTooltip: () => void;
    setFocusMode: (on: boolean) => void;
    /** Drill do Power BI em Linhas ou Colunas: subir, descer um nível ou ir ao próximo. */
    drill: (role: DrillRole, type: DrillType) => void;
    /** Drill down num período (clique no cabeçalho do ano). */
    drillInto: (col: ColumnModel) => void;
}


export interface FinancialStudioAppProps {
    spec: FinancialSpec;
    theme: SpecTheme;
    statementType: StatementType;
    analysis: AnalysisOptions;
    columnOrder: ColumnOrder;
    openState: OpenState;
    matrixConfig: MatrixConfig;
    locale: string;
    showRowTotal: boolean;
    showColumnTotal: boolean;
    /** Coluna Média (média dos períodos) ligada no painel de formatação. */
    showAverageColumn?: boolean;
    /** Abrir com as colunas agrupadas por ano (painel de formatação). */
    groupYearsDefault?: boolean;
    /** Onde ficam Total e Média (painel de formatação). */
    totalsPosition?: TotalsPosition;
    /** Média: dividir por meses ou colunas (painel de formatação). */
    averageBase?: AverageBase;
    /** Linha em negrito: AV / AH / YoY também. */
    boldAnalysis?: boolean;
    /** Mostrar valores como (padrão do painel). */
    showAsDefault?: ShowAs;
    /** Opções do seletor "Mostrar" (null = sem seletor). */
    showAsChoices?: ShowAs[] | null;
    canEdit: boolean;
    advancedEdit: boolean;
    selectedIds: Set<string>;
    selectedCell?: { rowId: string; colId: string };
    bridge: HostBridge;
    /** Muda a cada update do Power BI para reprocessar dados. */
    dataVersion: number;
    /** Níveis abertos ao carregar (0 = todos). */
    expandLevel: number;
    periodPicker: boolean;
    /** Aparência do filtro de período (botões/lista, estilo, atalhos). */
    periodUi?: PeriodUi;
    /** Balanço: lado a lado (padrão) ou tabela por mês. */
    balanceView?: "sides" | "table";
    balanceKpis?: boolean;
    /** Painel de formatação: desliga todos os gráficos do visual. */
    showCharts?: boolean;
    /** Mostra os botões AV / AH / YoY na tabela. */
    analysisToggles?: boolean;
    /** Botões que aparecem na barra (painel "Botões da barra"). */
    buttons?: BarButtons;
    /** Visões salvas no relatório (null = ainda nenhuma: usa as 3 prontas). */
    savedViews?: SavedView[] | null;
    /** Larguras das colunas do Financeiro (arrastadas no cabeçalho). */
    savedWidths?: Record<string, number>;
    /** Negativos e cores próprios da Matriz (painel "Matriz: números"). */
    matrixTheme?: Partial<SpecTheme>;
    /** Barra e cabeçalho da Matriz (painel). */
    matrixUi?: MatrixUi;
    /** Botão flutuante "fx Editar" (o Editar do menu do visual continua funcionando). */
    showEditButton?: boolean;
    /** Selo "Dados recebidos" no modo de edição. */
    showDataInfo?: boolean;
    /** O modelo salvo não pôde ser lido (o editor avisa antes de salvar por cima). */
    specError?: string;
    /** Chave "Abrir tela de edição" do painel de formatação. */
    openEditorRequested?: boolean;
    /** O Power BI ainda está enviando dados (fetchMoreData). */
    loadingMore?: boolean;
    /** Muda quando opções do painel de formatação mudam. */
    settingsKey: string;
    /** Drill do Power BI nas linhas e nas colunas. */
    drill?: DrillInfo | null;
    /** Painel de formatação em abas, para o Editar. */
    settingsSchema?: SettingCard[];
}

/** Diagnóstico (só em edição): qual intervalo de dados o Power BI entregou ao visual. */
/** Matriz: análises do demonstrativo desligadas. */
const NO_ANALYSIS: AnalysisOverride = { vertical: false, horizontal: false, yoy: false };

/** Versão do visual mostrada no selo "Dados recebidos" (mantenha igual ao pbiviz.json). */
const VISUAL_VERSION = "3.4";

const DataInfo: React.FC<{ periods: PeriodInfo[]; model: ProcessedModel; onHide?: () => void }> = ({ periods, model, onHide }) => {
    const months = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
    const label = (p: PeriodInfo | undefined): string =>
        !p ? "—" : p.month !== undefined && p.year !== undefined ? `${months[p.month]}/${p.year}` : p.label;
    const datedPeriods = periods.filter(p => p.year !== undefined);
    const dataCols = model.allColumns.filter(c => c.kind === "data" && !c.derived && !c.style.hidden).length;
    const rows = model.rows.filter(r => r.kind === "native").length;
    return (
        <div className="fs-datainfo" title="Aparece só no modo de edição">
            v{VISUAL_VERSION} · Dados recebidos: {datedPeriods.length ? `${label(datedPeriods[0])} → ${label(datedPeriods[datedPeriods.length - 1])} · ` : "sem datas em Colunas · "}
            {dataCols} colunas · {rows} linhas recebidas ({model.rowSubtotalsMissing ? "sem subtotais de linha: grupos somados pelo visual" : "com subtotais"})
            {onHide ? (
                <button type="button" className="fs-datainfo-x" title="Esconder este selo (volta em Formatar › Editar tabela › Mostrar Dados recebidos)" onClick={onHide}>
                    ×
                </button>
            ) : null}
        </div>
    );
};

export const FinancialStudioApp: React.FC<FinancialStudioAppProps> = ({
    spec,
    theme,
    statementType,
    analysis,
    columnOrder,
    openState,
    matrixConfig,
    locale,
    showRowTotal,
    showColumnTotal,
    showAverageColumn = false,
    groupYearsDefault = false,
    totalsPosition = "both",
    averageBase = "months",
    boldAnalysis = true,
    showAsDefault = "value",
    showAsChoices = ["value", "ytd"],
    canEdit,
    advancedEdit,
    selectedIds,
    selectedCell,
    bridge,
    dataVersion,
    expandLevel,
    periodPicker,
    periodUi,
    balanceView = "sides",
    balanceKpis = true,
    showCharts = true,
    analysisToggles,
    buttons = ALL_BUTTONS,
    savedViews = null,
    savedWidths,
    matrixTheme,
    matrixUi,
    showEditButton = false,
    showDataInfo = true,
    specError,
    openEditorRequested = false,
    loadingMore,
    settingsKey,
    drill = null,
    settingsSchema
}) => {
    const savedText = React.useMemo(() => serializeSpec({ ...spec, theme }), [spec, theme]);
    const [studioOpen, setStudioOpen] = React.useState(false);
    const [draft, setDraftState] = React.useState<FinancialSpec | null>(null);

    // ---- Histórico (Desfazer / Refazer) ----
    const [past, setPast] = React.useState<FinancialSpec[]>([]);
    const [future, setFuture] = React.useState<FinancialSpec[]>([]);
    const lastEdit = React.useRef(0);
    const setDraft = React.useCallback((next: FinancialSpec | null): void => {
        setDraftState(next);
        setPast([]);
        setFuture([]);
    }, []);
    const editDraft = (next: FinancialSpec): void => {
        if (!draft) return;
        const now = Date.now();
        // Digitação contínua (ex.: fórmula) vira um único passo de desfazer.
        if (now - lastEdit.current > 700) setPast(p => [...p.slice(-49), draft]);
        lastEdit.current = now;
        setFuture([]);
        setDraftState(next);
    };
    const undo = (): void => {
        if (!draft || !past.length) return;
        setFuture(f => [draft, ...f].slice(0, 50));
        setDraftState(past[past.length - 1]);
        setPast(p => p.slice(0, -1));
        lastEdit.current = 0;
    };
    const redo = (): void => {
        if (!draft || !future.length) return;
        setPast(p => [...p.slice(-49), draft]);
        setDraftState(future[0]);
        setFuture(f => f.slice(1));
        lastEdit.current = 0;
    };
    const [collapsed, setCollapsed] = React.useState<Set<string>>(new Set());
    const [expandedDetails, setExpandedDetails] = React.useState<Set<string>>(new Set());
    const studioCapable = canEdit;

    // "Editar" no menu do visual (Advanced Edit Mode): abre ao entrar, some ao sair.
    const prevAdvanced = React.useRef(advancedEdit);
    React.useEffect(() => {
        if (advancedEdit && !prevAdvanced.current && studioCapable) setStudioOpen(true);
        if (!advancedEdit && prevAdvanced.current) {
            // Saiu do "Editar" pelo Power BI (clicou fora): guarda o que não foi salvo em vez de perder.
            if (dirty && draft) bridge.save(draft);
            setStudioOpen(false);
            setDraft(null);
            if (openEditorRequested) bridge.setOpenEditor(false);
        }
        prevAdvanced.current = advancedEdit;
    }, [advancedEdit, studioCapable]);

    // Saiu do modo edição do relatório: fecha o Studio.
    React.useEffect(() => {
        if (!studioCapable && studioOpen) {
            if (dirty && draft) bridge.save(draft);
            setStudioOpen(false);
            setDraft(null);
        }
    }, [studioCapable, studioOpen]);

    React.useEffect(() => {
        if (studioOpen && !draft) setDraft(cloneSpec({ ...spec, theme }));
    }, [studioOpen, draft, spec, theme]);

    const effectiveSpec = React.useMemo<FinancialSpec>(() => {
        const base = studioOpen && draft ? draft : { ...spec, theme };
        // Gráficos desligados no painel: sem minigráficos dentro das células.
        return showCharts || studioOpen ? base : { ...base, microCharts: [] };
    }, [studioOpen, draft, spec, theme, showCharts]);

    // ---- Aparência personalizada no Editar (barra de botões, fundo e borda do visual) ----
    const look = effectiveSpec.theme;
    const barClass = barClassName(look.bar, periodUi?.color ?? "bw", periodUi?.shape ?? "square");
    const frameCustom = frameIsCustom(look.frame);
    const rootStyle = React.useMemo(
        () => ({ ...barVars(look.bar, periodUi?.color ?? "bw"), ...frameStyle(look.frame) }) as React.CSSProperties,
        [look.bar, look.frame, periodUi?.color]
    );

    // ---- Filtro de período (Data → Ano + Mês) ----
    const [periods, setPeriods] = React.useState<PeriodInfo[]>([]);
    const [selection, setSelection] = React.useState<PeriodSelection | null>(null);
    const visiblePeriods = React.useMemo(
        () => (periodPicker ? visibleKeys(periods, selection) : null),
        [periodPicker, periods, selection]
    );

    // ---- AV / AH / YoY ligados pelo usuário na tabela ----
    const [analysisOverride, setAnalysisOverride] = React.useState<AnalysisOverride | null>(null);
    React.useEffect(() => setAnalysisOverride(null), [settingsKey]);
    const effAnalysis = { ...analysis, ...(analysisOverride ?? {}) };

    // ---- Coluna Total / Média ligadas pelo usuário na tabela (como AV / AH) ----
    const [totalsOverride, setTotalsOverride] = React.useState<{ column?: boolean; average?: boolean; position?: TotalsPosition } | null>(null);
    React.useEffect(() => setTotalsOverride(null), [settingsKey]);
    const effTotal = totalsOverride?.column ?? showColumnTotal;
    const effAverage = totalsOverride?.average ?? showAverageColumn;
    const effPosition = totalsOverride?.position ?? totalsPosition;

    // ---- Agrupar colunas por ano (dentro do visual) ----
    const [groupYears, setGroupYears] = React.useState(groupYearsDefault);
    React.useEffect(() => setGroupYears(groupYearsDefault), [groupYearsDefault]);
    /** Anos fechados numa coluna só, com os outros abertos por mês (clique no ano). */
    const [collapsedYears, setCollapsedYears] = React.useState<number[]>([]);
    const changeGroupYears = (on: boolean): void => {
        setCollapsedYears([]);
        setGroupYears(on);
    };
    // ---- Mostrar valores como (% do total, acumulado...) ----
    const [showAsOverride, setShowAsOverride] = React.useState<ShowAs | null>(null);
    React.useEffect(() => setShowAsOverride(null), [settingsKey]);
    const effShowAs: ShowAs = showAsOverride ?? showAsDefault;

    // Ver com ou sem provisões / valores modificados (só na visualização).
    const [showAdjustments, setShowAdjustments] = React.useState(true);
    const flagsNow = {
        adjustments: studioOpen || showAdjustments,
        groupYears: !studioOpen && groupYears,
        // A Matriz é independente do demonstrativo: sem AV/AH/YoY nem "Mostrar como".
        showAs: (studioOpen || statementType === "matrix" ? "value" : effShowAs) as ShowAs,
        collapsedYears: studioOpen || groupYears || !collapsedYears.length ? undefined : collapsedYears,
        ...(studioOpen || !totalsOverride ? {} : { totalColumn: effTotal, averageColumn: effAverage, totalsPosition: effPosition })
    };
    const analysisNow = statementType === "matrix" ? NO_ANALYSIS : studioOpen ? null : analysisOverride;
    /**
     * Cache do cálculo. Na 1ª carga o período ainda não foi escolhido: em vez de desenhar
     * todos os períodos e trocar logo depois (valores "pulando"), já escolhe o período padrão
     * aqui e desenha uma vez só. O render seguinte, com o mesmo período, reaproveita o cálculo.
     */
    const modelCache = React.useRef<{ deps: unknown[]; vpKey: string; model: ProcessedModel } | null>(null);
    const model = ((): ProcessedModel => {
        const deps: unknown[] = [effectiveSpec, bridge, dataVersion, settingsKey, analysisOverride, studioOpen, showAdjustments, totalsOverride, groupYears, effShowAs, collapsedYears, periodPicker];
        const keyOf = (vp: string[] | null): string => (vp ? vp.join("\u0001") : "*");
        const c = modelCache.current;
        const same = !!c && c.deps.length === deps.length && c.deps.every((d, i) => d === deps[i]);
        const waitingFirstPick = periodPicker && selection === null;
        if (same && c && (waitingFirstPick || c.vpKey === keyOf(visiblePeriods))) return c.model;
        let vp = visiblePeriods;
        let m: ProcessedModel;
        if (waitingFirstPick) {
            const probe = bridge.process(effectiveSpec, null, analysisNow, flagsNow);
            vp = visibleKeys(probe.periods, defaultSelection(probe.periods));
            m = vp ? bridge.process(effectiveSpec, vp, analysisNow, flagsNow) : probe;
        } else {
            m = bridge.process(effectiveSpec, vp, analysisNow, flagsNow);
        }
        modelCache.current = { deps, vpKey: keyOf(vp), model: m };
        return m;
    })();
    const yoyMissing = effAnalysis.yoy && model.warnings.some(w => w.startsWith("YoY"));

    const periodsKey = model.periods.map(p => p.key).join("|");
    const hadMonths = React.useRef<boolean | null>(null);
    /** O usuário escolheu o período (não é a seleção automática). */
    const userPicked = React.useRef(false);
    const pickSelection = React.useCallback((sel: PeriodSelection): void => {
        userPicked.current = true;
        setSelection(sel);
    }, []);
    React.useEffect(() => {
        setPeriods(model.periods);
        // Novas datas: volta para o último ano encontrado.
        // Drill (Ano ↔ Ano › Mês): troca de nível volta para a seleção padrão do novo nível.
        const monthsNow = model.periods.some(p => p.month !== undefined);
        const levelChanged = monthsNow !== hadMonths.current;
        hadMonths.current = monthsNow;
        setSelection(prev => {
            const years = new Set(model.periods.map(p => p.year));
            if (levelChanged) {
                // Mês ⇄ Ano: mantém os anos que o usuário escolheu (meses não existem no outro nível).
                if (userPicked.current && prev && !prev.keys && prev.years.length && prev.years.every(y => years.has(y))) {
                    return { years: prev.years, months: [] };
                }
                if (userPicked.current && prev && !prev.keys && !prev.years.length && !prev.months.length) return prev;
                return defaultSelection(model.periods);
            }
            if (prev && !prev.keys && prev.years.every(y => years.has(y))) return prev;
            return defaultSelection(model.periods);
        });
         
    }, [periodsKey]);

    const dirty = !!draft && serializeSpec(draft) !== savedText;

    // ---- Matriz simples: filtros, ordenação, gráfico ----
    const isMatrix = statementType === "matrix";
    /** Balanço: Consolidado (lado a lado, um mês) ou Mês a mês (tabela). O botão da barra vale na hora para quem vê. */
    const [bsViewLocal, setBsViewLocal] = React.useState<"sides" | "table" | null>(null);
    React.useEffect(() => setBsViewLocal(null), [balanceView]);
    const effBalanceView = bsViewLocal ?? balanceView;
    const bsSides = statementType === "balance" && effBalanceView !== "table";
    const [filters, setFilters] = React.useState<Record<string, ColumnFilter>>({});
    const [search, setSearch] = React.useState("");
    const [sort, setSort] = React.useState<SortState | null>(null);
    const [colMenu, setColMenu] = React.useState<{ col: ColumnModel; x: number; y: number } | null>(null);
    const [mConfig, setMConfig] = React.useState<MatrixConfig>(matrixConfig);
    // Matriz: cartões comparam com o mês anterior / ano anterior mesmo fora do período filtrado.
    const fullModel = React.useMemo(
        () =>
            statementType === "matrix" && visiblePeriods && !studioOpen && mConfig.view !== "table"
                ? bridge.process(effectiveSpec, null, NO_ANALYSIS, { adjustments: showAdjustments, groupYears: false, showAs: "value", totalColumn: false, averageColumn: false })
                : null,
         
        [effectiveSpec, bridge, dataVersion, settingsKey, statementType, !!visiblePeriods, studioOpen, showAdjustments, mConfig.view]
    );
    const emptySet = React.useMemo(() => new Set<string>(), []);
    // Prévia do balanço no editor: começa com as contas abertas.
    const [studioBsCollapsed, setStudioBsCollapsed] = React.useState<Set<string>>(new Set());
    /** Matriz no formato tabela (estilo SaaS). O formato árvore usa a grade antiga. */
    // A Matriz sempre usa a tabela nova (o formato antigo em grade foi aposentado).
    const mxTable = statementType === "matrix";
    const matrixKey = JSON.stringify(matrixConfig);
    React.useEffect(() => setMConfig(matrixConfig), [matrixKey]);  
    const rootRef = React.useRef<HTMLDivElement>(null);
    // Fundo transparente/arredondado: tira o branco do contêiner por trás do visual.
    React.useEffect(() => {
        const host = rootRef.current?.parentElement;
        if (host) host.style.background = frameCustom ? "transparent" : "";
    }, [frameCustom]);

    // ---- Exportar (CSV para Excel) no modo Financeiro ----
    const [exportOk, setExportOk] = React.useState(false);
    React.useEffect(() => {
        let alive = true;
        bridge.canExport().then(ok => alive && setExportOk(ok)).catch(() => undefined);
        return () => {
            alive = false;
        };
         
    }, []);

    // ---- Modo compacto (visual estreito): filtro vira Calendário e o resto vai para "Opções" ----
    const [narrow, setNarrow] = React.useState(false);
    const [toolsOpen, setToolsOpen] = React.useState(false);
    const toolsRef = React.useRef<HTMLDivElement>(null);
    React.useLayoutEffect(() => {
        const el = rootRef.current;
        if (!el) return undefined;
        const upd = (): void => setNarrow(el.clientWidth > 0 && el.clientWidth < 720);
        upd();
        const ro = new ResizeObserver(upd);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    React.useEffect(() => {
        if (!toolsOpen) return undefined;
        const close = (e: MouseEvent): void => {
            if (toolsRef.current && !toolsRef.current.contains(e.target as Node)) setToolsOpen(false);
        };
        document.addEventListener("mousedown", close);
        return () => document.removeEventListener("mousedown", close);
    }, [toolsOpen]);
    React.useEffect(() => {
        if (!narrow) setToolsOpen(false);
    }, [narrow]);
    const chartBoxRef = React.useRef<HTMLDivElement>(null);
    const [chartBoxH, setChartBoxH] = React.useState(240);
    React.useLayoutEffect(() => {
        const el = chartBoxRef.current;
        if (!el) return undefined;
        const upd = (): void => setChartBoxH(Math.max(120, el.clientHeight));
        upd();
        const ro = new ResizeObserver(upd);
        ro.observe(el);
        return () => ro.disconnect();
        // Recria só quando a caixa do gráfico aparece ou some.
         
    }, [statementType, matrixConfig.layout, mConfig.view]);

    const updateMatrix = (patch: Partial<MatrixConfig>): void => {
        const next = { ...mConfig, ...patch };
        setMConfig(next);
        if (canEdit) bridge.saveMatrix(next);
    };
    const setColumnChart = (colId: string, type: MicroChartType): void => {
        const others = mConfig.microCharts.filter(m => m.columnId !== colId);
        updateMatrix({ microCharts: type === "none" ? others : [...others, { columnId: colId, type, showValue: true }] });
    };

    const viewRows = React.useMemo(
        () => (isMatrix ? applyViewOps(model, { filters, labelFilter: search, sort }) : model.rows),
        [isMatrix, model, filters, search, sort]
    );
    const viewModel = React.useMemo(() => (viewRows === model.rows ? model : { ...model, rows: viewRows }), [model, viewRows]);
    const headerMarks = React.useMemo(() => {
        const m: Record<string, string> = {};
        Object.keys(filters).forEach(id => (m[id] = "●"));
        if (sort) m[sort.columnId] = `${m[sort.columnId] ?? ""}${sort.dir === "asc" ? "↑" : "↓"}`;
        return m;
    }, [filters, sort]);
    const activeFilters = Object.keys(filters).length + (search.trim() ? 1 : 0) + (sort ? 1 : 0);
    const levelNames = React.useMemo(() => {
        const names = model.rowLevelNames;
        return Array.from({ length: Math.max(1, model.levelCount) }, (_, i) => names[i] || `Nível ${i + 1}`);
    }, [model.rowLevelNames, model.levelCount]);

    // ---- Expansão ----
    const structureKey = React.useMemo(
        () => model.rows.filter(r => r.hasChildren).map(r => `${r.id}@${r.depth}`).join("|"),
        [model.rows]
    );
    // A opção "Ao abrir o relatório" (padrão: tudo fechado) decide o estado inicial.
    React.useEffect(() => {
        // Visão padrão com contas abertas guardadas: vale na primeira carga.
        const dv = !defaultApplied.current ? views.find(v => v.isDefault) : undefined;
        if (dv && structureKey) {
            defaultApplied.current = true;
            setCollapsed(collapsedFromOpen(dv.open));
            return;
        }
        if (expandLevel <= 0) {
            setCollapsed(new Set());
            return;
        }
        setCollapsed(new Set(model.rows.filter(r => r.hasChildren && r.depth >= expandLevel - 1).map(r => r.id)));
         
    }, [structureKey, expandLevel]);

    const hasTree = model.rows.some(r => r.hasChildren);
    const allCollapsed = hasTree && model.rows.filter(r => r.hasChildren && r.depth === 0).every(r => collapsed.has(r.id));
    const expandAll = (): void => setCollapsed(new Set());
    const collapseAll = (): void => setCollapsed(new Set(model.rows.filter(r => r.hasChildren).map(r => r.id)));

    // ---- Larguras das colunas (Financeiro / Balanço em tabela) ----
    const [widthsLocal, setWidthsLocal] = React.useState<Record<string, number> | null>(null);
    // Larguras novas vindas do relatório (desfazer, indicador): descarta a cópia local.
    React.useEffect(() => setWidthsLocal(null), [savedWidths]);
    const finWidths = widthsLocal ?? savedWidths ?? {};
    const changeWidth = (key: string, w: number | null, all?: boolean): void => {
        const next = { ...finWidths };
        if (all) {
            // Shift: todas as colunas de valor com a mesma largura.
            Object.keys(next).forEach(k => k !== "__label" && delete next[k]);
            if (w === null) delete next.__all;
            else next.__all = w;
        } else if (w === null) delete next[key];
        else next[key] = w;
        setWidthsLocal(next);
        if (canEdit) bridge.saveWidths(next);
    };

    // ---- Visões salvas ----
    const baseViews: SavedView[] = savedViews ?? BUILTIN_VIEWS;
    // A Matriz tem visões próprias (na barra dela); aqui só as do Financeiro.
    const legacyMx: SavedView[] = [];
    const views: SavedView[] = [...baseViews, ...legacyMx];
    const mxStateRef = React.useRef<MatrixViewApi | null>(null);
    const [activeViewId, setActiveViewId] = React.useState<string | null>(null);
    const appliedKey = React.useRef("");
    function collapsedFromOpen(open: SavedView["open"]): Set<string> {
        const parents = model.rows.filter(r => r.hasChildren).map(r => r.id);
        if (open === "all") return new Set();
        if (open === "none") return new Set(parents);
        const keep = new Set(open);
        return new Set(parents.filter(id => !keep.has(id)));
    }
    const snapshot = (withPeriod: boolean): Omit<SavedView, "id" | "name" | "isDefault"> => {
        const parents = model.rows.filter(r => r.hasChildren).map(r => r.id);
        const openIds = parents.filter(id => !collapsed.has(id));
        return {
            total: effTotal,
            average: effAverage,
            position: effPosition,
            analysis: { vertical: !!effAnalysis.vertical, horizontal: !!effAnalysis.horizontal, yoy: !!effAnalysis.yoy },
            showAs: effShowAs,
            groupYears,
            collapsedYears: collapsedYears.length ? collapsedYears : undefined,
            open: openIds.length === parents.length ? "all" : openIds.length === 0 ? "none" : openIds,
            period: withPeriod && selection ? { years: selection.years, months: selection.months, ...(selection.keys ? { keys: selection.keys } : {}) } : null,
            ...(statementType === "matrix" && mxStateRef.current ? { matrix: mxStateRef.current.get() } : {})
        };
    };
    const keyOf = (v: Omit<SavedView, "id" | "name" | "isDefault">): string =>
        JSON.stringify([v.total, v.average, v.position, v.analysis, v.showAs, v.groupYears, v.collapsedYears ?? [], v.open]);
    const applyView = (v: SavedView): void => {
        if (v.matrix && mxStateRef.current) mxStateRef.current.set(v.matrix);
        if (v.filterOnly) {
            setActiveViewId(v.id);
            appliedKey.current = keyOf(snapshot(false));
            return;
        }
        setTotalsOverride({ column: v.total, average: v.average, position: v.position });
        setAnalysisOverride({ vertical: v.analysis.vertical, horizontal: v.analysis.horizontal, yoy: v.analysis.yoy });
        setShowAsOverride(v.showAs);
        setGroupYears(v.groupYears);
        setCollapsedYears(v.groupYears ? [] : v.collapsedYears ?? []);
        setCollapsed(collapsedFromOpen(v.open));
        if (v.period) {
            userPicked.current = true;
            setSelection({ years: v.period.years, months: v.period.months, ...(v.period.keys ? { keys: v.period.keys } : {}) });
        }
        setActiveViewId(v.id);
        appliedKey.current = keyOf({ ...v, period: null });
    };
    const viewModified = !!activeViewId && keyOf(snapshot(false)) !== appliedKey.current;
    const persistViews = (next: SavedView[]): void => {
        bridge.saveViews(next);
        // Visões antigas da Matriz passam a morar na lista única.
        if (legacyMx.length) bridge.saveMatrix({ ...matrixConfig, views: [] });
    };
    // Visão padrão: aplica Total, análises, Mês/Ano e período uma vez, ao abrir.
    const defaultApplied = React.useRef(false);
    const defaultSettingsApplied = React.useRef(false);
    React.useEffect(() => {
        if (defaultSettingsApplied.current || studioOpen) return;
        const dv = views.find(v => v.isDefault);
        if (!dv || !model.rows.length) return;
        defaultSettingsApplied.current = true;
        applyView(dv);
         
    }, [views, model.rows.length]);

    const toggleSet = (setter: React.Dispatch<React.SetStateAction<Set<string>>>) => (id: string): void =>
        setter(prev => {
            const n = new Set(prev);
            if (n.has(id)) n.delete(id);
            else n.add(id);
            return n;
        });

    const openStudio = (): void => {
        setStudioOpen(true);
        bridge.setFocusMode(true);
    };

    const closeStudio = (): void => {
        setStudioOpen(false);
        setDraft(null);
        bridge.setFocusMode(false);
        // Desliga a chave "Abrir tela de edição" do painel de formatação.
        if (openEditorRequested) bridge.setOpenEditor(false);
    };

    // Chave do painel de formatação: ligou → abre a tela de edição.
    React.useEffect(() => {
        if (openEditorRequested && studioCapable && !studioOpen) {
            setStudioOpen(true);
            bridge.setFocusMode(true);
        }
         
    }, [openEditorRequested, studioCapable]);

    const showFilter = periodPicker && hasDatePeriods(periods) && selection !== null;
    /** Barra recolhida: período, linhas, colunas e análises somem; fica um resumo que abre com um clique. */
    const startMin = periodUi?.collapsed === true;
    const [filtersMin, setFiltersMin] = React.useState(startMin);
    React.useEffect(() => setFiltersMin(startMin), [startMin]);

    /** Botões rápidos (Σ Total, Média, posição, AV/AH/YoY): mesmos no Financeiro e na Matriz. */
    const quickProps: QuickBarProps = {
        total: effTotal,
        average: effAverage,
        position: effPosition,
        showPosition: (model.yearGroup === "grouped" ? effAverage : effTotal || effAverage) && model.periods.length > 1,
        onTotals: patch => setTotalsOverride(prev => ({ ...(prev ?? {}), ...patch })),
        analysis: { vertical: !!effAnalysis.vertical, horizontal: !!effAnalysis.horizontal, yoy: !!effAnalysis.yoy },
        onAnalysis: (k, on) => setAnalysisOverride(prev => ({ ...(prev ?? {}), [k]: on })),
        // Líquida / Bruta só quando nenhuma linha base foi escolhida pelo nome.
        avBasis: effAnalysis.vertical && !(effAnalysis.verticalBase ?? "").trim() ? (effAnalysis.verticalBasis === "gross" ? "gross" : "net") : null,
        avBaseLabel: model.avBase?.label,
        avFallback: !!model.avBase?.fallback,
        onAvBasis: b => setAnalysisOverride(prev => ({ ...(prev ?? {}), verticalBasis: b })),
        totalTitle: statementType === "balance" ? "Coluna Saldo: último período" : "Coluna Total: soma dos períodos visíveis",
        yoyMissing,
        showAs: effShowAs,
        onShowAs: v => setShowAsOverride(v),
        showAsChoices,
        buttons
    };

    /** Clique no ano do cabeçalho: fecha os meses numa coluna, ou abre de novo. */
    const toggleYear = (year: number): void => {
        if (groupYears) {
            const all = Array.from(
                new Set(model.columns.flatMap(c => c.path.filter(p => /^\d{4}$/.test(p)).map(Number)))
            );
            setGroupYears(false);
            setCollapsedYears(all.filter(y => y !== year));
            return;
        }
        setCollapsedYears(prev => (prev.includes(year) ? prev.filter(y => y !== year) : [...prev, year]));
    };

    /** Exporta o que está na tela: Excel formatado (padrão) ou PDF paginado. */
    const [exportMsg, setExportMsg] = React.useState("");
    const exportAs = (kind: "xlsx" | "pdf"): void => {
        const title = model.rowLevelNames[0] || "Tabela";
        const table = exportFromModel(viewModel, title);
        if (!exportOk) {
            // Download bloqueado: copia a tabela para colar no Excel e explica o motivo.
            copyText(toTsv(table)).then(ok => {
                setExportMsg(ok ? EXPORT_BLOCKED_MSG : "Download bloqueado pelo Power BI e a cópia também não foi permitida aqui.");
                window.setTimeout(() => setExportMsg(""), 7000);
            });
            return;
        }
        const bytes = kind === "xlsx" ? buildXlsx(table, title) : buildPdf(table);
        bridge.exportFile(toBase64(bytes), safeFileName(title, kind), kind);
    };
    const rowDrill = !studioOpen && buttons.rows && hasDrill(drill?.rows) ? drill!.rows : null;
    const colDrill = !studioOpen && buttons.columns && hasDrill(drill?.columns) ? drill!.columns : null;
    // Agrupar colunas dentro do visual (funciona mesmo sem drill do Power BI).
    const showYearGroup = !studioOpen && buttons.columns && !!model.yearGroup;
    const showRowExpand = hasTree && buttons.rows;
    // Sem meses para agrupar (ex.: drill do Power BI subiu para Ano): desliga o agrupamento,
    // para as colunas não voltarem agrupadas sem o usuário pedir quando descer de novo.
    React.useEffect(() => {
        if (!model.yearGroup && (groupYears || collapsedYears.length) && !studioOpen) changeGroupYears(false);
         
    }, [model.yearGroup]);
    // Na Matriz os controles ficam na barra da própria tabela.
    const topDrill = !mxTable && !bsSides && !!(rowDrill || colDrill || showYearGroup || showRowExpand);
    // × fecha o "Salvar como padrão" sem mudar a tela; volta a aparecer se algo mudar de novo.
    const saveKey = JSON.stringify([totalsOverride, analysisOverride, groupYears, showAsOverride]);
    const [saveDismissed, setSaveDismissed] = React.useState("");
    const saveVisible =
        saveKey !== saveDismissed && buttons.save && canEdit && !studioOpen && (!!totalsOverride || !!analysisOverride || groupYears !== groupYearsDefault || (showAsOverride !== null && showAsOverride !== showAsDefault));
    const showAdjBtn = buttons.adjustments && model.hasAdjustments;
    const showViews = buttons.views && !studioOpen && !bsSides && !isMatrix;
    /** "Só a tabela": esconde a barra de cima, o selo e o botão Editar (o Editar do menu continua funcionando). */
    const bare = !studioOpen && (mxTable ? !!matrixUi?.tableOnly : !!buttons.tableOnly);
    /** Há botões na parte direita da barra de cima (senão o "⋯ Opções" ficaria vazio). */
    /** Relatório publicado com "Leitores podem personalizar" desligado: só a tabela e o filtro de período. */
    const viewerLocked = !canEdit && !studioOpen && buttons.viewerCustomize === false;
    const showBsToggle = statementType === "balance" && !studioOpen && buttons.balanceToggle !== false;
    const topTools =
        !viewerLocked && (showBsToggle || topDrill || (showViews && !isMatrix) || (analysisToggles && !isMatrix && !bsSides) || (buttons.exportBtn && !isMatrix && !studioOpen) || showAdjBtn || saveVisible || (showRowExpand && !mxTable && bsSides));


    const viewsMenu = showViews ? (
        <ViewsMenu
            views={views}
            activeId={activeViewId}
            modified={viewModified}
            canSave={canEdit}
            onApply={applyView}
            onCreate={(name, withPeriod) => {
                const v: SavedView = { id: newViewId(), name, ...snapshot(withPeriod) };
                persistViews([...views.filter(x => !x.filterOnly || x.id !== v.id), v]);
                setActiveViewId(v.id);
                appliedKey.current = keyOf(snapshot(false));
            }}
            onUpdate={id => {
                const old = views.find(v => v.id === id);
                persistViews(views.map(v => (v.id === id ? { ...v, ...snapshot(!!old?.period), filterOnly: undefined } : v)));
                setActiveViewId(id);
                appliedKey.current = keyOf(snapshot(false));
            }}
            onRename={(id, name) => persistViews(views.map(v => (v.id === id ? { ...v, name } : v)))}
            onDelete={id => {
                persistViews(views.filter(v => v.id !== id));
                if (activeViewId === id) setActiveViewId(null);
            }}
            onDefault={id => persistViews(views.map(v => ({ ...v, isDefault: v.id === id })))}
                                    />
    ) : null;

    return (
        <div
            ref={rootRef}
            style={rootStyle}
            className={`fs-root${theme.style === "statement" ? " fs-theme-statement-root" : theme.style === "card" ? " fs-theme-card-root" : ""}${frameCustom ? " fs-frame-custom" : ""}`}
            onClick={() => colMenu && setColMenu(null)}
            onContextMenu={e => {
                if (e.defaultPrevented || studioOpen) return;
                e.preventDefault();
                bridge.contextMenu(null, e.clientX, e.clientY);
            }}
        >
            {loadingMore ? <div className="fs-loading">Carregando todos os dados…</div> : null}
            {exportMsg ? <div className="mx-toast fs-export-toast">{exportMsg}</div> : null}
            {(showFilter || topTools) && !bare ? (
                <div className={`fs-topline ${barClass}${narrow ? " fs-topline-narrow" : ""}${viewerLocked ? " fs-viewer-locked" : ""}${filtersMin ? " fs-topline-filtermin" : ""}`}>
                    {filtersMin ? (
                        <div className="fs-period fs-period-min">
                            <button type="button" className="fs-filter-min" title="Mostrar os filtros e opções" aria-expanded={false} onClick={() => setFiltersMin(false)}>
                                <span className="fs-filter-caret">▸</span>
                                {showFilter ? (
                                    <>
                                        Período: <b>{describeSelection(selection!, periods) || "todo o período"}</b>
                                    </>
                                ) : (
                                    "Filtros e opções"
                                )}
                                {showAdjBtn && !showAdjustments ? <span className="fs-filter-min-tag">sem ajustes</span> : null}
                            </button>
                        </div>
                    ) : showFilter ? (
                        <>
                            <button type="button" className="fs-filter-toggle" title="Minimizar os filtros e opções" aria-expanded={true} aria-label="Minimizar os filtros e opções" onClick={() => setFiltersMin(true)}>
                                ▾
                            </button>
                            <PeriodFilter
                                periods={periods}
                                selection={selection!}
                                onChange={pickSelection}
                                ui={narrow && periodUi?.control !== "text" ? { ...(periodUi ?? DEFAULT_PERIOD_UI), control: "calendar" } : periodUi}
                            />
                        </>
                    ) : (
                        <div className="fs-period">
                            <button type="button" className="fs-filter-toggle" title="Minimizar os filtros e opções" aria-expanded={true} aria-label="Minimizar os filtros e opções" onClick={() => setFiltersMin(true)}>
                                ▾
                            </button>
                        </div>
                    )}
                    {filtersMin ? null : (
                    <div className="fs-compact-wrap" ref={toolsRef}>
                    {narrow && topTools ? (
                        <div className="fs-months fs-compact-btn">
                            <button
                                type="button"
                                className={`fs-month${toolsOpen ? " active" : ""}`}
                                aria-expanded={toolsOpen}
                                title="Linhas, colunas, totais e análises"
                                onClick={() => setToolsOpen(o => !o)}
                            >
                                ⋯ Opções
                            </button>
                        </div>
                    ) : null}
                    <div className={`fs-topline-tools${narrow ? ` fs-compact-tools${toolsOpen ? " open" : ""}` : ""}`}>
                    {showBsToggle ? (
                        <div className="fs-atoggles">
                            <div className="fs-months fs-bsview" role="group" aria-label="Visão do balanço">
                                {([["sides", "Consolidado", "Ativo | Passivo + PL lado a lado, no último mês do filtro, com indicadores"], ["table", "Mês a mês", "Contas nas linhas e um mês por coluna"]] as const).map(([k, l, t]) => (
                                    <button
                                        key={k}
                                        type="button"
                                        className={`fs-month${effBalanceView === k || (k === "sides" && effBalanceView !== "table") ? " active" : ""}`}
                                        title={t}
                                        onClick={() => {
                                            setBsViewLocal(k);
                                            // Quem edita: a escolha vira o padrão do relatório.
                                            if (canEdit) bridge.setSetting("layout", "balanceView", "dropdown", k);
                                        }}
                                    >
                                        {l}
                                    </button>
                                ))}
                            </div>
                        </div>
                    ) : null}
                    {topDrill ? (
                        <div className="fs-atoggles fs-drills">
                            {rowDrill ? (
                                <DrillControl role="rows" drill={rowDrill} onDrill={bridge.drill}>
                                    {showRowExpand ? (
                                        <button
                                            type="button"
                                            className="fs-month fs-drill-tree"
                                            title={allCollapsed ? "Abrir todas as contas (dentro do visual)" : "Fechar todas as contas (dentro do visual)"}
                                            onClick={allCollapsed ? expandAll : collapseAll}
                                        >
                                            {allCollapsed ? "▾ Expandir" : "▸ Recolher"}
                                        </button>
                                    ) : null}
                                </DrillControl>
                            ) : showRowExpand ? (
                                <RowExpandControl allCollapsed={allCollapsed} onExpand={expandAll} onCollapse={collapseAll} />
                            ) : null}
                            {showYearGroup ? (
                                <ColumnGroupControl grouped={model.yearGroup === "grouped"} onChange={changeGroupYears} />
                            ) : colDrill ? (
                                <DrillControl role="columns" drill={colDrill} onDrill={bridge.drill} />
                            ) : null}
                        </div>
                    ) : null}
                    {saveVisible ? (
                        <div className="fs-atoggles">
                            <button
                                type="button"
                                className="fs-chip fs-chip-save"
                                title="Guardar Total, Média, AV/AH/YoY e Mês/Ano como estão agora como padrão do relatório"
                                onClick={() => {
                                    bridge.setTotals({
                                        column: effTotal,
                                        average: effAverage,
                                        position: effPosition,
                                        groupYears,
                                        ...(showAsOverride ? { showAs: showAsOverride } : {})
                                    });
                                    if (analysisOverride) bridge.setAnalysis(analysisOverride);
                                    setTotalsOverride(null);
                                    setAnalysisOverride(null);
                                    setShowAsOverride(null);
                                }}
                            >
                                ✓ Salvar como padrão
                            </button>
                            <button
                                type="button"
                                className="fs-chip fs-chip-discard"
                                title="Fechar sem salvar (a tela continua como está)"
                                aria-label="Fechar"
                                onClick={() => setSaveDismissed(saveKey)}
                            >
                                ×
                            </button>
                        </div>
                    ) : null}
                    {showAdjBtn ? (
                        <div className="fs-atoggles">
                            <button
                                type="button"
                                className={`fs-chip fs-chip-adj${showAdjustments ? " active" : ""}`}
                                title={showAdjustments ? "Mostrando com provisões e valores modificados (*). Clique para ver os valores originais." : "Mostrando os valores originais. Clique para incluir as provisões e modificações."}
                                onClick={() => setShowAdjustments(v => !v)}
                            >
                                ✱ {showAdjustments ? "Com ajustes" : "Sem ajustes"}
                            </button>
                        </div>
                    ) : null}
                    {showRowExpand && !mxTable && bsSides ? (
                        <div className="fs-atoggles">
                            <button
                                type="button"
                                className="fs-chip"
                                title={allCollapsed ? "Abrir todas as contas" : "Fechar todas as contas"}
                                onClick={allCollapsed ? expandAll : collapseAll}
                            >
                                {allCollapsed ? "▾ Expandir" : "▸ Recolher"}
                            </button>
                        </div>
                    ) : null}
                    {showViews && !isMatrix ? <div className="fs-atoggles">{viewsMenu}</div> : null}
                    {analysisToggles && !isMatrix && !bsSides ? <QuickBar {...quickProps} /> : null}
                    {buttons.exportBtn && !isMatrix && !studioOpen ? (
                        <div className="fs-atoggles fs-export">
                            <ExportButton onExcel={() => exportAs("xlsx")} onPdf={() => exportAs("pdf")} />
                        </div>
                    ) : null}
                    </div>
                    </div>
                    )}
                </div>
            ) : null}
            {yoyMissing && !studioOpen && !isMatrix ? (
                <div className="fs-yoy-warn">
                    <b>YoY sem dados:</b> o relatório não trouxe o ano anterior às colunas. Tire o filtro de ano da página/relatório (ou inclua o ano anterior) para o
                    visual comparar; o filtro de Ano da barra do visual pode continuar no ano atual.
                </div>
            ) : null}
            {model.rowSubtotalsMissing && canEdit && !studioOpen ? (
                <div className="fs-yoy-warn">
                    <b>Subtotais de linha desligados:</b> o Power BI não mandou o total de cada grupo, então o visual está somando as contas. Linhas que a
                    medida calcula no grupo (EBITDA, Lucro Bruto...) só aparecem com os subtotais ligados.{" "}
                    {bridge.enableRowSubtotals ? (
                        <button type="button" className="fs-link-btn" onClick={() => bridge.enableRowSubtotals?.()}>
                            Ligar subtotais de linha
                        </button>
                    ) : null}
                </div>
            ) : null}
            {studioCapable && !studioOpen && showEditButton && !bare ? (
                <button type="button" className="fs-edit-fab" onClick={openStudio} title="Editar estrutura (Studio)">
                    <span className="fs-fx">fx</span> Editar
                </button>
            ) : null}
            {mxTable ? (
                <MatrixTable
                    model={model}
                    config={mConfig}
                    theme={matrixTheme ? { ...theme, ...matrixTheme } : theme}
                    locale={locale}
                    canEdit={canEdit}
                    selectedIds={selectedIds}
                    onConfig={updateMatrix}
                    bridge={bridge}
                    chartsAllowed={showCharts}
                    showColumnTotal={showColumnTotal}
                    showAverageColumn={showAverageColumn}
                    onTotals={bridge.setTotals}
                    drill={studioOpen ? null : { rows: rowDrill, columns: colDrill }}
                    quick={undefined}
                    barClass={barClass}
                    yearGroup={showYearGroup ? model.yearGroup : undefined}
                    totalsPosition={totalsPosition}
                    averageBase={averageBase}
                    onGroupYears={changeGroupYears}
                    showExportBtn={buttons.exportBtn}
                    ui={matrixUi}
                    fullModel={fullModel}
                    stateRef={mxStateRef}
                    onYearToggle={toggleYear}
                    onDrill={bridge.drill}
                    onDrillInto={bridge.drillInto}
                />
            ) : null}
            {isMatrix && !mxTable ? (
                <MatrixToolbar
                    config={mConfig}
                    columns={model.columns}
                    levelNames={levelNames}
                    search={search}
                    activeFilters={activeFilters}
                    onSearch={setSearch}
                    onClearAll={() => {
                        setFilters({});
                        setSearch("");
                        setSort(null);
                    }}
                    onConfig={updateMatrix}
                    showRowTotal={showRowTotal}
                    showColumnTotal={showColumnTotal}
                    canEdit={canEdit}
                    onTotals={bridge.setTotals}
                />
            ) : null}
            {isMatrix && !mxTable && showCharts && mConfig.view !== "table" ? (
                <div className={`fs-mchart-box${mConfig.view === "chart" ? " full" : ""}`} ref={chartBoxRef}>
                    <MatrixChart
                        rows={viewRows}
                        columns={model.columns}
                        type={mConfig.chartType}
                        columnId={mConfig.chartColumnId}
                        level={mConfig.chartLevel}
                        top={mConfig.chartTop}
                        accent={theme.accentColor}
                        textColor={theme.textColor}
                        locale={locale}
                        height={mConfig.view === "chart" ? chartBoxH : 230}
                        onSelectRow={(row, e) => row.selectionId && bridge.select(row, e.ctrlKey || e.metaKey)}
                    />
                </div>
            ) : null}
            {bsSides ? (
                <BalanceSheetView
                    model={viewModel}
                    spec={effectiveSpec}
                    periods={periods}
                    locale={locale}
                    showKpis={balanceKpis}
                    collapsed={collapsed}
                    onToggle={toggleSet(setCollapsed)}
                    selectedIds={selectedIds}
                    onRowClick={(row, e, col) => {
                        const multi = e.ctrlKey || e.metaKey;
                        if (col && (row.matrixNodes?.length || row.matrixNode)) bridge.selectCell(row, col, multi);
                        else if (row.selectionId) bridge.select(row, multi);
                    }}
                    onContextMenu={(row, col, e) => bridge.contextMenu(row, e.clientX, e.clientY, col ?? null)}
                    onHover={(row, col, cell, e) => bridge.showTooltip(row, col, cell, e.clientX, e.clientY)}
                    onLeave={() => bridge.hideTooltip()}
                />
            ) : null}
            {!bsSides && !mxTable && (!isMatrix || mConfig.view !== "chart") ? (
            <FinancialGrid
                diagnostics={canEdit}
                widths={finWidths}
                onWidth={studioOpen ? undefined : changeWidth}
                model={viewModel}
                onYearToggle={studioOpen ? undefined : toggleYear}
                headerMarks={isMatrix ? headerMarks : undefined}
                headerMenus={isMatrix}
                drillableHeaders={!isMatrix && !!colDrill?.canDown}
                boldAnalysis={boldAnalysis}
                onHeaderClick={
                    !isMatrix && colDrill?.canDown
                        ? (col, e) => {
                              // Cabeçalho do ano: drill down só nesse ano.
                              if (col.kind !== "data" || col.derived || !(col.matrixNodes?.length || col.matrixNode)) return;
                              e.stopPropagation();
                              bridge.drillInto(col);
                          }
                        : isMatrix
                        ? (col, e) => {
                              e.stopPropagation();
                              if (col.derived) return;
                              const rect = rootRef.current?.getBoundingClientRect();
                              const w = rect?.width ?? 800;
                              setColMenu({
                                  col,
                                  x: Math.max(4, Math.min(e.clientX - (rect?.left ?? 0) - 20, w - 250)),
                                  y: e.clientY - (rect?.top ?? 0) + 12
                              });
                          }
                        : undefined
                }
                spec={effectiveSpec}
                collapsed={collapsed}
                onToggle={toggleSet(setCollapsed)}
                onExpandAll={expandAll}
                onCollapseAll={collapseAll}
                expandedDetails={expandedDetails}
                onToggleDetail={toggleSet(setExpandedDetails)}
                selectedIds={selectedIds}
                onRowClick={(row, e) => {
                    if (row.selectionId) bridge.select(row, e.ctrlKey || e.metaKey);
                }}
                onCellClick={(row, col, e) => {
                    const multi = e.ctrlKey || e.metaKey;
                    if (col.kind === "data" && (!col.derived || col.derived.type === "total") && col.valueSourceIndex >= 0 && (row.matrixNodes?.length || row.matrixNode)) {
                        bridge.selectCell(row, col, multi);
                    } else if (row.selectionId) bridge.select(row, multi);
                }}
                activeCell={selectedCell}
                onBackgroundClick={() => bridge.clearSelection()}
                onRowContextMenu={(row, e) => {
                    e.preventDefault();
                    bridge.contextMenu(row, e.clientX, e.clientY);
                }}
                onCellContextMenu={(row, col, e) => bridge.contextMenu(row, e.clientX, e.clientY, col)}
                onCellHover={(row, col, cell, e) => bridge.showTooltip(row, col, cell, e.clientX, e.clientY)}
                onCellLeave={() => bridge.hideTooltip()}
            />
            ) : null}
            {colMenu ? (
                <ColumnMenu
                    column={colMenu.col}
                    x={colMenu.x}
                    y={colMenu.y}
                    filter={filters[colMenu.col.id]}
                    sort={sort}
                    chartType={mConfig.microCharts.find(m => m.columnId === colMenu.col.id)?.type ?? "none"}
                    canEditCharts={canEdit}
                    onSort={dir => setSort(dir ? { columnId: colMenu.col.id, dir } : null)}
                    onFilter={f =>
                        setFilters(prev => {
                            const n = { ...prev };
                            if (f) n[colMenu.col.id] = f;
                            else delete n[colMenu.col.id];
                            return n;
                        })
                    }
                    onChart={t => setColumnChart(colMenu.col.id, t)}
                    onClose={() => setColMenu(null)}
                />
            ) : null}
            {studioOpen && draft ? (
                <div className="fs-studio-modal" role="dialog" aria-modal="true" aria-label="Financial Studio">
                    <div className="fs-studio-modal-box">
                        <StudioEditor
                            panelBar={{ color: periodUi?.color ?? "bw", shape: periodUi?.shape ?? "square" }}
                            settings={settingsSchema}
                            onSetting={bridge.setSetting}
                            draft={draft}
                            model={model}
                            dirty={dirty}
                            specError={specError}
                            statementType={statementType}
                            onStatementTypeChange={bridge.setStatementType}
                            columnOrder={columnOrder}
                            onColumnOrderChange={bridge.setColumnOrder}
                            openState={openState}
                            onOpenStateChange={bridge.setOpenState}
                            analysis={analysis}
                            onAnalysisChange={bridge.setAnalysis}
                            showRowTotal={showRowTotal}
                            showColumnTotal={showColumnTotal}
                    showAverageColumn={showAverageColumn}
                            onTotals={bridge.setTotals}
                            onChange={editDraft}
                            canUndo={past.length > 0}
                            canRedo={future.length > 0}
                            onUndo={undo}
                            onRedo={redo}
                            onSave={() => bridge.save(draft)}
                            onDiscard={() => setDraft(cloneSpec({ ...spec, theme }))}
                            onClose={closeStudio}
                            matrixEditor={
                                statementType === "matrix"
                                    ? api => (
                                          <MatrixTable
                                              model={model}
                                              config={mConfig}
                                              theme={draft.theme}
                                              locale={locale}
                                              canEdit={true}
                                              selectedIds={emptySet}
                                              onConfig={updateMatrix}
                                              bridge={bridge}
                                              chartsAllowed={showCharts}
                                              showColumnTotal={showColumnTotal}
                    showAverageColumn={showAverageColumn}
                                              onTotals={bridge.setTotals}
                                              editor={api}
                                          />
                                      )
                                    : undefined
                            }
                            balancePreview={
                                statementType === "balance"
                                    ? pick => (
                                          <BalanceSheetView
                                              model={model}
                                              spec={draft}
                                              periods={periods}
                                              locale={locale}
                                              showKpis={balanceKpis}
                                              collapsed={studioBsCollapsed}
                                              onToggle={toggleSet(setStudioBsCollapsed)}
                                              onRowClick={row => pick(row.id)}
                                          />
                                      )
                                    : undefined
                            }
                        />
                    </div>
                </div>
            ) : null}
            {canEdit && !studioOpen && showDataInfo && !bare ? <DataInfo periods={periods} model={model} onHide={() => bridge.hideDataInfo()} /> : null}
        </div>
    );
};
