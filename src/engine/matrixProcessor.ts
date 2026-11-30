/**
 * Converte o DataViewMatrix do Power BI no modelo da grade financeira,
 * mescla linhas/colunas calculadas da Spec, resolve o motor de fórmulas e
 * aplica a formatação contábil.
 */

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

import DataView = powerbi.DataView;
import DataViewMatrix = powerbi.DataViewMatrix;
import DataViewMatrixNode = powerbi.DataViewMatrixNode;
import DataViewMetadataColumn = powerbi.DataViewMetadataColumn;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ISelectionId = powerbi.visuals.ISelectionId;

const PATH_SEP = " › ";
export const TOTAL_ROW_ID = "n:__grandtotal";

interface NativeRow {
    id: string;
    label: string;
    depth: number;
    parentId?: string;
    hasChildren: boolean;
    values: (number | null)[];
    hasValues: boolean;
    selectionId?: ISelectionId;
    datasetPreset?: RowStylePreset;
    /** Nó original do Power BI (para drill-through por célula). */
    node?: DataViewMatrixNode;
    /** Caminho completo do nó (pais + nó), para montar a seleção. */
    lineage?: DataViewMatrixNode[];
    /** Rótulo e valor original de cada nível (layout tabular da Matriz). */
    pathLabels?: string[];
    pathValues?: powerbi.PrimitiveValue[];
    /** Valores que não são números (medidas de texto, datas). */
    texts?: (string | null)[];
}

interface DataColumnInfo {
    leafIndex: number;
    valueSourceIndex: number;
    path: string[];
    isSubtotal: boolean;
    /** Nó original da coluna (mês) no Power BI. */
    node?: DataViewMatrixNode;
    /** Ano › Mês: todos os nós de grupo até a coluna. */
    lineage?: DataViewMatrixNode[];
    /** Mês montado a partir de vários dias: um caminho por dia (seleção múltipla). */
    lineages?: DataViewMatrixNode[][];
    /** Ano agrupado: quantos meses chegaram (para a Média mensal). */
    monthCount?: number;
    /** Coluna auxiliar escondida (comparação com os mesmos meses). */
    hidden?: boolean;
    /** Nota curta no cabeçalho. */
    note?: string;
}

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

const MONTHS: Record<string, number> = {
    jan: 0, fev: 1, feb: 1, mar: 2, abr: 3, apr: 3, mai: 4, may: 4, jun: 5, jul: 6,
    ago: 7, aug: 7, set: 8, sep: 8, out: 9, oct: 9, nov: 10, dez: 11, dec: 11
};

function stripAccents(s: string): string {
    return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

const MONTH_TOKEN = new RegExp(
    "(?:^|[^a-z])(jan|fev|feb|mar|abr|apr|mai|may|jun|jul|ago|aug|set|sep|out|oct|nov|dez|dec)" +
        "(?:eiro|uary|ereiro|ruary|co|ch|il|o|e|ho|y|sto|ust|embro|ember|t|ubro|ober)?\\.?(?=$|[^a-z])"
);

/**
 * Detecta ano e mês nos rótulos da coluna. Aceita, entre outros:
 * ["2026","janeiro"], ["2026","01 - Janeiro"], ["2026","3"], "jan-26", "Jan/2026",
 * "15/01/2026", "01/2026", "2026-01", "202601", "Mês 3", "FY2026".
 */
export function parsePeriod(parts: string[]): { year?: number; month?: number } {
    let year: number | undefined;
    let month: number | undefined;
    const setMonth = (m: number): void => {
        if (month === undefined && m >= 0 && m <= 11) month = m;
    };
    for (const raw of parts) {
        const p = stripAccents(String(raw).trim().toLowerCase());
        if (!p) continue;
        let m: RegExpExecArray | null;
        // dd/mm/aaaa
        if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(p))) {
            setMonth(Number(m[2]) - 1);
            year = year ?? Number(m[3]);
            continue;
        }
        // aaaa-mm, aaaa/mm
        if ((m = /^(\d{4})[/.-](\d{1,2})$/.exec(p))) {
            year = year ?? Number(m[1]);
            setMonth(Number(m[2]) - 1);
            continue;
        }
        // mm/aaaa, mm-aaaa
        if ((m = /^(\d{1,2})[/.-](\d{4})$/.exec(p))) {
            setMonth(Number(m[1]) - 1);
            year = year ?? Number(m[2]);
            continue;
        }
        // aaaamm
        if ((m = /^((?:19|20)\d{2})(0[1-9]|1[0-2])$/.exec(p))) {
            year = year ?? Number(m[1]);
            setMonth(Number(m[2]) - 1);
            continue;
        }
        // Nome do mês em qualquer posição: "janeiro", "01 - janeiro", "jan/26", "jan 2026"
        const name = MONTH_TOKEN.exec(p);
        if (name && MONTHS[name[1]] !== undefined) {
            setMonth(MONTHS[name[1]]);
            const y4 = /(?:^|\D)((?:19|20)\d{2})(?:\D|$)/.exec(p);
            if (y4) year = year ?? Number(y4[1]);
            else {
                const y2 = /[\s\-/'.](\d{2})$/.exec(p);
                if (y2) year = year ?? 2000 + Number(y2[1]);
            }
            continue;
        }
        // Ano de 4 dígitos ("2026", "FY2026", "Ano 2026")
        const y = /(?:^|\D)((?:19|20)\d{2})(?:\D|$)/.exec(p);
        if (y) {
            year = year ?? Number(y[1]);
            continue;
        }
        // Mês numérico: "3", "03", "Mês 3", "M03" (só quando há outro nível, ex.: Ano)
        if (parts.length > 1 && (m = /^(?:mes|m)?\s*0?([1-9]|1[0-2])$/.exec(p))) setMonth(Number(m[1]) - 1);
    }
    return { year, month };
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

function presetFromText(v: powerbi.PrimitiveValue | undefined): RowStylePreset | undefined {
    if (v === null || v === undefined) return undefined;
    const s = String(v).trim().toLowerCase();
    if (["subtotal", "sub-total", "sub total"].includes(s)) return "subtotal";
    if (["kpi", "resultado", "result"].includes(s)) return "kpi";
    if (["total", "total final", "grandtotal"].includes(s)) return "total";
    if (["section", "secao", "seção", "header", "cabecalho", "cabeçalho"].includes(s)) return "section";
    if (["normal", "default"].includes(s)) return "normal";
    return undefined;
}

// ---------------------------------------------------------------------------
// Colunas
// ---------------------------------------------------------------------------

function extractColumns(matrix: DataViewMatrix): { data: DataColumnInfo[]; styleLeafIndex: number } {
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
    leaves.forEach((leaf, leafIndex) => {
        const vsi = leaf.node.levelSourceIndex ?? (valueSources.length === 1 ? 0 : leafIndex % Math.max(1, valueSources.length));
        const src = valueSources[vsi];
        if (src && src.roles && src.roles["rowStyleField"]) {
            if (styleLeafIndex < 0) styleLeafIndex = leafIndex;
            return;
        }
        data.push({ leafIndex, valueSourceIndex: vsi, path: leaf.path, isSubtotal: leaf.isSubtotal, node: leaf.isSubtotal ? undefined : leaf.group, lineage: leaf.isSubtotal ? undefined : leaf.groups });
    });

    // Com uma só medida, o Power BI repete o nome da medida em cada folha: removemos
    // o último nível se ele for idêntico em todas as colunas e houver grupos acima.
    const realMeasures = valueSources.filter(s => !(s.roles && s.roles["rowStyleField"]));
    if (realMeasures.length === 1 && data.length > 1 && data.every(d => d.path.length > 1)) {
        const last = data[0].path[data[0].path.length - 1];
        if (data.every(d => d.path[d.path.length - 1] === last)) {
            data.forEach(d => (d.path = d.path.slice(0, -1)));
        }
    }
    return { data, styleLeafIndex };
}

// ---------------------------------------------------------------------------
// Linhas nativas
// ---------------------------------------------------------------------------

function extractRows(
    matrix: DataViewMatrix,
    dataCols: DataColumnInfo[],
    styleLeafIndex: number,
    host: IVisualHost
): NativeRow[] {
    const out: NativeRow[] = [];
    const byIdOut = new Map<string, NativeRow>();
    const levels = matrix.rows?.levels || [];

    const readValues = (node: DataViewMatrixNode): { values: (number | null)[]; has: boolean; preset?: RowStylePreset; texts?: (string | null)[] } => {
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
        const preset = styleLeafIndex >= 0 ? presetFromText(vals[styleLeafIndex]?.value) : undefined;
        return { values, has: Object.keys(vals).length > 0 || !!texts, preset, texts };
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
                if (parentId) {
                    const parent = byIdOut.get(parentId);
                    if (parent && !parent.hasValues) {
                        parent.values = rv.values;
                        parent.hasValues = rv.has;
                        parent.datasetPreset = parent.datasetPreset ?? rv.preset;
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
                datasetPreset: rv.preset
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
// Hierarquia pelo código da conta (1 › 1.1 › 1.1.01)
// ---------------------------------------------------------------------------

const CODE_RE = /^\s*(\d+(?:[.\-/]\d+)*)/;

function accountCode(label: string): string[] | null {
    const m = CODE_RE.exec(label);
    return m ? m[1].split(/[.\-/]/) : null;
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
    const result = spec.order.filter(id => nativeSet.has(id) || (spec.rows[id] && spec.rows[id].kind !== "native"));
    const present = new Set(result);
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

function buildHeaderRows(columns: ColumnModel[]): HeaderCell[][] {
    const visible = columns;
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
                rows[l].push({ label: col.path[len - 1] ?? col.label, colSpan: 1, rowSpan: depth - l, columnId: col.id });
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
            rows[l].push({ label: col.path[l], colSpan: span, rowSpan: 1 });
            c += span;
        }
    }
    return rows;
}

// ---------------------------------------------------------------------------
// Data nas colunas → Ano › Mês
// ---------------------------------------------------------------------------

const MONTH_NAMES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/**
 * Se as colunas vierem por dia/trimestre (ou data crua), agrupa em Ano › Mês.
 * Soma os valores (fluxos: DRE/DFC) ou pega o último (saldos: Balanço).
 */
function groupColumnsByMonth(
    dataCols: DataColumnInfo[],
    natives: NativeRow[],
    mode: "sum" | "last",
    measureCount: number,
    valueSourceName: (vsi: number) => string
): { dataCols: DataColumnInfo[]; natives: NativeRow[]; grouped: boolean } {
    const info = dataCols.map(dc => {
        const parts = measureCount > 1 ? dc.path.slice(0, -1) : dc.path;
        return { dc, ym: parsePeriod(parts), parts };
    });
    const usable = info.filter(x => !x.dc.isSubtotal);
    if (!usable.length || usable.some(x => x.ym.year === undefined || x.ym.month === undefined)) {
        return { dataCols, natives, grouped: false };
    }
    const groups = new Map<string, { year: number; month: number; vsi: number; idx: number[]; lins: DataViewMatrixNode[][] }>();
    usable.forEach(x => {
        const key = `${x.dc.valueSourceIndex}|${x.ym.year}|${x.ym.month}`;
        const g = groups.get(key) ?? { year: x.ym.year as number, month: x.ym.month as number, vsi: x.dc.valueSourceIndex, idx: [], lins: [] };
        g.idx.push(dataCols.indexOf(x.dc));
        // Caminho até o nível onde o mês aparece (Ano › Trimestre › Mês), sem o dia.
        const lin = x.dc.lineage;
        if (lin && lin.length) {
            let k = x.parts.length - 1;
            for (let i = 0; i < x.parts.length; i++) {
                const p = parsePeriod(x.parts.slice(0, i + 1));
                if (p.year !== undefined && p.month !== undefined) {
                    k = i;
                    break;
                }
            }
            g.lins.push(lin.slice(0, Math.min(lin.length, k + 1)));
        }
        groups.set(key, g);
    });
    const alreadyMonthly = Array.from(groups.values()).every(g => g.idx.length === 1) && usable.every(x => x.parts.length <= 2);
    if (alreadyMonthly) return { dataCols, natives, grouped: false };

    const ordered = Array.from(groups.values()).sort((a, b) => a.year - b.year || a.month - b.month || a.vsi - b.vsi);
    const newCols: DataColumnInfo[] = ordered.map(g => {
        // Mesmo nó de mês em todos os dias → seleciona o mês; senão, seleciona todos os dias do mês.
        const lastNodes = Array.from(new Set(g.lins.map(l => l[l.length - 1])));
        const single = g.lins.length > 0 && lastNodes.length === 1;
        return {
            leafIndex: -1,
            valueSourceIndex: g.vsi,
            isSubtotal: false,
            path: measureCount > 1 ? [String(g.year), MONTH_NAMES[g.month], valueSourceName(g.vsi)] : [String(g.year), MONTH_NAMES[g.month]],
            node: single ? lastNodes[0] : undefined,
            lineage: single ? g.lins[0] : undefined,
            lineages: !single && g.lins.length ? g.lins : undefined
        };
    });
    const newNatives = natives.map(n => {
        const values = ordered.map(g => {
            const vals = g.idx.map(i => n.values[i]).filter((v): v is number => v !== null && v !== undefined);
            if (!vals.length) return null;
            return mode === "last" ? vals[vals.length - 1] : vals.reduce((a, b) => a + b, 0);
        });
        return { ...n, values, hasValues: n.hasValues || values.some(v => v !== null) };
    });
    return { dataCols: newCols, natives: newNatives, grouped: true };
}

/** Plano para juntar colunas de mês em colunas de ano (mesma medida). */
interface YearPlan {
    cols: DataColumnInfo[];
    groups: number[][];
    meta: { year: number; vsi: number }[];
    /** Mês (0–11) de cada coluna mensal original. */
    monthOf: (number | undefined)[];
}

const MON_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** "jan–nov" quando o ano não tem os 12 meses (ou tem buracos). */
function monthsNote(months: (number | undefined)[]): string | undefined {
    const ms = Array.from(new Set(months.filter((m): m is number => m !== undefined))).sort((a, b) => a - b);
    if (!ms.length || ms.length === 12) return undefined;
    const contiguous = ms.every((m, i) => i === 0 || m === ms[i - 1] + 1);
    if (ms.length === 1) return MON_SHORT[ms[0]];
    return contiguous ? `${MON_SHORT[ms[0]]}–${MON_SHORT[ms[ms.length - 1]]}` : `${ms.length} meses`;
}

function planYearGroups(dataCols: DataColumnInfo[], measureCount: number, valueSourceName: (vsi: number) => string): YearPlan | null {
    const info = dataCols.map((dc, i) => {
        const parts = measureCount > 1 ? dc.path.slice(0, -1) : dc.path;
        return { dc, i, ym: parsePeriod(parts) };
    });
    const usable = info.filter(x => !x.dc.isSubtotal);
    if (!usable.length || usable.some(x => x.ym.year === undefined)) return null;
    if (!usable.some(x => x.ym.month !== undefined)) return null; // já está em anos
    const map = new Map<string, { year: number; vsi: number; idx: number[] }>();
    usable.forEach(x => {
        const key = `${x.ym.year}|${x.dc.valueSourceIndex}`;
        const g = map.get(key) ?? { year: x.ym.year as number, vsi: x.dc.valueSourceIndex, idx: [] };
        g.idx.push(x.i);
        map.set(key, g);
    });
    const ordered = Array.from(map.values()).sort((a, b) => a.year - b.year || a.vsi - b.vsi);
    const cols = ordered.map(g => {
        // Nó do ano (1º nível da linhagem): seleção, drill-through e dica continuam funcionando.
        const yearNodes = Array.from(new Set(g.idx.map(i => dataCols[i].lineage?.[0]).filter((n): n is DataViewMatrixNode => !!n)));
        const yearNode = yearNodes.length === 1 ? yearNodes[0] : undefined;
        const col: DataColumnInfo = {
            leafIndex: -1,
            valueSourceIndex: g.vsi,
            isSubtotal: false,
            path: measureCount > 1 ? [String(g.year), valueSourceName(g.vsi)] : [String(g.year)],
            node: yearNode,
            lineage: yearNode ? [yearNode] : undefined,
            monthCount: g.idx.length,
            note: monthsNote(g.idx.map(i => info[i].ym.month))
        };
        return col;
    });
    return { cols, groups: ordered.map(g => g.idx), meta: ordered.map(g => ({ year: g.year, vsi: g.vsi })), monthOf: info.map(x => x.ym.month) };
}

/**
 * A consulta vem do ano mais novo para o mais antigo (para o limite de colunas
 * do Power BI cortar os anos velhos). Aqui reorganizamos em ordem cronológica
 * para AH, YoY e PREV compararem com o período anterior correto.
 */
function sortColumnsChronologically(
    dataCols: DataColumnInfo[],
    natives: NativeRow[],
    measureCount: number
): { dataCols: DataColumnInfo[]; natives: NativeRow[] } {
    const keyed = dataCols.map((dc, i) => {
        const parts = measureCount > 1 ? dc.path.slice(0, -1) : dc.path;
        const ym = parsePeriod(dc.isSubtotal ? parts.slice(0, 1) : parts);
        return { dc, i, year: ym.year, month: dc.isSubtotal ? 99 : ym.month ?? -1 };
    });
    // Precisa reconhecer o ano na maioria das colunas; as não reconhecidas vão para o fim.
    const known = keyed.filter(k => k.year !== undefined).length;
    if (known < Math.max(1, Math.ceil(keyed.length / 2))) return { dataCols, natives };
    const sorted = keyed.slice().sort((a, b) => {
        if (a.year === undefined || b.year === undefined) return a.year === undefined ? (b.year === undefined ? a.i - b.i : 1) : -1;
        return a.year - b.year || a.month - b.month || a.i - b.i;
    });
    if (sorted.every((k, idx) => k.i === idx)) return { dataCols, natives };
    const order = sorted.map(k => k.i);
    return {
        dataCols: order.map(i => dataCols[i]),
        natives: natives.map(n => ({ ...n, values: order.map(i => n.values[i] ?? null), ...(n.texts ? { texts: order.map(i => n.texts?.[i] ?? null) } : {}) }))
    };
}

// ---------------------------------------------------------------------------
// Totalizadores "(=)" que vêm prontos da medida: descobertos pelos números
// ---------------------------------------------------------------------------

export interface Totalizer {
    id: string;
    /** sum: soma das linhas de origem · running: anterior + origem (acumulado). */
    kind: "sum" | "running";
    sources: string[];
}

/**
 * Descobre, no 1º nível, quais linhas são totais de outras (ex.: "(=) Fluxo de
 * Operação" = Recebidas + Pagamentos; "(=) Acumulado" = mês anterior + Resultado).
 * Só aceita a relação se ela bater em todos os meses com valor.
 */
export function inferTotalizers(natives: NativeRow[], dataCols: DataColumnInfo[]): Totalizer[] {
    const top = natives.filter(n => n.depth === 0 && n.id !== TOTAL_ROW_ID && n.hasValues);
    const nCols = dataCols.length;
    const groups = new Map<number, number[]>();
    dataCols.forEach((dc, i) => {
        if (dc.isSubtotal) return;
        const g = groups.get(dc.valueSourceIndex) ?? [];
        g.push(i);
        groups.set(dc.valueSourceIndex, g);
    });
    const near = (a: number, b: number): boolean => Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.002);
    const v = (n: NativeRow, c: number): number => n.values[c] ?? 0;

    const matchSum = (t: NativeRow, src: NativeRow[]): boolean => {
        if (!src.length) return false;
        let checked = 0;
        for (let c = 0; c < nCols; c++) {
            if (dataCols[c].isSubtotal) continue;
            const target = v(t, c);
            const sum = src.reduce((acc, r) => acc + v(r, c), 0);
            if (!near(sum, target)) return false;
            if (target !== 0) checked++;
        }
        return checked >= 2;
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
        // 1) Soma do bloco de linhas acima (desde o último totalizador).
        const block = top.slice(blockStart, i).filter(r => !isTot.has(r.id));
        if (block.length && matchSum(t, block)) {
            result.push({ id: t.id, kind: "sum", sources: block.map(r => r.id) });
            isTot.add(t.id);
            blockStart = i + 1;
            return;
        }
        // 2) Soma dos últimos totalizadores (ex.: Resultado = Operação + Investimento + Financiamento).
        const prevTots = top.slice(0, i).filter(r => isTot.has(r.id));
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
    return result;
}

// ---------------------------------------------------------------------------
// Processamento principal
// ---------------------------------------------------------------------------

const YEAR4 = /\b(19|20)(\d{2})\b/;
const YEAR2 = /([\-\/\s])(\d{2})$/;

/** Mesma chave de período, um ano antes (2026 → 2025, "janeiro-26" → "janeiro-25"). */
function previousYearKey(key: string): string | null {
    if (YEAR4.test(key)) return key.replace(YEAR4, (_m, a: string, b: string) => String(Number(a + b) - 1));
    if (YEAR2.test(key)) {
        return key.replace(YEAR2, (_m, sep: string, yy: string) => `${sep}${String((Number(yy) + 99) % 100).padStart(2, "0")}`);
    }
    return null;
}

/**
 * Média por período: soma ÷ quantidade de períodos visíveis. Mês sem valor conta
 * como zero (ex.: despesa que não ocorreu no mês), para a média não ficar inflada.
 */
function averageOfPeriods(values: (number | null)[], divisor?: number): number | null {
    const nums = values.filter((v): v is number => v !== null && v !== undefined);
    if (!nums.length || !values.length) return null;
    const d = divisor && divisor > 0 ? divisor : values.length;
    return nums.reduce((a, b) => a + b, 0) / d;
}

/** Média ponderada (ex.: % de anos com quantidades diferentes de meses). */
function weightedAverage(values: (number | null)[], weights: number[]): number | null {
    let sum = 0;
    let w = 0;
    values.forEach((v, i) => {
        if (v === null || v === undefined) return;
        const k = weights[i] ?? 1;
        sum += v * k;
        w += k;
    });
    return w > 0 ? sum / w : null;
}

function aggregate(values: (number | null)[], mode: "sum" | "first" | "last" | "average"): number | null {
    const nums = values.filter((v): v is number => v !== null && v !== undefined);
    if (!nums.length) return null;
    switch (mode) {
        case "first":
            return nums[0];
        case "last":
            return nums[nums.length - 1];
        case "average":
            return nums.reduce((a, b) => a + b, 0) / nums.length;
        default:
            return nums.reduce((a, b) => a + b, 0);
    }
}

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
    let natives = extractRows(matrix, dataCols, styleLeafIndex, host);
    {
        const vs0 = matrix.valueSources || [];
        const mc0 = vs0.filter(s => !(s.roles && s.roles["rowStyleField"])).length;
        const chrono = sortColumnsChronologically(dataCols, natives, mc0);
        dataCols = chrono.dataCols;
        natives = chrono.natives;
    }
    if (options.monthGrouping) {
        const vs = matrix.valueSources || [];
        const mc = vs.filter(s => !(s.roles && s.roles["rowStyleField"])).length;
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
    // ---- Provisões e valores modificados (sobem para as contas totalizadoras) ----
    const adjustedCells = new Map<string, Set<number>>();
    const originals = new Map<string, (number | null)[]>();
    const adjustments = spec.adjustments ?? [];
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
        natives.forEach(n => originals.set(n.id, n.values.slice()));
        const mark = (rowId: string, ci: number): void => {
            const set = adjustedCells.get(rowId) ?? new Set<number>();
            set.add(ci);
            adjustedCells.set(rowId, set);
        };
        for (const adj of adjustments) {
            const row = byIdN.get(adj.rowId);
            const ci = colIdx.get(adj.columnId);
            if (!row || ci === undefined) continue;
            const before = row.values[ci] ?? 0;
            const after = adj.kind === "set" ? adj.value : adj.kind === "pct" ? before * (1 + adj.value / 100) : before + adj.value;
            const delta = after - before;
            row.values[ci] = after;
            row.hasValues = true;
            mark(row.id, ci);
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
        const deltaOf = (id: string): number[] => {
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
        for (const tot of inferTotalizers(origNatives, dataCols)) {
            const t = byIdN.get(tot.id);
            if (!t) continue;
            const d = new Array<number>(dataCols.length).fill(0);
            if (tot.kind === "sum") {
                tot.sources.forEach(src => deltaOf(src).forEach((x, c) => (d[c] += x)));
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
    /** Acumulados descobertos nos meses (no ano, com poucas colunas, nem sempre dá para descobrir). */
    let monthlyRunning = new Set<string>();
    /** Saldos/acumulados agrupados em Ano: soma dos saldos de cada mês (para a Média mensal). */
    const balanceSums = new Map<string, (number | null)[]>();
    /** Ano agrupado → colunas escondidas com os mesmos meses (ano atual e anterior). */
    const likeForLike = new Map<number, { cur: number; prev: number; prevCol: number }>();
    {
        const vsY = matrix.valueSources || [];
        const mcY = vsY.filter(x => !(x.roles && x.roles["rowStyleField"])).length;
        const plan = planYearGroups(dataCols, mcY, vsi => vsY[vsi]?.displayName ?? "Valor");
        if (plan) {
            yearGroup = "available";
            if (options.groupYears) {
                yearGroup = "grouped";
                // Acumulados (ex.: Fluxo de Caixa Acumulado) e saldos pegam o último mês do ano.
                const running = (monthlyRunning = new Set(
                    isMatrix
                        ? []
                        : inferTotalizers(natives.map(n => ({ ...n, values: originals.get(n.id) ?? n.values })), dataCols)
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
                    return plan.groups.map(idx => aggregate(idx.map(i => values[i] ?? null), percent[idx[0]] && mode === "sum" ? "average" : mode));
                };
                originals.forEach((vals, id) => originals.set(id, group(id, vals)));
                adjustedCells.forEach((set, id) => {
                    const next = new Set<number>();
                    plan.groups.forEach((idx, gi) => {
                        if (idx.some(i => set.has(i))) next.add(gi);
                    });
                    adjustedCells.set(id, next);
                });
                natives.forEach(n => {
                    const mode = modeOf(n.id);
                    if (mode !== "last" && mode !== "first") return;
                    balanceSums.set(
                        n.id,
                        plan.groups.map(idx => {
                            const vals = idx.map(i => n.values[i]).filter((v): v is number => v !== null && v !== undefined);
                            return vals.length ? vals.reduce((a, b) => a + b, 0) : null;
                        })
                    );
                });
                // AH / YoY justos: ano incompleto compara só os meses que existem nos dois anos.
                const an = options.analysis;
                const extra: { gi: number; pgi: number; cur: number[]; prev: number[] }[] = [];
                if (an && an.sameMonths !== false && (an.horizontal || an.yoy)) {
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
                    return { ...n, values, hasValues: n.hasValues || values.some(v => v !== null) };
                });
                const hiddenCol = (gi: number, role: string): DataColumnInfo => ({
                    leafIndex: -1,
                    valueSourceIndex: plan.meta[gi].vsi,
                    isSubtotal: true,
                    hidden: true,
                    path: [`~comparação ${plan.meta[gi].year} ${role}`]
                });
                dataCols = [...plan.cols, ...extra.flatMap(e => [hiddenCol(e.gi, "atual"), hiddenCol(e.gi, "anterior")])];
            }
        }
    }

    // Matriz simples: se o Power BI não mandar a linha Total (subtotais desligados), soma as contas do 1º nível.
    if (isMatrix && options.showGrandTotal !== false && !natives.some(n => n.id === TOTAL_ROW_ID)) {
        const top = natives.filter(n => n.depth === 0 && n.hasValues);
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
    const nativeById = new Map(natives.map(n => [n.id, n]));
    const runningIds = new Set(
        isMatrix
            ? []
            : inferTotalizers(natives.map(n => ({ ...n, values: originals.get(n.id) ?? n.values })), dataCols)
                  .filter(t => t.kind === "running")
                  .map(t => t.id)
    );
    monthlyRunning.forEach(id => runningIds.add(id));

    // ---- Colunas de dados ----
    const valueSources = matrix.valueSources || [];
    const measureCount = valueSources.filter(s => !(s.roles && s.roles["rowStyleField"])).length;
    const columns: ColumnModel[] = [];
    const usedIds = new Set<string>();
    dataCols.forEach((dc, i) => {
        let id = `d:${dc.path.join(PATH_SEP)}`;
        let k = 2;
        while (usedIds.has(id)) id = `d:${dc.path.join(PATH_SEP)}#${k++}`;
        usedIds.add(id);
        const style = dc.hidden ? { ...(spec.columnStyles[id] ?? {}), hidden: true } : spec.columnStyles[id] ?? {};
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
            isSubtotal: dc.isSubtotal,
            periodKey: dc.hidden ? undefined : periodPath.join(PATH_SEP),
            monthCount: dc.monthCount ?? 1,
            headerNote: dc.note
        });
    });
    const dataColumnCount = columns.length;

    // ---- Períodos (seletor) ----
    const periods: PeriodInfo[] = [];
    const seenPeriods = new Set<string>();
    for (const c of columns) {
        if (c.isSubtotal || !c.periodKey || seenPeriods.has(c.periodKey)) continue;
        seenPeriods.add(c.periodKey);
        const parts = c.periodKey.split(PATH_SEP);
        const ym = parsePeriod(parts);
        periods.push({
            key: c.periodKey,
            label: parts.length > 1 ? `${parts[parts.length - 1]} ${parts[0]}` : parts[0],
            group: parts.length > 1 ? parts[0] : "",
            year: ym.year,
            month: ym.month
        });
    }
    const visibleSet = options.visiblePeriods ? new Set(options.visiblePeriods) : null;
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
        const addAverage = (vsi: number, mi: number, src: number[], year?: number): void => {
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
                        : anyGrouped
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

        if (perYear && ((totalMode !== "none" && !anyGrouped) || options.averageColumn)) {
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
                    // Ano com um mês só: Total e Média do ano repetiriam o próprio mês.
                    if (!anyGrouped && src.length <= 1) return;
                    if (totalMode !== "none" && !anyGrouped) addTotal(vsi, mi, src, y);
                    if (options.averageColumn) addAverage(vsi, mi, src, y);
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
    const rowMeta: { def?: RowDefinition; native?: NativeRow; id: string }[] = [];
    let nativeCounter = 0;
    const nativeCodes = new Map<string, string>();
    natives.forEach(n => nativeCodes.set(n.id, `R${++nativeCounter}`));

    for (const id of order) {
        const def = spec.rows[id];
        const native = nativeById.get(id);
        if (!native && (!def || def.kind === "native")) continue;
        const kind = native ? "native" : def!.kind;
        const labels: string[] = [];
        if (def?.label) labels.push(def.label);
        if (native) labels.push(native.label);
        let base: (number | null)[] = [];
        if (native) {
            base = native.values.slice();
            // Acumulados (ex.: Fluxo de Caixa Acumulado) fecham no último período, como saldo.
            const rowMode = def?.style?.totalMode ?? (totalMode === "last" || runningIds.has(id) ? "last" : "sum");
            totalSources.forEach((src, ti) => {
                const vals = src.map(ci => native.values[ci] ?? null);
                const bal = balanceSums.get(id);
                const pct = columns[ti].measureFormat?.type === "percent";
                if (pct && (rowMode === "sum" || averageCols.has(ti))) {
                    // Medida em %: nunca soma percentuais; média ponderada pelos meses.
                    base[ti] = weightedAverage(vals, src.map(ci => columns[ci].monthCount ?? 1));
                } else if (averageCols.has(ti) && bal && options.averageBase !== "columns") {
                    // Saldo/acumulado com colunas em Ano: média dos saldos de cada mês.
                    base[ti] = averageOfPeriods(src.map(ci => (ci < bal.length ? bal[ci] : null)), averageDivisor.get(ti));
                } else {
                    base[ti] = averageCols.has(ti) ? averageOfPeriods(vals, averageDivisor.get(ti)) : aggregate(vals, rowMode);
                }
            });
        }
        engineRows.push({
            id,
            code: native ? nativeCodes.get(id)! : def?.code ?? "",
            labels,
            kind,
            formula: kind === "calculated" ? def?.formula ?? "" : undefined,
            signFlip: def?.style?.signFlip ?? "none",
            base
        });
        rowMeta.push({ def, native, id });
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
    const groupsAnalysis = inColumns && !!analysis && (analysis.vertical || analysis.horizontal || analysis.yoy);
    columns.forEach(c => {
        if (!isVisible(c)) return;
        if (groupsAnalysis && c.kind === "data" && !c.isSubtotal) {
            const valueLabel = measureCount > 1 ? "Valor" : valueSources[c.valueSourceIndex]?.displayName || "Valor";
            displayCols.push({ ...c, path: [...c.path, valueLabel] });
        } else {
            displayCols.push(c);
        }
        if (c.kind === "data") pushDerived(c);
    });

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
        for (let i = ci - 1; i >= 0; i--) {
            const p = columns[i];
            if (p.kind === "data" && !p.derived && !p.isSubtotal && p.valueSourceIndex === c.valueSourceIndex && hasYear(p) === hasYear(c)) return i;
        }
        return null;
    };

    // Linha base da AV.
    let avBaseRow = -1;
    if (analysis?.vertical) {
        if (analysis.verticalBase.trim()) avBaseRow = evaluator.findRow(analysis.verticalBase) ?? -1;
        if (avBaseRow < 0) avBaseRow = engineRows.findIndex((r, i) => r.kind === "native" && rowMeta[i].native?.hasValues);
        if (analysis.verticalBase.trim() && evaluator.findRow(analysis.verticalBase) === undefined) {
            warnings.push(`AV: a linha base "${analysis.verticalBase}" não foi encontrada; usando a primeira conta.`);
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
                        if (monthCols[mi].year === y && mc.valueSourceIndex === c.valueSourceIndex) {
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

    const rows: ProcessedRow[] = engineRows.map((er, ri) => {
        const { def, native } = rowMeta[ri];
        const datasetPreset = native?.datasetPreset;
        const userStyle = def?.style;
        const preset: RowStylePreset = isMatrix
            ? userStyle?.preset ?? (native?.id === TOTAL_ROW_ID ? "subtotal" : er.kind === "header" ? "section" : "normal")
            : userStyle?.preset ?? datasetPreset ?? (native?.id === TOTAL_ROW_ID ? "total" : er.kind === "header" ? "section" : "normal");
        const strongPreset = preset !== "normal" || (isMatrix && !!native?.hasChildren);
        const style: ProcessedRow["style"] = {
            ...userStyle,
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
                return { raw: v, display: v, text };
            }
            const colIdx = colIndexById.get(col.id)!;
            const dv = displayValue(ri, colIdx);
            if (dv.error) return { raw: null, display: null, error: dv.error, text: dv.error };
            const display = dv.value;
            const fmt0: NumberFormatSpec = resolveFormat(col, style.format);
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
            if (native && col.kind === "data" && !col.derived) {
                const di = dataColIndex.get(col.id);
                if (di !== undefined && adjustedCells.get(native.id)?.has(di)) {
                    cell.adjusted = true;
                    const orig = originals.get(native.id)?.[di] ?? null;
                    cell.original = orig === null ? null : style.signFlip === "display" ? -orig : orig;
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
            label: def?.label || native?.label || (er.kind === "separator" ? "" : "Nova linha"),
            nativeLabel: native?.label,
            depth: native?.depth ?? 0,
            parentId: native?.parentId,
            hasChildren: native?.hasChildren ?? false,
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
        if (r.kind !== "native") continue;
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
    const visibleRows = rows.filter(r => !removed.has(r.id));
    visibleRows.forEach(r => {
        if (r.hasChildren && !visibleRows.some(c => c.parentId === r.id)) r.hasChildren = false;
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

    return {
        columns: displayCols,
        allColumns: columns,
        headerRows: buildHeaderRows(displayCols),
        rows: visibleRows,
        rowLevelNames: (matrix.rows?.levels || []).map(l => (l.sources || []).map(s => s.displayName).join(" / ")),
        measureNames: (matrix.valueSources || []).map(s => s.displayName),
        isEmpty: natives.length === 0 && dataColumnCount === 0,
        warnings: Array.from(new Set(warnings)),
        periods,
        yearGroup,
        stacked,
        hasAdjustments: adjustments.length > 0,
        totalizers: isMatrix ? [] : inferTotalizers(natives.map(n => ({ ...n, values: originals.get(n.id) ?? n.values })), dataCols),
        stackedCount: stacked && analysis ? [analysis.vertical, analysis.horizontal, analysis.yoy].filter(Boolean).length : 0,
        levelCount: natives.reduce((m, n) => (n.id === TOTAL_ROW_ID ? m : Math.max(m, n.depth + 1)), 0)
    };
}
