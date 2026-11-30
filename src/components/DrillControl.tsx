/**
 * Drill do Power BI por eixo (Linhas ou Colunas): controle segmentado ↑ nível ↓.
 */

import * as React from "react";

export type DrillRole = "rows" | "columns";
export type DrillType = "up" | "down" | "next";

/** Estado do drill num eixo, lido do Power BI a cada update. */
export interface DrillState {
    canUp: boolean;
    canDown: boolean;
    canNext: boolean;
    /** Níveis exibidos agora (ex.: ["Ano"] ou ["Ano", "Mês"]). */
    levels: string[];
    /** O Power BI não informou o estado: botões liberados por padrão. */
    inferred?: boolean;
}

/** Drill nos dois eixos (null = eixo sem hierarquia para navegar). */
export interface DrillInfo {
    rows: DrillState | null;
    columns: DrillState | null;
}

export const hasDrill = (d?: DrillState | null): d is DrillState => !!d && (d.canUp || d.canDown);

const NAMES: Record<DrillRole, { label: string; up: string; down: string }> = {
    rows: {
        label: "Linhas",
        up: "Drill up nas linhas: volta um nível (ex.: de Conta para Fluxo de Caixa)",
        down: "Drill down nas linhas: traz o próximo nível em todas as linhas. Para abrir uma conta só, ligue o drill no cabeçalho do visual e clique nela."
    },
    columns: {
        label: "Colunas",
        up: "Drill up nas colunas: volta um nível (ex.: de Mês para Ano)",
        down: "Drill down nas colunas: abre o próximo nível em todas as colunas. Para abrir um período só, clique no cabeçalho dele."
    }
};

export const DrillControl: React.FC<{
    role: DrillRole;
    drill: DrillState;
    onDrill: (role: DrillRole, type: DrillType) => void;
    className?: string;
    /** Botões extras no fim do grupo (ex.: abrir/fechar contas dentro do visual). */
    children?: React.ReactNode;
}> = ({ role, drill, onDrill, className, children }) => {
    const n = NAMES[role];
    const levels = drill.levels.join(" › ") || n.label;
    return (
        <div className={`fs-drill-wrap${className ? ` ${className}` : ""}`}>
            <span className="fs-period-label">{n.label}</span>
            <div className="fs-months fs-drill" role="group" aria-label={`Drill nas ${n.label.toLowerCase()}`}>
                <button type="button" className="fs-month" disabled={!drill.canUp} title={n.up} onClick={() => onDrill(role, "up")}>
                    ↑
                </button>
                <span className="fs-month fs-drill-level" title={`Nível exibido nas ${n.label.toLowerCase()}: ${levels}`}>
                    {levels}
                </span>
                <button type="button" className="fs-month" disabled={!drill.canDown} title={n.down} onClick={() => onDrill(role, "down")}>
                    ↓
                </button>
                {children}
            </div>
        </div>
    );
};

/** Agrupar colunas dentro do visual: meses ou anos (não depende do drill do Power BI). */
export const ColumnGroupControl: React.FC<{ grouped: boolean; onChange: (grouped: boolean) => void; className?: string }> = ({ grouped, onChange, className }) => (
    <div className={`fs-drill-wrap${className ? ` ${className}` : ""}`}>
        <span className="fs-period-label">Colunas</span>
        <div className="fs-months fs-drill" role="group" aria-label="Agrupar colunas">
            <button type="button" className={`fs-month${!grouped ? " active" : ""}`} title="Uma coluna por mês" onClick={() => onChange(false)}>
                Mês
            </button>
            <button
                type="button"
                className={`fs-month${grouped ? " active" : ""}`}
                title="Agrupar os meses em uma coluna por ano (contas somam; saldos e acumulados pegam o último mês)"
                onClick={() => onChange(true)}
            >
                Ano
            </button>
        </div>
    </div>
);

/** Abrir / fechar todas as contas dentro do visual. */
export const RowExpandControl: React.FC<{ allCollapsed: boolean; onExpand: () => void; onCollapse: () => void }> = ({ allCollapsed, onExpand, onCollapse }) => (
    <div className="fs-drill-wrap">
        <span className="fs-period-label">Linhas</span>
        <div className="fs-months fs-drill" role="group" aria-label="Abrir ou fechar contas">
            <button type="button" className={`fs-month${!allCollapsed ? " active" : ""}`} title="Abrir todas as contas" onClick={onExpand}>
                ▾ Expandir
            </button>
            <button type="button" className={`fs-month${allCollapsed ? " active" : ""}`} title="Fechar todas as contas" onClick={onCollapse}>
                ▸ Recolher
            </button>
        </div>
    </div>
);
