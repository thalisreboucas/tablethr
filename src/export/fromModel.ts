/**
 * Monta a tabela de exportação a partir do modelo exibido (modo Financeiro).
 */

import { ColumnModel, ProcessedModel } from "../types/financialTypes";
import { ExportTable, plainText } from "./exportTable";
import { formatMonthLabel } from "../engine/periods";

export const isPercentColumn = (c: ColumnModel): boolean =>
    c.derived?.type === "av" || c.derived?.type === "ah" || c.derived?.type === "yoy" || c.measureFormat?.type === "percent";

export function exportFromModel(model: ProcessedModel, title: string): ExportTable {
    const first = model.rowLevelNames.filter(Boolean).join(" / ") || "Conta";
    return {
        title,
        subtitle: `Exportado em ${new Date().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`,
        columns: [
            { header: [plainText(first)], kind: "text" },
            ...model.columns.map(c => ({
                // Projetado sai marcado também no Excel e no PDF: fora do visual não há itálico nem aviso.
                header: c.path.map((p, i) => `${plainText(formatMonthLabel(p, model.monthLabel, c.path[i - 1]))}${c.projected && i === c.path.length - 1 ? (c.headerNote && c.headerNote !== "proj." ? ` (${c.headerNote})` : " (proj.)") : ""}`),
                kind: isPercentColumn(c) ? ("percent" as const) : ("number" as const),
                decimals: Math.max(0, Math.min(2, c.measureFormat?.decimals ?? 0))
            }))
        ],
        rows: model.rows
            .filter(r => r.kind !== "separator" && !r.hidden)
            .map(r => ({
                cells: [r.label, ...model.columns.map((_, i) => {
                    const cell = r.cells[i];
                    return cell && cell.display !== null && cell.display !== undefined && !cell.error ? cell.display : null;
                })],
                // Recuo escolhido no Studio (padrão = nível da conta).
                level: r.style.indent ?? r.depth ?? 0,
                bold: !!r.style.bold,
                kind: r.style.preset === "total" ? ("total" as const) : r.hasChildren ? ("group" as const) : ("row" as const)
            }))
    };
}
