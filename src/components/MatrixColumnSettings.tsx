/**
 * Painel lateral para personalizar uma coluna da Matriz: tipo, nome,
 * alinhamento, largura, número, cores dos selos, datas e regras condicionais.
 */

import * as React from "react";
import { HexField } from "./HexField";
import { IconPicker } from "./HeaderIcon";
import { ConditionalRule, FilterOperator, MatrixColumnConfig, MatrixColumnType } from "../types/financialTypes";
import { newId } from "../engine/specStore";
import { NO_VALUE_OPS, OPERATORS, TCol, TONES, TRow, autoTone } from "../engine/tableModel";

const TYPES: { v: MatrixColumnType; label: string; kinds: string[] }[] = [
    { v: "auto", label: "Automático", kinds: ["text", "number", "date"] },
    { v: "text", label: "Texto", kinds: ["text", "number", "date"] },
    { v: "id", label: "Código / ID (fonte fixa)", kinds: ["text", "number"] },
    { v: "badge", label: "Status (selo colorido)", kinds: ["text"] },
    { v: "avatar", label: "Pessoa (iniciais)", kinds: ["text"] },
    { v: "date", label: "Data", kinds: ["date", "text"] },
    { v: "number", label: "Número", kinds: ["number"] },
    { v: "currency", label: "Moeda (R$)", kinds: ["number"] },
    { v: "percent", label: "Percentual", kinds: ["number"] },
    { v: "delta", label: "Valor + variação", kinds: ["number"] },
    { v: "progress", label: "Barra de progresso", kinds: ["number"] },
    { v: "databar", label: "Barra de dados com %", kinds: ["number"] },
    { v: "bullet", label: "Bullet (valor × meta)", kinds: ["number"] },
    { v: "sparkline", label: "Minigráfico (tendência)", kinds: ["number"] }
];

export interface MatrixColumnSettingsProps {
    column: TCol;
    rows: TRow[];
    /** Todas as colunas (para escolher a meta do bullet). */
    columns?: TCol[];
    onPatch: (patch: Partial<MatrixColumnConfig> | null) => void;
    onClose: () => void;
}

export const MatrixColumnSettings: React.FC<MatrixColumnSettingsProps> = ({ column, rows, columns = [], onPatch, onClose }) => {
    const cfg = column.cfg;
    const type = column.type;
    const numeric = column.kind === "number";

    const distinct = React.useMemo(() => {
        if (type !== "badge") return [];
        return Array.from(new Set(rows.map(r => r.values[column.id]?.display).filter((x): x is string => !!x))).slice(0, 40);
    }, [rows, column.id, type]);

    const rules = cfg.rules ?? [];
    const setRules = (next: ConditionalRule[]): void => onPatch({ rules: next.length ? next : undefined });
    const patchRule = (id: string, patch: Partial<ConditionalRule>): void => setRules(rules.map(r => (r.id === id ? { ...r, ...patch } : r)));

    const ops = OPERATORS[column.kind].filter(o => o.op !== "in" && o.op !== "notIn");

    return (
        <div className="mx-drawer" onClick={e => e.stopPropagation()}>
            <div className="mx-drawer-head">
                <div>
                    <div className="mx-drawer-kicker">Personalizar coluna</div>
                    <b>{column.group ? `${column.group} · ` : ""}{column.label}</b>
                </div>
                <button type="button" className="mx-x" onClick={onClose}>
                    ×
                </button>
            </div>
            <div className="mx-drawer-body">
                <label className="mx-field">
                    <span>Nome no cabeçalho</span>
                    <input className="mx-input" value={cfg.label ?? ""} placeholder={column.label} onChange={e => onPatch({ label: e.target.value || undefined })} />
                </label>
                <div className="mx-field">
                    <span>Ícone no cabeçalho</span>
                    <IconPicker value={cfg.icon} onChange={icon => onPatch({ icon })} />
                </div>
                <label className="mx-field">
                    <span>Tipo</span>
                    <select className="mx-input" value={cfg.type ?? "auto"} onChange={e => onPatch({ type: e.target.value === "auto" ? undefined : (e.target.value as MatrixColumnType) })}>
                        {TYPES.filter(t => t.kinds.includes(column.kind)).map(t => (
                            <option key={t.v} value={t.v}>
                                {t.label}
                                {t.v === "auto" ? ` (${TYPES.find(x => x.v === type)?.label ?? type})` : ""}
                            </option>
                        ))}
                    </select>
                </label>
                <div className="mx-field-row">
                    <label className="mx-field">
                        <span>Alinhamento</span>
                        <select className="mx-input" value={cfg.align ?? ""} onChange={e => onPatch({ align: (e.target.value || undefined) as MatrixColumnConfig["align"] })}>
                            <option value="">Automático</option>
                            <option value="left">Esquerda</option>
                            <option value="center">Centro</option>
                            <option value="right">Direita</option>
                        </select>
                    </label>
                    <label className="mx-field">
                        <span>Largura (px)</span>
                        <input
                            className="mx-input"
                            type="number"
                            min={50}
                            max={600}
                            value={cfg.width ?? ""}
                            placeholder="auto"
                            onChange={e => onPatch({ width: e.target.value ? Math.max(50, Math.min(600, Number(e.target.value))) : undefined })}
                        />
                    </label>
                </div>
                <label className="mx-check">
                    <input type="checkbox" checked={!!cfg.pinned} onChange={e => onPatch({ pinned: e.target.checked || undefined })} />
                    Fixar à esquerda (não some ao rolar)
                </label>

                {numeric ? (
                    <>
                        <div className="mx-drawer-sub">Número</div>
                        <div className="mx-field-row">
                            <label className="mx-field">
                                <span>Casas</span>
                                <select className="mx-input" value={cfg.decimals ?? ""} onChange={e => onPatch({ decimals: e.target.value === "" ? undefined : Number(e.target.value) })}>
                                    <option value="">Padrão</option>
                                    {[0, 1, 2, 3].map(n => (
                                        <option key={n} value={n}>
                                            {n}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <label className="mx-field">
                                <span>Prefixo</span>
                                <input className="mx-input" value={cfg.prefix ?? ""} placeholder="R$" onChange={e => onPatch({ prefix: e.target.value || undefined })} />
                            </label>
                            <label className="mx-field">
                                <span>Sufixo</span>
                                <input className="mx-input" value={cfg.suffix ?? ""} placeholder="kg" onChange={e => onPatch({ suffix: e.target.value || undefined })} />
                            </label>
                        </div>
                        {type === "progress" ? (
                            <label className="mx-field">
                                <span>Valor que vale 100%</span>
                                <input
                                    className="mx-input"
                                    type="number"
                                    value={cfg.progressMax ?? ""}
                                    placeholder="maior valor da coluna"
                                    onChange={e => onPatch({ progressMax: e.target.value ? Number(e.target.value) : undefined })}
                                />
                            </label>
                        ) : null}
                        {type === "bullet" ? (
                            <>
                                <label className="mx-field">
                                    <span>Meta (a marca preta)</span>
                                    <select
                                        className="mx-input"
                                        value={cfg.targetColumnId ?? (cfg.targetValue !== undefined ? "__fixed" : "")}
                                        onChange={e =>
                                            onPatch(
                                                e.target.value === "__fixed"
                                                    ? { targetColumnId: undefined, targetValue: cfg.targetValue ?? 0 }
                                                    : { targetColumnId: e.target.value || undefined, targetValue: undefined }
                                            )
                                        }
                                    >
                                        <option value="">Sem meta</option>
                                        {columns
                                            .filter(c => c.kind === "number" && c.id !== column.id)
                                            .map(c => (
                                                <option key={c.id} value={c.id}>
                                                    Coluna: {c.group ? `${c.group} · ` : ""}
                                                    {c.label}
                                                </option>
                                            ))}
                                        <option value="__fixed">Valor fixo…</option>
                                    </select>
                                </label>
                                {cfg.targetColumnId === undefined && cfg.targetValue !== undefined ? (
                                    <label className="mx-field">
                                        <span>Valor da meta</span>
                                        <input className="mx-input" type="number" value={cfg.targetValue} onChange={e => onPatch({ targetValue: Number(e.target.value) || 0 })} />
                                    </label>
                                ) : null}
                                <div className="mx-hint">A barra fica azul quando bate a meta e laranja quando fica abaixo.</div>
                            </>
                        ) : null}
                        {type === "delta" ? <div className="mx-hint">A variação compara com a coluna anterior da mesma medida (ex.: mês anterior).</div> : null}
                        {type === "sparkline" ? <div className="mx-hint">O minigráfico usa todas as colunas desta medida (ex.: os meses).</div> : null}
                    </>
                ) : null}

                {type === "date" ? (
                    <label className="mx-field">
                        <span>Mostrar data</span>
                        <select className="mx-input" value={cfg.dateMode ?? "date"} onChange={e => onPatch({ dateMode: e.target.value as MatrixColumnConfig["dateMode"] })}>
                            <option value="date">dd/mm/aaaa</option>
                            <option value="relative">Relativa (há 2 h, há 3 dias)</option>
                            <option value="overdue">Vermelha quando vencida</option>
                        </select>
                    </label>
                ) : null}

                {type === "badge" ? (
                    <>
                        <div className="mx-drawer-sub">Cores dos status</div>
                        {distinct.map(v => {
                            const cur = cfg.badgeColors?.[v] ?? "";
                            const tone = TONES[cur] ?? TONES[autoTone(v)];
                            return (
                                <div key={v} className="mx-badge-row">
                                    <span className="mx-badge" style={{ background: tone.bg, color: tone.fg }}>
                                        <i style={{ background: tone.dot }} />
                                        {v}
                                    </span>
                                    <select
                                        className="mx-input"
                                        value={cur}
                                        onChange={e => {
                                            const next = { ...(cfg.badgeColors ?? {}) };
                                            if (e.target.value) next[v] = e.target.value;
                                            else delete next[v];
                                            onPatch({ badgeColors: Object.keys(next).length ? next : undefined });
                                        }}
                                    >
                                        <option value="">Automática</option>
                                        {Object.entries(TONES).map(([k, t]) => (
                                            <option key={k} value={k}>
                                                {t.label}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            );
                        })}
                    </>
                ) : null}

                <div className="mx-drawer-sub">Formatação condicional</div>
                {rules.map(r => (
                    <div key={r.id} className="mx-rule">
                        <select className="mx-input" value={r.op} onChange={e => patchRule(r.id, { op: e.target.value as FilterOperator })}>
                            {ops.map(o => (
                                <option key={o.op} value={o.op}>
                                    {o.label}
                                </option>
                            ))}
                        </select>
                        {!NO_VALUE_OPS.includes(r.op) ? (
                            <input
                                className="mx-input"
                                type={column.kind === "date" ? "date" : "text"}
                                value={r.value ?? ""}
                                placeholder="valor"
                                onChange={e => patchRule(r.id, { value: e.target.value })}
                            />
                        ) : (
                            <span />
                        )}
                        {r.op === "between" ? (
                            <input className="mx-input" type={column.kind === "date" ? "date" : "text"} value={r.value2 ?? ""} onChange={e => patchRule(r.id, { value2: e.target.value })} />
                        ) : null}
                        <label className="mx-swatch" title="Cor do texto">
                            A
                            <input type="color" value={r.color ?? "#C0392B"} onChange={e => patchRule(r.id, { color: e.target.value })} />
                        </label>
                        <HexField value={r.color ?? "#C0392B"} onChange={h => patchRule(r.id, { color: h })} title="Cor do texto em HEX" />
                        <label className="mx-swatch" title="Cor de fundo">
                            ▇
                            <input type="color" value={r.background ?? "#FFF4CC"} onChange={e => patchRule(r.id, { background: e.target.value })} />
                        </label>
                        <HexField value={r.background ?? "#FFF4CC"} onChange={h => patchRule(r.id, { background: h })} title="Cor de fundo em HEX" />
                        <label className="mx-check" title="Negrito">
                            <input type="checkbox" checked={!!r.bold} onChange={e => patchRule(r.id, { bold: e.target.checked || undefined })} />N
                        </label>
                        <button type="button" className="mx-trash" onClick={() => setRules(rules.filter(x => x.id !== r.id))}>
                            🗑
                        </button>
                    </div>
                ))}
                <button
                    type="button"
                    className="mx-link"
                    onClick={() => setRules([...rules, { id: newId("rule"), op: numeric ? "lt" : column.kind === "date" ? "before" : "is", value: numeric ? "0" : "", color: "#C0392B" }])}
                >
                    + Regra (ex.: menor que 0 → vermelho)
                </button>
            </div>
            <div className="mx-drawer-foot">
                <button type="button" className="mx-link mx-danger" onClick={() => onPatch(null)}>
                    Restaurar padrão
                </button>
                <button type="button" className="mx-btn mx-primary" onClick={onClose}>
                    Pronto
                </button>
            </div>
        </div>
    );
};
