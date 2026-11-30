/** Botões da barra que aparecem (painel "Botões da barra"). */
export interface BarButtons {
    views: boolean;
    years: boolean;
    months: boolean;
    periodMenu: boolean;
    rows: boolean;
    columns: boolean;
    total: boolean;
    average: boolean;
    position: boolean;
    av: boolean;
    ah: boolean;
    yoy: boolean;
    showAs: boolean;
    exportBtn: boolean;
    adjustments: boolean;
    save: boolean;
}

export const ALL_BUTTONS: BarButtons = {
    views: true,
    years: true,
    months: true,
    periodMenu: true,
    rows: true,
    columns: true,
    total: true,
    average: true,
    position: true,
    av: true,
    ah: true,
    yoy: true,
    showAs: true,
    exportBtn: true,
    adjustments: true,
    save: true,
};
