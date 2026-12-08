/**
 * Formatação no próprio visual (on-object) do Power BI Desktop.
 * No modo de formatação, clicar no cabeçalho, nos valores, na linha de total ou na barra
 * seleciona aquela parte: o Power BI mostra a minibarra (fonte, cores) e os atalhos, e o
 * painel Formatar abre direto no cartão certo.
 */
"use strict";

import powerbi from "powerbi-visuals-api";

type Kind = "header" | "values" | "total" | "toolbar";
type Sub = powerbi.visuals.CustomVisualSubSelection;

// Valores dos const enums da API (escritos à mão para não depender do inline do compilador).
const STYLES_TEXT = 1 as powerbi.visuals.SubSelectionStylesType;
const STYLES_SHAPE = 3 as powerbi.visuals.SubSelectionStylesType;
const SC_NAVIGATE = 1 as powerbi.visuals.VisualShortcutType.Navigate;
const SC_TOGGLE = 2 as powerbi.visuals.VisualShortcutType.Toggle;
const SC_DIVIDER = 7 as powerbi.visuals.VisualShortcutType.Divider;
const OUTLINE_RECT = 1 as powerbi.visuals.SubSelectionOutlineType.Rectangle;
const VIS_ACTIVE = 2 as powerbi.visuals.SubSelectionOutlineVisibility;
const VIS_HOVER = 1 as powerbi.visuals.SubSelectionOutlineVisibility;

const LABEL: Record<Kind, string> = {
    header: "Cabeçalho",
    values: "Valores",
    total: "Linha de total",
    toolbar: "Barra de botões"
};

const ref = (objectName: string, propertyName: string, label: string): powerbi.visuals.SubSelectionStyle => ({ reference: { objectName, propertyName }, label });

export class OnObjectFormatting implements powerbi.extensibility.visual.VisualOnObjectFormatting {
    private formatMode = false;
    private active: Kind | null = null;
    private hover: Kind | null = null;

    constructor(
        private readonly host: powerbi.extensibility.visual.IVisualHost,
        private readonly root: HTMLElement,
        private readonly isMatrix: () => boolean
    ) {
        root.addEventListener("click", this.onClick, true);
        root.addEventListener("mousedown", this.onDown, true);
        root.addEventListener("dblclick", this.onDown, true);
        root.addEventListener("pointermove", this.onMove, true);
        root.addEventListener("pointerleave", () => this.setHover(null));
    }

    /** Chamado a cada update do visual. */
    public update(options: powerbi.extensibility.visual.VisualUpdateOptions): void {
        const fm = !!options.formatMode;
        this.formatMode = fm;
        const subs = options.subSelections ?? [];
        this.active = fm && subs.length ? (String(subs[0].customVisualObjects?.[0]?.objectName ?? "") as Kind) || null : null;
        if (!fm) this.hover = null;
        // O React redesenha depois: manda os contornos no próximo quadro.
        requestAnimationFrame(() => this.sendOutlines());
    }

    private kindOf(t: HTMLElement | null): { kind: Kind; el: HTMLElement } | null {
        if (!t) return null;
        const bar = t.closest<HTMLElement>(".fs-topline, .mx-toolbar, .mx-head, .mx-groupbar, .mx-foot");
        if (bar) return { kind: "toolbar", el: bar };
        const total = t.closest<HTMLElement>("tfoot tr, tr.mx-total-top, tr.fs-preset-total");
        if (total) return { kind: "total", el: total };
        const th = t.closest<HTMLElement>("th");
        if (th) return { kind: "header", el: th.closest<HTMLElement>("thead") ?? th };
        const td = t.closest<HTMLElement>("td");
        if (td) return { kind: "values", el: td.closest<HTMLElement>("tbody") ?? td };
        return null;
    }

    private elementOf(kind: Kind): HTMLElement | null {
        const q: Record<Kind, string> = {
            toolbar: ".fs-topline, .mx-toolbar",
            total: "tfoot tr, tr.mx-total-top, tr.fs-preset-total",
            header: "thead",
            values: "tbody"
        };
        return this.root.querySelector<HTMLElement>(q[kind]);
    }

    private readonly onClick = (e: MouseEvent): void => {
        if (!this.formatMode) return;
        const hit = this.kindOf(e.target as HTMLElement);
        if (!hit) return;
        e.preventDefault();
        e.stopPropagation();
        this.active = hit.kind;
        const sub: Sub = {
            customVisualObjects: [{ objectName: hit.kind, selectionId: undefined as unknown as powerbi.visuals.ISelectionId }],
            displayName: LABEL[hit.kind],
            subSelectionType: hit.kind === "total" || hit.kind === "toolbar" ? STYLES_SHAPE : STYLES_TEXT,
            selectionOrigin: { x: e.clientX, y: e.clientY },
            showUI: true,
            metadata: hit.kind
        };
        try {
            this.host.subSelectionService?.subSelect(sub);
        } catch {
            // Host sem on-object: ignora.
        }
        this.sendOutlines();
    };

    /** No modo de formatação o clique só seleciona a parte: não ordena, não seleciona células. */
    private readonly onDown = (e: MouseEvent): void => {
        if (!this.formatMode || !this.kindOf(e.target as HTMLElement)) return;
        e.preventDefault();
        e.stopPropagation();
    };

    private readonly onMove = (e: PointerEvent): void => {
        if (!this.formatMode) return;
        this.setHover(this.kindOf(e.target as HTMLElement)?.kind ?? null);
    };

    private setHover(k: Kind | null): void {
        if (k === this.hover) return;
        this.hover = k;
        this.sendOutlines();
    }

    private sendOutlines(): void {
        const svc = this.host.subSelectionService;
        if (!svc) return;
        const base = this.root.getBoundingClientRect();
        const outline = (kind: Kind, visibility: powerbi.visuals.SubSelectionOutlineVisibility): powerbi.visuals.SubSelectionRegionOutline | null => {
            const el = this.elementOf(kind);
            if (!el) return null;
            const r = el.getBoundingClientRect();
            const top = Math.max(r.top, base.top);
            const bottom = Math.min(r.bottom, base.bottom);
            return {
                id: kind,
                visibility,
                outline: { type: OUTLINE_RECT, x: r.left - base.left, y: top - base.top, width: Math.min(r.width, base.width), height: Math.max(0, bottom - top) }
            };
        };
        const list: powerbi.visuals.SubSelectionRegionOutline[] = [];
        if (this.formatMode) {
            if (this.active) {
                const o = outline(this.active, VIS_ACTIVE);
                if (o) list.push(o);
            }
            if (this.hover && this.hover !== this.active) {
                const o = outline(this.hover, VIS_HOVER);
                if (o) list.push(o);
            }
        }
        try {
            svc.updateRegionOutlines(list);
        } catch {
            // ignora
        }
    }

    public getSubSelectionStyles(subs: Sub[]): powerbi.visuals.SubSelectionStyles | undefined {
        const kind = subs[0]?.customVisualObjects?.[0]?.objectName as Kind | undefined;
        switch (kind) {
            case "header":
                return {
                    type: STYLES_TEXT,
                    fontFamily: ref("grid", "fontFamily", "Fonte"),
                    fontSize: ref("grid", "fontSize", "Tamanho"),
                    fontColor: ref("grid", "headerTextColor", "Cor do texto do cabeçalho"),
                    background: ref("grid", "headerBackground", "Fundo do cabeçalho")
                } as unknown as powerbi.visuals.SubSelectionStyles;
            case "values":
                return {
                    type: STYLES_TEXT,
                    fontFamily: ref("grid", "fontFamily", "Fonte"),
                    fontSize: ref("grid", "fontSize", "Tamanho"),
                    fontColor: ref("grid", "textColor", "Cor do texto"),
                    background: ref("grid", "backgroundColor", "Cor de fundo")
                } as unknown as powerbi.visuals.SubSelectionStyles;
            case "total":
                return { type: STYLES_SHAPE, fill: ref("grid", "accentColor", "Cor das faixas de total") } as powerbi.visuals.SubSelectionStyles;
            case "toolbar":
                return { type: STYLES_SHAPE } as powerbi.visuals.SubSelectionStyles;
            default:
                return undefined;
        }
    }

    public getSubSelectionShortcuts(subs: Sub[]): powerbi.visuals.VisualSubSelectionShortcuts | undefined {
        const kind = subs[0]?.customVisualObjects?.[0]?.objectName as Kind | undefined;
        const toggle = (objectName: string, propertyName: string, label: string): powerbi.visuals.VisualSubSelectionShortcut =>
            ({ type: SC_TOGGLE, objectName, propertyName, enabledLabel: label, disabledLabel: label }) as unknown as powerbi.visuals.VisualSubSelectionShortcut;
        const nav = (card: string, label: string): powerbi.visuals.VisualNavigateSubSelectionShortcut => ({ type: SC_NAVIGATE, destinationInfo: { cardUid: `${card}-card` }, label });
        const div = { type: SC_DIVIDER } as powerbi.visuals.VisualSubSelectionShortcut;
        const mx = this.isMatrix();
        switch (kind) {
            case "header":
                return [toggle("grid", "headerUppercase", "Cabeçalho em caixa alta"), div, nav("grid", "Formatar cabeçalho")];
            case "values":
                return [toggle("grid", "negativeRed", "Negativos em vermelho"), toggle("grid", "verticalLines", "Linhas verticais"), div, nav("grid", "Formatar valores")];
            case "total":
                return mx ? [nav("totals", "Opções de total")] : [toggle("totals", "showGrandTotal", "Linha de total"), div, nav("totals", "Opções de total")];
            case "toolbar":
                return mx
                    ? [toggle("matrixUi", "tableOnly", "Só a tabela"), toggle("matrixUi", "viewerCustomize", "Leitores podem personalizar"), div, nav("matrixUi", "Botões da Matriz")]
                    : [toggle("buttons", "tableOnly", "Só a tabela"), toggle("buttons", "viewerCustomize", "Leitores podem personalizar"), div, nav("buttons", "Botões da barra")];
            default:
                return undefined;
        }
    }
}
