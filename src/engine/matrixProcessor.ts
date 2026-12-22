/**
 * Converte o DataViewMatrix do Power BI no modelo da grade financeira,
 * mescla linhas/colunas calculadas da Spec, resolve o motor de fórmulas e
 * aplica a formatação contábil.
 */

import { projectToYearEnd } from "./projection";
import { HeaderPeriod, headerLabels } from "./periods";
import powerbi from "powerbi-visuals-api";
import {
    CellValue,
    ColumnModel,
    FinancialSpec,
    FormulaErrorCode,
    HeaderCell,
    NumberFormatSpec,
    PeriodInfo,
    ProcessOptions,
    ProcessedModel,
    ProcessedRow,
    RowDefinition,
    RowStylePreset
} from "../types/financialTypes";
import { formatNumber, parseFormatString } from "./formatter";
import { EngineRow, GridEvaluator } from "./formulaEngine";
import { DataColumnInfo, NativeRow } from "./engineTypes";
import { PATH_SEP, parsePeriod, previousYearKey, MonthLabelOptions, MONTH_NAMES } from "./periods";
import { aggregate, averageOfPeriods, weightedAverage } from "./aggregates";
import { groupColumnsByMonth, lastText, planPartialYearGroups, planYearGroups, sortColumnsChronologically } from "./columnGroups";

/** Mantido aqui para quem já importava do motor. */
export { parsePeriod } from "./periods";

import DataView = powerbi.DataView;
import DataViewMatrix = powerbi.DataViewMatrix;
import DataViewMatrixNode = powerbi.DataViewMatrixNode;
import DataViewMetadataColumn = powerbi.DataViewMetadataColumn;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ISelectionId = powerbi.visuals.ISelectionId;

export const TOTAL_ROW_ID = "n:__grandtotal";

function asNumber(v: powerbi.PrimitiveValue | undefined): number | null {
    if (v === null || v === undefined || v === "") return null;
    if (typeof v === "number") return isFinite(v) ? v : null;
    if (typeof v === "boolean") return v ? 1 : 0;
    if (v instanceof Date) return null;
    const n = Number(v);
    return isFinite(n) ? n : null;
}

function primitiveLabel(v: powerbi.PrimitiveValue): string {
    // Datas podem chegar como Date ou como texto ISO ("2026-03-20T03:00:00.000Z").
    const date = v instanceof Date ? v : typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) ? new Date(v) : null;
    if (date && !isNaN(date.getTime())) {
        const d = String(date.getDate()).padStart(2, "0");
        const m = String(date.getMonth() + 1).padStart(2, "0");
        return `${d}/${m}/${date.getFullYear()}`;
    }
    return String(v);
}

function nodeLabel(node: DataViewMatrixNode): string {
    if (node.levelValues && node.levelValues.length) {
        return node.levelValues
            .map(lv => (lv.value === null || lv.value === undefined ? "(Vazio)" : primitiveLabel(lv.value)))
            .join(" ");
    }
    if (node.value !== undefined && node.value !== null) return primitiveLabel(node.value);
    return node.isSubtotal ? "Total" : "(Vazio)";
}

/**
 * Medida "Estilo da linha": o estilo (normal, subtotal, kpi, total, section) e, opcional,
 * o formato da linha separado por ; ou | ("kpi;indice", "normal|%"). Índice = número com
 * 2 casas sem moeda (liquidez); % = percentual.
 */
function styleFromText(v: powerbi.PrimitiveValue | undefined): { preset?: RowStylePreset; format?: NumberFormatSpec } {
    if (v === null || v === undefined) return {};
    const out: { preset?: RowStylePreset; format?: NumberFormatSpec } = {};
    for (const raw of String(v).split(/[;|]/)) {
        const s = raw.trim().toLowerCase();
        if (!s) continue;
        if (["subtotal", "sub-total", "sub total"].includes(s)) out.preset = "subtotal";
        else if (["kpi", "resultado", "result"].includes(s)) out.preset = "kpi";
        else if (["total", "total final", "grandtotal"].includes(s)) out.preset = "total";
        else if (["section", "secao", "seção", "header", "cabecalho", "cabeçalho"].includes(s)) out.preset = "section";
        else if (["normal", "default"].includes(s)) out.preset = "normal";
        else if (["indice", "índice", "numero", "número", "x", "ratio"].includes(s)) out.format = { type: "number", decimals: 2, negative: "minus" };
        else if (["%", "pct", "percent", "percentual"].includes(s)) out.format = { type: "percent", decimals: 1, negative: "minus" };
    }
    return out;
}

// ---------------------------------------------------------------------------
// Colunas
// ---------------------------------------------------------------------------

/** Campos que não são medidas da tabela: estilo da linha e o mês anterior da AH. */
function isAuxSource(s: DataViewMetadataColumn | undefined): boolean {
    return !!(s && s.roles && (s.roles["rowStyleField"] || s.roles["prevPeriod"]));
}

/** Folha da medida "mês anterior": em qual período (ano*12+mês) ela está. */
interface PrevLeaf {
    leafIndex: number;
    chrono: number;
}

function extractColumns(matrix: DataViewMatrix): { data: DataColumnInfo[]; styleLeafIndex: number; prevLeaves: PrevLeaf[] } {
    const valueSources: DataViewMetadataColumn[] = matrix.valueSources || [];
    const levels = matrix.columns?.levels || [];
    const isMeasureLevel = levels.map(l => (l.sources || []).some(s => s.isMeasure));
    const leaves: { node: DataViewMatrixNode; path: string[]; isSubtotal: boolean; group?: DataViewMatrixNode; groups: DataViewMatrixNode[] }[] = [];

    // group = último nó que não é medida (o mês/período), usado no drill-through.
    const walk = (node: DataViewMatrixNode, depth: number, path: string[], subtotal: boolean, group?: DataViewMatrixNode, groups: DataViewMatrixNode[] = []): void => {
        const children = node.children || [];
        if (!children.length) {
            if (depth > 0) leaves.push({ node, path, isSubtotal: subtotal, group, groups });
            return;
        }
        for (const child of children) {
            const lvl = child.level ?? depth;
            let label: string;
            if (isMeasureLevel[lvl]) {
                const src = valueSources[child.levelSourceIndex ?? 0];
                label = src ? src.displayName : "Valor";
            } else {
                label = child.isSubtotal ? "Total" : nodeLabel(child);
            }
            walk(child, depth + 1, [...path, label], subtotal || !!child.isSubtotal, isMeasureLevel[lvl] ? group : child, isMeasureLevel[lvl] ? groups : [...groups, child]);
        }
    };
    if (matrix.columns?.root) walk(matrix.columns.root, 0, [], false);

    if (!leaves.length && valueSources.length) {
        valueSources.forEach((s, i) => {
            leaves.push({ node: { levelSourceIndex: i } as DataViewMatrixNode, path: [s.displayName], isSubtotal: false, groups: [] });
        });
    }

    let styleLeafIndex = -1;
    const data: DataColumnInfo[] = [];
    const prevLeaves: PrevLeaf[] = [];
    leaves.forEach((leaf, leafIndex) => {
        const vsi = leaf.node.levelSourceIndex ?? (valueSources.length === 1 ? 0 : leafIndex % Math.max(1, valueSources.length));
        const src = valueSources[vsi];
        if (src && src.roles && src.roles["rowStyleField"]) {
            if (styleLeafIndex < 0) styleLeafIndex = leafIndex;
            return;
        }
        if (src && src.roles && src.roles["prevPeriod"]) {
            if (leaf.isSubtotal) return;
            const ym = parsePeriod(leaf.path.slice(0, -1));
            if (ym.year !== undefined && ym.month !== undefined) prevLeaves.push({ leafIndex, chrono: ym.year * 12 + ym.month });
            return;
        }
        data.push({ leafIndex, valueSourceIndex: vsi, path: leaf.path, isSubtotal: leaf.isSubtotal, node: leaf.isSubtotal ? undefined : leaf.group, lineage: leaf.isSubtotal ? undefined : leaf.groups });
    });

    // Com uma só medida, o Power BI repete o nome da medida em cada folha: removemos
    // o último nível se ele for idêntico em todas as colunas e houver grupos acima.
    const realMeasures = valueSources.filter(s => !isAuxSource(s));
    if (realMeasures.length === 1 && data.length > 1 && data.every(d => d.path.length > 1)) {
        const last = data[0].path[data[0].path.length - 1];
        if (data.every(d => d.path[d.path.length - 1] === last)) {
            data.forEach(d => (d.path = d.path.slice(0, -1)));
        }
    }
    return { data, styleLeafIndex, prevLeaves };
}

// ---------------------------------------------------------------------------
// Linhas nativas
// ---------------------------------------------------------------------------

function extractRows(
    matrix: DataViewMatrix,
    dataCols: DataColumnInfo[],
    styleLeafIndex: number,
    host: IVisualHost,
    prevLeaves: PrevLeaf[] = [],
    prevOut?: Map<string, Map<number, number>>
): NativeRow[] {
    const out: NativeRow[] = [];
    /** Mês anterior (medida da AH) por linha: período do mês que ELE representa → valor. */
    const readPrev = (rowId: string, node: DataViewMatrixNode): void => {
        if (!prevOut || !prevLeaves.length || !node.values) return;
        const vals = node.values;
        let m = prevOut.get(rowId);
        for (const pl of prevLeaves) {
            const v = asNumber(vals[pl.leafIndex]?.value);
            if (v === null) continue;
            if (!m) prevOut.set(rowId, (m = new Map()));
            const k = pl.chrono - 1; // o valor da coluna de janeiro é o de dezembro
            m.set(k, (m.get(k) ?? 0) + v);
        }
    };
    const byIdOut = new Map<string, NativeRow>();
    const levels = matrix.rows?.levels || [];

    const readValues = (node: DataViewMatrixNode): { values: (number | null)[]; has: boolean; preset?: RowStylePreset; format?: NumberFormatSpec; texts?: (string | null)[] } => {
        const vals = node.values;
        if (!vals) return { values: dataCols.map(() => null), has: false };
        const values = dataCols.map(c => asNumber(vals[c.leafIndex]?.value));
        // Medidas de texto (ex.: Status = "Pago") e datas: guardadas como texto.
        let texts: (string | null)[] | undefined;
        dataCols.forEach((c, i) => {
            const v = vals[c.leafIndex]?.value;
            if (values[i] === null && v !== null && v !== undefined && v !== "") {
                if (!texts) texts = dataCols.map(() => null);
                texts[i] = v instanceof Date ? v.toISOString() : String(v);
            }
        });
        const st = styleLeafIndex >= 0 ? styleFromText(vals[styleLeafIndex]?.value) : {};
        return { values, has: Object.keys(vals).length > 0 || !!texts, preset: st.preset, format: st.format, texts };
    };

    const selectionFor = (lineage: DataViewMatrixNode[]): ISelectionId | undefined => {
        try {
            let b = host.createSelectionIdBuilder();
            for (const n of lineage) b = b.withMatrixNode(n, levels);
            return b.createSelectionId();
        } catch {
            try {
                return host.createSelectionIdBuilder().withMatrixNode(lineage[lineage.length - 1], levels).createSelectionId();
            } catch {
                return undefined;
            }
        }
    };

    const walk = (
        node: DataViewMatrixNode,
        depth: number,
        parentId: string | undefined,
        parentPath: string,
        lineage: DataViewMatrixNode[] = [],
        labels: string[] = [],
        rawPath: powerbi.PrimitiveValue[] = []
    ): void => {
        const children = node.children || [];
        const used = new Map<string, number>();
        for (const child of children) {
            if (child.isSubtotal) {
                // Subtotal do Power BI: valores pertencem ao nó pai (ou total geral na raiz).
                const rv = readValues(child);
                if (parentId && !prevOut?.has(parentId)) readPrev(parentId, child);
                if (parentId) {
                    const parent = byIdOut.get(parentId);
                    if (parent && !parent.hasValues) {
                        parent.values = rv.values;
                        parent.hasValues = rv.has;
                        parent.datasetPreset = parent.datasetPreset ?? rv.preset;
                        parent.datasetFormat = parent.datasetFormat ?? rv.format;
                    }
                } else if (rv.has) {
                    out.push({
                        id: TOTAL_ROW_ID,
                        label: "Total",
                        depth: 0,
                        hasChildren: false,
                        values: rv.values,
                        hasValues: true,
                        datasetPreset: rv.preset ?? "total"
                    });
                }
                continue;
            }
            let label = nodeLabel(child);
            const seen = used.get(label) ?? 0;
            used.set(label, seen + 1);
            const keyLabel = seen ? `${label}#${seen + 1}` : label;
            const path = parentPath ? `${parentPath}${PATH_SEP}${keyLabel}` : keyLabel;
            const id = `n:${path}`;
            if (seen) label = `${label} (${seen + 1})`;
            const rv = readValues(child);
            readPrev(id, child);
            const realChildren = (child.children || []).filter(c => !c.isSubtotal);
            out.push({
                id,
                label,
                depth,
                parentId,
                hasChildren: realChildren.length > 0,
                values: rv.values,
                hasValues: rv.has,
                selectionId: selectionFor([...lineage, child]),
                node: child,
                lineage: [...lineage, child],
                pathLabels: [...labels, label],
                pathValues: [...rawPath, child.value ?? label],
                texts: rv.texts,
                datasetPreset: rv.preset,
                ...(rv.format ? { datasetFormat: rv.format } : {})
            });
            byIdOut.set(id, out[out.length - 1]);
            if (child.children && child.children.length) walk(child, depth + 1, id, path, [...lineage, child], [...labels, label], [...rawPath, child.value ?? label]);
        }
    };
    if (matrix.rows?.root) walk(matrix.rows.root, 0, undefined, "");

    // Total geral vindo como valores no nó raiz.
    const rootVals = matrix.rows?.root?.values;
    if (rootVals && !out.some(r => r.id === TOTAL_ROW_ID) && Object.keys(rootVals).length) {
        out.push({
            id: TOTAL_ROW_ID,
            label: "Total",
            depth: 0,
            hasChildren: false,
            values: dataCols.map(c => asNumber(rootVals[c.leafIndex]?.value)),
            hasValues: true,
            datasetPreset: "total"
        });
    }
    return out;
}

// ---------------------------------------------------------------------------
// Subtotais de linha ausentes
// ---------------------------------------------------------------------------

export const ROW_SUBTOTALS_WARNING =
    "Subtotais de linha: o Power BI não mandou o total dos grupos; o visual somou as contas de cada grupo.";

/**
 * Com "Subtotais de linha" desligado, o Power BI só manda valor no último nível: os grupos
 * (ex.: linhas da DRE acima das contas) chegam vazios e a tabela recolhida fica em branco.
 * Quando nenhum grupo trouxe valor, soma as filhas (de baixo para cima), sem somar percentuais.
 * Devolve true quando precisou somar.
 */
export function rollUpMissingSubtotals(rows: NativeRow[], additive: boolean[]): boolean {
    const parents = rows.filter(r => r.hasChildren && r.id !== TOTAL_ROW_ID);
    if (!parents.length) return false;
    // Algum grupo veio com número: os subtotais estão chegando (vazio ali é do cálculo da medida).
    if (parents.some(p => p.values.some(v => v !== null && v !== undefined))) return false;
    const kids = new Map<string, NativeRow[]>();
    rows.forEach(r => {
        if (!r.parentId) return;
        const list = kids.get(r.parentId) ?? [];
        list.push(r);
        kids.set(r.parentId, list);
    });
    let any = false;
    parents
        .slice()
        .sort((a, b) => b.depth - a.depth)
        .forEach(p => {
            const children = kids.get(p.id) ?? [];
            const sums = p.values.map((_, i) => {
                if (additive[i] === false) return null;
                let sum = 0;
                let has = false;
                for (const c of children) {
                    const v = c.values[i];
                    if (v !== null && v !== undefined) {
                        sum += v;
                        has = true;
                    }
                }
                return has ? sum : null;
            });
            if (sums.some(v => v !== null)) {
                p.values = sums;
                p.hasValues = true;
                p.rolledUp = true;
                any = true;
            }
        });
    return any;
}

// ---------------------------------------------------------------------------
// Hierarquia pelo código da conta (1 › 1.1 › 1.1.01)
// ---------------------------------------------------------------------------

const CODE_RE = /^\s*(\d+(?:[.\-/]\d+)*)/;

function accountCode(label: string): string[] | null {
    const m = CODE_RE.exec(label);
    return m ? m[1].split(/[.\-/]/) : null;
}

/** Nome de linha de total: "(=) Lucro Bruto", "= EBITDA" (com ou sem código na frente). */
export function isTotalLabel(label: string): boolean {
    return /^\s*(\d+(?:[.\-/]\d+)*\s*[-–.]?\s*)?(\(\s*=\s*\)|=)/.test(label);
}

/** Nível de baixo vazio ou com o mesmo nome do de cima: abrir só repetiria a linha. */
export function repeatsParent(child: string, parent: string): boolean {
    const n = (t: string): string => t.trim().replace(/\s+/g, " ").toLowerCase();
    return !n(child) || n(child) === n(parent) || /^\((vazio|em branco|blank)\)$/.test(n(child));
}

/** Períodos das colunas, na ordem, sem repetir (para o seletor). */
function listPeriods(keys: (string | undefined)[]): PeriodInfo[] {
    const seen = new Set<string>();
    const out: PeriodInfo[] = [];
    for (const key of keys) {
        if (!key || seen.has(key)) continue;
        seen.add(key);
        const parts = key.split(PATH_SEP);
        const ym = parsePeriod(parts);
        out.push({
            key,
            label: parts.length > 1 ? `${parts[parts.length - 1]} ${parts[0]}` : parts[0],
            group: parts.length > 1 ? parts[0] : "",
            year: ym.year,
            month: ym.month
        });
    }
    return out;
}

/** "1.01.02 - Contas a Receber" → "Contas a Receber" (só para exibir; o código continua montando os níveis). */
export function stripAccountCode(label: string): string {
    const out = label.replace(/^\s*\d+(?:[.\-/]\d+)*\s*(?:[-–—:.)]\s*)?/, "");
    return out || label;
}

function isPrefix(parent: string[], child: string[]): boolean {
    if (parent.length >= child.length) return false;
    for (let i = 0; i < parent.length; i++) {
        if (Number(parent[i]) !== Number(child[i])) return false;
    }
    return true;
}

/**
 * Reorganiza contas irmãs numa árvore usando o código no início do nome.
 * Contas sintéticas sem valor recebem a soma das filhas (só colunas aditivas).
 */
export function applyCodeHierarchy(
    rows: NativeRow[],
    nCols: number,
    additive: boolean[] = []
): { rows: NativeRow[]; applied: boolean } {
    const coded = rows.filter(r => r.id !== TOTAL_ROW_ID && accountCode(r.label));
    if (!coded.some(r => (accountCode(r.label) || []).length > 1)) return { rows, applied: false };

    const byId = new Map(rows.map(r => [r.id, { ...r, values: r.values.slice() }]));
    const children = new Map<string | undefined, string[]>();
    const codes = new Map<string, string[] | null>();
    rows.forEach(r => codes.set(r.id, r.id === TOTAL_ROW_ID ? null : accountCode(r.label)));

    // Agrupa por pai original e encontra o pai pelo código dentro do grupo.
    const groups = new Map<string | undefined, NativeRow[]>();
    rows.forEach(r => {
        const g = groups.get(r.parentId) ?? [];
        g.push(r);
        groups.set(r.parentId, g);
    });
    const newParent = new Map<string, string | undefined>();
    groups.forEach((siblings, originalParent) => {
        siblings.forEach(r => {
            const code = codes.get(r.id);
            let best: NativeRow | undefined;
            if (code) {
                for (const cand of siblings) {
                    const cc = codes.get(cand.id);
                    if (cand.id === r.id || !cc || !isPrefix(cc, code)) continue;
                    if (!best || (codes.get(best.id) || []).length < cc.length) best = cand;
                }
            }
            newParent.set(r.id, best ? best.id : originalParent);
        });
    });
    rows.forEach(r => {
        const p = newParent.get(r.id);
        const list = children.get(p) ?? [];
        list.push(r.id);
        children.set(p, list);
    });

    const out: NativeRow[] = [];
    const visit = (id: string, depth: number, parentId: string | undefined): void => {
        const node = byId.get(id)!;
        const kids = children.get(id) ?? [];
        node.depth = depth;
        node.parentId = parentId;
        node.hasChildren = kids.length > 0 || node.hasChildren;
        out.push(node);
        kids.forEach(k => visit(k, depth + 1, id));
    };
    // Raízes: linhas cujo pai final não é uma conta reagrupada.
    const roots = rows.filter(r => {
        const p = newParent.get(r.id);
        return p === undefined || !byId.has(p);
    });
    const placed = new Set<string>();
    const visitRoot = (r: NativeRow): void => {
        if (placed.has(r.id)) return;
        const before = out.length;
        visit(r.id, r.parentId ? (byId.get(r.parentId)?.depth ?? -1) + 1 : 0, r.parentId);
        for (let i = before; i < out.length; i++) placed.add(out[i].id);
    };
    roots.forEach(visitRoot);
    rows.forEach(r => {
        if (!placed.has(r.id)) {
            out.push(byId.get(r.id)!);
            placed.add(r.id);
        }
    });

    // Soma das filhas em contas sintéticas (de baixo para cima).
    const aggregate = (id: string): (number | null)[] => {
        const node = byId.get(id)!;
        const kids = children.get(id) ?? [];
        if (!kids.length) return node.values;
        const sums: (number | null)[] = Array.from({ length: nCols }, () => null);
        kids.forEach(k => {
            aggregate(k).forEach((v, i) => {
                if (v !== null && additive[i] !== false) sums[i] = (sums[i] ?? 0) + v;
            });
        });
        node.values = node.values.map((v, i) => (v === null ? sums[i] : v));
        if (node.values.some(v => v !== null)) node.hasValues = true;
        return node.values;
    };
    roots.forEach(r => aggregate(r.id));
    return { rows: out, applied: true };
}

// ---------------------------------------------------------------------------
// Ordem final (nativas + criadas)
// ---------------------------------------------------------------------------

export function mergeOrder(nativeIds: string[], spec: FinancialSpec): string[] {
    const nativeSet = new Set(nativeIds);
    const result = [...new Set(spec.order)].filter(id => nativeSet.has(id) || (spec.rows[id] && spec.rows[id].kind !== "native"));
    const present = new Set(result);
    // Nenhuma nativa posicionada ainda (caso comum, ex.: listas grandes): ficam em bloco, na ordem.
    const noneYet = !nativeIds.some(id => present.has(id));
    if (noneYet) {
        nativeIds.forEach(id => {
            result.push(id);
            present.add(id);
        });
    }
    // Linhas nativas novas entram logo após a antecessora natural.
    nativeIds.forEach((id, i) => {
        if (present.has(id)) return;
        let insertAt = -1;
        for (let j = i - 1; j >= 0; j--) {
            const pos = result.indexOf(nativeIds[j]);
            if (pos >= 0) {
                insertAt = pos + 1;
                break;
            }
        }
        if (insertAt < 0) {
            // Antes da primeira nativa já posicionada que vem depois dela.
            for (let j = i + 1; j < nativeIds.length; j++) {
                const pos = result.indexOf(nativeIds[j]);
                if (pos >= 0) {
                    insertAt = pos;
                    break;
                }
            }
        }
        if (insertAt < 0) insertAt = result.length;
        result.splice(insertAt, 0, id);
        present.add(id);
    });
    // Linhas criadas que não estão na ordem vão para o fim.
    for (const def of Object.values(spec.rows)) {
        if (def.kind !== "native" && !present.has(def.id)) {
            result.push(def.id);
            present.add(def.id);
        }
    }
    return result;
}

// ---------------------------------------------------------------------------
// Cabeçalhos agrupados
// ---------------------------------------------------------------------------

/** "Só o mês" com mais de um ano na tela ficaria ambíguo (dois "jan"): aí o ano vai junto do mês. */
function effectiveHeaderPeriod(columns: ColumnModel[], period: HeaderPeriod | undefined): HeaderPeriod {
    if (period !== "month") return period ?? "both";
    const years = new Set(columns.map(c => parsePeriod(c.path)).filter(p => p.month !== undefined).map(p => p.year));
    return years.size > 1 ? "joined" : "month";
}

function buildHeaderRows(columns: ColumnModel[], monthLabel?: MonthLabelOptions, period: HeaderPeriod = "both"): HeaderCell[][] {
    const visible = columns.map(c => {
        const labels = headerLabels(c.path, monthLabel, period);
        return { id: c.id, label: c.label, labels, path: period === "both" ? c.path : labels };
    });
    const fmt = (col: { labels: string[] }, l: number): string => col.labels[l];
    const depth = Math.max(1, ...visible.map(c => c.path.length));
    const rows: HeaderCell[][] = Array.from({ length: depth }, () => []);
    for (let l = 0; l < depth; l++) {
        let c = 0;
        while (c < visible.length) {
            const col = visible[c];
            const len = col.path.length;
            if (len - 1 < l) {
                c++;
                continue;
            }
            if (l === len - 1) {
                rows[l].push({ label: col.path[len - 1] !== undefined ? fmt(col, len - 1) : col.label, colSpan: 1, rowSpan: depth - l, columnId: col.id });
                c++;
                continue;
            }
            const prefix = col.path.slice(0, l + 1).join("\u0000");
            let span = 1;
            while (
                c + span < visible.length &&
                visible[c + span].path.length - 1 > l &&
                visible[c + span].path.slice(0, l + 1).join("\u0000") === prefix
            ) {
                span++;
            }
            rows[l].push({ label: fmt(col, l), colSpan: span, rowSpan: 1 });
            c += span;
        }
    }
    return rows;
}

// ---------------------------------------------------------------------------
// Totalizadores "(=)" que vêm prontos da medida: descobertos pelos números
// ---------------------------------------------------------------------------

export interface Totalizer {
    id: string;
    /** Definido à mão na tela de cálculo (não descoberto pelos números). */
    manual?: boolean;
    /** sum: soma das linhas de origem · running: anterior + origem (acumulado) · lag: valor da origem no mês anterior (saldo inicial). */
    kind: "sum" | "running" | "lag";
    sources: string[];
    /** Sinal de cada origem na soma (+1/-1). Vazio = todas somam. */
    signs?: number[];
}

/**
 * Descobre, no 1º nível, quais linhas são totais de outras (ex.: "(=) Fluxo de
 * Operação" = Recebidas + Pagamentos; "(=) Acumulado" = mês anterior + Resultado).
 * Só aceita a relação se ela bater em todos os meses com valor.
 */
export function inferTotalizers(natives: NativeRow[], dataCols: DataColumnInfo[], explicit?: FinancialSpec["totals"]): Totalizer[] {
    const top = natives.filter(n => n.depth === 0 && n.id !== TOTAL_ROW_ID && n.hasValues && !n.manual);
    const nCols = dataCols.length;
    const groups = new Map<number, number[]>();
    dataCols.forEach((dc, i) => {
        if (dc.isSubtotal) return;
        const g = groups.get(dc.valueSourceIndex) ?? [];
        g.push(i);
        groups.set(dc.valueSourceIndex, g);
    });
    const near = (a: number, b: number): boolean => Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.002);
    // Com uma origem só (B = A) ou um período só, os números sozinhos enganam: aí o nome precisa
    // parecer de total ("(=)", Total, Resultado, Lucro, Margem, EBITDA, Saldo, Líquido...).
    const periodCols = dataCols.filter(dc => !dc.isSubtotal).length;
    const looksTotal = (t: NativeRow): boolean =>
        /^\s*(\(\s*=\s*\)|=)|total|resultado|lucro|preju|margem|ebitda|\bebit\b|saldo|l[ií]quid|gera[cç][aã]o de caixa|fluxo/i.test(t.label);
    const v = (n: NativeRow, c: number): number => n.values[c] ?? 0;

    const matchSigned = (t: NativeRow, src: NativeRow[], signs: number[]): boolean => {
        const weak = src.length === 1 || periodCols < 2;
        if (weak && !looksTotal(t)) return false;
        const need = Math.min(2, periodCols);
        let checked = 0;
        for (let c = 0; c < nCols; c++) {
            if (dataCols[c].isSubtotal) continue;
            const target = v(t, c);
            let sum = 0;
            src.forEach((r, k) => (sum += signs[k] * v(r, c)));
            if (!near(sum, target)) return false;
            if (target !== 0) checked++;
        }
        return checked >= need && checked > 0;
    };
    const matchSum = (t: NativeRow, src: NativeRow[]): boolean => !!src.length && matchSigned(t, src, src.map(() => 1));
    /**
     * Soma com sinais: aceita totais do tipo A − B (ex.: Receita Líquida = Receita Bruta − Deduções
     * quando as deduções vêm positivas). Tenta primeiro tudo somando; o 1º termo sempre soma.
     */
    const matchSignedAny = (t: NativeRow, src: NativeRow[]): number[] | null => {
        if (!src.length) return null;
        const all = src.map(() => 1);
        if (matchSigned(t, src, all)) return all;
        if (src.length > 12) return null;
        for (let mask = 1; mask < 1 << (src.length - 1); mask++) {
            const signs = src.map((_, k) => (k > 0 && mask & (1 << (k - 1)) ? -1 : 1));
            if (matchSigned(t, src, signs)) return signs;
        }
        return null;
    };
    const matchRunning = (t: NativeRow, x: NativeRow): boolean => {
        let checked = 0;
        for (const idx of groups.values()) {
            for (let k = 1; k < idx.length; k++) {
                const exp = v(t, idx[k - 1]) + v(x, idx[k]);
                if (!near(exp, v(t, idx[k]))) return false;
                if (v(x, idx[k]) !== 0) checked++;
            }
        }
        return checked >= 2;
    };

    const result: Totalizer[] = [];
    const isTot = new Set<string>();
    let blockStart = 0;
    top.forEach((t, i) => {
        // 0) Composição definida na tela de cálculo: vale ela, sem adivinhar.
        const fixed = explicit?.[t.id];
        if (fixed?.sources.length) {
            result.push({ id: t.id, kind: "sum", sources: fixed.sources.map(x => x.id), signs: fixed.sources.map(x => x.sign), manual: true });
            isTot.add(t.id);
            blockStart = i + 1;
            return;
        }
        // 1) Soma do bloco de linhas acima (desde o último totalizador).
        const block = top.slice(blockStart, i).filter(r => !isTot.has(r.id));
        const blockSigns = matchSignedAny(t, block);
        if (blockSigns) {
            result.push({ id: t.id, kind: "sum", sources: block.map(r => r.id), signs: blockSigns });
            isTot.add(t.id);
            blockStart = i + 1;
            return;
        }
        // 1a) DFC: o saldo inicial abre o bloco mas não entra no "saldo do mês" (só as movimentações).
        if (block.length >= 3 && /saldo.*(inicial|anterior)|inicial/i.test(block[0].label)) {
            const moves = block.slice(1);
            const moveSigns = matchSignedAny(t, moves);
            if (moveSigns) {
                result.push({ id: t.id, kind: "sum", sources: moves.map(r => r.id), signs: moveSigns });
                isTot.add(t.id);
                blockStart = i + 1;
                return;
            }
        }
        const prevTots = top.slice(0, i).filter(r => isTot.has(r.id));
        // 1b) Último totalizador ± linhas do bloco (ex.: Lucro Bruto = Receita Líquida − CMV;
        //     EBITDA = Lucro Bruto − Despesas). É o caso comum da DRE em cascata.
        const lastTot = prevTots[prevTots.length - 1];
        // Sem linha entre os dois (ex.: Resultado Líquido = Resultado Operacional): o total de baixo
        // parte do de cima. Assim uma linha criada entre eles entra no de baixo e não se perde.
        if (lastTot) {
            const src = [lastTot, ...block];
            const signs = matchSignedAny(t, src);
            if (signs) {
                result.push({ id: t.id, kind: "sum", sources: src.map(r => r.id), signs });
                isTot.add(t.id);
                blockStart = i + 1;
                return;
            }
        }
        // 2) Soma dos últimos totalizadores (ex.: Resultado = Operação + Investimento + Financiamento).
        for (let k = prevTots.length; k >= 2; k--) {
            const src = prevTots.slice(prevTots.length - k);
            if (matchSum(t, src)) {
                result.push({ id: t.id, kind: "sum", sources: src.map(r => r.id) });
                isTot.add(t.id);
                blockStart = i + 1;
                return;
            }
        }
        // 3) Acumulado: anterior + linha logo acima (ou último totalizador).
        const candidates = [top[i - 1], prevTots[prevTots.length - 1]].filter((x): x is NativeRow => !!x);
        for (const x of candidates) {
            if (matchRunning(t, x)) {
                result.push({ id: t.id, kind: "running", sources: [x.id] });
                isTot.add(t.id);
                blockStart = i + 1;
                return;
            }
        }
    });
    // Saldo inicial = acumulado do mês anterior: quando uma provisão muda um mês, o saldo
    // inicial dos meses seguintes acompanha.
    for (const t of top) {
        if (isTot.has(t.id) || !/saldo.*(inicial|anterior)/i.test(t.label)) continue;
        for (const acc of result.filter(r => r.kind === "running")) {
            const a = natives.find(n => n.id === acc.id);
            if (!a) continue;
            let checked = 0;
            let ok = true;
            for (const idx of groups.values()) {
                for (let k = 1; k < idx.length && ok; k++) {
                    if (!near(v(a, idx[k - 1]), v(t, idx[k]))) ok = false;
                    else if (v(t, idx[k]) !== 0) checked++;
                }
            }
            if (ok && checked >= 1) {
                result.push({ id: t.id, kind: "lag", sources: [acc.id] });
                isTot.add(t.id);
                break;
            }
        }
    }
    return result;
}

const NET_REVENUE = /receita\s+(operacional\s+)?l[ií]quida|faturamento\s+l[ií]quido|vendas\s+l[ií]quidas|\bROL\b/i;
const GROSS_REVENUE = /receita\s+(operacional\s+)?bruta|faturamento\s+bruto|vendas\s+brutas|\bROB\b/i;
const DEDUCTIONS = /dedu[cç](ões|oes|ao|ão)|impostos?\s+(s\/|sobre)\s*(as\s+)?(vendas|faturamento|receita)|abatimentos|devolu[cç]/i;
const LOOKS_TOTAL = /^\s*(\(\s*=\s*\)|=)|total|l[ií]quid/i;

/**
 * Acha as linhas de Receita Bruta e Receita Líquida (para a base da AV).
 * Líquida: pelo nome; senão o primeiro total "(=)" logo depois das deduções.
 * Bruta: pelo nome; senão a primeira conta com valores. -1 quando não acha.
 */
export function findRevenueRows(rows: { label: string; depth: number; value: boolean; total?: boolean }[]): { gross: number; net: number } {
    const ok = (i: number): boolean => rows[i].value && !rows[i].total;
    let net = rows.findIndex((r, i) => ok(i) && NET_REVENUE.test(r.label) && !/dedu/i.test(r.label));
    if (net < 0) {
        const ded = rows.findIndex((r, i) => ok(i) && DEDUCTIONS.test(r.label));
        if (ded >= 0) {
            for (let i = ded + 1; i < rows.length; i++) {
                if (rows[i].depth > rows[ded].depth) continue;
                if (ok(i) && LOOKS_TOTAL.test(rows[i].label)) net = i;
                break;
            }
        }
    }
    let gross = rows.findIndex((r, i) => ok(i) && GROSS_REVENUE.test(r.label));
    if (gross < 0) gross = rows.findIndex((_, i) => ok(i));
    return { gross, net };
}

// ---------------------------------------------------------------------------
// Processamento principal
// ---------------------------------------------------------------------------

export function processMatrix(
    dataView: DataView | undefined,
    spec: FinancialSpec,
    host: IVisualHost,
    locale: string,
    options: ProcessOptions = { mode: "financial", codeHierarchy: false }
): ProcessedModel {
    const warnings: string[] = [];
    const isMatrix = options.mode === "matrix";
    const analysis = options.analysis;
    const stacked = !!analysis && analysis.display === "below" && (analysis.vertical || analysis.horizontal || analysis.yoy);
    const matrix = dataView?.matrix;
    if (!matrix) {
        return {
            columns: [], allColumns: [], headerRows: [], rows: [], rowLevelNames: [], isEmpty: true, warnings,
            periods: [], stacked: false, levelCount: 0
        };
    }

    const extracted = extractColumns(matrix);
    const styleLeafIndex = extracted.styleLeafIndex;
    let dataCols = extracted.data;
    const prevByRow = new Map<string, Map<number, number>>();
    let natives = extractRows(matrix, dataCols, styleLeafIndex, host, extracted.prevLeaves, prevByRow);
    // Subtotais de linha desligados: soma as contas nos grupos para a tabela recolhida não ficar vazia.
    const rowSubtotalsMissing = rollUpMissingSubtotals(
        natives,
        dataCols.map(dc => parseFormatString(matrix.valueSources?.[dc.valueSourceIndex]?.format)?.type !== "percent")
    );
    if (rowSubtotalsMissing) warnings.push(ROW_SUBTOTALS_WARNING);
    {
        const vs0 = matrix.valueSources || [];
        const mc0 = vs0.filter(s => !isAuxSource(s)).length;
        const chrono = sortColumnsChronologically(dataCols, natives, mc0);
        dataCols = chrono.dataCols;
        natives = chrono.natives;
    }
    if (options.monthGrouping) {
        const vs = matrix.valueSources || [];
        const mc = vs.filter(s => !isAuxSource(s)).length;
        const g = groupColumnsByMonth(dataCols, natives, options.monthGrouping, mc, vsi => vs[vsi]?.displayName ?? "Valor");
        dataCols = g.dataCols;
        natives = g.natives;
    }
    if (!isMatrix && options.codeHierarchy) {
        // Medidas em % não são somadas nas contas sintéticas.
        const additive = dataCols.map(
            dc => parseFormatString(matrix.valueSources?.[dc.valueSourceIndex]?.format)?.type !== "percent"
        );
        const res = applyCodeHierarchy(natives, dataCols.length, additive);
        natives = res.rows;
        if (!res.applied) warnings.push("Hierarquia por código: nenhum código no formato 1.1.01 foi encontrado no nome das contas.");
    }
    // ---- Projeção até dezembro (antes das provisões: dá para provisionar um mês projetado) ----
    if (options.projection && !isMatrix && options.monthGrouping !== "last") {
        const vsJ = matrix.valueSources || [];
        const main = vsJ.map((x, i) => ({ x, i })).filter(o => !isAuxSource(o.x));
        const byName = (n?: string): number => (n ? main.find(o => (o.x.displayName ?? "").trim().toLowerCase() === n.trim().toLowerCase())?.i ?? -1 : -1);
        const planVsi = byName(options.scenarios?.pl);
        const actual = byName(options.scenarios?.ac);
        const res = projectToYearEnd({
            dataCols,
            natives,
            mode: options.projection,
            measureCount: main.length,
            actualVsi: actual >= 0 ? actual : main.find(o => o.i !== planVsi)?.i ?? 0,
            planVsi,
            chains: inferTotalizers(natives, dataCols, spec.totals).flatMap(t => (t.kind === "sum" ? [] : [{ id: t.id, kind: t.kind, source: t.sources[0] }]))
        });
        if (res.from !== undefined) {
            const sorted = sortColumnsChronologically(res.dataCols, res.natives, main.length);
            dataCols = sorted.dataCols;
            natives = sorted.natives;
        }
    }

    // ---- Provisões e valores modificados (sobem para as contas totalizadoras) ----
    const adjustedCells = new Map<string, Set<number>>();
    const originals = new Map<string, (number | null)[]>();
    // Cenário: os ajustes da Base e, por cima, os dele.
    const adjustments = [
        ...(spec.adjustments ?? []).filter(a => !a.scenario),
        ...(options.simulation ? (spec.adjustments ?? []).filter(a => a.scenario === options.simulation) : [])
    ];
    if (adjustments.length && options.applyAdjustments !== false) {
        const ids: string[] = [];
        const seen = new Set<string>();
        dataCols.forEach(dc => {
            let id = `d:${dc.path.join(PATH_SEP)}`;
            let k = 2;
            while (seen.has(id)) id = `d:${dc.path.join(PATH_SEP)}#${k++}`;
            seen.add(id);
            ids.push(id);
        });
        const colIdx = new Map(ids.map((id, i) => [id, i]));
        natives = natives.map(n => ({ ...n, values: n.values.slice() }));
        const byIdN = new Map(natives.map(n => [n.id, n]));
        // Linhas criadas sem fórmula ("Nova linha"): recebem os valores digitados/provisionados.
        // Entram como linhas auxiliares (manual) só para passar pelas mesmas etapas das colunas.
        const adjustedRowIds = new Set(adjustments.map(a => a.rowId));
        // Linhas com fórmula: a provisão soma por cima do resultado. Vai para um auxiliar "fx:<id>"
        // que sobe pela hierarquia e entra nos totais, e o motor de fórmulas soma no resultado.
        for (const def of Object.values(spec.rows)) {
            if (def.kind !== "calculated" || !(def.formula ?? "").trim() || !adjustedRowIds.has(def.id)) continue;
            const parent = def.parentId ? byIdN.get(def.parentId) : undefined;
            const fx: NativeRow = {
                id: `fx:${def.id}`,
                label: def.label ?? "",
                depth: parent ? parent.depth + 1 : 0,
                ...(parent ? { parentId: parent.id } : {}),
                hasChildren: false,
                values: new Array<number | null>(dataCols.length).fill(null),
                hasValues: false,
                manual: true,
                anchor: def.id
            };
            natives.push(fx);
            byIdN.set(fx.id, fx);
        }
        for (const def of Object.values(spec.rows)) {
            if (def.kind !== "calculated" || (def.formula ?? "").trim() || !adjustedRowIds.has(def.id) || byIdN.has(def.id)) continue;
            // Criada dentro de uma conta: vira filha dela (o valor sobe pela hierarquia, como uma conta do Power BI).
            const parent = def.parentId ? byIdN.get(def.parentId) : undefined;
            const m: NativeRow = {
                id: def.id,
                label: def.label ?? "",
                depth: parent ? parent.depth + 1 : 0,
                ...(parent ? { parentId: parent.id } : {}),
                hasChildren: false,
                values: new Array<number | null>(dataCols.length).fill(null),
                hasValues: false,
                manual: true
            };
            natives.push(m);
            byIdN.set(m.id, m);
        }
        natives.forEach(n => originals.set(n.id, n.values.slice()));
        const mark = (rowId: string, ci: number): void => {
            const set = adjustedCells.get(rowId) ?? new Set<number>();
            set.add(ci);
            adjustedCells.set(rowId, set);
        };
        for (const adj of adjustments) {
            const fxRow = byIdN.get(`fx:${adj.rowId}`);
            // Em linha com fórmula só a provisão (soma) vale: trocar o valor ou % brigaria com a fórmula.
            if (fxRow && adj.kind !== "add") continue;
            const row = fxRow ?? byIdN.get(adj.rowId);
            const ci = colIdx.get(adj.columnId);
            if (!row || ci === undefined) continue;
            const before = row.values[ci] ?? 0;
            const after = adj.kind === "set" ? adj.value : adj.kind === "pct" ? before * (1 + adj.value / 100) : before + adj.value;
            const delta = after - before;
            row.values[ci] = after;
            row.hasValues = true;
            mark(row.id, ci);
            // Linha manual: o valor sobe para o próximo total "(=)" logo abaixo (mais adiante).
            // Só informativa: aparece com o valor, mas não mexe em nenhuma outra linha.
            if (row.manual && spec.rows[row.anchor ?? row.id]?.informative) continue;
            if (row.manual && !row.parentId) {
                const total = byIdN.get(TOTAL_ROW_ID);
                if (total) {
                    total.values[ci] = (total.values[ci] ?? 0) + delta;
                    mark(TOTAL_ROW_ID, ci);
                }
                continue;
            }
            // Contas totalizadoras: pais e total geral recebem a mesma diferença.
            let p = row.parentId;
            while (p) {
                const parent = byIdN.get(p);
                if (!parent) break;
                parent.values[ci] = (parent.values[ci] ?? 0) + delta;
                mark(parent.id, ci);
                p = parent.parentId;
            }
            const total = byIdN.get(TOTAL_ROW_ID);
            if (total && row.id !== TOTAL_ROW_ID) {
                total.values[ci] = (total.values[ci] ?? 0) + delta;
                mark(TOTAL_ROW_ID, ci);
            }
        }

        // Totalizadores "(=)" descobertos pelos números recebem a mesma diferença
        // (o acumulado leva a diferença para os meses seguintes).
        const origNatives = natives.map(n => ({ ...n, values: originals.get(n.id) ?? n.values }));
        const deltaOf = (rid: string): number[] => {
            // Linha com fórmula escolhida numa composição: o que conta é a provisão dela ("fx:<id>").
            const id = byIdN.has(rid) ? rid : byIdN.has(`fx:${rid}`) ? `fx:${rid}` : rid;
            const cur = byIdN.get(id)?.values ?? [];
            const orig = originals.get(id) ?? [];
            return dataCols.map((_, c) => (cur[c] ?? 0) - (orig[c] ?? 0));
        };
        const colGroups = new Map<number, number[]>();
        dataCols.forEach((dc, i) => {
            if (dc.isSubtotal) return;
            const g = colGroups.get(dc.valueSourceIndex) ?? [];
            g.push(i);
            colGroups.set(dc.valueSourceIndex, g);
        });
        const tots = inferTotalizers(origNatives, dataCols, spec.totals);
        // Cada linha manual entra no primeiro total "(=)" que aparece abaixo dela na tabela;
        // os totais seguintes, que partem dele, recebem a diferença em cascata.
        const manualInto = new Map<string, string[]>();
        {
            const totIds = new Set(tots.map(t => t.id));
            const fixedIds = new Set(tots.filter(t => t.manual).map(t => t.id));
            const ord = mergeOrder(natives.filter(n => !n.manual).map(n => n.id), spec);
            natives.forEach(n => {
                // Filhas de uma conta já sobem pela hierarquia; aqui só as soltas entre as contas.
                if (!n.manual || n.parentId || spec.rows[n.anchor ?? n.id]?.informative) return;
                const at = ord.indexOf(n.anchor ?? n.id);
                if (at < 0) return;
                const hit = ord.slice(at + 1).find(id => totIds.has(id));
                // Total com composição definida à mão: só entra o que foi escolhido lá.
                if (!hit || fixedIds.has(hit)) return;
                manualInto.set(hit, [...(manualInto.get(hit) ?? []), n.id]);
            });
        }
        for (const tot of tots) {
            const t = byIdN.get(tot.id);
            if (!t) continue;
            const d = new Array<number>(dataCols.length).fill(0);
            (manualInto.get(tot.id) ?? []).forEach(mid => deltaOf(mid).forEach((x, c) => (d[c] += x)));
            if (tot.kind === "sum") {
                tot.sources.forEach((src, k) => {
                    const sg = tot.signs?.[k] ?? 1;
                    deltaOf(src).forEach((x, c) => (d[c] += sg * x));
                });
            } else if (tot.kind === "lag") {
                const dx = deltaOf(tot.sources[0]);
                for (const idx of colGroups.values()) idx.forEach((c, k) => (d[c] = k > 0 ? dx[idx[k - 1]] : 0));
            } else {
                const dx = deltaOf(tot.sources[0]);
                for (const idx of colGroups.values()) {
                    let run = 0;
                    idx.forEach(c => {
                        run += dx[c];
                        d[c] = run;
                    });
                }
            }
            const orig = originals.get(t.id) ?? [];
            d.forEach((x, c) => {
                if (Math.abs(x) < 1e-9) return;
                t.values[c] = (orig[c] ?? 0) + x;
                mark(t.id, c);
            });
        }
    }

    // ---- Agrupar colunas por Ano (botão dentro do visual) ----
    let yearGroup: "available" | "grouped" | undefined;
    let collapsedOut: number[] | undefined;
    /** Meses do seletor quando as colunas estão por ano (o filtro continua valendo por mês). */
    let filterPeriods: PeriodInfo[] | undefined;
    /** Colunas visíveis depois de agrupar: meses escolhidos e os anos deles. */
    let groupedVisible: Set<string> | null = null;
    let monthKept: Set<string> | null = null;
    /** Acumulados descobertos nos meses (no ano, com poucas colunas, nem sempre dá para descobrir). */
    let monthlyRunning = new Set<string>();
    /** Saldos/acumulados agrupados em Ano: soma dos saldos de cada mês (para a Média mensal). */
    const balanceSums = new Map<string, (number | null)[]>();
    /** Ano agrupado → colunas escondidas com os mesmos meses (ano atual e anterior). */
    const likeForLike = new Map<number, { cur: number; prev: number; prevCol: number }>();
    {
        const vsY = matrix.valueSources || [];
        const mcY = vsY.filter(x => !isAuxSource(x)).length;
        const nameOf = (vsi: number): string => vsY[vsi]?.displayName ?? "Valor";
        const grouping = !!options.groupYears || !!options.collapsedYears?.length;
        // Filtro de meses junto com colunas por ano: o ano soma só os meses escolhidos (2026 + jan a mar =
        // jan a mar de 2026). Os outros anos usam os mesmos meses, para AH e YoY compararem iguais.
        const keyOfCol = (dc: DataColumnInfo): string => (mcY > 1 ? dc.path.slice(0, -1) : dc.path).join(PATH_SEP);
        const ymOfCol = dataCols.map(dc => parsePeriod(mcY > 1 ? dc.path.slice(0, -1) : dc.path));
        let keep: ((i: number) => boolean) | undefined;
        if (grouping && options.visiblePeriods) {
            const chosen = new Set(options.visiblePeriods);
            const inFilter = dataCols.map(dc => !dc.isSubtotal && chosen.has(keyOfCol(dc)));
            if (inFilter.some((x, i) => x && ymOfCol[i].month !== undefined)) {
                const yearsIn = new Set(ymOfCol.filter((_, i) => inFilter[i]).map(x => x.year));
                const monthsIn = new Set(ymOfCol.filter((_, i) => inFilter[i]).map(x => x.month));
                const byMonth = dataCols.some((dc, i) => !dc.isSubtotal && yearsIn.has(ymOfCol[i].year) && !inFilter[i]);
                if (byMonth) keep = i => (yearsIn.has(ymOfCol[i].year) ? inFilter[i] : monthsIn.has(ymOfCol[i].month));
                groupedVisible = new Set([...chosen, ...Array.from(yearsIn, String)]);
            }
        }
        const plan = planYearGroups(dataCols, mcY, nameOf, keep);
        if (plan) {
            yearGroup = "available";
            // Abrir/fechar um ano só: os anos escolhidos viram uma coluna, os outros seguem por mês.
            const partial =
                !options.groupYears && options.collapsedYears?.length
                    ? planPartialYearGroups(dataCols, mcY, nameOf, new Set(options.collapsedYears), keep)
                    : null;
            if (options.groupYears || partial) {
                filterPeriods = listPeriods(dataCols.map(dc => (dc.isSubtotal || dc.hidden ? undefined : keyOfCol(dc))));
                if (keep) monthKept = new Set(dataCols.filter((_, i) => keep!(i)).map(keyOfCol));
                if (options.groupYears) yearGroup = "grouped";
                else collapsedOut = options.collapsedYears!.slice();
                const groups = options.groupYears ? plan.groups : partial!.groups;
                // Acumulados (ex.: Fluxo de Caixa Acumulado) e saldos pegam o último mês do ano.
                const running = (monthlyRunning = new Set(
                    isMatrix
                        ? []
                        : inferTotalizers(natives.map(n => ({ ...n, values: originals.get(n.id) ?? n.values })), dataCols, spec.totals)
                              .filter(t => t.kind === "running")
                              .map(t => t.id)
                ));
                const percent = dataCols.map(dc => parseFormatString(vsY[dc.valueSourceIndex]?.format)?.type === "percent");
                const modeOf = (id: string): "sum" | "first" | "last" | "average" => {
                    const own = spec.rows[id]?.style?.totalMode;
                    if (own) return own;
                    if (running.has(id) || options.monthGrouping === "last") return "last";
                    return "sum";
                };
                const group = (id: string, values: (number | null)[]): (number | null)[] => {
                    const mode = modeOf(id);
                    // Medidas em % não somam: média dos meses.
                    return groups.map(idx => aggregate(idx.map(i => values[i] ?? null), percent[idx[0]] && mode === "sum" ? "average" : mode));
                };
                originals.forEach((vals, id) => originals.set(id, group(id, vals)));
                adjustedCells.forEach((set, id) => {
                    const next = new Set<number>();
                    groups.forEach((idx, gi) => {
                        if (idx.some(i => set.has(i))) next.add(gi);
                    });
                    adjustedCells.set(id, next);
                });
                natives.forEach(n => {
                    const mode = modeOf(n.id);
                    if (mode !== "last" && mode !== "first") return;
                    balanceSums.set(
                        n.id,
                        groups.map(idx => {
                            const vals = idx.map(i => n.values[i]).filter((v): v is number => v !== null && v !== undefined);
                            return vals.length ? vals.reduce((a, b) => a + b, 0) : null;
                        })
                    );
                });
                // AH / YoY justos: ano incompleto compara só os meses que existem nos dois anos.
                const an = options.analysis;
                const extra: { gi: number; pgi: number; cur: number[]; prev: number[] }[] = [];
                if (options.groupYears && an && an.sameMonths !== false && (an.horizontal || an.yoy)) {
                    plan.meta.forEach((m, gi) => {
                        const pgi = plan.meta.findIndex(x => x.vsi === m.vsi && x.year === m.year - 1);
                        if (pgi < 0) return;
                        const curM = new Set(plan.groups[gi].map(i => plan.monthOf[i]));
                        const prevM = new Set(plan.groups[pgi].map(i => plan.monthOf[i]));
                        const common = Array.from(curM).filter(x => prevM.has(x));
                        if (!common.length || (common.length === curM.size && common.length === prevM.size)) return;
                        extra.push({
                            gi,
                            pgi,
                            cur: plan.groups[gi].filter(i => prevM.has(plan.monthOf[i])),
                            prev: plan.groups[pgi].filter(i => curM.has(plan.monthOf[i]))
                        });
                    });
                }
                const over = (id: string, values: (number | null)[], idx: number[]): number | null => {
                    const mode = modeOf(id);
                    return aggregate(idx.map(i => values[i] ?? null), percent[idx[0]] && mode === "sum" ? "average" : mode);
                };
                const n0 = plan.cols.length;
                extra.forEach((e, k) => likeForLike.set(e.gi, { cur: n0 + 2 * k, prev: n0 + 2 * k + 1, prevCol: e.pgi }));
                natives = natives.map(n => {
                    const values = group(n.id, n.values);
                    extra.forEach(e => values.push(over(n.id, n.values, e.cur), over(n.id, n.values, e.prev)));
                    // Medidas de texto: o último texto do ano (as colunas mudaram de posição).
                    const texts = n.texts ? [...groups.map(idx => lastText(n.texts!, idx)), ...extra.flatMap(() => [null, null])] : undefined;
                    return { ...n, values, hasValues: n.hasValues || values.some(v => v !== null), texts };
                });
                const hiddenCol = (gi: number, role: string): DataColumnInfo => ({
                    leafIndex: -1,
                    valueSourceIndex: plan.meta[gi].vsi,
                    isSubtotal: true,
                    hidden: true,
                    path: [`~comparação ${plan.meta[gi].year} ${role}`]
                });
                dataCols = options.groupYears
                    ? [...plan.cols, ...extra.flatMap(e => [hiddenCol(e.gi, "atual"), hiddenCol(e.gi, "anterior")])]
                    : partial!.cols;
            }
        }
    }

    // Matriz simples: se o Power BI não mandar a linha Total (subtotais desligados), soma as contas do 1º nível.
    if (isMatrix && options.showGrandTotal !== false && !natives.some(n => n.id === TOTAL_ROW_ID)) {
        const all = natives.filter(n => n.depth === 0 && n.hasValues && !n.manual);
        const plain = options.totalSkipsTotals === false ? all : all.filter(n => !isTotalLabel(n.label));
        const top = plain.length ? plain : all;
        if (top.length) {
            const values = dataCols.map((_, c) => {
                let sum = 0;
                let any = false;
                for (const n of top) {
                    const v = n.values[c];
                    if (v !== null && v !== undefined) {
                        sum += v;
                        any = true;
                    }
                }
                return any ? sum : null;
            });
            natives.push({ id: TOTAL_ROW_ID, label: "Total", depth: 0, hasChildren: false, values, hasValues: true, datasetPreset: "total" });
        }
    }
    if (options.showGrandTotal === false) natives = natives.filter(n => n.id !== TOTAL_ROW_ID);
    // Totais "(=)" descobertos pelos números originais: calculados uma vez e reaproveitados abaixo.
    const finalTotalizers = isMatrix ? [] : inferTotalizers(natives.map(n => ({ ...n, values: originals.get(n.id) ?? n.values })), dataCols, spec.totals);
    const runningIds = new Set(finalTotalizers.filter(t => t.kind === "running").map(t => t.id));
    monthlyRunning.forEach(id => runningIds.add(id));

    // ---- Mês anterior para a AH (medida opcional) ----
    // O filtro de datas da página pode cortar dez/2025: a medida "AH: valor do mês anterior"
    // traz esse número na coluna de jan/2026. Vira uma coluna escondida de dez/2025 que só a AH usa.
    if (prevByRow.size && yearGroup !== "grouped" && !collapsedOut) {
        const vsP = matrix.valueSources || [];
        const mainVsi = vsP.findIndex(s => !isAuxSource(s));
        const multiP = vsP.filter(s => !isAuxSource(s)).length > 1;
        const have = new Set<number>();
        dataCols.forEach(dc => {
            if (dc.valueSourceIndex !== mainVsi || dc.isSubtotal || dc.hidden) return;
            const ym = parsePeriod(multiP ? dc.path.slice(0, -1) : dc.path);
            if (ym.year !== undefined && ym.month !== undefined) have.add(ym.year * 12 + ym.month);
        });
        const wanted = new Set<number>();
        prevByRow.forEach(m => m.forEach((_, k) => {
            if (!have.has(k) && have.has(k + 1)) wanted.add(k);
        }));
        const keys = Array.from(wanted).sort((a, b) => a - b);
        if (mainVsi >= 0 && keys.length) {
            const measureName = vsP[mainVsi]?.displayName ?? "Valor";
            keys.forEach(k => {
                const y = Math.floor(k / 12);
                const label = MONTH_NAMES[k % 12];
                dataCols.push({
                    leafIndex: -1,
                    valueSourceIndex: mainVsi,
                    path: multiP ? [String(y), label, measureName] : [String(y), label],
                    isSubtotal: false,
                    prevAux: true
                });
            });
            // Linhas sem o número (grupos sem subtotal, contas sintéticas): soma das filhas.
            const kids = new Map<string, NativeRow[]>();
            natives.forEach(n => {
                if (!n.parentId) return;
                const l = kids.get(n.parentId) ?? [];
                l.push(n);
                kids.set(n.parentId, l);
            });
            const memo = new Map<string, (number | null)[]>();
            const valuesOf = (n: NativeRow): (number | null)[] => {
                const hit = memo.get(n.id);
                if (hit) return hit;
                const own = prevByRow.get(n.id);
                let vals: (number | null)[];
                if (own) vals = keys.map(k => own.get(k) ?? null);
                else if (n.id !== TOTAL_ROW_ID && kids.has(n.id)) {
                    const parts = kids.get(n.id)!.map(valuesOf);
                    vals = keys.map((_, i) => {
                        const xs = parts.map(p => p[i]).filter((v): v is number => v !== null);
                        return xs.length ? xs.reduce((a, b) => a + b, 0) : null;
                    });
                } else vals = keys.map(() => null);
                memo.set(n.id, vals);
                return vals;
            };
            natives = natives.map(n => ({ ...n, values: [...n.values, ...valuesOf(n)], texts: n.texts ? [...n.texts, ...keys.map(() => null)] : undefined }));
        }
    }

    // Linhas manuais saem da lista de contas: viram linhas criadas com valores próprios.
    const manualById = new Map(natives.filter(n => n.manual).map(n => [n.id, n]));
    natives = natives.filter(n => !n.manual);
    const nativeById = new Map(natives.map(n => [n.id, n]));

    // ---- Colunas de dados ----
    const valueSources = matrix.valueSources || [];
    const measureCount = valueSources.filter(s => !isAuxSource(s)).length;
    const columns: ColumnModel[] = [];
    const usedIds = new Set<string>();
    dataCols.forEach((dc, i) => {
        let id = `d:${dc.path.join(PATH_SEP)}`;
        let k = 2;
        while (usedIds.has(id)) id = `d:${dc.path.join(PATH_SEP)}#${k++}`;
        usedIds.add(id);
        const style = dc.hidden || dc.prevAux ? { ...(spec.columnStyles[id] ?? {}), hidden: true } : spec.columnStyles[id] ?? {};
        const label = style.alias || dc.path[dc.path.length - 1] || `Coluna ${i + 1}`;
        const periodPath = measureCount > 1 ? dc.path.slice(0, -1) : dc.path;
        columns.push({
            id,
            code: `C${i + 1}`,
            label,
            kind: "data",
            path: [...dc.path.slice(0, -1), label],
            valueSourceIndex: dc.valueSourceIndex,
            style,
            measureFormat: parseFormatString(valueSources[dc.valueSourceIndex]?.format),
            matrixNode: dc.node,
            matrixNodes: dc.lineage,
            matrixNodeSets: dc.lineages,
            // Mês anterior da AH: marcado como subtotal para ficar fora de totais, médias e do seletor.
            isSubtotal: dc.isSubtotal || dc.prevAux === true,
            prevAux: dc.prevAux,
            periodKey: dc.hidden ? undefined : periodPath.join(PATH_SEP),
            monthCount: dc.monthCount ?? 1,
            headerNote: dc.note,
            ...(dc.projected ? { projected: true } : {})
        });
    });
    const dataColumnCount = columns.length;

    // ---- Períodos (seletor) ----
    const periods = listPeriods(columns.map(c => (c.isSubtotal ? undefined : c.periodKey)));
    const visibleSet = groupedVisible ?? (options.visiblePeriods ? new Set(options.visiblePeriods) : null);
    const isPeriodVisible = (c: ColumnModel): boolean =>
        c.kind !== "data" || !!c.derived || c.isSubtotal === true || !visibleSet || visibleSet.has(c.periodKey ?? "");

    // ---- Colunas calculadas ----
    for (const cc of spec.calculatedColumns) {
        const style = spec.columnStyles[cc.id] ?? {};
        const label = style.alias || cc.label;
        columns.push({
            id: cc.id,
            code: cc.code,
            label,
            kind: "calculated",
            path: cc.group ? [cc.group, label] : [label],
            valueSourceIndex: -1,
            formula: cc.formula,
            baseColumnId: cc.baseColumnId,
            style
        });
    }

    // ---- Colunas Total e Média: no final (geral), no fim de cada ano, ou os dois ----
    const totalMode = options.totalColumn === "auto" || !options.totalColumn ? "none" : options.totalColumn;
    const totalSources = new Map<number, number[]>(); // índice da coluna total → colunas agregadas
    const averageCols = new Set<number>();
    const averageDivisor = new Map<number, number>(); // coluna Média → meses (ou colunas) para dividir
    {
        const dataMeasures = Array.from(
            new Set(columns.filter(c => c.kind === "data" && !c.isSubtotal && !c.derived).map(c => c.valueSourceIndex))
        );
        const multi = dataMeasures.length > 1;
        const srcOf = (vsi: number, year?: number): number[] =>
            columns
                .map((c, ci) => ({ c, ci }))
                .filter(
                    x =>
                        x.c.kind === "data" &&
                        !x.c.derived &&
                        !x.c.isSubtotal &&
                        x.c.valueSourceIndex === vsi &&
                        isPeriodVisible(x.c) &&
                        (year === undefined || parsePeriod((x.c.periodKey ?? "").split(PATH_SEP)).year === year)
                )
                .map(x => x.ci);
        const divisorOf = (src: number[]): number =>
            options.averageBase === "columns" ? src.length : src.reduce((n, ci) => n + (columns[ci].monthCount ?? 1), 0);
        // Por ano só faz sentido com colunas de mês (agrupado em Ano já é um total por ano).
        const hasMonths = columns.some(
            c => c.kind === "data" && !c.derived && !c.isSubtotal && parsePeriod((c.periodKey ?? "").split(PATH_SEP)).month !== undefined
        );
        const position = options.totalsPosition ?? "both";
        const anyGrouped = columns.some(c => (c.monthCount ?? 1) > 1);
        // Colunas em Ano: cada ano ganha a sua Média (o Total do ano já é a própria coluna).
        const perYear = (hasMonths || anyGrouped) && (position === "year" || position === "both");
        const atEnd = !perYear || position === "both";
        const avgName = anyGrouped && options.averageBase !== "columns" ? "Média mensal" : "Média";
        const totalName = totalMode === "last" ? "Saldo" : "Total";
        const perYearDone = new Set<number>();
        /** Nó do ano no Power BI: clicar em "Total 2026" filtra 2026. */
        const yearNodeOf = (src: number[], year?: number): powerbi.DataViewMatrixNode[] | undefined => {
            if (year === undefined) return undefined;
            const nodes = Array.from(new Set(src.map(ci => columns[ci].matrixNodes?.[0]).filter((n): n is powerbi.DataViewMatrixNode => !!n)));
            return nodes.length === 1 ? nodes : undefined;
        };

        const addTotal = (vsi: number, mi: number, src: number[], year?: number): void => {
            if (!src.length) return;
            const id = year === undefined ? `t:${vsi}` : `ty:${year}:${vsi}`;
            const style = spec.columnStyles[id] ?? {};
            const measureName = valueSources[vsi]?.displayName ?? "Valor";
            const label = style.alias || (multi ? measureName : year === undefined ? totalName : `${totalName} ${year}`);
            totalSources.set(columns.length, src);
            columns.push({
                id,
                code: year === undefined ? `T${mi + 1}` : `T${year}_${mi + 1}`,
                label,
                kind: "data",
                path: year === undefined ? (multi ? [totalName, label] : [label]) : multi ? [String(year), `${totalName} ${year}`, label] : [String(year), label],
                valueSourceIndex: vsi,
                style,
                measureFormat: parseFormatString(valueSources[vsi]?.format),
                derived: { type: "total", mode: totalMode, year, sourceId: year === undefined ? undefined : columns[src[src.length - 1]].id },
                matrixNodes: yearNodeOf(src, year)
            });
        };
        const addAverage = (vsi: number, mi: number, src: number[], year?: number, closed = anyGrouped): void => {
            if (!src.length) return;
            const id = year === undefined ? `avg:${vsi}` : `my:${year}:${vsi}`;
            const style = spec.columnStyles[id] ?? {};
            const measureName = valueSources[vsi]?.displayName ?? "Valor";
            const label = style.alias || (multi ? measureName : year === undefined ? avgName : `Média ${year}`);
            totalSources.set(columns.length, src);
            averageCols.add(columns.length);
            averageDivisor.set(columns.length, divisorOf(src));
            columns.push({
                id,
                code: year === undefined ? `M${mi + 1}` : `M${year}_${mi + 1}`,
                label,
                kind: "data",
                path:
                    year === undefined
                        ? multi
                            ? [avgName, label]
                            : [label]
                        : closed
                        ? multi
                            ? [`Média ${year}`, label]
                            : [label]
                        : multi
                        ? [String(year), `Média ${year}`, label]
                        : [String(year), label],
                valueSourceIndex: vsi,
                style,
                measureFormat: parseFormatString(valueSources[vsi]?.format),
                derived: { type: "total", mode: "average", year, sourceId: year === undefined ? undefined : columns[src[src.length - 1]].id },
                matrixNodes: yearNodeOf(src, year)
            });
        };

        if (perYear && (totalMode !== "none" || options.averageColumn)) {
            const years = Array.from(
                new Set(
                    columns
                        .filter(c => c.kind === "data" && !c.derived && !c.isSubtotal && isPeriodVisible(c))
                        .map(c => parsePeriod((c.periodKey ?? "").split(PATH_SEP)).year)
                        .filter((y): y is number => y !== undefined)
                )
            ).sort((x, y) => x - y);
            for (const y of years) {
                dataMeasures.forEach((vsi, mi) => {
                    const src = srcOf(vsi, y);
                    // Ano fechado (uma coluna com vários meses): a coluna já é o Total do ano.
                    const yearClosed = src.some(ci => (columns[ci].monthCount ?? 1) > 1);
                    // Ano com um mês só: Total e Média do ano repetiriam o próprio mês.
                    if (!yearClosed && src.length <= 1) return;
                    if (totalMode !== "none" && !yearClosed) addTotal(vsi, mi, src, y);
                    if (options.averageColumn) addAverage(vsi, mi, src, y, yearClosed);
                    perYearDone.add(y);
                });
            }
        }
        // Geral no final, sem repetir o que já está na tela.
        const showEnd = atEnd && perYearDone.size !== 1;
        if (showEnd) {
            dataMeasures.forEach((vsi, mi) => {
                const src = srcOf(vsi);
                const single = src.length <= 1;
                const singleMonth = single && (src.length === 0 || (columns[src[0]].monthCount ?? 1) <= 1);
                if (totalMode !== "none" && !single) addTotal(vsi, mi, src);
                if (options.averageColumn && !singleMonth && !(single && perYearDone.size)) addAverage(vsi, mi, src);
            });
        }
    }

    for (const mc of spec.microCharts) {
        const col = columns.find(c => c.id === mc.columnId);
        if (col && mc.type !== "none") col.microChart = mc;
    }

    // ---- Linhas ----
    const order = mergeOrder(
        natives.map(n => n.id),
        spec
    );

    const engineRows: EngineRow[] = [];
    const rowMeta: { def?: RowDefinition; native?: NativeRow; manual?: NativeRow; id: string }[] = [];
    let nativeCounter = 0;
    const nativeCodes = new Map<string, string>();
    natives.forEach(n => nativeCodes.set(n.id, `R${++nativeCounter}`));

    for (const id of order) {
        const def = spec.rows[id];
        const native = nativeById.get(id);
        const manual = native ? undefined : manualById.get(id);
        if (!native && (!def || def.kind === "native")) continue;
        const kind = native ? "native" : def!.kind;
        const labels: string[] = [];
        if (def?.label) labels.push(def.label);
        if (native) labels.push(native.label);
        // Valores por coluna (com as colunas de Total/Média/Ano agregadas como as contas).
        const aggregated = (r: NativeRow): (number | null)[] => {
            const out = r.values.slice();
            // Acumulados (ex.: Fluxo de Caixa Acumulado) fecham no último período, como saldo.
            const rowMode = def?.style?.totalMode ?? (totalMode === "last" || runningIds.has(id) ? "last" : "sum");
            totalSources.forEach((src, ti) => {
                const vals = src.map(ci => r.values[ci] ?? null);
                const bal = balanceSums.get(id);
                const pct = columns[ti].measureFormat?.type === "percent";
                if (pct && (rowMode === "sum" || averageCols.has(ti))) {
                    // Medida em %: nunca soma percentuais; média ponderada pelos meses.
                    out[ti] = weightedAverage(vals, src.map(ci => columns[ci].monthCount ?? 1));
                } else if (averageCols.has(ti) && bal && options.averageBase !== "columns") {
                    // Saldo/acumulado com colunas em Ano: média dos saldos de cada mês.
                    out[ti] = averageOfPeriods(src.map(ci => (ci < bal.length ? bal[ci] : null)), averageDivisor.get(ti));
                } else {
                    out[ti] = averageCols.has(ti) ? averageOfPeriods(vals, averageDivisor.get(ti)) : aggregate(vals, rowMode);
                }
            });
            return out;
        };
        const baseRow = native ?? manual;
        const base: (number | null)[] = baseRow ? aggregated(baseRow) : [];
        // Provisão por cima de uma linha com fórmula.
        const fxRow = !native && def?.kind === "calculated" ? manualById.get(`fx:${id}`) : undefined;
        const extra = fxRow ? aggregated(fxRow) : undefined;
        engineRows.push({
            id,
            code: native ? nativeCodes.get(id)! : def?.code ?? "",
            labels,
            kind,
            formula: kind === "calculated" ? def?.formula ?? "" : undefined,
            signFlip: def?.style?.signFlip ?? "none",
            base,
            ...(extra ? { extra } : {}),
            informative: def?.informative === true
        });
        rowMeta.push({ def, native, manual, id });
    }

    const evaluator = new GridEvaluator(engineRows, columns);

    // ---- Colunas exibidas (com AV/AH em colunas, se configurado) ----
    const showSubtotalCols = options.showColumnSubtotals === true;
    const isVisible = (c: ColumnModel): boolean =>
        !c.style.hidden && (showSubtotalCols || !c.isSubtotal) && isPeriodVisible(c);
    const displayCols: ColumnModel[] = [];
    const inColumns = !!analysis && analysis.display === "columns";
    const pushDerived = (src: ColumnModel): void => {
        if (!inColumns || !analysis || src.isSubtotal) return;
        // Agrupa: Período › (Valor | %AV | %AH)
        const parentPath = src.path;
        if (analysis.vertical) {
            displayCols.push({
                id: `av:${src.id}`, code: "", label: "AV %", kind: "calculated", path: [...parentPath, "AV %"],
                valueSourceIndex: -1, style: { width: 64 }, derived: { type: "av", sourceId: src.id }
            });
        }
        if (analysis.horizontal && src.derived?.type !== "total") {
            displayCols.push({
                id: `ah:${src.id}`, code: "", label: "AH %", kind: "calculated", path: [...parentPath, "AH %"],
                valueSourceIndex: -1, style: { width: 64 }, derived: { type: "ah", sourceId: src.id }
            });
        }
        if (analysis.yoy && src.derived?.type !== "total") {
            displayCols.push({
                id: `yoy:${src.id}`, code: "", label: "YoY %", kind: "calculated", path: [...parentPath, "YoY %"],
                valueSourceIndex: -1, style: { width: 64 }, derived: { type: "yoy", sourceId: src.id }
            });
        }
    };
    // ---- Cenários (IBCS): Realizado (AC) × Plano (PL) × Ano anterior (PY) ----
    const sc = options.scenarios;
    const findMeasure = (name?: string): number => {
        const n = (name ?? "").trim().toLowerCase();
        if (!n) return -1;
        const names = valueSources.map(v => (v.displayName ?? "").toLowerCase());
        const exact = names.findIndex(x => x === n);
        return exact >= 0 ? exact : names.findIndex(x => x.includes(n));
    };
    const acIdx = sc ? findMeasure(sc.ac) : -1;
    const plIdx = sc ? findMeasure(sc.pl) : -1;
    const scenarioOn = acIdx >= 0 && (plIdx >= 0 || !!sc?.py);
    if (sc && sc.ac && acIdx < 0) warnings.push(`Cenários: a medida do Realizado "${sc.ac}" não está em Valores.`);
    if (sc && sc.pl && plIdx < 0) warnings.push(`Cenários: a medida do Plano "${sc.pl}" não está em Valores.`);
    if (scenarioOn) {
        columns.forEach(c => {
            if (c.kind !== "data") return;
            if (c.valueSourceIndex === acIdx) c.scenario = "ac";
            else if (c.valueSourceIndex === plIdx) c.scenario = "pl";
        });
    }
    const pushScenario = (src: ColumnModel): void => {
        if (!scenarioOn || src.valueSourceIndex !== acIdx || src.isSubtotal || (src.derived && src.derived.type !== "total")) return;
        // Com várias medidas, as variações ficam ao lado de "Real"/"Plano" no mesmo período.
        const base = measureCount > 1 ? src.path.slice(0, -1) : src.path;
        const add = (type: "dpl" | "dplp" | "dpy" | "dpyp", label: string, width: number): void => {
            displayCols.push({
                id: `${type}:${src.id}`, code: "", label, kind: "calculated", path: [...base, label],
                valueSourceIndex: -1, style: { width }, derived: { type, sourceId: src.id }
            });
        };
        if (plIdx >= 0) {
            if (sc?.showAbs !== false) add("dpl", "ΔPL", 80);
            if (sc?.showPct !== false) add("dplp", "ΔPL %", 64);
        }
        if (sc?.py && !(src.derived?.type === "total" && src.derived.year === undefined)) {
            if (sc?.showAbs !== false) add("dpy", "ΔPY", 80);
            if (sc?.showPct !== false) add("dpyp", "ΔPY %", 64);
        }
    };
    const groupsAnalysis = (inColumns && !!analysis && (analysis.vertical || analysis.horizontal || analysis.yoy)) || (scenarioOn && measureCount === 1);
    columns.forEach(c => {
        if (!isVisible(c)) return;
        if (groupsAnalysis && c.kind === "data" && !c.isSubtotal) {
            const valueLabel = measureCount > 1 ? "Valor" : valueSources[c.valueSourceIndex]?.displayName || "Valor";
            displayCols.push({ ...c, path: [...c.path, valueLabel] });
        } else {
            displayCols.push(c);
        }
        if (c.kind === "data") {
            pushDerived(c);
            pushScenario(c);
        }
    });
    // Variações dos cenários depois de todas as medidas do período (Real, Plano, ΔPL, ΔPY).
    if (scenarioOn && measureCount > 1) {
        const isSc = (c: ColumnModel): boolean => ["dpl", "dplp", "dpy", "dpyp"].includes(c.derived?.type ?? "");
        const scCols = displayCols.filter(isSc);
        const rest = displayCols.filter(c => !isSc(c));
        const prefix = (c: ColumnModel): string => JSON.stringify(c.path.slice(0, -1));
        scCols.forEach(sc0 => {
            const key = prefix(sc0);
            let at = -1;
            rest.forEach((c, i) => {
                if (prefix(c) === key || JSON.stringify(c.path.slice(0, -2)) === key) at = i;
            });
            rest.splice(at + 1, 0, sc0);
        });
        // Mantém a ordem ΔPL, ΔPL %, ΔPY, ΔPY % (o splice acima inverte quando insere no mesmo lugar).
        displayCols.splice(0, displayCols.length, ...rest);
    }

    // Ordem das colunas: anos recentes primeiro (jan→dez), tudo do mais recente, ou cronológica.
    const columnOrder = options.columnOrder ?? (options.yearsDescending === false ? "chrono" : "yearsDesc");
    if (columnOrder !== "chrono") {
        const yearOfId = new Map<string, number>();
        columns.forEach(c => {
            if (c.kind === "data" && !c.derived && c.periodKey) {
                const y = parsePeriod(c.periodKey.split(PATH_SEP)).year;
                if (y !== undefined) yearOfId.set(c.id, y);
            }
        });
        const yearOf = (c: ColumnModel): number | undefined =>
            yearOfId.get(c.id) ?? (c.derived?.sourceId ? yearOfId.get(c.derived.sourceId) : undefined);
        const years = Array.from(new Set(displayCols.map(yearOf).filter((y): y is number => y !== undefined))).sort((a, b) => b - a);
        if (years.length > 1) {
            const firstYearPos = displayCols.findIndex(c => yearOf(c) !== undefined);
            const before = displayCols.slice(0, firstYearPos).filter(c => yearOf(c) === undefined);
            const after = displayCols.slice(firstYearPos).filter(c => yearOf(c) === undefined);
            const periodOf = (c: ColumnModel): string =>
                c.periodKey ?? (c.derived?.sourceId ? columns.find(x => x.id === c.derived?.sourceId)?.periodKey ?? "" : "");
            const byYear = years.flatMap(y => {
                const list = displayCols.filter(c => yearOf(c) === y);
                if (columnOrder !== "allDesc") return list;
                // Meses do mais recente para o mais antigo, mantendo juntos Valor/AV/AH/YoY do mesmo mês.
                const groups: ColumnModel[][] = [];
                list.forEach(c => {
                    const last = groups[groups.length - 1];
                    if (last && periodOf(last[0]) === periodOf(c)) last.push(c);
                    else groups.push([c]);
                });
                return groups.reverse().flat();
            });
            displayCols.splice(0, displayCols.length, ...before, ...byYear, ...after);
        }
    }

    // Total / Média de cada ano: logo depois do último mês daquele ano (com AV, se houver).
    {
        const yearOfDisplay = (c: ColumnModel): number | undefined => {
            const base = c.derived?.sourceId ? columns.find(x => x.id === c.derived?.sourceId) ?? c : c;
            if (base.derived?.year !== undefined) return base.derived.year;
            if (c.derived?.year !== undefined) return c.derived.year;
            return base.periodKey ? parsePeriod(base.periodKey.split(PATH_SEP)).year : undefined;
        };
        // Cada Total/Média do ano seguido das suas colunas de AV.
        const yearAggs: ColumnModel[] = [];
        displayCols
            .filter(c => c.derived?.type === "total" && c.derived.year !== undefined)
            .forEach(base => {
                yearAggs.push(base);
                displayCols.filter(c => c !== base && c.derived?.sourceId === base.id).forEach(c => yearAggs.push(c));
            });
        if (yearAggs.length) {
            const rest = displayCols.filter(c => !yearAggs.includes(c));
            const out: ColumnModel[] = [];
            rest.forEach((c, i) => {
                out.push(c);
                const y = yearOfDisplay(c);
                const next = rest[i + 1];
                const lastOfYear = y !== undefined && !c.derived?.year && (!next || yearOfDisplay(next) !== y || next.derived?.type === "total");
                if (lastOfYear) yearAggs.filter(a => yearOfDisplay(a) === y && !out.includes(a)).forEach(a => out.push(a));
            });
            yearAggs.filter(a => !out.includes(a)).forEach(a => out.push(a));
            displayCols.splice(0, displayCols.length, ...out);
        }
    }

    const colIndexById = new Map(columns.map((c, i) => [c.id, i]));
    const dataColIndex = new Map(columns.slice(0, dataColumnCount).map((c, i) => [c.id, i]));
    const noteByCell = new Map((spec.notes ?? []).map(n => [`${n.rowId}|${n.columnId}`, n.text]));
    const paintByCell = new Map((spec.cellStyles ?? []).map(c => [`${c.rowId}|${c.columnId}`, c]));
    const periodIndex = new Map<string, number>();
    columns.forEach((c, i) => {
        if (c.kind === "data" && !c.derived && !c.isSubtotal) periodIndex.set(`${c.valueSourceIndex}|${c.periodKey}`, i);
    });
    /** Posição do período na linha do tempo (ano*12 + mês; coluna de ano = dezembro daquele ano). */
    const chronoKey = (x: ColumnModel): number | null => {
        const ym = parsePeriod((x.periodKey ?? "").split(PATH_SEP));
        if (ym.year === undefined) return null;
        return ym.year * 12 + (ym.month ?? 11);
    };
    const comparisonColumn = (ci: number, mode: "previous" | "yoy"): number | null => {
        const c = columns[ci];
        if (!c || c.kind !== "data" || c.derived || c.isSubtotal || !analysis) return null;
        if (mode === "yoy") {
            const prevKey = previousYearKey(c.periodKey ?? "");
            if (!prevKey) return null;
            return periodIndex.get(`${c.valueSourceIndex}|${prevKey}`) ?? null;
        }
        // Colunas sem ano reconhecido (ex.: "(Vazio)") não entram na comparação.
        const hasYear = (x: ColumnModel): boolean => parsePeriod((x.periodKey ?? "").split(PATH_SEP)).year !== undefined;
        if (!hasYear(c) && columns.some(x => x.kind === "data" && hasYear(x))) return null;
        // Com data: o período anterior pela data, não pela coluna da esquerda. Assim janeiro/2026
        // compara com dezembro/2025 mesmo com os anos em ordem decrescente ou com 2025 escondido
        // no filtro de período do visual (a coluna continua no cálculo, só não aparece).
        const at = chronoKey(c);
        if (at !== null) {
            let best: number | null = null;
            let bestKey = -Infinity;
            columns.forEach((p, i) => {
                if (i === ci || p.kind !== "data" || p.derived || (p.isSubtotal && !p.prevAux) || p.valueSourceIndex !== c.valueSourceIndex) return;
                const k = chronoKey(p);
                if (k !== null && k < at && k > bestKey) {
                    bestKey = k;
                    best = i;
                }
            });
            return best;
        }
        for (let i = ci - 1; i >= 0; i--) {
            const p = columns[i];
            if (p.kind === "data" && !p.derived && !p.isSubtotal && p.valueSourceIndex === c.valueSourceIndex && hasYear(p) === hasYear(c)) return i;
        }
        return null;
    };

    // Linha base da AV: uma linha escolhida pelo nome vence; senão Receita Líquida (padrão) ou Bruta.
    let avBaseRow = -1;
    let avBase: ProcessedModel["avBase"];
    // Achada mesmo com a AV desligada: a dica de ferramenta mostra o peso sobre a mesma linha.
    if (analysis) {
        const custom = (analysis.verticalBase ?? "").trim();
        if (custom) {
            avBaseRow = evaluator.findRow(custom) ?? -1;
            if (avBaseRow < 0 && analysis.vertical) warnings.push(`AV: a linha base "${custom}" não foi encontrada; usando a receita.`);
        }
        const wanted: "net" | "gross" = analysis.verticalBasis === "gross" ? "gross" : "net";
        let used: "net" | "gross" | "custom" = "custom";
        let fallback = false;
        if (avBaseRow < 0) {
            const found = findRevenueRows(engineRows.map((er, i) => ({
                label: rowMeta[i].def?.label || rowMeta[i].native?.label || "",
                depth: rowMeta[i].native?.depth ?? 0,
                value: er.kind === "calculated" || (er.kind === "native" && !!rowMeta[i].native?.hasValues),
                total: rowMeta[i].native?.id === TOTAL_ROW_ID
            })));
            if (wanted === "net" && found.net >= 0) {
                avBaseRow = found.net;
                used = "net";
            } else {
                avBaseRow = found.gross;
                used = "gross";
                fallback = wanted === "net";
            }
        }
        if (avBaseRow >= 0) {
            avBase = { id: rowMeta[avBaseRow].id, label: rowMeta[avBaseRow].def?.label || rowMeta[avBaseRow].native?.label || "", basis: used, ...(fallback ? { fallback: true } : {}) };
        }
    }

    const autoFormat: NumberFormatSpec = { type: "auto", decimals: 2, negative: "minus" };
    const baseFormat = (col: ColumnModel, rowFormat: NumberFormatSpec | undefined): NumberFormatSpec => {
        if (col.style.format) return col.style.format;
        if (rowFormat) return rowFormat;
        if (isMatrix) return col.measureFormat ?? autoFormat;
        // Financeiro: medidas em % mantêm o próprio formato; demais usam o padrão contábil.
        if (col.measureFormat?.type === "percent") return col.measureFormat;
        return spec.defaultFormat;
    };
    // Parênteses ou sinal de menos, prefixo (R$) e casas decimais: padrão da tabela.
    const negativeStyle = spec.theme?.negativeStyle;
    const tablePrefix = spec.theme?.valuePrefix ?? "";
    const tableDecimals = spec.theme?.valueDecimals ?? -1;
    const resolveFormat = (col: ColumnModel, rowFormat: NumberFormatSpec | undefined): NumberFormatSpec => {
        let f = baseFormat(col, rowFormat);
        if (negativeStyle) f = { ...f, negative: negativeStyle };
        if (f.type !== "percent") {
            if (tablePrefix) f = { ...f, prefix: tablePrefix };
            if (tableDecimals >= 0) f = { ...f, decimals: tableDecimals };
        }
        return f;
    };
    const pctDecimals = Math.max(0, Math.min(3, analysis?.decimals ?? 1));
    const pctFormat: NumberFormatSpec = { type: "percent", decimals: pctDecimals, negative: "minus" };

    const rowSignFlip = engineRows.map((er, ri) => rowMeta[ri].def?.style?.signFlip ?? er.signFlip);
    const rowTotalMode = rowMeta.map(m => m.def?.style?.totalMode);

    // Colunas por ano: linhas calculadas com regra "primeiro/último mês" (ex.: Saldo Inicial/Final)
    // pegam o valor do próprio mês, calculado na visão mensal.
    const monthlyOverride = new Map<string, number | null>();
    if (yearGroup === "grouped" && !options.innerMonthly) {
        const need = engineRows
            .map((er, ri) => (er.kind === "calculated" && (rowTotalMode[ri] === "first" || rowTotalMode[ri] === "last") ? ri : -1))
            .filter(ri => ri >= 0);
        if (need.length) {
            const monthly = processMatrix(dataView, spec, host, locale, {
                ...options,
                innerMonthly: true,
                groupYears: false,
                analysis: undefined,
                totalColumn: "none",
                averageColumn: false,
                visiblePeriods: null,
                columnOrder: "chrono"
            });
            const monthCols = monthly.columns.map(c => (c.kind === "data" && !c.derived && !c.isSubtotal ? parsePeriod((c.periodKey ?? "").split(PATH_SEP)) : {}));
            need.forEach(ri => {
                const mrow = monthly.rows.find(r => r.id === engineRows[ri].id);
                if (!mrow) return;
                const flip = mrow.style.signFlip === "display" ? -1 : 1;
                columns.forEach((c, ci) => {
                    if (c.kind !== "data" || c.derived || c.isSubtotal) return;
                    const y = parsePeriod((c.periodKey ?? "").split(PATH_SEP)).year;
                    const vals: number[] = [];
                    monthly.columns.forEach((mc, mi) => {
                        if (monthCols[mi].year === y && mc.valueSourceIndex === c.valueSourceIndex && (!monthKept || monthKept.has(mc.periodKey ?? ""))) {
                            const v = mrow.cells[mi]?.display;
                            if (v !== null && v !== undefined) vals.push(v * flip);
                        }
                    });
                    if (vals.length) monthlyOverride.set(`${ri}|${ci}`, rowTotalMode[ri] === "first" ? vals[0] : vals[vals.length - 1]);
                });
            });
        }
    }

    /** Valor exibido (com inversão de exibição e regra de total). */
    const displayValue = (ri: number, ci: number): { value: number | null; error?: FormulaErrorCode } => {
        const er = engineRows[ri];
        const col = columns[ci];
        let r = evaluator.get(ri, ci);
        const mo = monthlyOverride.get(`${ri}|${ci}`);
        if (mo !== undefined) r = { value: mo };
        // Linha calculada com regra de total explícita (ex.: Saldo Inicial = primeiro mês).
        if (col.derived?.type === "total" && er.kind === "calculated" && rowTotalMode[ri]) {
            const src = totalSources.get(ci) ?? [];
            const vals: (number | null)[] = [];
            for (const s of src) {
                const mo2 = monthlyOverride.get(`${ri}|${s}`);
                if (mo2 !== undefined) {
                    vals.push(mo2);
                    continue;
                }
                const v = evaluator.get(ri, s);
                if (v.error) return { value: null, error: v.error };
                vals.push(v.value);
            }
            r = { value: averageCols.has(ci) ? averageOfPeriods(vals, averageDivisor.get(ci)) : aggregate(vals, rowTotalMode[ri]!) };
        }
        if (r.error) return { value: null, error: r.error };
        const v = r.value;
        const flip = v !== null && rowSignFlip[ri] === "display" && col.kind === "data";
        return { value: flip ? -(v as number) : v };
    };

    const ratio = (num: number | null, den: number | null): number | null =>
        num === null || den === null || den === 0 ? null : num / den;

    const verticalOf = (ri: number, ci: number): number | null => {
        if (avBaseRow < 0) return null;
        const base = displayValue(avBaseRow, ci);
        const cur = displayValue(ri, ci);
        if (base.error || cur.error) return null;
        return ratio(cur.value, base.value === null ? null : Math.abs(base.value));
    };
    const horizontalOf = (ri: number, ci: number, mode: "previous" | "yoy" = "previous"): number | null => {
        const pc = comparisonColumn(ci, mode);
        if (pc === null) return null;
        // Ano incompleto: compara os mesmos meses nos dois anos.
        const lf = likeForLike.get(ci);
        const same = lf && lf.prevCol === pc;
        const prev = displayValue(ri, same ? lf!.prev : pc);
        const cur = displayValue(ri, same ? lf!.cur : ci);
        if (prev.error || cur.error || cur.value === null || prev.value === null || prev.value === 0) return null;
        return (cur.value - prev.value) / Math.abs(prev.value);
    };
    const arrow = (v: number): string => (v > 0 ? "▲ " : v < 0 ? "▼ " : "");
    const band = Math.max(0, options.neutralBand ?? 0) / 100;
    const isNeutral = (v: number | null): boolean => band > 0 && v !== null && Math.abs(v) < band;

    // ---- Cenários: coluna de comparação (Plano no mesmo período, ou o mesmo período do ano anterior) ----
    const counterpart = (si: number, kind: "pl" | "py"): number | null => {
        const c = columns[si];
        if (!c) return null;
        if (c.derived?.type === "total") {
            if (kind === "pl") return colIndexById.get(c.id.replace(/:(\d+)$/, `:${plIdx}`)) ?? null;
            const y = c.derived.year;
            if (y === undefined) return null;
            return colIndexById.get(c.id.replace(`:${y}:`, `:${y - 1}:`)) ?? null;
        }
        if (kind === "pl") return periodIndex.get(`${plIdx}|${c.periodKey}`) ?? null;
        const prevKey = previousYearKey(c.periodKey ?? "");
        return prevKey ? periodIndex.get(`${c.valueSourceIndex}|${prevKey}`) ?? null : null;
    };

    // ---- Mostrar valor como (% do total, da linha, da coluna, do pai; acumulado no ano; média móvel 3) ----
    const showAs = options.showAs && options.showAs !== "value" ? options.showAs : null;
    const showAsPct = showAs === "pctTotal" || showAs === "pctRow" || showAs === "pctCol" || showAs === "pctParent";
    const totalRowIndex = engineRows.findIndex((_, i) => rowMeta[i].native?.id === TOTAL_ROW_ID);
    const sumTotalizers = new Set(finalTotalizers.map(t => t.id));
    const indexByRowId = new Map(engineRows.map((er, i) => [er.id, i]));
    const measureColsCache = new Map<number, number[]>();
    const measureCols = (vsi: number): number[] => {
        let list = measureColsCache.get(vsi);
        if (!list) {
            list = columns
                .map((c, i) => ({ c, i }))
                .filter(x => x.c.kind === "data" && !x.c.derived && !x.c.isSubtotal && x.c.valueSourceIndex === vsi && isPeriodVisible(x.c) && !x.c.style.hidden)
                .map(x => x.i);
            measureColsCache.set(vsi, list);
        }
        return list;
    };
    const colTotalCache = new Map<number, number | null>();
    const colTotal = (ci: number): number | null => {
        if (colTotalCache.has(ci)) return colTotalCache.get(ci)!;
        let t: number | null = null;
        if (totalRowIndex >= 0) t = displayValue(totalRowIndex, ci).value;
        else {
            let any = false;
            let sum = 0;
            engineRows.forEach((er, i) => {
                const n = rowMeta[i].native;
                if (er.kind !== "native" || !n || n.depth !== 0 || sumTotalizers.has(n.id) || runningIds.has(n.id)) return;
                const v = displayValue(i, ci).value;
                if (v !== null) {
                    sum += v;
                    any = true;
                }
            });
            t = any ? sum : null;
        }
        colTotalCache.set(ci, t);
        return t;
    };
    const isBalanceRow = (ri: number): boolean => {
        const id = engineRows[ri].id;
        const mode = rowTotalMode[ri];
        return runningIds.has(id) || mode === "last" || mode === "first" || options.monthGrouping === "last";
    };
    const div = (a: number | null, b: number | null): number | null => (a === null || b === null || b === 0 ? null : a / Math.abs(b));
    /** undefined = não se aplica a esta coluna (fica o valor normal). */
    const showAsValue = (ri: number, ci: number, v: number | null): number | null | undefined => {
        if (!showAs) return undefined;
        const c = columns[ci];
        if (c.kind !== "data" || c.isSubtotal || c.valueSourceIndex < 0 || c.measureFormat?.type === "percent") return undefined;
        const isTotal = c.derived?.type === "total";
        if (c.derived && !isTotal) return undefined;
        const vsi = c.valueSourceIndex;
        switch (showAs) {
            case "pctCol":
                return div(v, colTotal(ci));
            case "pctTotal": {
                if (isTotal) return div(v, measureCols(vsi).reduce((a, k) => a + (colTotal(k) ?? 0), 0));
                return div(v, measureCols(vsi).reduce((a, k) => a + (colTotal(k) ?? 0), 0));
            }
            case "pctRow":
                return div(v, measureCols(vsi).reduce((a, k) => a + (displayValue(ri, k).value ?? 0), 0));
            case "pctParent": {
                const parentId = rowMeta[ri].native?.parentId;
                const pi = parentId !== undefined ? indexByRowId.get(parentId) : undefined;
                return div(v, pi !== undefined ? displayValue(pi, ci).value : colTotal(ci));
            }
            case "ytd": {
                if (isTotal || isBalanceRow(ri)) return undefined;
                const list = measureCols(vsi);
                const at = list.indexOf(ci);
                if (at < 0) return undefined;
                const y = parsePeriod((c.periodKey ?? "").split(PATH_SEP)).year;
                let sum = 0;
                let any = false;
                for (let k = 0; k <= at; k++) {
                    const ck = columns[list[k]];
                    if (y !== undefined && parsePeriod((ck.periodKey ?? "").split(PATH_SEP)).year !== y) continue;
                    const val = displayValue(ri, list[k]).value;
                    if (val !== null) {
                        sum += val;
                        any = true;
                    }
                }
                return any ? sum : null;
            }
            case "mm3": {
                if (isTotal) return undefined;
                const list = measureCols(vsi);
                const at = list.indexOf(ci);
                if (at < 0) return undefined;
                const vals = list
                    .slice(Math.max(0, at - 2), at + 1)
                    .map(k => displayValue(ri, k).value)
                    .filter((x): x is number => x !== null);
                return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
            }
            default:
                return undefined;
        }
    };
    if (showAsPct) {
        columns.forEach(c => {
            if (c.kind === "data" && !c.isSubtotal && c.valueSourceIndex >= 0 && c.measureFormat?.type !== "percent" && (!c.derived || c.derived.type === "total")) {
                c.showAsPercent = true;
            }
        });
        displayCols.forEach(c => {
            const base = columns[colIndexById.get(c.id) ?? -1];
            if (base?.showAsPercent) c.showAsPercent = true;
        });
    }

    // Contas que receberam linhas criadas dentro delas (ganham a setinha de abrir/fechar).
    const createdChildParents = new Set(
        Object.values(spec.rows)
            .filter(d => d.kind === "calculated" && d.parentId && nativeById.has(d.parentId))
            .map(d => d.parentId as string)
    );
    const autoTotalIds = new Set(finalTotalizers.filter(t => t.kind === "sum").map(t => t.id));
    const rows: ProcessedRow[] = engineRows.map((er, ri) => {
        const { def, native } = rowMeta[ri];
        const childParent = !native && def?.kind === "calculated" && def.parentId ? nativeById.get(def.parentId) : undefined;
        const datasetPreset = native?.datasetPreset;
        const userStyle = def?.style;
        // Total reconhecido pelo nome "(=)" ou pelos números: já sai destacado, sem ninguém configurar.
        const autoTotal = options.highlightTotals !== false && !isMatrix && (er.kind === "native" || er.kind === "calculated")
            && (isTotalLabel(def?.label || native?.label || "") || (!!native && native.depth === 0 && autoTotalIds.has(native.id)));
        const preset: RowStylePreset = isMatrix
            ? userStyle?.preset ?? (native?.id === TOTAL_ROW_ID ? "subtotal" : er.kind === "header" ? "section" : "normal")
            : userStyle?.preset ?? datasetPreset ?? (native?.id === TOTAL_ROW_ID ? "total" : er.kind === "header" ? "section" : autoTotal ? "subtotal" : "normal");
        const strongPreset = preset !== "normal" || (isMatrix && !!native?.hasChildren);
        const style: ProcessedRow["style"] = {
            ...userStyle,
            ...(!userStyle?.format && native?.datasetFormat ? { format: native.datasetFormat } : {}),
            preset,
            indent: userStyle?.indent ?? (native ? Math.min(5, native.depth) : 0),
            bold: userStyle?.bold ?? strongPreset,
            italic: userStyle?.italic ?? false,
            signFlip: userStyle?.signFlip ?? "none"
        };
        const rowIsPercent = style.format?.type === "percent";

        const isValueRow = er.kind === "native" || er.kind === "calculated";
        const cells: CellValue[] = displayCols.map(col => {
            if (!isValueRow) return { raw: null, display: null, text: "" };
            // Colunas derivadas de AV / AH.
            if (col.derived?.type === "av" || col.derived?.type === "ah" || col.derived?.type === "yoy") {
                const si = colIndexById.get(col.derived.sourceId ?? "") ?? -1;
                if (si < 0 || rowIsPercent) return { raw: null, display: null, text: "" };
                const t = col.derived.type;
                const v = t === "av" ? verticalOf(ri, si) : horizontalOf(ri, si, t === "yoy" ? "yoy" : "previous");
                const text = v === null ? "" : (t !== "av" ? arrow(v) : "") + formatNumber(v, pctFormat, locale);
                return t !== "av" && isNeutral(v) ? { raw: v, display: v, text, neutral: true } : { raw: v, display: v, text };
            }
            // Cenários: ΔPL / ΔPY (absoluto e %).
            if (col.derived?.type === "dpl" || col.derived?.type === "dplp" || col.derived?.type === "dpy" || col.derived?.type === "dpyp") {
                const si = colIndexById.get(col.derived.sourceId ?? "") ?? -1;
                if (si < 0 || rowIsPercent) return { raw: null, display: null, text: "" };
                const t = col.derived.type;
                const other = counterpart(si, t === "dpl" || t === "dplp" ? "pl" : "py");
                if (other === null) return { raw: null, display: null, text: "" };
                const cur = displayValue(ri, si).value;
                const base = displayValue(ri, other).value;
                if (cur === null || base === null) return { raw: null, display: null, text: "" };
                const diff = cur - base;
                if (t === "dpl" || t === "dpy") {
                    const f = resolveFormat(columns[si], style.format);
                    const text = (diff > 0 ? "+" : "") + formatNumber(diff, { ...f, negative: "minus" }, locale);
                    return { raw: diff, display: diff, text };
                }
                const pct = base === 0 ? null : diff / Math.abs(base);
                const text = pct === null ? "" : arrow(pct) + formatNumber(pct, pctFormat, locale);
                return isNeutral(pct) ? { raw: pct, display: pct, text, neutral: true } : { raw: pct, display: pct, text };
            }
            const colIdx = colIndexById.get(col.id)!;
            const dv = displayValue(ri, colIdx);
            if (dv.error) return { raw: null, display: null, error: dv.error, text: dv.error };
            const shown = showAsValue(ri, colIdx, dv.value);
            const display = shown === undefined ? dv.value : shown;
            const fmt0: NumberFormatSpec = shown !== undefined && showAsPct ? pctFormat : resolveFormat(col, style.format);
            let fmt: NumberFormatSpec = style.negativeStyle ? { ...fmt0, negative: style.negativeStyle } : fmt0;
            if (fmt.type !== "percent") {
                if (style.prefix !== undefined) fmt = { ...fmt, prefix: style.prefix };
                if (style.decimals !== undefined) fmt = { ...fmt, decimals: style.decimals };
            } else if (style.decimals !== undefined) fmt = { ...fmt, decimals: style.decimals };
            let text = formatNumber(display, fmt, locale);
            if (display === null) {
                const blank = style.blankStyle ?? spec.theme?.blankStyle ?? "blank";
                text = blank === "dash" ? "-" : blank === "zero" ? formatNumber(0, fmt, locale) : "";
            }
            let color: string | undefined;
            const dev = col.style.deviation?.enabled ? col.style.deviation : style.deviation?.enabled ? style.deviation : undefined;
            if (dev && display !== null && display !== 0) color = display > 0 ? dev.positiveColor : dev.negativeColor;
            // Cor dos negativos definida na linha (sobrepõe o padrão da tabela).
            else if (display !== null && display < 0 && style.negativeRed !== undefined) {
                color = style.negativeRed ? style.negativeColor ?? spec.theme?.negativeColor ?? "#C0392B" : "inherit";
            }
            const cell: CellValue = { raw: display, display, text, color };
            if (display === null && native && col.kind === "data" && !col.derived) {
                const di = dataColIndex.get(col.id);
                const t = di !== undefined ? native.texts?.[di] : null;
                if (t) {
                    cell.text = t;
                    cell.textValue = t;
                }
            }
            const note = noteByCell.get(`${er.id}|${col.id}`);
            if (note) cell.note = note;
            const paint = paintByCell.get(`${er.id}|${col.id}`);
            if (paint) {
                if (paint.background) cell.background = paint.background;
                if (paint.color) cell.color = paint.color;
                if (paint.bold) cell.bold = true;
            }
            // Marca * nas células provisionadas/modificadas (e nos totais afetados).
            const fxSrc = !native ? manualById.get(`fx:${er.id}`) : undefined;
            const adjSrc = native ?? rowMeta[ri].manual ?? fxSrc;
            if (adjSrc && col.kind === "data" && !col.derived) {
                const di = dataColIndex.get(col.id);
                if (di !== undefined && adjustedCells.get(adjSrc.id)?.has(di)) {
                    cell.adjusted = true;
                    if (fxSrc) {
                        // Linha com fórmula: original = resultado da fórmula, sem a provisão.
                        const x = fxSrc.values[di] ?? 0;
                        cell.original = cell.display === null ? null : cell.display - (style.signFlip === "display" ? -x : x);
                    } else {
                        const orig = originals.get(adjSrc.id)?.[di] ?? null;
                        cell.original = orig === null ? null : style.signFlip === "display" ? -orig : orig;
                    }
                }
            }
            if (stacked && analysis && col.kind === "data" && !col.isSubtotal && !rowIsPercent && display !== null) {
                const parts: string[] = [];
                if (analysis.vertical) {
                    const av = verticalOf(ri, colIdx);
                    if (av !== null) parts.push(formatNumber(av, pctFormat, locale));
                }
                // Com mais de uma análise, cada número leva o nome (AV/AH/YoY).
                const many = [analysis.vertical, analysis.horizontal, analysis.yoy].filter(Boolean).length > 1;
                if (many && parts.length) parts[0] = `AV ${parts[0]}`;
                if (analysis.horizontal && col.derived?.type !== "total") {
                    const ah = horizontalOf(ri, colIdx, "previous");
                    if (ah !== null) parts.push(`${many ? "AH " : ""}${arrow(ah)}${formatNumber(ah, pctFormat, locale)}`);
                }
                if (analysis.yoy && col.derived?.type !== "total") {
                    const yy = horizontalOf(ri, colIdx, "yoy");
                    if (yy !== null) parts.push(`${many ? "YoY " : ""}${arrow(yy)}${formatNumber(yy, pctFormat, locale)}`);
                }
                if (parts.length) cell.sub = parts.join("  ·  ");
            }
            return cell;
        });

        return {
            id: er.id,
            kind: er.kind,
            code: er.code,
            label: def?.label || (native && options.hideCodes && options.codeHierarchy ? stripAccountCode(native.label) : native?.label) || (er.kind === "separator" ? "" : "Nova linha"),
            nativeLabel: native?.label,
            depth: native?.depth ?? (childParent ? childParent.depth + 1 : 0),
            parentId: native?.parentId ?? childParent?.id,
            hasChildren: (native?.hasChildren ?? false) || (!!native && createdChildParents.has(native.id)),
            hidden: def?.hidden === true,
            formula: er.formula,
            style,
            cells,
            selectionId: native?.selectionId,
            matrixNode: native?.node,
            matrixNodes: native?.lineage,
            pathLabels: native?.pathLabels,
            pathValues: native?.pathValues,
            hasValues: er.kind === "calculated" || (native?.hasValues ?? false),
            datasetPreset
        };
    });

    // Níveis exibidos e sub-contas ocultas: as linhas continuam no cálculo,
    // mas saem da grade (e o pai perde a setinha).
    const maxLevel = spec.maxLevel || 0;
    const removed = new Set<string>();
    const byIdRow = new Map(rows.map(r => [r.id, r]));
    for (const r of rows) {
        // Linhas criadas dentro de uma conta seguem as regras das contas (nível e sub-contas ocultas).
        if (r.kind !== "native" && !r.parentId) continue;
        if (maxLevel > 0 && r.depth >= maxLevel) {
            removed.add(r.id);
            continue;
        }
        let p = r.parentId;
        while (p) {
            if (removed.has(p) || spec.rows[p]?.hideChildren) {
                removed.add(r.id);
                break;
            }
            p = byIdRow.get(p)?.parentId;
        }
    }
    // Conta que abre só para mostrar ela mesma ("(=) EBITDA" › "(=) EBITDA"): fica uma linha só.
    // Se alguém já editou ou provisionou a de baixo, ela continua aparecendo.
    if (!isMatrix) {
        const kids = new Map<string, ProcessedRow[]>();
        rows.forEach(r => {
            if (r.parentId && !removed.has(r.id)) kids.set(r.parentId, [...(kids.get(r.parentId) ?? []), r]);
        });
        const touched = new Set([...adjustments, ...(spec.notes ?? []), ...(spec.cellStyles ?? [])].map(x => x.rowId));
        // De baixo para cima: três níveis iguais também viram um.
        [...rows].reverse().forEach(p => {
            const list = (kids.get(p.id) ?? []).filter(c => !removed.has(c.id));
            const c = list.length === 1 ? list[0] : undefined;
            if (!c || p.kind !== "native" || c.kind !== "native" || spec.rows[c.id] || touched.has(c.id)) return;
            if ((kids.get(c.id) ?? []).some(x => !removed.has(x.id)) || !repeatsParent(c.nativeLabel ?? c.label, p.nativeLabel ?? p.label)) return;
            if (p.cells.every((v, i) => v.raw === c.cells[i].raw)) removed.add(c.id);
        });
    }
    const visibleRows = rows.filter(r => !removed.has(r.id));
    const visibleParents = new Set(visibleRows.map(r => r.parentId).filter((x): x is string => !!x));
    visibleRows.forEach(r => {
        if (r.hasChildren && !visibleParents.has(r.id)) r.hasChildren = false;
    });

    // Avisos de referências quebradas para o Studio.
    rows.forEach(r => {
        if (r.kind === "calculated" && r.cells.some(c => c.error === "#REF!")) {
            warnings.push(`"${r.label}" referencia uma conta ou coluna que não existe (#REF!).`);
        }
        if (r.cells.some(c => c.error === "#CIRC!")) {
            warnings.push(`"${r.label}" possui referência circular (#CIRC!).`);
        }
    });
    if (analysis?.yoy && !columns.some((_, i) => comparisonColumn(i, "yoy") !== null)) {
        warnings.push("YoY: não encontrei o mesmo período do ano anterior nas colunas (use Ano > Mês ou rótulos como jan-26).");
    }

    const headerPeriod = effectiveHeaderPeriod(displayCols, options.headerPeriod);
    return {
        columns: displayCols,
        allColumns: columns,
        headerRows: buildHeaderRows(displayCols, options.monthLabel, headerPeriod),
        headerPeriod,
        monthLabel: options.monthLabel,
        rows: visibleRows,
        rowLevelNames: (matrix.rows?.levels || []).map(l => (l.sources || []).map(s => s.displayName).join(" / ")),
        columnLevelNames: (matrix.columns?.levels || [])
            .map(l => (l.sources || []).filter(s => !s.isMeasure).map(s => s.displayName).join(" / "))
            .filter((x, i, a) => a.length > 1 || i > 0 || x !== ""),
        measureNames: (matrix.valueSources || []).map(s => s.displayName),
        isEmpty: natives.length === 0 && dataColumnCount === 0,
        warnings: Array.from(new Set(warnings)),
        rowSubtotalsMissing,
        periods,
        ...(filterPeriods ? { filterPeriods } : {}),
        yearGroup,
        collapsedYears: collapsedOut,
        showAs: options.showAs && options.showAs !== "value" ? options.showAs : undefined,
        stacked,
        hasAdjustments: adjustments.length > 0,
        ...(avBase ? { avBase } : {}),
        totalizers: finalTotalizers,
        highlightTotals: options.highlightTotals !== false,
        stackedCount: stacked && analysis ? [analysis.vertical, analysis.horizontal, analysis.yoy].filter(Boolean).length : 0,
        levelCount: natives.reduce((m, n) => (n.id === TOTAL_ROW_ID ? m : Math.max(m, n.depth + 1)), 0)
    };
}
