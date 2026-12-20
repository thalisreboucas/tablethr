/**
 * Botões rápidos da barra: Σ Total, x̄ Média, onde ficam (Geral / Por ano / Ambos)
 * e AV / AH / YoY. Usado no modo Financeiro e na Matriz.
 * As escolhas valem na hora para quem vê o relatório (não salvam sozinhas).
 */

import * as React from "react";
import { ShowAs, TotalsPosition } from "../types/financialTypes";
import { ALL_BUTTONS, BarButtons } from "../types/barButtons";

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
    /** Mostrar valores como (null = não mostrar o seletor). */
    showAs?: ShowAs | null;
    onShowAs?: (v: ShowAs) => void;
    /** Opções liberadas no painel (Valor sempre). */
    showAsChoices?: ShowAs[] | null;
    /** Botões escolhidos no painel "Botões da barra". */
    buttons?: BarButtons;
    /** Base da AV (null = não mostrar Líquida / Bruta). */
    avBasis?: "net" | "gross" | null;
    avBaseLabel?: string;
    /** Pediu Líquida e não achou: está usando a Bruta. */
    avFallback?: boolean;
    onAvBasis?: (b: "net" | "gross") => void;
}

export const SHOW_AS: [ShowAs, string, string][] = [
    ["value", "Valor", "Valores como vêm do relatório"],
    ["pctTotal", "% do total", "Cada valor sobre o total geral da coluna"],
    ["pctCol", "% da coluna", "Cada valor sobre o total da sua coluna"],
    ["pctRow", "% da linha", "Cada período sobre o total da linha"],
    ["pctParent", "% do grupo", "Cada conta sobre a linha-pai"],
    ["ytd", "Acumulado (YTD)", "Soma do início do ano até o mês"],
    ["mm3", "Média móvel 3m", "Média do mês com os dois anteriores"]
];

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
    const { total, average, position, showPosition, onTotals, analysis, onAnalysis, totalTitle, yoyMissing, compact, showAs, onShowAs, showAsChoices } = props;
    const btn = props.buttons ?? ALL_BUTTONS;
    const analysisOn: Record<AnalysisKey, boolean> = { vertical: btn.av, horizontal: btn.ah, yoy: btn.yoy };
    // Só as opções liberadas no painel (e a que estiver em uso, para não sumir).
    const choices = SHOW_AS.filter(([k]) => (showAsChoices ?? []).includes(k) || k === showAs);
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

    const totals = btn.total || btn.average || (btn.position && showPosition && (total || average)) ? (
        <div className="fs-atoggles" role="group" aria-label="Colunas de total">
            {btn.total ? (<button
                type="button"
                className={`fs-chip${total ? " active" : ""}`}
                title={totalTitle ?? "Coluna Total: soma dos períodos visíveis"}
                onClick={() => onTotals({ column: !total })}
            >
                Σ Total
            </button>) : null}
            {btn.average ? (<button
                type="button"
                className={`fs-chip${average ? " active" : ""}`}
                title="Coluna Média: soma dos períodos visíveis ÷ número de meses"
                onClick={() => onTotals({ average: !average })}
            >
                x̄ Média
            </button>) : null}
            {btn.position && showPosition && (total || average) ? (
                <div className="fs-months fs-tpos" role="group" aria-label="Onde ficam Total e Média">
                    {POSITIONS.map(([k, label, title]) => (
                        <button key={k} type="button" className={`fs-month${position === k ? " active" : ""}`} title={title} onClick={() => onTotals({ position: k })}>
                            {label}
                        </button>
                    ))}
                </div>
            ) : null}
        </div>
    ) : null;
    const analysisKeys = ANALYSES.filter(([k]) => analysisOn[k]);
    const analyses = analysis && analysisKeys.length ? (
        <div className="fs-atoggles" role="group" aria-label="Análises">
            {analysisKeys.map(([k, label, title]) => (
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
            {analysisOn.vertical && analysis.vertical && props.avBasis && props.onAvBasis ? (
                <div className="fs-months fs-avbasis" role="group" aria-label="AV sobre">
                    {([["net", "s/ Líquida", "AV sobre a Receita Líquida"], ["gross", "s/ Bruta", "AV sobre a Receita Bruta"]] as const).map(([b, l, t]) => (
                        <button
                            key={b}
                            type="button"
                            className={`fs-month${props.avBasis === b ? " active" : ""}`}
                            title={
                                props.avBasis === b && props.avBaseLabel
                                    ? `${t}: 100% = ${props.avBaseLabel}${b === "net" && props.avFallback ? " (não achei a Receita Líquida, usando a primeira conta)" : ""}`
                                    : t
                            }
                            onClick={() => props.onAvBasis!(b)}
                        >
                            {l}
                            {b === "net" && props.avBasis === "net" && props.avFallback ? " !" : ""}
                        </button>
                    ))}
                </div>
            ) : null}
        </div>
    ) : null;

    const showAsSel = !btn.showAs
        ? null
        : showAs && onShowAs && choices.length > 1 && choices.length <= 3 ? (
            <div className="fs-months fs-showas-seg" role="group" aria-label="Mostrar valores como">
                {choices.map(([k, l, t]) => (
                    <button key={k} type="button" className={`fs-month${showAs === k ? " active" : ""}`} title={t} onClick={() => onShowAs(k)}>
                        {k === "ytd" ? "Acumulado" : l}
                    </button>
                ))}
            </div>
        ) : showAs && onShowAs && choices.length > 1 ? (
            <label className={`fs-showas${showAs !== "value" ? " active" : ""}`} title="Mostrar valores como">
                <span>Mostrar</span>
                <select value={showAs} onChange={e => onShowAs(e.target.value as ShowAs)} aria-label="Mostrar valores como">
                    {choices.map(([k, l, t]) => (
                        <option key={k} value={k} title={t}>
                            {l}
                        </option>
                    ))}
                </select>
            </label>
        ) : null;

    if (!totals && !analyses && !showAsSel) return null;

    if (!compact) {
        return (
            <>
                {totals}
                {analyses}
                {showAsSel}
            </>
        );
    }
    const on = [
        total && "Total",
        average && "Média",
        analysis?.vertical && (props.avBasis === "gross" ? "AV s/ Bruta" : "AV"),
        analysis?.horizontal && "AH",
        analysis?.yoy && "YoY",
        showAs && showAs !== "value" && SHOW_AS.find(x => x[0] === showAs)?.[1]
    ].filter(Boolean);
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
                    {showAsSel}
                </div>
            ) : null}
        </div>
    );
};
