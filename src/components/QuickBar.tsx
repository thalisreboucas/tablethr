/**
 * Botões rápidos da barra: Σ Total, x̄ Média, onde ficam (Geral / Por ano / Ambos)
 * e AV / AH / YoY. Usado no modo Financeiro e na Matriz.
 * As escolhas valem na hora para quem vê o relatório (não salvam sozinhas).
 */

import * as React from "react";
import { TotalsPosition } from "../types/financialTypes";

export type AnalysisKey = "vertical" | "horizontal" | "yoy";

export interface QuickBarProps {
    total: boolean;
    average: boolean;
    position: TotalsPosition;
    /** Mostrar o seletor Geral / Por ano / Ambos. */
    showPosition: boolean;
    onTotals: (patch: { column?: boolean; average?: boolean; position?: TotalsPosition }) => void;
    /** AV / AH / YoY ligados (null = não mostrar os botões de análise). */
    analysis: Record<AnalysisKey, boolean> | null;
    onAnalysis: (key: AnalysisKey, on: boolean) => void;
    totalTitle?: string;
    yoyMissing?: boolean;
    /** Visual estreito: tudo num botão com menu. */
    compact?: boolean;
}

const POSITIONS: [TotalsPosition, string, string][] = [
    ["end", "Geral", "Total / Média só no final"],
    ["year", "Por ano", "Total / Média no fim de cada ano"],
    ["both", "Ambos", "No fim de cada ano e geral no final"]
];

const ANALYSES: [AnalysisKey, string, string][] = [
    ["vertical", "AV %", "Análise vertical: % sobre a linha base"],
    ["horizontal", "AH %", "Variação contra o período anterior"],
    ["yoy", "YoY %", "Variação contra o mesmo mês do ano anterior"]
];

export const QuickBar: React.FC<QuickBarProps> = props => {
    const { total, average, position, showPosition, onTotals, analysis, onAnalysis, totalTitle, yoyMissing, compact } = props;
    const [open, setOpen] = React.useState(false);
    const ref = React.useRef<HTMLDivElement>(null);
    React.useEffect(() => {
        if (!open) return undefined;
        const close = (e: MouseEvent): void => {
            if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener("mousedown", close);
        return () => document.removeEventListener("mousedown", close);
    }, [open]);

    const totals = (
        <div className="fs-atoggles" role="group" aria-label="Colunas de total">
            <button
                type="button"
                className={`fs-chip${total ? " active" : ""}`}
                title={totalTitle ?? "Coluna Total: soma dos períodos visíveis"}
                onClick={() => onTotals({ column: !total })}
            >
                Σ Total
            </button>
            <button
                type="button"
                className={`fs-chip${average ? " active" : ""}`}
                title="Coluna Média: soma dos períodos visíveis ÷ número de meses"
                onClick={() => onTotals({ average: !average })}
            >
                x̄ Média
            </button>
            {showPosition && (total || average) ? (
                <div className="fs-months fs-tpos" role="group" aria-label="Onde ficam Total e Média">
                    {POSITIONS.map(([k, label, title]) => (
                        <button key={k} type="button" className={`fs-month${position === k ? " active" : ""}`} title={title} onClick={() => onTotals({ position: k })}>
                            {label}
                        </button>
                    ))}
                </div>
            ) : null}
        </div>
    );
    const analyses = analysis ? (
        <div className="fs-atoggles" role="group" aria-label="Análises">
            {ANALYSES.map(([k, label, title]) => (
                <button
                    key={k}
                    type="button"
                    className={`fs-chip${analysis[k] ? " active" : ""}`}
                    title={k === "yoy" && yoyMissing ? "O ano anterior não chegou ao visual: inclua-o no filtro do Power BI" : title}
                    onClick={() => onAnalysis(k, !analysis[k])}
                >
                    {label}
                    {k === "yoy" && yoyMissing ? " !" : ""}
                </button>
            ))}
        </div>
    ) : null;

    if (!compact) {
        return (
            <>
                {totals}
                {analyses}
            </>
        );
    }
    const on = [total && "Total", average && "Média", analysis?.vertical && "AV", analysis?.horizontal && "AH", analysis?.yoy && "YoY"].filter(Boolean);
    return (
        <div className="fs-quick-compact" ref={ref}>
            <div className="fs-months">
                <button type="button" className={`fs-month${open ? " active" : ""}`} aria-expanded={open} onClick={() => setOpen(o => !o)} title="Total, Média e análises">
                    {on.length ? on.join(" · ") : "Total · AV"} <span className="fs-dd-caret">▾</span>
                </button>
            </div>
            {open ? (
                <div className="fs-dd-menu fs-quick-menu">
                    {totals}
                    {analyses}
                </div>
            ) : null}
        </div>
    );
};
