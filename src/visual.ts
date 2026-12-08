/*
 *  Financial Studio & Matrix Grid
 *  Autor: Thalis Rebouças <thalisreboucasdeoliveira@gmail.com>
 *
 *  Integração com o ciclo de vida do Power BI: update, persistProperties,
 *  selectionManager, tooltipService, menu de contexto e Advanced Edit Mode.
 */

"use strict";

import powerbi from "powerbi-visuals-api";
import { isTableDataView, tableToMatrix } from "./engine/tableToMatrix";
import { SavedView, parseViews } from "./types/savedViews";
import * as React from "react";
import { Root, createRoot } from "react-dom/client";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import "./../style/visual.less";

import { VisualFormattingSettingsModel } from "./settings";
import { OnObjectFormatting } from "./onObject";
import { ColumnModel, DEFAULT_MATRIX_CONFIG, FinancialSpec, MatrixConfig, ProcessedRow, createEmptySpec } from "./types/financialTypes";
import { parseSpecText, serializeSpec } from "./engine/specStore";
import { processMatrix } from "./engine/matrixProcessor";
import { FinancialStudioApp, HostBridge } from "./components/FinancialStudioApp";
import { legacyBarStyle } from "./components/PeriodPicker";
import { DrillInfo, DrillRole, DrillState } from "./components/DrillControl";

const DRILL_DISABLED = true;
/** Host sem seleção (lista de detalhe): o motor deixa as linhas sem selectionId. */
const NO_SELECTION_BUILDER = {
    withMatrixNode: () => NO_SELECTION_BUILDER,
    withMeasure: () => NO_SELECTION_BUILDER,
    createSelectionId: (): undefined => undefined
};
const NO_SELECTION_HOST = { createSelectionIdBuilder: () => NO_SELECTION_BUILDER } as unknown as powerbi.extensibility.visual.IVisualHost;

/** Mostra o erro na tela em vez de deixar o visual em branco. */
class ErrorBoundary extends React.Component<{ children?: React.ReactNode; resetKey: number }, { error: string | null }> {
    state = { error: null as string | null };
    static getDerivedStateFromError(e: unknown): { error: string } {
        return { error: e instanceof Error ? `${e.message}\n${(e.stack || "").split("\n").slice(0, 4).join("\n")}` : String(e) };
    }
    componentDidUpdate(prev: { resetKey: number }): void {
        if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
    }
    render(): React.ReactNode {
        if (this.state.error) {
            return React.createElement(
                "div",
                { className: "fs-crash" },
                React.createElement("strong", null, "Financial Studio: erro ao desenhar a tabela"),
                React.createElement("pre", null, this.state.error)
            );
        }
        return this.props.children;
    }
}

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import IVisualEventService = powerbi.extensibility.IVisualEventService;
import ISelectionManager = powerbi.extensibility.ISelectionManager;
import ISelectionId = powerbi.visuals.ISelectionId;
import ITooltipService = powerbi.extensibility.ITooltipService;
import VisualTooltipDataItem = powerbi.extensibility.VisualTooltipDataItem;
import DataView = powerbi.DataView;

export class Visual implements IVisual {
    private readonly host: IVisualHost;
    private readonly events: IVisualEventService;
    private readonly selectionManager: ISelectionManager;
    private readonly tooltipService: ITooltipService;
    private readonly formattingSettingsService: FormattingSettingsService;
    private root: Root;
    private container: HTMLElement;
    private readonly element: HTMLElement;
    private destroyed = false;
    private resizeObserver?: ResizeObserver;
    private lastSize = "";
    private readonly bridge: HostBridge;
    /** Formatação no próprio visual (on-object) do Power BI Desktop. */
    public visualOnObjectFormatting?: powerbi.extensibility.visual.VisualOnObjectFormatting;
    private readonly onObject: OnObjectFormatting;

    private formattingSettings: VisualFormattingSettingsModel = new VisualFormattingSettingsModel();
    private dataView: DataView | undefined;
    private spec: FinancialSpec = createEmptySpec();
    private readonly matrixSpec: FinancialSpec = createEmptySpec();
    private matrixConfig: MatrixConfig = { ...DEFAULT_MATRIX_CONFIG };
    private matrixText = "";
    private viewsText = "";
    private widthsText = "";
    private savedWidths: Record<string, number> | undefined = undefined;
    private savedViews: SavedView[] | null = null;
    /** Caches para não recalcular a tabela inteira a cada clique/redimensionamento. */
    private themeKey = "";
    private themeCache: ReturnType<VisualFormattingSettingsModel["toTheme"]> | undefined;
    private specViewKey = "";
    private specViewCache: FinancialSpec | undefined;
    private cellIdCache = new Map<string, ISelectionId[]>();
    private tooltipKey = "";
    private readonly onVisibility = (): void => {
        if (document.visibilityState === "visible") this.render();
    };
    private loadingMore = false;
    private specText = "";
    private dataVersion = 0;
    private canEdit = false;
    private advancedEdit = false;
    private selectedIds = new Set<string>();
    private selectedCell: { rowId: string; colId: string } | undefined;
    private rowIdBySelectionKey = new Map<string, string>();

    constructor(options?: VisualConstructorOptions) {
        if (!options) throw new Error("Financial Studio: VisualConstructorOptions ausente.");
        this.host = options.host;
        this.events = options.host.eventService;
        this.selectionManager = options.host.createSelectionManager();
        this.tooltipService = options.host.tooltipService;
        this.formattingSettingsService = new FormattingSettingsService();

        this.element = options.element;
        this.container = document.createElement("div");
        this.container.className = "fs-host";
        options.element.appendChild(this.container);
        this.root = createRoot(this.container);
        this.onObject = new OnObjectFormatting(options.host, options.element, () => this.formattingSettings.statementType === "matrix");
        this.visualOnObjectFormatting = this.onObject;

        // Ao voltar de outra aba o visual reaparece: redesenha quando ganha tamanho de novo.
        try {
            this.resizeObserver = new ResizeObserver(() => {
                const size = `${this.element.clientWidth}x${this.element.clientHeight}`;
                if (size === this.lastSize) return;
                const wasHidden = this.lastSize === "" || this.lastSize.startsWith("0x") || this.lastSize.endsWith("x0");
                this.lastSize = size;
                if (wasHidden && this.element.clientWidth > 0 && this.element.clientHeight > 0) {
                    this.dataVersion++;
                    this.render();
                }
            });
            this.resizeObserver.observe(this.element);
        } catch {
            // ResizeObserver indisponível: segue sem o redesenho automático.
        }
        document.addEventListener("visibilitychange", this.onVisibility);

        // Seleções vindas de bookmarks / outros visuais.
        this.selectionManager.registerOnSelectCallback(ids => {
            if (!ids || !ids.length) this.selectedCell = undefined;
            this.selectedIds = new Set(
                (ids as unknown as ISelectionId[]).map(id => this.rowIdBySelectionKey.get(id.getKey())).filter((x): x is string => !!x)
            );
            this.render();
        });

        this.bridge = {
            process: (spec, visiblePeriods, analysisOverride, flags) => {
                const fs = this.formattingSettings;
                // Lista de detalhe: sem seleção cruzada (as linhas não são nós da matriz do Power BI).
                const model = processMatrix(this.dataView, spec, this.fromTable() ? NO_SELECTION_HOST : this.host, this.host.locale || "pt-BR", {
                    mode: fs.mode,
                    codeHierarchy: fs.codeHierarchy,
                    showGrandTotal: fs.showGrandTotal,
                    showColumnSubtotals: fs.showColumnSubtotals,
                    totalColumn:
                        flags?.totalColumn === undefined
                            ? fs.totalColumn
                            : flags.totalColumn
                            ? fs.totalColumn !== "none"
                                ? fs.totalColumn
                                : fs.statementType === "balance"
                                ? "last"
                                : "sum"
                            : "none",
                    averageColumn: flags?.averageColumn ?? fs.averageColumn,
                    groupYears: !!flags?.groupYears,
                    totalsPosition: flags?.totalsPosition ?? fs.totalsPosition,
                    averageBase: fs.averageBase,
                    showAs: flags?.showAs ?? fs.showAs,
                    neutralBand: fs.neutralBand,
                    scenarios: fs.scenarioOptions,
                    collapsedYears: flags?.collapsedYears,
                    analysis:
                        fs.mode === "matrix"
                            ? { ...fs.analysisOptions, ...(analysisOverride ?? {}), display: "columns" }
                            : { ...fs.analysisOptions, ...(analysisOverride ?? {}) },
                    monthGrouping: fs.statementType === "balance" ? "last" : fs.statementType === "dre" ? "sum" : null,
                    yearsDescending: fs.yearsDescending,
                    columnOrder: fs.columnOrder,
                    monthLabel: fs.monthLabel,
                    visiblePeriods,
                    applyAdjustments: flags?.adjustments !== false
                });
                this.rowIdBySelectionKey.clear();
                this.cellIdCache.clear();
                model.rows.forEach(r => {
                    if (r.selectionId) this.rowIdBySelectionKey.set(r.selectionId.getKey(), r.id);
                });
                return model;
            },
            save: spec => this.persistSpec(spec),
            setTotals: patch => {
                const props: Record<string, powerbi.DataViewPropertyValue> = {};
                if (patch.row !== undefined) props.showGrandTotal = patch.row;
                if (patch.column !== undefined) {
                    props.totalColumn = patch.column ? (this.formattingSettings.statementType === "balance" ? "last" : "sum") : "none";
                }
                if (patch.average !== undefined) props.averageColumn = patch.average;
                if (patch.position !== undefined) props.totalsPosition = patch.position;
                if (patch.averageBase !== undefined) props.averageBase = patch.averageBase;
                const merge: powerbi.VisualObjectInstance[] = [];
                if (Object.keys(props).length) merge.push({ objectName: "totals", selector: null as unknown as powerbi.data.Selector, properties: props });
                if (patch.groupYears !== undefined) {
                    merge.push({ objectName: "layout", selector: null as unknown as powerbi.data.Selector, properties: { groupYears: patch.groupYears } });
                }
                if (patch.showAs !== undefined) {
                    merge.push({ objectName: "analysis", selector: null as unknown as powerbi.data.Selector, properties: { showAs: patch.showAs } });
                }
                if (merge.length) this.host.persistProperties({ merge });
            },
            saveWidths: widths => {
                const text = JSON.stringify(widths);
                this.widthsText = text;
                this.savedWidths = widths;
                this.host.persistProperties({
                    merge: [{ objectName: "financialSpec", selector: null as unknown as powerbi.data.Selector, properties: { widths: text } }]
                });
            },
            saveViews: views => {
                const text = JSON.stringify(views);
                this.viewsText = text;
                this.savedViews = views;
                this.host.persistProperties({
                    merge: [{ objectName: "financialSpec", selector: null as unknown as powerbi.data.Selector, properties: { viewsSpec: text } }]
                });
                this.render();
            },
            saveMatrix: config => {
                const text = JSON.stringify(config);
                this.matrixText = text;
                this.matrixConfig = config;
                this.host.persistProperties({
                    merge: [{ objectName: "financialSpec", selector: null as unknown as powerbi.data.Selector, properties: { matrixSpec: text } }]
                });
            },
            setAnalysis: patch => {
                const props: Record<string, powerbi.DataViewPropertyValue> = {};
                (Object.keys(patch) as (keyof typeof patch)[]).forEach(k => {
                    const v = patch[k];
                    if (v !== undefined) props[k] = v as powerbi.DataViewPropertyValue;
                });
                this.host.persistProperties({
                    merge: [{ objectName: "analysis", selector: null as unknown as powerbi.data.Selector, properties: props }]
                });
            },
            enableRowSubtotals: () => {
                this.host.persistProperties({
                    merge: [
                        {
                            objectName: "subTotals",
                            selector: null as unknown as powerbi.data.Selector,
                            properties: { rowSubtotals: true, rowSubtotalsPerLevel: false }
                        }
                    ]
                });
            },
            setSetting: (objectName, name, kind, value) => {
                const v: powerbi.DataViewPropertyValue = kind === "color" ? ({ solid: { color: String(value) } } as unknown as powerbi.DataViewPropertyValue) : value;
                this.host.persistProperties({
                    merge: [{ objectName, selector: null as unknown as powerbi.data.Selector, properties: { [name]: v } }]
                });
            },
            hideDataInfo: () => {
                this.host.persistProperties({
                    merge: [{ objectName: "editor", selector: null as unknown as powerbi.data.Selector, properties: { dataInfo: false } }]
                });
            },
            setOpenEditor: on => {
                this.host.persistProperties({
                    merge: [{ objectName: "editor", selector: null as unknown as powerbi.data.Selector, properties: { openEditor: on } }]
                });
            },
            setOpenState: state => {
                this.host.persistProperties({
                    merge: [{ objectName: "layout", selector: null as unknown as powerbi.data.Selector, properties: { openState: state } }]
                });
            },
            setColumnOrder: order => {
                this.host.persistProperties({
                    merge: [
                        {
                            objectName: "layout",
                            selector: null as unknown as powerbi.data.Selector,
                            properties: { columnOrder: order, yearsDescending: order !== "chrono" }
                        }
                    ]
                });
            },
            setStatementType: type => {
                this.host.persistProperties({
                    merge: [
                        {
                            objectName: "layout",
                            selector: null as unknown as powerbi.data.Selector,
                            properties: { statementType: type }
                        }
                    ]
                });
            },
            select: (row, multi) => {
                this.selectedCell = undefined;
                this.selectRow(row, multi);
            },
            selectRows: rows => {
                const ids = rows.map(r => r.selectionId).filter((x): x is ISelectionId => !!x);
                this.selectedCell = undefined;
                const done = (sel: ISelectionId[]): void => {
                    this.selectedIds = new Set(sel.map(id => this.rowIdBySelectionKey.get(id.getKey())).filter((x): x is string => !!x));
                    this.render();
                };
                if (!ids.length) this.selectionManager.clear().then(() => done([]));
                else this.selectionManager.select(ids, false).then(sel => done(sel as unknown as ISelectionId[]));
            },
            canExport: () => {
                try {
                    const svc = this.host.downloadService;
                    if (!svc) return Promise.resolve(false);
                    return Promise.resolve(svc.exportStatus()).then(st => (st as unknown as number) === 0 /* PrivilegeStatus.Allowed */);
                } catch {
                    return Promise.resolve(false);
                }
            },
            exportFile: (content, fileName, kind = "csv") => {
                try {
                    // Excel e PDF vão em base64 (exigência do Power BI para .xlsx/.pdf).
                    const type = kind === "csv" ? "csv" : "base64";
                    const desc = kind === "xlsx" ? "Planilha do Excel" : kind === "pdf" ? "Documento PDF" : "Tabela exportada";
                    this.host.downloadService?.exportVisualsContent(content, fileName, type, desc);
                } catch {
                    // Download bloqueado pelo administrador.
                }
            },
            selectCell: (row, col, multi) => {
                const same = this.selectedCell && this.selectedCell.rowId === row.id && this.selectedCell.colId === col.id;
                if (same && !multi) {
                    this.selectionManager.clear().then(() => {
                        this.selectedCell = undefined;
                        this.selectedIds.clear();
                        this.render();
                    });
                    return;
                }
                const ids = this.cellSelectionIds(row, col);
                if (!ids.length) {
                    this.selectRow(row, multi);
                    return;
                }
                this.selectionManager.select(ids.length === 1 ? ids[0] : ids, multi).then(() => {
                    this.selectedCell = { rowId: row.id, colId: col.id };
                    this.selectedIds.clear();
                    this.render();
                });
            },
            clearSelection: () => {
                this.selectionManager.clear().then(() => {
                    this.selectedCell = undefined;
                    this.selectedIds.clear();
                    this.render();
                });
            },
            contextMenu: (row, x, y, col) => {
                // Célula: conta + mês (drill-through chega filtrado nos dois). Linha: só a conta.
                let id: ISelectionId = row?.selectionId ?? ({} as ISelectionId);
                let colPart = "";
                if (row && col) {
                    const cellId = this.cellSelectionIds(row, col)[0];
                    if (cellId) {
                        id = cellId;
                        colPart = (col.matrixNodes ?? (col.matrixNode ? [col.matrixNode] : [])).map(n => String(n.value ?? "")).join(" › ");
                        const mName = this.dataView?.matrix?.valueSources?.[col.valueSourceIndex]?.displayName;
                        if (mName) colPart = colPart ? `${colPart}  +  ${mName}` : mName;
                    }
                }
                this.selectionManager.showContextMenu(id, { x, y });
                // Diagnóstico (só no modo de edição): o que foi enviado ao Power BI para o drill-through.
                if (this.canEdit) {
                    const rowPart = row?.selectionId ? (row.pathLabels ?? [row.label]).join(" › ") : "";
                    this.flashInfo(
                        rowPart
                            ? `Drill-through recebe: ${rowPart}${colPart ? `  +  ${colPart}` : ""}`
                            : "Sem ponto de dados: o Power BI mostra só o menu básico (clique numa conta ou valor)."
                    );
                }
            },
            showTooltip: (row, col, cell, x, y) => {
                // Dica moderna: levar conta + mês permite "Drill-through" direto na dica.
                const ident = col ? this.cellSelectionIds(row, col)[0] ?? row.selectionId : row.selectionId;
                this.showTooltip(row, col?.label ?? null, cell?.text ?? null, x, y, col?.formula, cell?.note, cell?.adjusted ? cell.original : undefined, ident);
            },
            hideTooltip: () => {
                if (!this.tooltipKey) return;
                this.tooltipKey = "";
                this.tooltipService.hide({ immediately: true, isTouchEvent: false });
            },
            drill: (role, type) => {
                try {
                    const drillType =
                        type === "up" ? powerbi.DrillType.Up : type === "next" ? powerbi.DrillType.MoveToNextlevel : powerbi.DrillType.Down;
                    this.host.drill({ roleName: role, drillType } as powerbi.DrillArgs);
                } catch {
                    // Host sem a API de drill: os botões do cabeçalho do Power BI continuam valendo.
                }
            },
            drillInto: col => {
                const matrix = this.dataView?.matrix;
                const nodes = col.matrixNodes?.length ? col.matrixNodes : col.matrixNode ? [col.matrixNode] : [];
                if (!matrix || !nodes.length) return;
                try {
                    let b = this.host.createSelectionIdBuilder();
                    for (const n of nodes) b = b.withMatrixNode(n, matrix.columns.levels);
                    // Com o drill ligado, selecionar o período faz o Power BI descer nele.
                    this.selectionManager.select(b.createSelectionId(), false);
                } catch {
                    // Nó sem identidade: nada a fazer.
                }
            },
            setFocusMode: on => {
                try {
                    this.host.switchFocusModeState(on);
                } catch {
                    // Host sem suporte a modo foco: o Studio abre no próprio tamanho do visual.
                }
            }
        };
    }

    public update(options: VisualUpdateOptions): void {
        this.events.renderingStarted(options);
        try {
            // Updates de redimensionar / troca de aba podem vir sem dados:
            // mantém os últimos dados bons em vez de apagar a tabela.
            const incoming = options.dataViews && options.dataViews[0];
            // Colunas de detalhe: lista do Power BI (consulta de tabela) vira matriz em memória.
            if (incoming) this.dataView = isTableDataView(incoming) ? tableToMatrix(incoming) : incoming;

            // Dados grandes: o Power BI entrega em partes. Pede o restante
            // (agregando) até completar, como a matriz nativa.
            if (this.dataView?.metadata?.segment) {
                this.loadingMore = this.host.fetchMoreData(true);
            } else {
                this.loadingMore = false;
                if (incoming && DRILL_DISABLED && !this.fromTable()) this.autoExpand();
            }
            if (this.dataView) {
                this.formattingSettings = this.formattingSettingsService.populateFormattingSettingsModel(
                    VisualFormattingSettingsModel,
                    this.dataView
                );
                // Estilo antigo salvo e cor/formato novos ainda não escolhidos: converte.
                const lay = this.dataView.metadata?.objects?.layout as Record<string, unknown> | undefined;
                if (lay && lay.periodStyle !== undefined) {
                    const old = legacyBarStyle(String(lay.periodStyle));
                    this.formattingSettings.legacyBar = {
                        color: lay.periodColor === undefined ? old.color : undefined,
                        shape: lay.periodShape === undefined ? old.shape : undefined
                    };
                } else {
                    this.formattingSettings.legacyBar = null;
                }
            }

            this.formattingSettings.applyVisibility();

            const objects = this.dataView?.metadata?.objects;
            const text = String((objects?.financialSpec?.spec as string | undefined) ?? "");
            const wText = String((objects?.financialSpec?.widths as string | undefined) ?? "");
            if (wText !== this.widthsText) {
                this.widthsText = wText;
                try {
                    const w = wText ? JSON.parse(wText) : undefined;
                    this.savedWidths = w && typeof w === "object" ? (w as Record<string, number>) : undefined;
                } catch {
                    this.savedWidths = undefined;
                }
            }
            const vText = String((objects?.financialSpec?.viewsSpec as string | undefined) ?? "");
            if (vText !== this.viewsText) {
                this.viewsText = vText;
                this.savedViews = parseViews(vText);
            }
            const mText = String((objects?.financialSpec?.matrixSpec as string | undefined) ?? "");
            if (mText !== this.matrixText) {
                this.matrixText = mText;
                try {
                    const parsed = mText ? (JSON.parse(mText) as Partial<MatrixConfig>) : {};
                    this.matrixConfig = {
                        ...DEFAULT_MATRIX_CONFIG,
                        ...parsed,
                        microCharts: Array.isArray(parsed.microCharts) ? parsed.microCharts : [],
                        columns: parsed.columns && typeof parsed.columns === "object" ? parsed.columns : {},
                        views: Array.isArray(parsed.views) ? parsed.views : []
                    };
                } catch {
                    this.matrixConfig = { ...DEFAULT_MATRIX_CONFIG };
                }
            }
            if (text !== this.specText) {
                this.specText = text;
                const parsed = parseSpecText(text);
                this.spec = parsed.spec;
                if (parsed.errors.length) {
                    this.host.displayWarningIcon(
                        "Spec do Financial Studio inválida",
                        parsed.errors.join("\n")
                    );
                }
            }

            this.canEdit = options.viewMode !== undefined && options.viewMode !== powerbi.ViewMode.View;
            this.onObject.update(options);
            this.advancedEdit = options.editMode === powerbi.EditMode.Advanced;
            // Só redimensionar (Resize = 4, ResizeEnd = 32) não muda os dados: não recalcula a tabela.
            const type = Number(options.type ?? 62);
            const resizeOnly = type !== 0 && (type & ~(4 | 32)) === 0;
            if (!resizeOnly) this.dataVersion++;
            this.render();
            this.events.renderingFinished(options);
        } catch (error) {
            this.root.render(
                React.createElement(
                    "div",
                    { className: "fs-crash" },
                    React.createElement("strong", null, "Financial Studio: erro ao ler os dados"),
                    React.createElement("pre", null, error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error))
                )
            );
            this.events.renderingFailed(options, String(error));
        }
    }

    /** Se o Power BI chamou destroy() e depois reaproveitou o visual, recria a raiz. */
    private ensureRoot(): void {
        if (!this.destroyed && this.container.isConnected) return;
        this.container = document.createElement("div");
        this.container.className = "fs-host";
        this.element.appendChild(this.container);
        this.root = createRoot(this.container);
        this.destroyed = false;
    }

    private currentTheme(): ReturnType<VisualFormattingSettingsModel["toTheme"]> {
        // Barra de botões e fundo/borda vêm do modelo (Editar › Aparência); o resto, do painel.
        const look = this.spec.theme;
        const t = {
            ...this.formattingSettings.toTheme(),
            ...(look.bar ? { bar: look.bar } : {}),
            ...(look.frame ? { frame: look.frame } : {})
        };
        const key = JSON.stringify(t);
        if (key !== this.themeKey || !this.themeCache) {
            this.themeKey = key;
            this.themeCache = t;
        }
        return this.themeCache;
    }

    /** Spec usada na tela (no modo Matriz junta os minigráficos da matriz); mesma referência se nada mudou. */
    private currentSpec(financial: boolean): FinancialSpec {
        if (financial) return this.spec;
        const key = `${this.specText}§${this.matrixText}`;
        if (key !== this.specViewKey || !this.specViewCache) {
            this.specViewKey = key;
            this.specViewCache = {
                ...this.spec,
                microCharts: [...this.spec.microCharts, ...this.matrixConfig.microCharts.filter(m => !this.spec.microCharts.some(x => x.columnId === m.columnId))]
            };
        }
        return this.specViewCache;
    }

    /**
     * Lê do Power BI o que dá para fazer com o drill em cada eixo agora.
     * Se o Power BI não informar (acontece em alguns relatórios e versões), os botões
     * aparecem assim mesmo: ↑ quando há mais de um nível na tela, ↓ sempre.
     */
    private drillState(): DrillInfo | null {
        // Botões de drill desligados na barra: o agrupamento é feito pelos botões do próprio visual
        // (Mês/Ano, Expandir/Recolher). O visual desce sozinho até o último nível (autoExpand).
        return DRILL_DISABLED ? null : this.rawDrillState();
    }

    /** Campos (por eixo) em que já pedimos para descer: evita pedir de novo em loop. */
    private autoDrillAt: Record<string, string> = {};

    /**
     * Desce sozinho até o último nível nas linhas e nas colunas, para o visual
     * receber Ano › Mês e todas as contas e agrupar dentro dele.
     * Corrige relatórios que ficaram salvos num nível de cima (ex.: só Ano / só Macro).
     *
     * A chave é a lista de campos do nível atual (não só a contagem): trocar campos nos
     * poços com o mesmo nº de níveis volta a expandir. Na primeira carga o Power BI às vezes
     * não informa drillableRoles: mesmo assim pede para descer uma vez (no último nível o
     * pedido não muda nada e a chave impede repetir).
     */
    private autoExpand(): void {
        const info = this.rawDrillState();
        if (!info) return;
        const matrix = this.dataView?.matrix;
        for (const role of ["columns", "rows"] as DrillRole[]) {
            const d = info[role];
            if (!d || !d.canDown) continue;
            const levels = (role === "rows" ? matrix?.rows?.levels : matrix?.columns?.levels) ?? [];
            const key = levels
                .map(l => (l.sources ?? []).filter(s => !s.isMeasure).map(s => s.queryName ?? s.displayName).join("+"))
                .join("|");
            if (this.autoDrillAt[role] === key) continue;
            this.autoDrillAt[role] = key;
            try {
                this.host.drill({ roleName: role, drillType: powerbi.DrillType.Down } as powerbi.DrillArgs);
            } catch {
                // Host sem a API de drill.
            }
            return; // um eixo por update; o próximo update cuida do outro
        }
    }

    private rawDrillState(): DrillInfo | null {
        const roles = this.dataView?.metadata?.dataRoles;
        const matrix = this.dataView?.matrix;
        if (!matrix || roles?.isDrillDisabled) return null;
        const axis = (role: DrillRole): DrillState | null => {
            const levels = ((role === "rows" ? matrix.rows?.levels : matrix.columns?.levels) ?? [])
                .map(l => l.sources?.filter(s => !s.isMeasure).map(s => s.displayName).join(" / ") ?? "")
                .filter(x => !!x);
            if (!levels.length) return null;
            const types = roles?.drillableRoles?.[role];
            if (!types) {
                return { canUp: levels.length > 1, canDown: true, canNext: true, levels, inferred: true };
            }
            return {
                canUp: types.includes(powerbi.DrillType.Up),
                canDown: types.includes(powerbi.DrillType.Down),
                canNext: types.includes(powerbi.DrillType.MoveToNextlevel),
                levels
            };
        };
        const info = { rows: axis("rows"), columns: axis("columns") };
        return info.rows || info.columns ? info : null;
    }

    private render(): void {
        this.ensureRoot();
        const financial = this.formattingSettings.mode === "financial";
        this.root.render(
            React.createElement(ErrorBoundary, { resetKey: this.dataVersion },
            React.createElement(FinancialStudioApp, {
                // Modo Matriz: sem linhas calculadas nem estilos do Studio.
                spec: this.currentSpec(financial),
                matrixConfig: this.matrixConfig,
                showRowTotal: this.formattingSettings.showGrandTotal,
                showColumnTotal: this.formattingSettings.totalColumn !== "none",
                showAverageColumn: this.formattingSettings.averageColumn,
                groupYearsDefault: this.formattingSettings.groupYears,
                totalsPosition: this.formattingSettings.totalsPosition,
                averageBase: this.formattingSettings.averageBase,
                boldAnalysis: this.formattingSettings.boldAnalysis,
                showAsDefault: this.formattingSettings.showAs,
                showAsChoices: this.formattingSettings.showAsChoices,
                locale: this.host.locale || "pt-BR",
                statementType: this.formattingSettings.statementType,
                columnOrder: this.formattingSettings.columnOrder,
                openState: this.formattingSettings.openState,
                analysis: this.formattingSettings.analysisOptions,
                theme: this.currentTheme(),
                canEdit: this.canEdit,
                advancedEdit: this.advancedEdit,
                expandLevel: this.formattingSettings.expandLevel,
                loadingMore: this.loadingMore,
                periodPicker: this.formattingSettings.periodPicker,
                periodUi: this.formattingSettings.periodUi,
                balanceView: this.formattingSettings.balanceView,
                balanceKpis: this.formattingSettings.balanceKpis,
                showCharts: this.formattingSettings.showCharts,
                analysisToggles: this.formattingSettings.analysisToggles,
                buttons: this.formattingSettings.barButtons,
                savedViews: this.savedViews,
                savedWidths: this.savedWidths,
                matrixTheme: this.formattingSettings.matrixTheme,
                matrixUi: this.formattingSettings.matrixUiOptions,
                showEditButton: this.formattingSettings.editButton,
                openEditorRequested: this.formattingSettings.openEditor,
                showDataInfo: this.formattingSettings.dataInfo,
                settingsKey: JSON.stringify([
                    this.formattingSettings.analysisOptions,
                    this.formattingSettings.totalColumn,
                    this.formattingSettings.averageColumn,
                    this.formattingSettings.totalsPosition,
                    this.formattingSettings.averageBase,
                    this.formattingSettings.showGrandTotal,
                    this.formattingSettings.showColumnSubtotals,
                    this.formattingSettings.statementType,
                    this.formattingSettings.codeHierarchy,
                    this.formattingSettings.yearsDescending,
                    this.formattingSettings.columnOrder,
                    this.formattingSettings.showAs,
                    this.formattingSettings.neutralBand,
                    this.formattingSettings.scenarioOptions
                ]),
                selectedIds: this.selectedIds,
                selectedCell: this.selectedCell,
                bridge: this.bridge,
                drill: this.drillState(),
                settingsSchema: this.formattingSettings.toEditorSchema(),
                dataVersion: this.dataVersion
            }))
        );
    }

    private persistSpec(spec: FinancialSpec): void {
        const theme = spec.theme;
        const text = serializeSpec(spec);
        this.specText = text;
        this.spec = spec;
        this.host.persistProperties({
            merge: [
                {
                    objectName: "financialSpec",
                    selector: null as unknown as powerbi.data.Selector,
                    properties: { spec: text }
                },
                {
                    objectName: "grid",
                    selector: null as unknown as powerbi.data.Selector,
                    properties: {
                        fontSize: theme.fontSize,
                        density: theme.density,
                        showRowCodes: theme.showRowCodes,
                        themeStyle: theme.style,
                        horizontalLines: theme.horizontalLines,
                        verticalLines: theme.verticalLines,
                        columnWidth: theme.columnWidth,
                        labelWidth: theme.labelWidth,
                        headerUppercase: theme.headerUppercase,
                        negativeStyle: theme.negativeStyle,
                        negativeRed: theme.negativeRed,
                        blankStyle: theme.blankStyle ?? "blank",
                        fontFamily: theme.fontFamily,
                        valuePrefix: theme.valuePrefix.trim(),
                        valueDecimals: String(theme.valueDecimals),
                        negativeColor: { solid: { color: theme.negativeColor } },
                        textColor: { solid: { color: theme.textColor } },
                        backgroundColor: { solid: { color: theme.backgroundColor } },
                        headerBackground: { solid: { color: theme.headerBackground } },
                        headerTextColor: { solid: { color: theme.headerTextColor } },
                        gridLineColor: { solid: { color: theme.gridLineColor } },
                        kpiBackground: { solid: { color: theme.kpiBackground } },
                        accentColor: { solid: { color: theme.accentColor } }
                    }
                }
            ]
        });
        this.render();
    }

    private flashTimer: number | undefined;
    /** Aviso rápido no canto do visual (diagnóstico do botão direito). */
    private flashInfo(text: string): void {
        let el = this.element.querySelector(".fs-flash") as HTMLDivElement | null;
        if (!el) {
            el = document.createElement("div");
            el.className = "fs-flash";
            if (getComputedStyle(this.element).position === "static") this.element.style.position = "relative";
            this.element.appendChild(el);
        }
        el.textContent = text;
        el.style.opacity = "1";
        window.clearTimeout(this.flashTimer);
        this.flashTimer = window.setTimeout(() => {
            if (el) el.style.opacity = "0";
        }, 6000);
    }

    /**
     * Seleção conta + Ano › Mês da célula (filtra outros visuais e alimenta o drill-through).
     * Quando o mês foi montado a partir de dias, devolve uma seleção por dia.
     */
    private fromTable(): boolean {
        return !!(this.dataView as { fromTable?: boolean } | undefined)?.fromTable;
    }

    private cellSelectionIds(row: ProcessedRow, col: ColumnModel): ISelectionId[] {
        if (this.fromTable()) return [];
        const cacheKey = `${row.id}\u0001${col.id}`;
        const cached = this.cellIdCache.get(cacheKey);
        if (cached) return cached;
        const ids = this.buildCellSelectionIds(row, col);
        this.cellIdCache.set(cacheKey, ids);
        return ids;
    }

    private buildCellSelectionIds(row: ProcessedRow, col: ColumnModel): ISelectionId[] {
        const matrix = this.dataView?.matrix;
        if (!matrix) return [];
        const sets: powerbi.DataViewMatrixNode[][] = col.matrixNodes?.length
            ? [col.matrixNodes]
            : col.matrixNodeSets?.length
            ? col.matrixNodeSets
            : col.matrixNode
            ? [[col.matrixNode]]
            : [[]];
        const rowNodes = row.matrixNodes?.length ? row.matrixNodes : row.matrixNode ? [row.matrixNode] : [];
        // A medida da célula (ex.: "Valores (R$)") entra na seleção: o drill-through
        // com campo "resumido" (medida/valor) só habilita quando o ponto de dados a contém.
        const measure = col.valueSourceIndex >= 0 ? matrix.valueSources?.[col.valueSourceIndex]?.queryName : undefined;
        if (!rowNodes.length && !measure && sets.every(x => !x.length)) return [];
        const build = (rn: powerbi.DataViewMatrixNode[], cn: powerbi.DataViewMatrixNode[], withMeasure: boolean): ISelectionId => {
            let b = this.host.createSelectionIdBuilder();
            for (const n of rn) b = b.withMatrixNode(n, matrix.rows.levels);
            for (const n of cn) b = b.withMatrixNode(n, matrix.columns.levels);
            if (withMeasure && measure) b = b.withMeasure(measure);
            return b.createSelectionId();
        };
        const out: ISelectionId[] = [];
        for (const cn of sets) {
            const attempts: [powerbi.DataViewMatrixNode[], powerbi.DataViewMatrixNode[], boolean][] = [
                [rowNodes, cn, true],
                [rowNodes, cn, false],
                [rowNodes.slice(-1), cn.slice(-1), true]
            ];
            for (const [rn, c2, m] of attempts) {
                try {
                    out.push(build(rn, c2, m));
                    break;
                } catch {
                    // tenta a próxima forma
                }
            }
        }
        return out;
    }

    private selectRow(row: ProcessedRow, multi: boolean): void {
        if (!row.selectionId) return;
        this.selectionManager.select(row.selectionId, multi).then(ids => {
            this.selectedIds = new Set(
                (ids as unknown as ISelectionId[]).map(id => this.rowIdBySelectionKey.get(id.getKey())).filter((x): x is string => !!x)
            );
            this.render();
        });
    }

    private showTooltip(
        row: ProcessedRow,
        columnLabel: string | null,
        valueText: string | null,
        x: number,
        y: number,
        columnFormula?: string,
        note?: string,
        original?: number | null,
        identity?: ISelectionId
    ): void {
        if (!this.tooltipService.enabled()) return;
        const items: VisualTooltipDataItem[] = [{ displayName: row.code, value: row.label }];
        if (columnLabel !== null) items.push({ displayName: columnLabel, value: valueText || "–" });
        if (note) items.push({ displayName: "Obs.", value: note });
        if (original !== undefined) items.push({ displayName: "Valor original", value: original === null ? "–" : original.toLocaleString(this.host.locale || "pt-BR") });
        if (row.formula) items.push({ displayName: "Fórmula da linha", value: `= ${row.formula}` });
        if (columnFormula) items.push({ displayName: "Fórmula da coluna", value: `= ${columnFormula}` });
        const identities = identity ? [identity] : row.selectionId ? [row.selectionId] : [];
        const key = `${row.id}|${columnLabel ?? ""}|${valueText ?? ""}|${note ?? ""}`;
        if (key === this.tooltipKey) {
            this.tooltipService.move({ coordinates: [x, y], isTouchEvent: false, identities });
            return;
        }
        this.tooltipKey = key;
        this.tooltipService.show({ coordinates: [x, y], isTouchEvent: false, dataItems: items, identities });
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        return this.formattingSettingsService.buildFormattingModel(this.formattingSettings);
    }

    public destroy(): void {
        this.destroyed = true;
        document.removeEventListener("visibilitychange", this.onVisibility);
        try {
            this.resizeObserver?.disconnect();
            this.root.unmount();
            this.container.remove();
        } catch {
            // nada a limpar
        }
    }
}
