/**
 * Filtro avançado da Matriz: condições com E/OU, grupos de condições,
 * lista de valores com busca (datas em árvore Ano › Mês › Dia) e modo fórmula.
 */

import * as React from "react";
import { FilterCondition, FilterGroup, FilterOperator } from "../types/financialTypes";
import { newId } from "../engine/specStore";
import { NO_VALUE_OPS, OPERATORS, TCol, TRow, compileFormula, dayKey } from "../engine/tableModel";

const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const TYPE_ICON: Record<string, string> = { text: "Aa", number: "#", date: "▦" };

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

const emptyCond = (columns: TCol[], columnId?: string): FilterCondition => {
    const col = columns.find(c => c.id === columnId) ?? columns[0];
    return { kind: "cond", id: newId("f"), columnId: col?.id ?? "", op: OPERATORS[col?.kind ?? "text"][0].op };
};

// ---------------------------------------------------------------------------
// Lista de valores (com árvore para datas)
// ---------------------------------------------------------------------------

const ValuePicker: React.FC<{ col: TCol; rows: TRow[]; values: string[]; onChange: (v: string[]) => void; locale: string }> = ({ col, rows, values, onChange, locale }) => {
    const [open, setOpen] = React.useState(false);
    const [q, setQ] = React.useState("");
    const [openNodes, setOpenNodes] = React.useState<Set<string>>(new Set());
    const ref = React.useRef<HTMLDivElement>(null);
    React.useEffect(() => {
        if (!open) return;
        const close = (e: MouseEvent): void => {
            if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener("mousedown", close);
        return () => document.removeEventListener("mousedown", close);
    }, [open]);

    const isDate = col.kind === "date";
    const distinct = React.useMemo(() => {
        const set = new Map<string, string>();
        rows.forEach(r => {
            const v = r.values[col.id];
            if (!v) return;
            if (isDate && v.date) set.set(dayKey(v.date), v.date.toLocaleDateString(locale));
            else if (v.display) set.set(v.display, v.display);
        });
        return Array.from(set.entries()).sort((a, b) => a[0].localeCompare(b[0], locale, { numeric: true }));
    }, [rows, col.id, isDate, locale]);

    const shown = distinct.filter(([, label]) => !q || label.toLowerCase().includes(q.toLowerCase()));
    const sel = new Set(values);
    const toggle = (keys: string[], on: boolean): void => {
        const n = new Set(sel);
        keys.forEach(k => (on ? n.add(k) : n.delete(k)));
        onChange(Array.from(n));
    };
    const allKeys = shown.map(([k]) => k);
    const allOn = allKeys.length > 0 && allKeys.every(k => sel.has(k));

    // Árvore de datas: ano › mês › dia.
    const tree = React.useMemo(() => {
        if (!isDate) return [];
        const years = new Map<string, Map<string, string[]>>();
        shown.forEach(([k]) => {
            const [y, m] = k.split("-");
            const ym = years.get(y) ?? new Map<string, string[]>();
            ym.set(m, [...(ym.get(m) ?? []), k]);
            years.set(y, ym);
        });
        return Array.from(years.entries()).sort((a, b) => b[0].localeCompare(a[0]));
    }, [isDate, shown]);

    const TriBox: React.FC<{ keys: string[]; label: React.ReactNode; nodeId?: string; depth: number; children?: React.ReactNode }> = ({ keys, label, nodeId, depth, children }) => {
        const on = keys.filter(k => sel.has(k)).length;
        const expanded = nodeId ? openNodes.has(nodeId) : false;
        return (
            <>
                <div className="mx-vp-item" style={{ paddingLeft: 8 + depth * 16 }}>
                    {nodeId ? (
                        <button
                            type="button"
                            className="mx-vp-caret"
                            onClick={() =>
                                setOpenNodes(prev => {
                                    const n = new Set(prev);
                                    if (n.has(nodeId)) n.delete(nodeId);
                                    else n.add(nodeId);
                                    return n;
                                })
                            }
                        >
                            {expanded ? "▾" : "▸"}
                        </button>
                    ) : (
                        <span className="mx-vp-caret" />
                    )}
                    <label>
                        <input
                            type="checkbox"
                            checked={on === keys.length && keys.length > 0}
                            ref={el => {
                                if (el) el.indeterminate = on > 0 && on < keys.length;
                            }}
                            onChange={e => toggle(keys, e.target.checked)}
                        />
                        {label}
                    </label>
                </div>
                {expanded ? children : null}
            </>
        );
    };

    const summary = !values.length ? "Escolher valores…" : values.length <= 2 ? values.map(v => distinct.find(d => d[0] === v)?.[1] ?? v).join(", ") : `${values.length} selecionados`;

    return (
        <div className="mx-vp" ref={ref}>
            <button type="button" className="mx-input mx-vp-btn" onClick={() => setOpen(o => !o)}>
                <span>{summary}</span>
                <span className="mx-caret">▾</span>
            </button>
            {open ? (
                <div className="mx-vp-menu">
                    <input className="mx-input mx-vp-search" placeholder="Buscar…" value={q} onChange={e => setQ(e.target.value)} autoFocus />
                    <div className="mx-vp-list">
                        <div className="mx-vp-item mx-vp-all">
                            <span className="mx-vp-caret" />
                            <label>
                                <input type="checkbox" checked={allOn} onChange={e => toggle(allKeys, e.target.checked)} />
                                Selecionar tudo
                            </label>
                        </div>
                        {isDate
                            ? tree.map(([y, months]) => {
                                  const yKeys = Array.from(months.values()).flat();
                                  return (
                                      <TriBox key={y} keys={yKeys} label={y} nodeId={y} depth={0}>
                                          {Array.from(months.entries())
                                              .sort((a, b) => a[0].localeCompare(b[0]))
                                              .map(([m, days]) => (
                                                  <TriBox key={`${y}-${m}`} keys={days} label={MONTHS[Number(m) - 1]} nodeId={`${y}-${m}`} depth={1}>
                                                      {days.map(d => (
                                                          <TriBox key={d} keys={[d]} label={d.slice(8)} depth={2} />
                                                      ))}
                                                  </TriBox>
                                              ))}
                                      </TriBox>
                                  );
                              })
                            : shown.map(([k, label]) => <TriBox key={k} keys={[k]} label={label} depth={0} />)}
                        {!shown.length ? <div className="mx-hint">Nada encontrado.</div> : null}
                    </div>
                </div>
            ) : null}
        </div>
    );
};

// ---------------------------------------------------------------------------
// Construtor
// ---------------------------------------------------------------------------

export interface MatrixFilterBuilderProps {
    columns: TCol[];
    rows: TRow[];
    value?: FilterGroup;
    formula: string;
    focusColumnId?: string;
    locale: string;
    onApply: (group: FilterGroup, formula: string) => void;
    onCancel: () => void;
}

export const MatrixFilterBuilder: React.FC<MatrixFilterBuilderProps> = ({ columns, rows, value, formula, focusColumnId, locale, onApply, onCancel }) => {
    const [mode, setMode] = React.useState<"builder" | "formula">(formula && !value ? "formula" : "builder");
    const [group, setGroup] = React.useState<FilterGroup>(() => {
        const g: FilterGroup = value ? clone(value) : { kind: "group", id: newId("g"), join: "and", items: [] };
        if (focusColumnId) g.items.push(emptyCond(columns, focusColumnId));
        if (!g.items.length) g.items.push(emptyCond(columns));
        return g;
    });
    const [text, setText] = React.useState(formula);
    const [suggest, setSuggest] = React.useState<{ from: number; items: TCol[]; index: number } | null>(null);
    const taRef = React.useRef<HTMLTextAreaElement>(null);
    const colsById = new Map(columns.map(c => [c.id, c]));

    const mutate = (fn: (g: FilterGroup) => void): void =>
        setGroup(prev => {
            const n = clone(prev);
            fn(n);
            return n;
        });
    const findGroup = (g: FilterGroup, id: string): FilterGroup | undefined => {
        if (g.id === id) return g;
        for (const i of g.items) if (i.kind === "group") {
            const f = findGroup(i, id);
            if (f) return f;
        }
        return undefined;
    };
    const removeItem = (g: FilterGroup, id: string): boolean => {
        const at = g.items.findIndex(i => i.id === id);
        if (at >= 0) {
            g.items.splice(at, 1);
            return true;
        }
        return g.items.some(i => i.kind === "group" && removeItem(i, id));
    };
    const patchCond = (id: string, patch: Partial<FilterCondition>): void =>
        mutate(g => {
            const walk = (x: FilterGroup): void =>
                x.items.forEach(i => {
                    if (i.kind === "group") walk(i);
                    else if (i.id === id) Object.assign(i, patch);
                });
            walk(g);
        });

    const renderGroup = (g: FilterGroup, depth: number): React.ReactNode => (
        <div className={`mx-fg${depth ? " mx-fg-nested" : ""}`}>
            {g.items.map((item, idx) => {
                const joinCell =
                    idx === 0 ? (
                        <span className="mx-where">{depth ? "—" : "Onde"}</span>
                    ) : (
                        <select className="mx-input mx-join" value={g.join} onChange={e => mutate(x => (findGroup(x, g.id)!.join = e.target.value as "and" | "or"))}>
                            <option value="and">E</option>
                            <option value="or">OU</option>
                        </select>
                    );
                if (item.kind === "group") {
                    return (
                        <div key={item.id} className="mx-frow mx-frow-group">
                            {joinCell}
                            <div className="mx-fg-box">
                                {renderGroup(item, depth + 1)}
                                <div className="mx-fg-actions">
                                    <button type="button" className="mx-link" onClick={() => mutate(x => findGroup(x, item.id)!.items.push(emptyCond(columns)))}>
                                        + Condição
                                    </button>
                                    <button type="button" className="mx-link mx-danger" onClick={() => mutate(x => removeItem(x, item.id))}>
                                        Remover grupo
                                    </button>
                                </div>
                            </div>
                        </div>
                    );
                }
                const col = colsById.get(item.columnId) ?? columns[0];
                const ops = OPERATORS[col?.kind ?? "text"];
                const needsValue = !NO_VALUE_OPS.includes(item.op);
                const isList = item.op === "in" || item.op === "notIn";
                const isDate = col?.kind === "date";
                return (
                    <div key={item.id} className="mx-frow">
                        {joinCell}
                        <select
                            className="mx-input mx-fcol"
                            value={item.columnId}
                            onChange={e => {
                                const nc = colsById.get(e.target.value);
                                patchCond(item.id, { columnId: e.target.value, op: OPERATORS[nc?.kind ?? "text"][0].op, value: undefined, value2: undefined, values: undefined });
                            }}
                        >
                            {columns.map(c => (
                                <option key={c.id} value={c.id}>
                                    {TYPE_ICON[c.kind]} {c.group ? `${c.group} · ` : ""}
                                    {c.label}
                                </option>
                            ))}
                        </select>
                        <select className="mx-input mx-fop" value={item.op} onChange={e => patchCond(item.id, { op: e.target.value as FilterOperator })}>
                            {ops.map(o => (
                                <option key={o.op} value={o.op}>
                                    {o.label}
                                </option>
                            ))}
                        </select>
                        <div className="mx-fval">
                            {!needsValue ? null : isList ? (
                                <ValuePicker col={col} rows={rows} values={item.values ?? []} locale={locale} onChange={v => patchCond(item.id, { values: v })} />
                            ) : (
                                <>
                                    <input
                                        className="mx-input"
                                        type={isDate ? "date" : "text"}
                                        value={item.value ?? ""}
                                        placeholder={col?.kind === "number" ? "ex.: 1000" : "valor"}
                                        onChange={e => patchCond(item.id, { value: e.target.value })}
                                    />
                                    {item.op === "between" ? (
                                        <>
                                            <span className="mx-and">e</span>
                                            <input
                                                className="mx-input"
                                                type={isDate ? "date" : "text"}
                                                value={item.value2 ?? ""}
                                                onChange={e => patchCond(item.id, { value2: e.target.value })}
                                            />
                                        </>
                                    ) : null}
                                </>
                            )}
                        </div>
                        <button type="button" className="mx-trash" title="Remover" onClick={() => mutate(x => removeItem(x, item.id))}>
                            🗑
                        </button>
                    </div>
                );
            })}
        </div>
    );

    // ---- Fórmula ----
    const formulaError = React.useMemo(() => {
        if (!text.trim()) return "";
        try {
            compileFormula(text, columns);
            return "";
        } catch (e) {
            return e instanceof Error ? e.message : String(e);
        }
    }, [text, columns]);

    const onFormulaInput = (v: string, caret: number): void => {
        setText(v);
        const open = v.lastIndexOf("[", caret - 1);
        const close = v.lastIndexOf("]", caret - 1);
        if (open >= 0 && open > close) {
            const q = v.slice(open + 1, caret).toLowerCase();
            const items = columns.filter(c => c.label.toLowerCase().includes(q)).slice(0, 8);
            setSuggest(items.length ? { from: open, items, index: 0 } : null);
        } else setSuggest(null);
    };
    const pick = (c: TCol): void => {
        if (!suggest || !taRef.current) return;
        const caret = taRef.current.selectionStart ?? text.length;
        const next = `${text.slice(0, suggest.from)}[${c.label}] ${text.slice(caret)}`;
        setText(next);
        setSuggest(null);
        requestAnimationFrame(() => {
            const pos = suggest.from + c.label.length + 3;
            taRef.current?.focus();
            taRef.current?.setSelectionRange(pos, pos);
        });
    };

    return (
        <div className="mx-modal-backdrop" onMouseDown={e => e.target === e.currentTarget && onCancel()}>
            <div className="mx-modal" onClick={e => e.stopPropagation()}>
                <div className="mx-modal-head">
                    <b>Filtros</b>
                    <div className="mx-seg">
                        <button type="button" className={mode === "builder" ? "active" : ""} onClick={() => setMode("builder")}>
                            Condições
                        </button>
                        <button type="button" className={mode === "formula" ? "active" : ""} onClick={() => setMode("formula")}>
                            Fórmula
                        </button>
                    </div>
                    <button type="button" className="mx-x" onClick={onCancel}>
                        ×
                    </button>
                </div>
                {mode === "builder" ? (
                    <div className="mx-modal-body">
                        <div className="mx-fhead">
                            <span />
                            <span>Coluna</span>
                            <span>Operador</span>
                            <span>Valores</span>
                        </div>
                        {renderGroup(group, 0)}
                        <div className="mx-fg-actions">
                            <button type="button" className="mx-link" onClick={() => mutate(g => g.items.push(emptyCond(columns)))}>
                                + Condição
                            </button>
                            <button
                                type="button"
                                className="mx-link"
                                onClick={() => mutate(g => g.items.push({ kind: "group", id: newId("g"), join: "or", items: [emptyCond(columns), emptyCond(columns)] }))}
                            >
                                + Grupo de condições
                            </button>
                            <span className="mx-grow" />
                            <button type="button" className="mx-link mx-danger" onClick={() => setGroup({ kind: "group", id: newId("g"), join: "and", items: [] })}>
                                ⊘ Limpar filtros
                            </button>
                        </div>
                    </div>
                ) : (
                    <div className="mx-modal-body">
                        <div className="mx-formula">
                            <span className="mx-fx">ƒx</span>
                            <textarea
                                ref={taRef}
                                className="mx-input"
                                rows={3}
                                value={text}
                                placeholder={`ex.: [${columns.find(c => c.kind === "number")?.label ?? "Valor"}] > 1000 AND [${columns.find(c => c.kind === "text")?.label ?? "Status"}] = "Pago"`}
                                onChange={e => onFormulaInput(e.target.value, e.target.selectionStart ?? e.target.value.length)}
                                onKeyDown={e => {
                                    if (!suggest) return;
                                    if (e.key === "ArrowDown") {
                                        e.preventDefault();
                                        setSuggest({ ...suggest, index: Math.min(suggest.items.length - 1, suggest.index + 1) });
                                    } else if (e.key === "ArrowUp") {
                                        e.preventDefault();
                                        setSuggest({ ...suggest, index: Math.max(0, suggest.index - 1) });
                                    } else if (e.key === "Enter" || e.key === "Tab") {
                                        e.preventDefault();
                                        pick(suggest.items[suggest.index]);
                                    } else if (e.key === "Escape") setSuggest(null);
                                }}
                            />
                            {suggest ? (
                                <ul className="mx-suggest">
                                    {suggest.items.map((c, i) => (
                                        <li
                                            key={c.id}
                                            className={i === suggest.index ? "active" : ""}
                                            onMouseDown={e => {
                                                e.preventDefault();
                                                pick(c);
                                            }}
                                        >
                                            <span className="mx-type-icon">{TYPE_ICON[c.kind]}</span> {c.group ? `${c.group} · ` : ""}
                                            {c.label}
                                        </li>
                                    ))}
                                </ul>
                            ) : null}
                        </div>
                        {formulaError ? <div className="mx-error">{formulaError}</div> : null}
                        <div className="mx-hint">
                            Digite <b>[</b> para escolher a coluna. Use = != &gt; &lt; &gt;= &lt;=, <b>contém</b>, <b>AND</b>/<b>E</b>, <b>OR</b>/<b>OU</b>, <b>NOT</b> e
                            parênteses. Textos entre aspas.
                        </div>
                    </div>
                )}
                <div className="mx-modal-foot">
                    <button type="button" className="mx-btn" onClick={onCancel}>
                        Cancelar
                    </button>
                    <button
                        type="button"
                        className="mx-btn mx-primary"
                        disabled={mode === "formula" && !!formulaError}
                        onClick={() => onApply(group, formulaError ? "" : text)}
                    >
                        Aplicar filtros
                    </button>
                </div>
            </div>
        </div>
    );
};
