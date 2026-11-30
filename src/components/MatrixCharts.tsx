/**
 * Painel de gráficos da Matriz: o usuário cria gráficos clicando nos ícones
 * (barras, colunas, linha, área, rosca, pizza, KPI), escolhe valor e "por",
 * e o layout (em cima, à direita, embaixo, só gráficos) ou um modelo pronto.
 * SVG puro; clicar numa barra/fatia filtra a tabela.
 */

import * as React from "react";
import { MatrixChartDef, MatrixChartKind, MatrixChartLayout, MatrixChartTemplate } from "../types/financialTypes";
import { TCol, TRow } from "../engine/tableModel";

export const PERIOD_BY = "__period";

const KINDS: [MatrixChartKind, string, string][] = [
    ["bar", "▤", "Barras"],
    ["column", "▥", "Colunas"],
    ["line", "⟋", "Linha"],
    ["area", "◢", "Área"],
    ["donut", "◎", "Rosca"],
    ["pie", "◕", "Pizza"],
    ["kpi", "#", "KPI"]
];
const LAYOUTS: [MatrixChartLayout, string, string][] = [
    ["top", "⬒", "Gráficos em cima"],
    ["right", "◨", "Gráficos à direita"],
    ["left", "◧", "Gráficos à esquerda"],
    ["bottom", "⬓", "Gráficos embaixo"],
    ["charts", "▦", "Só gráficos"]
];
const PALETTE = ["#111111", "#FF5B00", "#5C5F66", "#9A9DA3", "#C9CBD0", "#3C3C3C", "#E0A07A", "#7A7D84"];

export interface MatrixChartsProps {
    charts: MatrixChartDef[];
    layout: MatrixChartLayout;
    canEdit: boolean;
    rows: TRow[];
    numericCols: TCol[];
    dimCols: TCol[];
    defaultValue?: TCol;
    defaultBy?: TCol;
    trendSeries: { name: string; cols: TCol[] }[];
    format: (c: TCol, n: number) => string;
    isPct: (c?: TCol) => boolean;
    locale: string;
    pick: { colId: string; value: string } | null;
    onPick: (colId: string, value: string) => void;
    onChange: (charts: MatrixChartDef[]) => void;
    onLayout: (layout: MatrixChartLayout) => void;
    /** Aplica gráficos e layout de uma vez (modelos). */
    onApply: (charts: MatrixChartDef[], layout: MatrixChartLayout) => void;
    templates: MatrixChartTemplate[];
    onTemplates: (list: MatrixChartTemplate[]) => void;
    /** Minimizado: só a barra do painel. */
    minimized: boolean;
    /** Editando: mostra ícones, layout, modelos e os controles de cada gráfico. */
    editing: boolean;
    onState: (patch: { chartsMinimized?: boolean; chartsEditing?: boolean }) => void;
}

const newId = (): string => "c" + Date.now().toString(36) + (performance.now() | 0).toString(36);

interface Point {
    label: string;
    value: number;
}

/** Dados do gráfico: soma por item de texto (Top N + Outros) ou total de cada período. */
function pointsOf(def: MatrixChartDef, p: MatrixChartsProps): { points: Point[]; valueCol?: TCol } {
    const valueCol = p.numericCols.find(c => c.id === def.valueId) ?? p.defaultValue;
    if (def.byId === PERIOD_BY) {
        const series = p.trendSeries.find(s => s.cols.some(c => c.id === valueCol?.id)) ?? p.trendSeries[0];
        if (!series) return { points: [], valueCol };
        return {
            valueCol: series.cols[0],
            points: series.cols.map(c => ({ label: c.group ? `${c.label}` : c.label, value: p.rows.reduce((a, r) => a + (r.values[c.id]?.num ?? 0), 0) }))
        };
    }
    if (!valueCol) return { points: [] };
    const by = p.dimCols.find(c => c.id === def.byId) ?? p.defaultBy;
    if (!by) return { points: [{ label: "Total", value: p.rows.reduce((a, r) => a + (r.values[valueCol.id]?.num ?? 0), 0) }], valueCol };
    const avg = p.isPct(valueCol);
    const m = new Map<string, { s: number; n: number }>();
    p.rows.forEach(r => {
        const k = r.values[by.id]?.display || "(vazio)";
        const cur = m.get(k) ?? { s: 0, n: 0 };
        const v = r.values[valueCol.id]?.num;
        if (typeof v === "number") {
            cur.s += v;
            cur.n++;
        }
        m.set(k, cur);
    });
    let pts = Array.from(m.entries()).map(([label, x]) => ({ label, value: avg ? (x.n ? x.s / x.n : 0) : x.s }));
    pts.sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    const top = def.top ?? 10;
    if (top > 0 && pts.length > top) {
        const rest = pts.slice(top);
        pts = [...pts.slice(0, top), { label: `Outros (${rest.length})`, value: avg ? rest.reduce((a, b) => a + b.value, 0) / rest.length : rest.reduce((a, b) => a + b.value, 0) }];
    }
    return { points: pts, valueCol };
}

const useWidth = (): [React.RefObject<HTMLDivElement | null>, number] => {
    const ref = React.useRef<HTMLDivElement>(null);
    const [w, setW] = React.useState(360);
    React.useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        const upd = (): void => setW(Math.max(160, el.clientWidth));
        upd();
        const ro = new ResizeObserver(upd);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    return [ref, w];
};

const trunc = (s: string, n: number): string => (s.length > n ? s.slice(0, n - 1) + "…" : s);

const ChartSvg: React.FC<{
    def: MatrixChartDef;
    points: Point[];
    fmt: (n: number) => string;
    active?: string;
    onPick?: (label: string) => void;
}> = ({ def, points, fmt, active, onPick }) => {
    const [ref, W] = useWidth();
    const H = def.type === "kpi" ? 110 : 210;
    const clickable = !!onPick;
    const pickable = (l: string): boolean => clickable && !l.startsWith("Outros (");
    let body: React.ReactNode = null;
    if (!points.length) body = <text x={W / 2} y={H / 2} textAnchor="middle" className="mxc-empty">Sem dados</text>;
    else if (def.type === "kpi") {
        const total = points.reduce((a, b) => a + b.value, 0);
        body = (
            <>
                <text x={W / 2} y={58} textAnchor="middle" className="mxc-kpi">{fmt(total)}</text>
                <text x={W / 2} y={84} textAnchor="middle" className="mxc-kpi-sub">{points.length > 1 ? `${points.length} itens` : ""}</text>
            </>
        );
    } else if (def.type === "donut" || def.type === "pie") {
        const pos = points.filter(p => p.value > 0);
        const tot = pos.reduce((a, b) => a + b.value, 0) || 1;
        const cx = Math.min(W * 0.32, 110);
        const cy = H / 2;
        const R = Math.min(cx - 8, H / 2 - 10);
        const r0 = def.type === "donut" ? R * 0.58 : 0;
        let a0 = -Math.PI / 2;
        const arcs = pos.map((p, i) => {
            const a1 = a0 + (p.value / tot) * Math.PI * 2;
            const large = a1 - a0 > Math.PI ? 1 : 0;
            const P = (r: number, a: number): string => `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`;
            const d =
                pos.length === 1
                    ? `M ${cx - R},${cy} a ${R},${R} 0 1,0 ${2 * R},0 a ${R},${R} 0 1,0 ${-2 * R},0` + (r0 ? ` M ${cx - r0},${cy} a ${r0},${r0} 0 1,1 ${2 * r0},0 a ${r0},${r0} 0 1,1 ${-2 * r0},0` : "")
                    : r0
                      ? `M ${P(R, a0)} A ${R},${R} 0 ${large} 1 ${P(R, a1)} L ${P(r0, a1)} A ${r0},${r0} 0 ${large} 0 ${P(r0, a0)} Z`
                      : `M ${cx},${cy} L ${P(R, a0)} A ${R},${R} 0 ${large} 1 ${P(R, a1)} Z`;
            a0 = a1;
            return (
                <path
                    key={p.label}
                    d={d}
                    fill={PALETTE[i % PALETTE.length]}
                    fillRule="evenodd"
                    stroke="#FFFFFF"
                    strokeWidth={1.5}
                    opacity={active && active !== p.label ? 0.35 : 1}
                    className={pickable(p.label) ? "mxc-click" : ""}
                    onClick={() => pickable(p.label) && onPick?.(p.label)}
                >
                    <title>{`${p.label}: ${fmt(p.value)} (${((p.value / tot) * 100).toFixed(1)}%)`}</title>
                </path>
            );
        });
        const lx = cx * 2 + 10;
        body = (
            <>
                {arcs}
                {def.type === "donut" ? <text x={cx} y={cy + 4} textAnchor="middle" className="mxc-center">{fmt(tot)}</text> : null}
                {pos.slice(0, 9).map((p, i) => (
                    <g key={p.label} transform={`translate(${lx},${18 + i * 20})`} className={pickable(p.label) ? "mxc-click" : ""} onClick={() => pickable(p.label) && onPick?.(p.label)}>
                        <rect width={10} height={10} y={-9} fill={PALETTE[i % PALETTE.length]} />
                        <text x={16} className="mxc-leg">{trunc(p.label, Math.max(8, Math.floor((W - lx - 70) / 6.5)))}</text>
                        <text x={W - lx - 4} textAnchor="end" className="mxc-leg mxc-leg-v">{((p.value / tot) * 100).toFixed(0)}%</text>
                    </g>
                ))}
            </>
        );
    } else {
        const vals = points.map(p => p.value);
        const max = Math.max(0, ...vals);
        const min = Math.min(0, ...vals);
        const span = max - min || 1;
        if (def.type === "bar") {
            const labW = Math.min(150, W * 0.34);
            const valW = 64;
            const plotW = Math.max(40, W - labW - valW - 8);
            const bh = Math.max(8, Math.min(22, (H - 10) / points.length - 4));
            const x0 = labW + ((0 - min) / span) * plotW;
            body = points.map((p, i) => {
                const y = 6 + i * (bh + 4);
                const xv = labW + ((p.value - min) / span) * plotW;
                return (
                    <g key={p.label} className={pickable(p.label) ? "mxc-click" : ""} onClick={() => pickable(p.label) && onPick?.(p.label)} opacity={active && active !== p.label ? 0.35 : 1}>
                        <text x={labW - 6} y={y + bh / 2 + 4} textAnchor="end" className="mxc-lab">{trunc(p.label, Math.floor(labW / 6.5))}</text>
                        <rect x={Math.min(x0, xv)} y={y} width={Math.max(1, Math.abs(xv - x0))} height={bh} fill={p.value < 0 ? "#C0392B" : i === 0 ? "#111111" : "#5C5F66"} rx={2} />
                        <text x={W - 4} y={y + bh / 2 + 4} textAnchor="end" className="mxc-val">{fmt(p.value)}</text>
                        <title>{`${p.label}: ${fmt(p.value)}`}</title>
                    </g>
                );
            });
        } else {
            const padL = 8;
            const padB = 34;
            const plotH = H - padB - 18;
            const n = points.length;
            const step = (W - padL * 2) / Math.max(1, n);
            const yOf = (v: number): number => 18 + ((max - v) / span) * plotH;
            const every = Math.max(1, Math.ceil(n / Math.floor((W - 20) / 46)));
            const labels = points.map((p, i) =>
                i % every === 0 ? (
                    <text key={`l${i}`} x={padL + step * i + step / 2} y={H - 18} textAnchor="middle" className="mxc-lab">{trunc(p.label, 9)}</text>
                ) : null
            );
            if (def.type === "column") {
                const bw = Math.max(3, step * 0.66);
                body = (
                    <>
                        <line x1={padL} x2={W - padL} y1={yOf(0)} y2={yOf(0)} stroke="#D5D7DD" />
                        {points.map((p, i) => {
                            const x = padL + step * i + (step - bw) / 2;
                            const y = Math.min(yOf(0), yOf(p.value));
                            return (
                                <g key={p.label} className={pickable(p.label) ? "mxc-click" : ""} onClick={() => pickable(p.label) && onPick?.(p.label)} opacity={active && active !== p.label ? 0.35 : 1}>
                                    <rect x={x} y={y} width={bw} height={Math.max(1, Math.abs(yOf(p.value) - yOf(0)))} fill={p.value < 0 ? "#C0392B" : "#111111"} rx={2} />
                                    <title>{`${p.label}: ${fmt(p.value)}`}</title>
                                </g>
                            );
                        })}
                        {labels}
                    </>
                );
            } else {
                const pts = points.map((p, i) => [padL + step * i + step / 2, yOf(p.value)] as [number, number]);
                const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x},${y}`).join(" ");
                const area = pts.length ? `${line} L${pts[pts.length - 1][0]},${yOf(0)} L${pts[0][0]},${yOf(0)} Z` : "";
                body = (
                    <>
                        <line x1={padL} x2={W - padL} y1={yOf(0)} y2={yOf(0)} stroke="#D5D7DD" />
                        {def.type === "area" ? <path d={area} fill="#FF5B00" opacity={0.16} /> : null}
                        <path d={line} fill="none" stroke="#111111" strokeWidth={2} />
                        {pts.map(([x, y], i) => (
                            <circle key={i} cx={x} cy={y} r={3} fill={i === pts.length - 1 ? "#FF5B00" : "#111111"}>
                                <title>{`${points[i].label}: ${fmt(points[i].value)}`}</title>
                            </circle>
                        ))}
                        {pts.length ? <text x={pts[pts.length - 1][0]} y={pts[pts.length - 1][1] - 8} textAnchor="end" className="mxc-val">{fmt(points[points.length - 1].value)}</text> : null}
                        {labels}
                    </>
                );
            }
        }
    }
    const h = def.type === "bar" && points.length ? Math.max(H, 12 + points.length * 26) : H;
    return (
        <div ref={ref} className="mxc-svgwrap">
            <svg width={W} height={h} viewBox={`0 0 ${W} ${h}`} role="img" aria-label={def.title || "Gráfico"}>
                {body}
            </svg>
        </div>
    );
};

const PRESETS: [string, string, (p: MatrixChartsProps) => MatrixChartDef[]][] = [
    ["Resumo", "KPI + rosca + barras", p => [
        { id: newId() + "a", type: "kpi", title: "Total" },
        { id: newId() + "b", type: "donut", title: "Composição", top: 6 },
        { id: newId() + "c", type: "bar", title: "Ranking", top: 10 }
    ]],
    ["Ranking", "Barras Top 10", () => [{ id: newId(), type: "bar", title: "Top 10", top: 10 }]],
    ["Evolução", "Linha + colunas por período", p =>
        p.trendSeries.length
            ? [
                  { id: newId() + "a", type: "line", title: "Evolução", byId: PERIOD_BY },
                  { id: newId() + "b", type: "column", title: "Por período", byId: PERIOD_BY }
              ]
            : [{ id: newId(), type: "column", title: "Por item", top: 12 }]],
    ["Composição", "Rosca + pizza", () => [
        { id: newId() + "a", type: "donut", title: "Composição", top: 6 },
        { id: newId() + "b", type: "pie", title: "Participação", top: 6 }
    ]]
];

export const MatrixCharts: React.FC<MatrixChartsProps> = p => {
    const { charts, layout } = p;
    const [naming, setNaming] = React.useState<string | null>(null);
    const fresh = (list: MatrixChartDef[]): MatrixChartDef[] => list.map((c, i) => ({ ...c, id: newId() + i }));
    const saveTemplate = (): void => {
        const name = (naming ?? "").trim() || `Modelo ${p.templates.length + 1}`;
        p.onTemplates([...p.templates, { id: newId(), name, charts: charts.map(c => ({ ...c })), layout }]);
        setNaming(null);
    };
    const add = (type: MatrixChartKind): void => {
        const byPeriod = (type === "line" || type === "area") && p.trendSeries.length > 0;
        const label = KINDS.find(k => k[0] === type)?.[2] ?? "Gráfico";
        p.onChange([...charts, { id: newId(), type, title: label, top: type === "donut" || type === "pie" ? 6 : 10, ...(byPeriod ? { byId: PERIOD_BY } : {}) }]);
    };
    const patch = (id: string, x: Partial<MatrixChartDef>): void => p.onChange(charts.map(c => (c.id === id ? { ...c, ...x } : c)));
    const move = (id: string, d: -1 | 1): void => {
        const i = charts.findIndex(c => c.id === id);
        const j = i + d;
        if (i < 0 || j < 0 || j >= charts.length) return;
        const next = [...charts];
        [next[i], next[j]] = [next[j], next[i]];
        p.onChange(next);
    };
    const { minimized, editing } = p;
    const bar = (
        <div className="mxc-bar">
            <button
                type="button"
                className="mxc-bar-title"
                title={minimized ? "Exibir os gráficos" : "Minimizar os gráficos"}
                onClick={() => p.onState({ chartsMinimized: !minimized })}
            >
                <span className="mxc-caret">{minimized ? "▸" : "▾"}</span> Gráficos
                <small>{charts.length ? ` · ${charts.length}` : ""}</small>
            </button>
            <span className="mxc-bar-right">
                {!minimized ? (
                    editing ? (
                        <button type="button" className="mxc-bar-btn mxc-done" title="Esconder os ícones e controles e deixar só os gráficos" onClick={() => p.onState({ chartsEditing: false })}>
                            ✓ Concluir
                        </button>
                    ) : (
                        <button type="button" className="mxc-bar-btn" title="Adicionar, trocar ou tirar gráficos" onClick={() => p.onState({ chartsEditing: true })}>
                            ✎ Editar gráficos
                        </button>
                    )
                ) : null}
                <button type="button" className="mxc-bar-btn" title={minimized ? "Exibir" : "Minimizar"} onClick={() => p.onState({ chartsMinimized: !minimized })}>
                    {minimized ? "Exibir" : "Minimizar"}
                </button>
            </span>
        </div>
    );
    if (minimized) return <div className={`mxc mxc-${layout} mxc-min`}>{bar}</div>;
    return (
        <div className={`mxc mxc-${layout}${editing ? " mxc-editing" : " mxc-view"}`}>
            {bar}
            {editing ? (
            <div className="mxc-builder">
                <span className="mxc-blabel">Adicionar</span>
                <div className="mxc-icons">
                    {KINDS.map(([k, icon, label]) => (
                        <button key={k} type="button" className="mxc-icon" title={`Adicionar gráfico de ${label.toLowerCase()}`} onClick={() => add(k)}>
                            <span>{icon}</span>
                            <small>{label}</small>
                        </button>
                    ))}
                </div>
                <span className="mxc-blabel">Layout</span>
                <div className="mxc-icons">
                    {LAYOUTS.map(([k, icon, label]) => (
                        <button key={k} type="button" className={`mxc-icon${layout === k ? " active" : ""}`} title={label} onClick={() => p.onLayout(k)}>
                            <span>{icon}</span>
                        </button>
                    ))}
                </div>
                <span className="mxc-blabel">Modelos</span>
                <div className="mxc-presets">
                    {PRESETS.map(([name, hint, make]) => (
                        <button key={name} type="button" className="mxc-preset" title={hint} onClick={() => p.onChange(make(p))}>
                            {name}
                        </button>
                    ))}
                    {p.templates.map(t => (
                        <span key={t.id} className={`mxc-preset mxc-tpl${t.isDefault ? " mxc-tpl-default" : ""}`}>
                            <button type="button" title={`Aplicar "${t.name}" (${t.charts.length} gráficos)`} onClick={() => p.onApply(fresh(t.charts), t.layout)}>
                                {t.name}
                            </button>
                            {p.canEdit ? (
                                <>
                                    <button
                                        type="button"
                                        className="mxc-tpl-ic"
                                        title={t.isDefault ? "É o modelo padrão (clique para tirar)" : "Usar como padrão quando a Matriz não tiver gráficos"}
                                        onClick={() => p.onTemplates(p.templates.map(x => ({ ...x, isDefault: x.id === t.id ? !t.isDefault : false })))}
                                    >
                                        {t.isDefault ? "★" : "☆"}
                                    </button>
                                    <button type="button" className="mxc-tpl-ic" title="Excluir modelo" onClick={() => p.onTemplates(p.templates.filter(x => x.id !== t.id))}>
                                        ×
                                    </button>
                                </>
                            ) : null}
                        </span>
                    ))}
                    {p.canEdit && charts.length ? (
                        naming !== null ? (
                            <span className="mxc-naming">
                                <input
                                    autoFocus
                                    value={naming}
                                    maxLength={30}
                                    placeholder="Nome do modelo"
                                    onChange={e => setNaming(e.target.value)}
                                    onKeyDown={e => {
                                        if (e.key === "Enter") saveTemplate();
                                        if (e.key === "Escape") setNaming(null);
                                    }}
                                />
                                <button type="button" className="mxc-preset mxc-save" onClick={saveTemplate}>
                                    Salvar
                                </button>
                            </span>
                        ) : (
                            <button type="button" className="mxc-preset mxc-save" title="Guardar estes gráficos e o layout como um modelo seu" onClick={() => setNaming("")}>
                                ＋ Salvar como modelo
                            </button>
                        )
                    ) : null}
                    {charts.length ? (
                        <button type="button" className="mxc-preset mxc-clear" title="Tirar todos os gráficos" onClick={() => p.onChange([])}>
                            Limpar
                        </button>
                    ) : null}
                </div>
            </div>
            ) : null}
            {!charts.length ? (
                <div className="mxc-hint">
                    {editing ? "Clique num ícone acima para criar um gráfico, ou escolha um modelo pronto." : "Nenhum gráfico. Clique em ✎ Editar gráficos para criar."}
                </div>
            ) : null}
            <div className="mxc-grid">
                {charts.map((def, idx) => {
                    const { points, valueCol } = pointsOf(def, p);
                    const fmt = (n: number): string => (valueCol ? p.format(valueCol, n) : n.toLocaleString(p.locale));
                    const by = def.byId === PERIOD_BY ? undefined : p.dimCols.find(c => c.id === def.byId) ?? p.defaultBy;
                    return (
                        <div key={def.id} className={`mxc-card mxc-card-${def.type}`}>
                            {!editing ? <div className="mxc-head"><span className="mxc-title-ro">{def.title}</span></div> : null}
                            {editing ? (
                            <>
                            <div className="mxc-head">
                                <input className="mxc-title" value={def.title ?? ""} placeholder="Título" onChange={e => patch(def.id, { title: e.target.value })} />
                                <span className="mxc-types">
                                    {KINDS.map(([k, icon, label]) => (
                                        <button key={k} type="button" className={def.type === k ? "active" : ""} title={label} onClick={() => patch(def.id, { type: k })}>
                                            {icon}
                                        </button>
                                    ))}
                                </span>
                                <span className="mxc-acts">
                                    <button type="button" title="Mover para trás" disabled={idx === 0} onClick={() => move(def.id, -1)}>
                                        ‹
                                    </button>
                                    <button type="button" title="Mover para frente" disabled={idx === charts.length - 1} onClick={() => move(def.id, 1)}>
                                        ›
                                    </button>
                                    <button type="button" title="Tirar este gráfico" onClick={() => p.onChange(charts.filter(c => c.id !== def.id))}>
                                        ×
                                    </button>
                                </span>
                            </div>
                            <div className="mxc-opts">
                                <select value={def.valueId ?? p.defaultValue?.id ?? ""} onChange={e => patch(def.id, { valueId: e.target.value })} title="Valor">
                                    {p.numericCols.map(c => (
                                        <option key={c.id} value={c.id}>
                                            {c.group ? `${c.group} · ${c.label}` : c.label}
                                        </option>
                                    ))}
                                </select>
                                {def.type !== "kpi" ? (
                                    <>
                                        <span>por</span>
                                        <select value={def.byId ?? p.defaultBy?.id ?? ""} onChange={e => patch(def.id, { byId: e.target.value })} title="Por">
                                            {p.dimCols.map(c => (
                                                <option key={c.id} value={c.id}>
                                                    {c.label}
                                                </option>
                                            ))}
                                            {p.trendSeries.length ? <option value={PERIOD_BY}>Período (evolução)</option> : null}
                                        </select>
                                        {def.byId !== PERIOD_BY ? (
                                            <select value={def.top ?? 10} onChange={e => patch(def.id, { top: Number(e.target.value) })} title="Quantos itens">
                                                {[5, 6, 10, 15, 25, 0].map(n => (
                                                    <option key={n} value={n}>
                                                        {n ? `Top ${n}` : "Todos"}
                                                    </option>
                                                ))}
                                            </select>
                                        ) : null}
                                    </>
                                ) : null}
                            </div>
                            </>
                            ) : null}
                            <ChartSvg
                                def={def}
                                points={points}
                                fmt={fmt}
                                active={by && p.pick && p.pick.colId === by.id ? p.pick.value : undefined}
                                onPick={by ? label => p.onPick(by.id, label) : undefined}
                            />
                        </div>
                    );
                })}
            </div>
        </div>
    );
};
