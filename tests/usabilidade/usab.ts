// Testes de usabilidade: monta dataViews de matriz com nomes, tipos e tamanhos variados.
import { Visual } from "../../src/visual";
const W = window as any;

type Gen = (ri: number, ci: number) => number | string | null;
export interface Scenario {
    rowLevels: string[];
    /** Caminhos das linhas folha (um por linha), ex.: [["Receita","Vendas"],...] */
    rows: string[][];
    colLevels: string[];
    /** Caminhos das colunas folha, ex.: [["2026","Janeiro"],...]; vazio = só medidas */
    cols: (string | number | { date: string })[][];
    measures: { name: string; format?: string; gen: string }[];
    objects?: any;
    width?: number;
    height?: number;
    viewMode?: number;
    ignorePersist?: boolean;
    /** Tabela das colunas (para o filtro da página) e se elas são Data. */
    colTable?: string;
    dateColumns?: boolean;
}

const revive = (v: any): any => (v && typeof v === "object" && "date" in v ? new Date(v.date) : v);

function build(sc: Scenario) {
    const nm = sc.measures.length;
    const gens: Gen[] = sc.measures.map(m => new Function("ri", "ci", `return (${m.gen});`) as Gen);
    const nCols = Math.max(1, sc.cols.length);
    // linhas: árvore pelos caminhos; valores nas folhas, pais = soma
    type N = { label: string; kids: Map<string, N>; leaf?: number; order: number };
    const root: N = { label: "", kids: new Map(), order: 0 };
    let ord = 0;
    sc.rows.forEach((path, ri) => {
        let n = root;
        path.forEach((p, li) => {
            const key = `${li}|${p}`;
            if (!n.kids.has(key)) n.kids.set(key, { label: p, kids: new Map(), order: ord++ });
            n = n.kids.get(key)!;
        });
        n.leaf = ri;
    });
    const valsOf = (n: N): (number | string | null)[] => {
        if (n.leaf !== undefined && !n.kids.size) {
            const out: (number | string | null)[] = [];
            for (let c = 0; c < nCols; c++) for (let k = 0; k < nm; k++) out.push(gens[k](n.leaf, c));
            return out;
        }
        const kids = Array.from(n.kids.values()).map(valsOf);
        return kids[0].map((_, i) => {
            const xs = kids.map(k => k[i]);
            if (xs.every(x => x === null)) return null;
            if (xs.some(x => typeof x === "string")) return xs.find(x => typeof x === "string") ?? null;
            return xs.reduce((a: number, x) => a + (typeof x === "number" ? x : 0), 0);
        });
    };
    const toNode = (n: N, level: number): any => {
        const vals = valsOf(n);
        const node: any = { level, value: n.label, levelValues: [{ value: n.label, levelSourceIndex: 0 }], identity: { key: n.label + level + n.order } };
        node.values = Object.fromEntries(vals.map((v, i) => [i, { value: v, valueSourceIndex: i % nm }]).filter(([, o]: any) => o.value !== null));
        if (n.kids.size) node.children = Array.from(n.kids.values()).map(k => toNode(k, level + 1));
        return node;
    };
    // colunas: árvore pelos caminhos + nível de medidas quando há mais de uma
    const colRoot: any = { children: [] };
    const measureKids = (level: number) => sc.measures.map((_, k) => ({ level, levelSourceIndex: k }));
    if (!sc.cols.length) colRoot.children = measureKids(0);
    else {
        sc.cols.forEach(path => {
            let arr = colRoot.children;
            path.forEach((raw, li) => {
                const v = revive(raw);
                const key = String(v instanceof Date ? v.getTime() : v);
                let n = arr.find((x: any) => x.__k === key);
                if (!n) {
                    n = { __k: key, level: li, value: v, levelValues: [{ value: v }], children: [] };
                    arr.push(n);
                }
                arr = n.children;
            });
        });
        const fin = (n: any, depth: number) => {
            delete n.__k;
            if (depth === sc.colLevels.length - 1) {
                if (nm > 1) n.children = measureKids(depth + 1);
                else delete n.children;
            } else n.children.forEach((c: any) => fin(c, depth + 1));
        };
        colRoot.children.forEach((c: any) => fin(c, 0));
    }
    const colLevels = [...sc.colLevels.map(n => ({ sources: [{ displayName: n, roles: { columns: true }, ...(sc.colTable ? { queryName: `${sc.colTable}.${n}`, type: { dateTime: !!sc.dateColumns } } : {}) }] })), ...(nm > 1 || !sc.cols.length ? [{ sources: sc.measures.map((m, k) => ({ displayName: m.name, queryName: "m" + k, isMeasure: true })) }] : [])];
    return {
        metadata: { columns: [], objects: sc.objects ?? {}, dataRoles: { drillableRoles: { rows: [1], columns: [1] } } },
        matrix: {
            valueSources: sc.measures.map((m, k) => ({ displayName: m.name, queryName: "m" + k, isMeasure: true, roles: { values: true }, format: m.format })),
            rows: { levels: sc.rowLevels.map(n => ({ sources: [{ displayName: n, roles: { rows: true } }] })), root: { children: Array.from(root.kids.values()).map(k => toNode(k, 0)) } },
            columns: { levels: colLevels, root: colRoot }
        }
    };
}

W.__log = [];
W.__filters = [];
W.__run = (sc: Scenario) => {
    const el = document.getElementById("visual")!;
    const width = sc.width ?? 1400;
    const height = sc.height ?? 600;
    el.style.width = width + "px";
    el.style.height = height + "px";
    let objects = JSON.parse(JSON.stringify(sc.objects ?? {}));
    const sid = () => { const b: any = { withMatrixNode: () => b, withMeasure: () => b, createSelectionId: () => ({ getKey: () => "k" + Math.random(), equals: () => false }) }; return b; };
    let visual: any;
    let extraOpts: any = {};
    const update = () => {
        const dv = build({ ...sc, objects: JSON.parse(JSON.stringify(objects)) });
        visual.update({ dataViews: [dv], viewport: { width, height }, viewMode: sc.viewMode ?? 1, editMode: 0, type: 62, ...extraOpts });
    };
    // Modo de formatação (on-object): W.__update({ formatMode: true, subSelections: [...] })
    W.__update = (extra: any) => {
        extraOpts = extra ?? {};
        update();
    };
    const host: any = {
        eventService: { renderingStarted() {}, renderingFinished() {}, renderingFailed(_o: any, r: any) { W.__log.push(["renderingFailed", String(r)]); } },
        createSelectionManager: () => ({ select: () => Promise.resolve([]), clear: () => Promise.resolve(), registerOnSelectCallback() {}, showContextMenu: () => Promise.resolve() }),
        createSelectionIdBuilder: sid,
        tooltipService: { enabled: () => true, show(o: any) { W.__tip = o.dataItems; }, hide() {}, move() {} },
        persistProperties: (p: any) => {
            W.__log.push(["persist", JSON.stringify(p).slice(0, 300)]);
            // Leitor num ambiente que não guarda nada: o Power BI ignora a gravação.
            if (sc.ignorePersist) return;
            for (const m of p.merge ?? []) objects[m.objectName] = { ...(objects[m.objectName] ?? {}), ...m.properties };
            setTimeout(update, 0);
        },
        downloadService: { exportStatus: () => Promise.resolve(0), exportVisualsContent: () => Promise.resolve(true) },
        subSelectionService: {
            subSelect: (x: any) => W.__log.push(["subSelect", x.customVisualObjects?.[0]?.objectName]),
            updateRegionOutlines: (o: any[]) => W.__log.push(["outlines", o.map(x => x.id + ":" + x.visibility).join(",")])
        },
        applyJsonFilter: (f: any, _o: string, _p: string, action: number) => W.__filters.push({ f, action }),
        drill() {}, fetchMoreData: () => false, colorPalette: { getColor: () => ({ value: "#000" }) }, locale: "pt-BR"
    };
    visual = new Visual({ element: el, host } as any);
    update();
    W.__objects = () => objects;
    W.__visual = visual;
    // Trocar de página e voltar: o Power BI destrói o visual e cria outro com os objetos gravados.
    W.__reopen = (patch?: any) => {
        visual.destroy();
        el.innerHTML = "";
        Object.assign(sc, patch ?? {});
        visual = new Visual({ element: el, host } as any);
        W.__visual = visual;
        update();
    };
    // Indicador ou desfazer: o relatório chega com outros objetos gravados.
    W.__setObjects = (o: any) => {
        objects = o;
        update();
    };
    W.__refresh = () => update();
    // Filtro da página: mesmos campos, outras linhas ou colunas.
    W.__data = (patch: any) => {
        Object.assign(sc, patch);
        update();
    };
    // Update sem dados (redimensionar), como o Power BI às vezes manda.
    W.__resizeNoData = () => visual.update({ dataViews: [], viewport: { width, height }, viewMode: sc.viewMode ?? 1, editMode: 0, type: 4 });
};
window.addEventListener("error", e => W.__log.push(["error", e.message]));
