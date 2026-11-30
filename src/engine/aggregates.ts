/**
 * Agregações usadas nas colunas Total, Média e no agrupamento por ano.
 */

/**
 * Média por período: soma ÷ quantidade de períodos visíveis. Mês sem valor conta
 * como zero (ex.: despesa que não ocorreu no mês), para a média não ficar inflada.
 */
export function averageOfPeriods(values: (number | null)[], divisor?: number): number | null {
    const nums = values.filter((v): v is number => v !== null && v !== undefined);
    if (!nums.length || !values.length) return null;
    const d = divisor && divisor > 0 ? divisor : values.length;
    return nums.reduce((a, b) => a + b, 0) / d;
}

/** Média ponderada (ex.: % de anos com quantidades diferentes de meses). */
export function weightedAverage(values: (number | null)[], weights: number[]): number | null {
    let sum = 0;
    let w = 0;
    values.forEach((v, i) => {
        if (v === null || v === undefined) return;
        const k = weights[i] ?? 1;
        sum += v * k;
        w += k;
    });
    return w > 0 ? sum / w : null;
}

export function aggregate(values: (number | null)[], mode: "sum" | "first" | "last" | "average"): number | null {
    const nums = values.filter((v): v is number => v !== null && v !== undefined);
    if (!nums.length) return null;
    switch (mode) {
        case "first":
            return nums[0];
        case "last":
            return nums[nums.length - 1];
        case "average":
            return nums.reduce((a, b) => a + b, 0) / nums.length;
        default:
            return nums.reduce((a, b) => a + b, 0);
    }
}
