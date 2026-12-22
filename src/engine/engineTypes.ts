/**
 * Tipos internos do motor: linhas e colunas como saem do DataView do Power BI.
 */

import powerbi from "powerbi-visuals-api";
import { NumberFormatSpec, RowStylePreset } from "../types/financialTypes";

import DataViewMatrixNode = powerbi.DataViewMatrixNode;
import ISelectionId = powerbi.visuals.ISelectionId;

export interface NativeRow {
    id: string;
    label: string;
    depth: number;
    parentId?: string;
    hasChildren: boolean;
    values: (number | null)[];
    hasValues: boolean;
    selectionId?: ISelectionId;
    datasetPreset?: RowStylePreset;
    /** Formato da linha vindo da medida de estilo (ex.: "kpi;indice"). */
    datasetFormat?: NumberFormatSpec;
    /** Nó original do Power BI (para drill-through por célula). */
    node?: DataViewMatrixNode;
    /** Caminho completo do nó (pais + nó), para montar a seleção. */
    lineage?: DataViewMatrixNode[];
    /** Rótulo e valor original de cada nível (layout tabular da Matriz). */
    pathLabels?: string[];
    pathValues?: powerbi.PrimitiveValue[];
    /** Valores que não são números (medidas de texto, datas). */
    texts?: (string | null)[];
    /** Grupo sem subtotal do Power BI: valores somados das filhas pelo visual. */
    rolledUp?: boolean;
    /** Linha criada no Studio sem fórmula, com valores digitados (provisões). Não vem do Power BI. */
    manual?: boolean;
    /** Linha da tabela a que este auxiliar pertence (provisão em linha com fórmula: "fx:<id>"). */
    anchor?: string;
}

export interface DataColumnInfo {
    leafIndex: number;
    valueSourceIndex: number;
    path: string[];
    isSubtotal: boolean;
    /** Nó original da coluna (mês) no Power BI. */
    node?: DataViewMatrixNode;
    /** Ano › Mês: todos os nós de grupo até a coluna. */
    lineage?: DataViewMatrixNode[];
    /** Mês montado a partir de vários dias: um caminho por dia (seleção múltipla). */
    lineages?: DataViewMatrixNode[][];
    /** Ano agrupado: quantos meses chegaram (para a Média mensal). */
    monthCount?: number;
    /** Coluna auxiliar escondida (comparação com os mesmos meses). */
    hidden?: boolean;
    /** Nota curta no cabeçalho. */
    note?: string;
    /** Mês anterior vindo da medida "AH: valor do mês anterior" (coluna escondida, só para a AH). */
    prevAux?: boolean;
    /** Mês criado pela projeção até dezembro. */
    projected?: boolean;
}
