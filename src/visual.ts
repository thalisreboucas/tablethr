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
import { SavedView, ViewMemory, parseMemory, parseViews } from "./types/savedViews";
import * as React from "react";
import { Root, createRoot } from "react-dom/client";
import { FormattingSettingsService, formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import "./../style/visual.less";

import { VisualFormattingSettingsModel } from "./settings";
import { OnObjectFormatting } from "./onObject";
import { CellValue, ColumnModel, DEFAULT_MATRIX_CONFIG, FinancialSpec, MatrixConfig, ProcessedModel, ProcessedRow, createEmptySpec } from "./types/financialTypes";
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
/** Chama onReady depois que a tabela foi desenhada (para tirar o esqueleto de carregamento). */
const ReadySignal: React.FC<{ onReady: () => void; children?: React.ReactNode }> = ({ onReady, children }) => {
    React.useEffect(() => onReady());
    return React.createElement(React.Fragment, null, children);
};

/** Esqueleto de carregamento: barra e linhas cinzas com brilho, montado só com DOM. */
function buildSkeleton(): HTMLDivElement {
    const el = (cls: string, parent: HTMLElement): HTMLDivElement => {
        const d = document.createElement("div");
        d.className = cls;
        parent.appendChild(d);
        return d;
    };
    const root = document.createElement("div");
    root.className = "fs-skel";
    root.setAttribute("aria-busy", "true");
    root.setAttribute("aria-label", "Carregando");
    const bar = el("fs-skel-bar", root);
    [70, 46, 46, 46, 90].forEach(w => (el("fs-skel-pill", bar).style.width = `${w}px`));
    const head = el("fs-skel-row fs-skel-head", root);
    el("fs-skel-cell fs-skel-label", head);
    for (let c = 0; c < 6; c++) el("fs-skel-cell", head);
    const widths = [62, 48, 54, 40, 70, 44, 58, 36, 66, 50, 46, 60];
    widths.forEach((w, i) => {
        const row = el(`fs-skel-row${i % 4 === 3 ? " fs-skel-total" : ""}`, root);
        el("fs-skel-cell fs-skel-label", row).style.width = `${w * 0.35}%`;
        for (let c = 0; c < 6; c++) el("fs-skel-cell", row);
    });
    return root;
}

const NO_SELECTION_HOST = { createSelectionIdBuilder: () => NO_SELECTION_BUILDER } as unknown as powerbi.extensibility.visual.IVisualHost;

/** Mostra o erro na tela em vez de deixar o visual em branco. */
class ErrorBoundary extends React.Component<{ children?: React.ReactNode; resetKey: number; details: boolean }, { error: string | null }> {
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
                React.createElement("strong", null, "Não foi possível desenhar a tabela."),
                // Detalhe técnico só para quem edita o relatório.
                this.props.details
                    ? React.createElement("pre", null, this.state.error)
                    : React.createElement("div", null, "Tente atualizar a página. Se continuar, avise quem mantém o relatório.")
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

/** Identificador do tipo de filtro, como o Power BI espera (não é um endereço acessado). */
// eslint-disable-next-line powerbi-visuals/no-http-string
const FILTER_SCHEMA = "http://powerbi.com/product/schema#";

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
    private matrixConfig: MatrixConfig = { ...DEFAULT_MATRIX_CONFIG };
    private matrixText = "";
    private viewsText = "";
    private widthsText = "";
    private savedWidths: Record<string, number> | undefined = undefined;
    private savedViews: SavedView[] | null = null;
    /** Tela lembrada (período, contas abertas, análises...). */
    private memoryText = "";
    /** Último texto que o Power BI mandou. */
    private memoryHost = "";
    private memory: ViewMemory | null = null;
    /** Muda quando a tela lembrada vem de fora (indicador, desfazer, "voltar ao padrão"): remonta a tela com ela. */
    private memoryEpoch = 0;
    /** Textos que nós mesmos gravamos há pouco: quando o Power BI os devolve, não é mudança de fora. */
    private memorySent: { text: string; at: number }[] = [];
    private editorOpen = false;
    /** Caches para não recalcular a tabela inteira a cada clique/redimensionamento. */
    private themeKey = "";
    private themeCache: ReturnType<VisualFormattingSettingsModel["toTheme"]> | undefined;
    private specViewKey = "";
    private specViewCache: FinancialSpec | undefined;
    private cellIdCache = new Map<string, ISelectionId[]>();
    private tooltipKey = "";
    /** Modelo de onde veio cada linha (a dica calcula mês anterior, acumulado e AV). */
    private rowModel = new WeakMap<ProcessedRow, ProcessedModel>();
    private readonly onVisibility = (): void => {
        if (document.visibilityState === "visible") this.render();
    };
    private loadingMore = false;
    /** Esqueleto mostrado até a primeira tabela completa aparecer. */
    private skeleton: HTMLDivElement | undefined;
    /** Barrinha "atualizando" enquanto chegam as partes de uma nova consulta (a tabela antiga fica). */
    private refreshBar: HTMLDivElement | undefined;
    private hasRendered = false;
    /** Já chegou o 1º update do Power BI (antes disso não há o que desenhar). */
    private gotUpdate = false;
    /** Update esperando a tabela aparecer para avisar o Power BI (exportar PDF/PowerPoint espera esse aviso). */
    private pendingRender: VisualUpdateOptions | undefined;
    /** Limite para esperar as partes dos dados: depois disso mostra o que já chegou. */
    private loadTimer: number | undefined;
    /** Passou do limite esperando partes: desenha o que chega, sem esqueleto nem barrinha, até completar. */
    private gaveUp = false;
    private readonly onReady = (): void => {
        this.hasRendered = true;
        // Tabela na tela: o esqueleto sai. Barrinha e limite de tempo só quando os dados completaram.
        this.hideSkeleton(!this.loadingMore);
        if (this.pendingRender) {
            const opts = this.pendingRender;
            this.pendingRender = undefined;
            this.events.renderingFinished(opts);
        }
    };
    private specText = "";
    /** O modelo salvo não pôde ser lido: guarda o texto original para não perdê-lo ao salvar. */
    private specError: string | undefined;
    private corruptSpecText = "";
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
        // Aparece na hora, enquanto o Power BI ainda busca os dados (troca de página).
        this.skeleton = buildSkeleton();
        options.element.appendChild(this.skeleton);
        this.onObject = new OnObjectFormatting(options.host, options.element, () => this.formattingSettings.statementType === "matrix");
        this.visualOnObjectFormatting = this.onObject;

        // Ao voltar de outra aba o visual reaparece: redesenha quando ganha tamanho de novo.
        try {
            this.resizeObserver = new ResizeObserver(() => {
                const size = `${this.element.clientWidth}x${this.element.clientHeight}`;
                if (size === this.lastSize) return;
                const first = this.lastSize === "";
                const wasHidden = first || this.lastSize.startsWith("0x") || this.lastSize.endsWith("x0");
                this.lastSize = size;
                // 1ª medida (abrir a página): não recalcula, o update já vai desenhar.
                if (wasHidden && !first && this.hasRendered && this.element.clientWidth > 0 && this.element.clientHeight > 0) {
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
                    hideCodes: fs.hideCodes,
                    showGrandTotal: fs.showGrandTotal,
                    highlightTotals: fs.highlightTotals,
                    totalSkipsTotals: fs.matrixSkipTotals,
                    projection: flags?.projection,
                    simulation: flags?.simulation,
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
                    headerPeriod: fs.headerPeriod,
                    visiblePeriods,
                    applyAdjustments: flags?.adjustments !== false
                });
                this.rowIdBySelectionKey.clear();
                this.cellIdCache.clear();
                model.rows.forEach(r => {
                    if (r.selectionId) this.rowIdBySelectionKey.set(r.selectionId.getKey(), r.id);
                    this.rowModel.set(r, model);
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
                merge.forEach(m => this.applyLocal(m.objectName, m.properties as Record<string, unknown>));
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
            saveMemory: (text, epoch) => {
                // Tela antiga sendo desmontada (chegou outra de fora): não grava por cima da nova.
                if (epoch !== this.memoryEpoch || text === this.memoryText) return;
                this.writeMemory(text);
            },
            resetMemory: () => {
                this.writeMemory("");
                this.memoryEpoch++;
                this.render();
            },
            applyPageFilter: model => this.applyPageFilter(model),
            editorState: open => {
                this.editorOpen = open;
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
                this.applyLocal("analysis", props);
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
                this.applyLocal(objectName, { [name]: v });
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
                this.showTooltip(row, col, cell, x, y, ident);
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
        this.gotUpdate = true;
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
            // Sem dados novos (só redimensionar): os objetos em mãos são os antigos. Relê-los desfaria
            // o que acabou de ser salvo e o Power BI ainda não devolveu.
            if (this.dataView && incoming) {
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

            if (incoming || !this.dataView) this.readObjects();

            this.canEdit = options.viewMode !== undefined && options.viewMode !== powerbi.ViewMode.View;
            this.onObject.update(options);
            this.advancedEdit = options.editMode === powerbi.EditMode.Advanced;
            // Só redimensionar (Resize = 4, ResizeEnd = 32) não muda os dados: não recalcula a tabela.
            const type = Number(options.type ?? 62);
            const resizeOnly = type !== 0 && (type & ~(4 | 32)) === 0;
            // Só redimensionar durante a 1ª carga também espera (senão desenharia valores parciais).
            if (!this.loadingMore) this.gaveUp = false;
            if (this.loadingMore && !this.gaveUp && (!resizeOnly || !this.hasRendered)) {
                // Partes ainda chegando: não mostra valores parciais (pulariam a cada parte).
                // 1ª carga: esqueleto. Depois: a tabela anterior fica, com uma barrinha de "atualizando".
                this.showLoading();
                this.events.renderingFinished(options);
                return;
            }
            if (!resizeOnly) this.dataVersion++;
            // O aviso de "terminei" vai quando a tabela já estiver na tela (onReady).
            if (this.pendingRender) this.events.renderingFinished(this.pendingRender);
            this.pendingRender = options;
            this.render();
        } catch (error) {
            this.hideSkeleton();
            this.pendingRender = undefined;
            this.root.render(
                React.createElement(
                    "div",
                    { className: "fs-crash" },
                    React.createElement("strong", null, "Não foi possível ler os dados deste visual."),
                    this.canEdit
                        ? React.createElement("pre", null, error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error))
                        : React.createElement("div", null, "Tente atualizar a página. Se continuar, avise quem mantém o relatório.")
                )
            );
            this.events.renderingFailed(options, String(error));
        }
    }

    private pageFilterText = "";
    private pageFilterRead = false;
    /**
     * Filtro de período valendo para a página: manda ao Power BI os anos e meses visíveis, como uma
     * segmentação de dados. model = colunas por mês do período escolhido; null = sem filtro.
     * Devolve o motivo quando não dá para filtrar.
     */
    private applyPageFilter(model: ProcessedModel | null): string {
        const send = (filter: object | null): void => {
            const text = filter ? JSON.stringify(filter) : "";
            // Filtro gravado de uma sessão anterior: também precisa ser tirado.
            const saved = !this.pageFilterRead && !!(this.dataView?.metadata?.objects as Record<string, Record<string, unknown>> | undefined)?.general?.filter;
            this.pageFilterRead = true;
            if (text === this.pageFilterText && !(saved && !text)) return;
            this.pageFilterText = text;
            // 0 = merge, 1 = remove (const enum da API escrito à mão).
            this.host.applyJsonFilter((filter ?? null) as unknown as powerbi.IFilter, "general", "filter", (filter ? 0 : 1) as unknown as powerbi.FilterAction);
        };
        try {
            const levels = (this.dataView?.matrix?.columns?.levels ?? []).map(l => (l.sources ?? []).filter(s => !s.isMeasure)[0]).filter((s): s is powerbi.DataViewMetadataColumn => !!s);
            const cols = model?.columns.filter(c => c.kind === "data" && !c.derived && !c.isSubtotal && !c.projected) ?? [];
            if (!model || !cols.length || !levels.length) {
                send(null);
                return "";
            }
            const targets = levels.map(s => {
                const name = String(s.queryName ?? "");
                const e = s.expr as unknown as { ref?: string; source?: { entity?: string } } | undefined;
                const dot = name.indexOf(".");
                return { table: e?.source?.entity ?? name.slice(0, dot), column: e?.ref ?? name.slice(dot + 1), date: !!s.type?.dateTime, bad: /\.Variation\.|Hierarch|Hierarquia/i.test(name) || dot < 1 };
            });
            const paths = cols.flatMap(c => c.matrixNodeSets ?? (c.matrixNodes ? [c.matrixNodes] : []));
            const n = paths.reduce((a, p) => Math.min(a, p.length), targets.length);
            const use = targets.slice(0, n);
            if (!n || use.some(t => t.bad)) {
                send(null);
                return "O filtro da página precisa de colunas de Ano e Mês (ou Data) de uma tabela calendário, não da hierarquia automática de datas.";
            }
            const at = ({ table, column }: { table: string; column: string }): object => ({ table, column });
            const d = use.findIndex(t => t.date);
            if (d >= 0) {
                // Coluna de Data: do primeiro ao último dia do período.
                const days = paths.map(p => p[d].value).map(v => (v instanceof Date ? v : new Date(String(v)))).filter(x => !isNaN(x.getTime())).sort((a, b) => a.getTime() - b.getTime());
                if (!days.length) return "";
                const months = Array.from(new Set(days.map(x => x.getFullYear() * 12 + x.getMonth()))).sort((a, b) => a - b);
                if (months[months.length - 1] - months[0] + 1 !== months.length) {
                    send(null);
                    return "O filtro da página não aceita meses salteados quando a coluna é uma Data. Escolha meses seguidos.";
                }
                const first = new Date(Math.floor(months[0] / 12), months[0] % 12, 1);
                const after = new Date(Math.floor(months[months.length - 1] / 12), (months[months.length - 1] % 12) + 1, 1);
                send({
                    $schema: FILTER_SCHEMA + "advanced",
                    target: at(use[d]),
                    logicalOperator: "And",
                    conditions: [{ operator: "GreaterThanOrEqual", value: first.toJSON() }, { operator: "LessThan", value: after.toJSON() }],
                    filterType: 0
                });
                return "";
            }
            const seen = new Set<string>();
            const rows = paths.map(p => p.slice(0, n).map(x => x.value as string | number)).filter(v => {
                const k = JSON.stringify(v);
                return seen.has(k) ? false : !!seen.add(k);
            });
            send(
                n === 1
                    ? { $schema: FILTER_SCHEMA + "basic", target: at(use[0]), operator: "In", values: rows.map(r => r[0]), filterType: 1 }
                    : { $schema: FILTER_SCHEMA + "tuple", target: use.map(at), operator: "In", values: rows.map(r => r.map(value => ({ value }))), filterType: 6 }
            );
            return "";
        } catch {
            return "O Power BI não aceitou o filtro da página neste ambiente.";
        }
    }

    /** Lê o que está gravado no relatório: modelo, Matriz, visões, larguras e tela lembrada. */
    private readObjects(): void {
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
            this.specError = parsed.errors.length && text.trim() ? parsed.errors.join("\n") : undefined;
            if (this.specError) this.corruptSpecText = text;
            if (parsed.errors.length) {
                this.host.displayWarningIcon(
                    "Spec do Financial Studio inválida",
                    parsed.errors.join("\n")
                );
            }
        }
        const memText = String((objects?.financialSpec?.viewMemory as string | undefined) ?? "");
        // Só interessa quando o relatório mudou de verdade. Onde o Power BI não guarda o que o leitor
        // faz, ele devolve sempre o mesmo texto antigo, e isso não pode apagar a tela atual.
        if (memText !== this.memoryHost) {
            this.memoryHost = memText;
            const now = Date.now();
            this.memorySent = this.memorySent.filter(x => now - x.at < 5000);
            const ours = memText === this.memoryText || this.memorySent.some(x => x.text === memText);
            // Com o editor aberto não remonta (perderia o rascunho); vale na próxima abertura.
            if (!ours && !this.editorOpen) {
                this.memoryText = memText;
                this.memory = parseMemory(memText);
                this.memoryEpoch++;
            }
        }
    }

    private writeMemory(text: string): void {
        this.memorySent.push({ text: this.memoryText, at: Date.now() }, { text, at: Date.now() });
        this.memoryText = text;
        this.memory = parseMemory(text);
        try {
            this.host.persistProperties({
                merge: [{ objectName: "financialSpec", selector: null as unknown as powerbi.data.Selector, properties: { viewMemory: text } }]
            });
        } catch {
            // Visual já fechado: a última gravação continua valendo.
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
            // Sem resposta do Power BI (palpite) e colunas já em Ano › Mês: não pede outra consulta
            // a cada abertura de página só para confirmar que está no fim.
            const dataLevels = levels.filter(l => (l.sources ?? []).some(s => !s.isMeasure));
            if (d.inferred && role === "columns" && dataLevels.length >= 2) continue;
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

    /**
     * Aplica na hora uma opção que acabou de ser gravada. Sem isso a tela só mudava quando o
     * Power BI devolvia os dados (alguns segundos), e o botão parecia não funcionar.
     */
    private applyLocal(objectName: string, props: Record<string, unknown>): void {
        const card = (this.formattingSettings.cards as unknown as { name: string; slices?: unknown[] }[]).find(c => c.name === objectName);
        if (!card) return;
        for (const [name, value] of Object.entries(props)) {
            const sl = card.slices?.find(x => (x as { name?: string }).name === name);
            if (!sl) continue;
            if (sl instanceof formattingSettings.ItemDropdown) {
                const item = (sl.items ?? []).find(i => String(i.value) === String(value));
                if (item) sl.value = item;
            } else if (sl instanceof formattingSettings.ColorPicker) {
                const c = (value as { solid?: { color?: string } } | undefined)?.solid?.color ?? String(value);
                sl.value = { value: c };
            } else {
                (sl as { value: unknown }).value = value;
            }
        }
        this.formattingSettings.applyVisibility();
        this.render();
    }

    private showLoading(): void {
        // O Power BI pode não mandar a última parte: depois de 15 s desenha o que já chegou.
        if (this.loadTimer === undefined) {
            this.loadTimer = window.setTimeout(() => {
                this.loadTimer = undefined;
                if (!this.loadingMore || this.destroyed) return;
                // Desiste de esperar: desenha o que chegou e tira a barrinha (não fica "carregando" para sempre).
                this.gaveUp = true;
                this.dataVersion++;
                this.render();
                if (this.refreshBar) {
                    this.refreshBar.remove();
                    this.refreshBar = undefined;
                }
            }, 15000);
        }
        if (!this.hasRendered) {
            if (this.skeleton) this.skeleton.classList.remove("fs-skel-out");
            return;
        }
        if (!this.refreshBar) {
            this.refreshBar = document.createElement("div");
            this.refreshBar.className = "fs-refresh-bar";
            this.element.appendChild(this.refreshBar);
        }
    }

    private hideSkeleton(all = true): void {
        if (all && this.loadTimer !== undefined) {
            window.clearTimeout(this.loadTimer);
            this.loadTimer = undefined;
        }
        if (all && this.refreshBar) {
            this.refreshBar.remove();
            this.refreshBar = undefined;
        }
        const sk = this.skeleton;
        if (!sk) return;
        this.skeleton = undefined;
        sk.classList.add("fs-skel-out");
        window.setTimeout(() => sk.remove(), 220);
    }

    private render(): void {
        // Seleção, aba voltando etc. antes do 1º update: o esqueleto continua até chegar o dado.
        if (!this.gotUpdate) return;
        this.ensureRoot();
        const financial = this.formattingSettings.mode === "financial";
        this.root.render(
            React.createElement(ReadySignal, { onReady: this.onReady },
            React.createElement(ErrorBoundary, { resetKey: this.dataVersion, details: this.canEdit },
            React.createElement(FinancialStudioApp, {
                key: `m${this.memoryEpoch}`,
                memory: this.formattingSettings.rememberView ? this.memory : null,
                memoryEpoch: this.memoryEpoch,
                rememberView: this.formattingSettings.rememberView,
                pageFilter: this.formattingSettings.pageFilter,
                cardAccounts: this.formattingSettings.cardAccounts,
                matrixSkipTotals: this.formattingSettings.matrixSkipTotals,
                headerFormat: { period: this.formattingSettings.headerPeriod, ...this.formattingSettings.monthLabel },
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
                // A barrinha do topo (refreshBar) já mostra a carga; o selo antigo ficava preso na tela.
                loadingMore: false,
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
                specError: this.specError,
                settingsKey: JSON.stringify([
                    this.formattingSettings.analysisOptions,
                    this.formattingSettings.totalColumn,
                    this.formattingSettings.averageColumn,
                    this.formattingSettings.totalsPosition,
                    this.formattingSettings.averageBase,
                    this.formattingSettings.showGrandTotal,
                    this.formattingSettings.highlightTotals,
                    this.formattingSettings.matrixSkipTotals,
                    this.formattingSettings.headerPeriod,
                    this.formattingSettings.showColumnSubtotals,
                    this.formattingSettings.statementType,
                    this.formattingSettings.codeHierarchy,
                    this.formattingSettings.hideCodes,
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
            })))
        );
    }

    private persistSpec(spec: FinancialSpec): void {
        const theme = spec.theme;
        const text = serializeSpec(spec);
        // Modelo salvo ilegível: antes de substituir, guarda uma cópia do texto original.
        const backup: Record<string, string> = this.specError ? { specBackup: this.corruptSpecText } : {};
        this.specError = undefined;
        this.specText = text;
        this.spec = spec;
        this.host.persistProperties({
            merge: [
                {
                    objectName: "financialSpec",
                    selector: null as unknown as powerbi.data.Selector,
                    properties: { spec: text, ...backup }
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

    private showTooltip(row: ProcessedRow, col: ColumnModel | null, cell: CellValue | null, x: number, y: number, identity?: ISelectionId): void {
        if (!this.tooltipService.enabled()) return;
        const items = this.tooltipItems(row, col, cell);
        const identities = identity ? [identity] : row.selectionId ? [row.selectionId] : [];
        const key = `${row.id}|${col?.id ?? ""}|${cell?.text ?? ""}|${cell?.note ?? ""}`;
        if (key === this.tooltipKey) {
            this.tooltipService.move({ coordinates: [x, y], isTouchEvent: false, identities });
            return;
        }
        this.tooltipKey = key;
        this.tooltipService.show({ coordinates: [x, y], isTouchEvent: false, dataItems: items, identities });
    }

    /**
     * Dica de ferramenta: conta, período e valor, mais a leitura rápida do número
     * (vs. mês anterior, acumulado no ano, peso sobre a receita) e o que foi ajustado.
     * Código e fórmulas só aparecem para quem edita.
     */
    private tooltipItems(row: ProcessedRow, col: ColumnModel | null, cell: CellValue | null): VisualTooltipDataItem[] {
        const locale = this.host.locale || "pt-BR";
        const items: VisualTooltipDataItem[] = [{ displayName: "Conta", value: row.label || row.nativeLabel || row.code }];
        const model = this.rowModel.get(row);
        const text = cell?.text ?? "";
        // Mesmo jeito do número da célula: prefixo (R$) e casas decimais.
        const prefix = /R\$/.test(text) ? "R$ " : "";
        const decimals = (text.match(/,(\d+)/)?.[1].length ?? 0);
        const fmt = (n: number, signed = false): string => {
            const body = Math.abs(n).toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
            const sign = n < 0 ? "-" : signed && n > 0 ? "+" : "";
            return `${sign}${prefix}${body}`;
        };
        const pct = (n: number, signed = false): string =>
            `${signed && n > 0 ? "+" : ""}${(n * 100).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

        if (col) {
            items.push({ displayName: "Período", value: col.path.filter(p => p && p !== col.label).concat(col.label).join(" › ") });
            items.push({ displayName: "Valor", value: (text || "–") + (cell?.adjusted ? " *" : "") });
        }
        const value = cell?.display;
        const isPercent = /%\s*$/.test(text);
        const isDataCol = !!col && col.kind === "data" && !col.derived && !col.isSubtotal;
        if (model && col && isDataCol && typeof value === "number" && !isPercent) {
            const ci = model.columns.indexOf(col);
            const periodOf = new Map(model.periods.map(p => [p.key, p]));
            const when = (c: ColumnModel): number | null => {
                const p = c.periodKey ? periodOf.get(c.periodKey) : undefined;
                return p?.year !== undefined && p.month !== undefined ? p.year * 12 + p.month : null;
            };
            const same = model.columns
                .map((c, i) => ({ c, i }))
                .filter(({ c }) => c.kind === "data" && !c.derived && !c.isSubtotal && c.valueSourceIndex === col.valueSourceIndex && (c.monthCount ?? 1) === 1);
            const now = when(col);
            if (ci >= 0 && now !== null && (col.monthCount ?? 1) === 1) {
                // Mês anterior (pela data, não pela posição na tabela).
                let prev: { c: ColumnModel; i: number } | undefined;
                let prevWhen = -Infinity;
                for (const o of same) {
                    const w = when(o.c);
                    if (w !== null && w < now && w > prevWhen) {
                        prev = o;
                        prevWhen = w;
                    }
                }
                const pv = prev ? row.cells[prev.i]?.display : null;
                if (prev && typeof pv === "number") {
                    const diff = value - pv;
                    const rel = pv !== 0 ? ` (${pct(diff / Math.abs(pv), true)})` : "";
                    const prevName = Math.floor(prevWhen / 12) !== Math.floor(now / 12) ? periodOf.get(prev.c.periodKey ?? "")?.label ?? prev.c.label : prev.c.label;
                    items.push({ displayName: `vs ${prevName}`, value: `${fmt(diff, true)}${rel}` });
                }
                // Acumulado no ano até este mês.
                const year = Math.floor(now / 12);
                let ytd = 0;
                let months = 0;
                for (const o of same) {
                    const w = when(o.c);
                    const v = row.cells[o.i]?.display;
                    if (w !== null && Math.floor(w / 12) === year && w <= now && typeof v === "number") {
                        ytd += v;
                        months++;
                    }
                }
                if (months > 1) items.push({ displayName: `Acumulado ${year} (${months} meses)`, value: fmt(ytd) });
            }
            // Peso sobre a mesma linha base da AV % (Receita Líquida, Bruta ou a escolhida pelo nome).
            const base =
                (model.avBase && model.rows.find(r => r.id === model.avBase?.id)) ||
                model.rows.find(r => r.kind === "native" && r.depth === 0 && r.hasValues);
            const bv = base && ci >= 0 ? base.cells[ci]?.display : null;
            if (base && base.id !== row.id && typeof bv === "number" && bv !== 0) {
                items.push({ displayName: `% de ${base.label}`, value: pct(value / Math.abs(bv)) });
            }
        }
        if (cell?.adjusted && cell.original !== undefined) {
            items.push({ displayName: "Valor original", value: cell.original === null ? "–" : fmt(cell.original) });
            if (typeof value === "number" && typeof cell.original === "number") {
                items.push({ displayName: "Ajuste (provisão)", value: fmt(value - cell.original, true) });
            }
        }
        if (cell?.note) items.push({ displayName: "Obs.", value: cell.note });
        if (this.canEdit) {
            if (row.code) items.push({ displayName: "Código", value: row.code });
            if (row.formula) items.push({ displayName: "Fórmula da linha", value: `= ${row.formula}` });
            if (col?.formula) items.push({ displayName: "Fórmula da coluna", value: `= ${col.formula}` });
        }
        return items;
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        return this.formattingSettingsService.buildFormattingModel(this.formattingSettings);
    }

    public destroy(): void {
        this.destroyed = true;
        if (this.loadTimer !== undefined) window.clearTimeout(this.loadTimer);
        window.clearTimeout(this.flashTimer);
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
