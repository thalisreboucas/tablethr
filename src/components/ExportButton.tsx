/**
 * Exportar: o botão principal sempre baixa Excel (.xlsx formatado); a seta abre PDF.
 */

import * as React from "react";

export const ExportButton: React.FC<{
    onExcel: () => void;
    onPdf: () => void;
    /** "chip" = barra de cima (Financeiro); "mx" = barra da Matriz. */
    variant?: "chip" | "mx";
}> = ({ onExcel, onPdf, variant = "chip" }) => {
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
    const btn = variant === "mx" ? "mx-btn" : "fs-chip";
    return (
        <div className={`fs-export-split fs-export-${variant}`} ref={ref}>
            <button type="button" className={`${btn} fs-export-main`} title="Baixar em Excel (.xlsx) como está na tela" onClick={onExcel}>
                ⤓ Excel
            </button>
            <button type="button" className={`${btn} fs-export-caret`} aria-label="Outros formatos" aria-expanded={open} onClick={() => setOpen(o => !o)}>
                ▾
            </button>
            {open ? (
                <div className="fs-dd-menu fs-export-menu">
                    <button
                        type="button"
                        className="fs-preset-item"
                        onClick={() => {
                            setOpen(false);
                            onExcel();
                        }}
                    >
                        <span>Excel (.xlsx)</span>
                        <small>formatado, com níveis</small>
                    </button>
                    <button
                        type="button"
                        className="fs-preset-item"
                        onClick={() => {
                            setOpen(false);
                            onPdf();
                        }}
                    >
                        <span>PDF</span>
                        <small>A4 deitado, paginado</small>
                    </button>
                </div>
            ) : null}
        </div>
    );
};
