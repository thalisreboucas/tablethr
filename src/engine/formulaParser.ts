/**
 * Tokenizer + parser (descida recursiva por precedência) + avaliador AST.
 * Não usa eval() nem new Function(), compatível com o CSP do Power BI.
 *
 * Sintaxe suportada:
 *   =[Receita] - [R3] * 2
 *   =SUM([R1]:[R5]) / $[Sales]$
 *   =IF([Actual] > [Budget], 1, 0)
 *   =DIVIDE([Actual] - [Budget], ABS([Budget]), 0)
 * Separador de argumentos: vírgula ou ponto e vírgula.
 * Padrão brasileiro também vale: =SE([Receita] > 0; [Lucro] / [Receita]; 0) e 1,5 como decimal
 * (a vírgula é decimal quando a fórmula usa ";" ou fora de parênteses).
 * Funções em português: SOMA, MÉDIA, MÍNIMO, MÁXIMO, ARRED, SE, SEERRO, E, OU, NÃO, DIVIDIR, ANTERIOR.
 */

import { FormulaErrorCode } from "../types/financialTypes";

// ---------------------------------------------------------------------------
// Valores
// ---------------------------------------------------------------------------

export interface FormulaError {
    error: FormulaErrorCode;
}

export type ScalarValue = number | boolean | null | FormulaError;

export function isError(v: unknown): v is FormulaError {
    return typeof v === "object" && v !== null && !Array.isArray(v) && "error" in (v as object);
}

export function err(code: FormulaErrorCode): FormulaError {
    return { error: code };
}

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------

export type TokenType =
    | "number"
    | "ref"
    | "absref"
    | "ident"
    | "op"
    | "lparen"
    | "rparen"
    | "comma"
    | "colon"
    | "eof";

export interface Token {
    type: TokenType;
    value: string;
    pos: number;
}

export class FormulaSyntaxError extends Error {
    constructor(message: string, public readonly pos: number) {
        super(message);
    }
}

const OPERATORS = ["<=", ">=", "<>", "+", "-", "*", "/", "^", "=", "<", ">", "&"];

/** Nomes em português (como no Excel em pt-BR) → nome interno. Chave sem acento. */
const PT_FUNCTIONS: Record<string, string> = {
    SOMA: "SUM",
    MEDIA: "AVERAGE",
    MINIMO: "MIN",
    MAXIMO: "MAX",
    ARRED: "ROUND",
    ARREDONDAR: "ROUND",
    SE: "IF",
    SEERRO: "IFERROR",
    E: "AND",
    OU: "OR",
    NAO: "NOT",
    DIVIDIR: "DIVIDE",
    ANTERIOR: "PREV"
};
/** Nomes em português para o autocompletar (como aparecem para o usuário) → nome interno. */
export const PT_FUNCTION_NAMES: [string, string][] = [
    ["SOMA", "SUM"], ["MÉDIA", "AVERAGE"], ["MÍNIMO", "MIN"], ["MÁXIMO", "MAX"], ["ARRED", "ROUND"], ["SE", "IF"],
    ["SEERRO", "IFERROR"], ["E", "AND"], ["OU", "OR"], ["NÃO", "NOT"], ["DIVIDIR", "DIVIDE"], ["ANTERIOR", "PREV"]
];
const stripAccents = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export function tokenize(input: string): Token[] {
    const tokens: Token[] = [];
    let i = 0;
    const src = input;
    // Com ";" separando argumentos, a vírgula só pode ser decimal (padrão brasileiro).
    const semicolonArgs = src.includes(";");
    let depth = 0;
    // "=" inicial é opcional (estilo Excel)
    while (i < src.length && /\s/.test(src[i])) i++;
    if (src[i] === "=") i++;

    while (i < src.length) {
        const ch = src[i];
        if (/\s/.test(ch)) {
            i++;
            continue;
        }
        if (/[0-9.]/.test(ch)) {
            const start = i;
            while (i < src.length && /[0-9.]/.test(src[i])) i++;
            // Vírgula decimal (1,5): quando a fórmula usa ";" ou o número está fora de parênteses.
            let decimalComma = false;
            if (src[i] === "," && /[0-9]/.test(src[i + 1] ?? "") && !src.slice(start, i).includes(".") && (semicolonArgs || depth === 0)) {
                decimalComma = true;
                i++;
                while (i < src.length && /[0-9]/.test(src[i])) i++;
            }
            if (i < src.length && /[eE]/.test(src[i])) {
                i++;
                if (src[i] === "+" || src[i] === "-") i++;
                while (i < src.length && /[0-9]/.test(src[i])) i++;
            }
            let text = src.slice(start, i);
            if (decimalComma) text = text.replace(",", ".");
            let isPercent = false;
            if (src[i] === "%") {
                isPercent = true;
                i++;
            }
            if (!/^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(text)) {
                throw new FormulaSyntaxError(`Número inválido "${text}"`, start);
            }
            if (isPercent) text = String(parseFloat(text) / 100);
            tokens.push({ type: "number", value: text, pos: start });
            continue;
        }
        if (ch === "$" && src[i + 1] === "[") {
            const start = i;
            const close = src.indexOf("]", i + 2);
            if (close < 0) throw new FormulaSyntaxError("Referência sem ']'", start);
            const name = src.slice(i + 2, close);
            i = close + 1;
            if (src[i] === "$") i++;
            tokens.push({ type: "absref", value: name.trim(), pos: start });
            continue;
        }
        if (ch === "[") {
            const start = i;
            const close = src.indexOf("]", i + 1);
            if (close < 0) throw new FormulaSyntaxError("Referência sem ']'", start);
            tokens.push({ type: "ref", value: src.slice(i + 1, close).trim(), pos: start });
            i = close + 1;
            continue;
        }
        if (/[A-Za-z_\u00C0-\u017F]/.test(ch)) {
            const start = i;
            while (i < src.length && /[A-Za-z0-9_.\u00C0-\u017F]/.test(src[i])) i++;
            const name = stripAccents(src.slice(start, i).toUpperCase());
            tokens.push({ type: "ident", value: PT_FUNCTIONS[name] ?? name, pos: start });
            continue;
        }
        if (ch === "(") {
            depth++;
            tokens.push({ type: "lparen", value: ch, pos: i++ });
            continue;
        }
        if (ch === ")") {
            depth = Math.max(0, depth - 1);
            tokens.push({ type: "rparen", value: ch, pos: i++ });
            continue;
        }
        if (ch === '"' || ch === "'") {
            throw new FormulaSyntaxError("Texto entre aspas não é aceito: as fórmulas trabalham só com números e [contas]", i);
        }
        if (ch === "," || ch === ";") {
            tokens.push({ type: "comma", value: ch, pos: i++ });
            continue;
        }
        if (ch === ":") {
            tokens.push({ type: "colon", value: ch, pos: i++ });
            continue;
        }
        const op = OPERATORS.find(o => src.startsWith(o, i));
        if (op) {
            tokens.push({ type: "op", value: op, pos: i });
            i += op.length;
            continue;
        }
        throw new FormulaSyntaxError(`Caractere inesperado "${ch}"`, i);
    }
    tokens.push({ type: "eof", value: "", pos: src.length });
    return tokens;
}

// ---------------------------------------------------------------------------
// AST
// ---------------------------------------------------------------------------

export type AstNode =
    | { type: "number"; value: number }
    | { type: "boolean"; value: boolean }
    | { type: "ref"; name: string; absolute: boolean }
    | { type: "range"; from: string; to: string }
    | { type: "unary"; op: "-" | "+"; operand: AstNode }
    | { type: "binary"; op: string; left: AstNode; right: AstNode }
    | { type: "call"; name: string; args: AstNode[] };

export const SUPPORTED_FUNCTIONS = [
    "SUM",
    "AVERAGE",
    "MIN",
    "MAX",
    "ABS",
    "ROUND",
    "IF",
    "DIVIDE",
    "IFERROR",
    "AND",
    "OR",
    "NOT",
    "PREV"
] as const;

class Parser {
    private idx = 0;
    constructor(private readonly tokens: Token[]) {}

    parse(): AstNode {
        if (this.peek().type === "eof") throw new FormulaSyntaxError("Fórmula vazia", 0);
        const node = this.comparison();
        if (this.peek().type !== "eof") {
            const t = this.peek();
            throw new FormulaSyntaxError(`Token inesperado "${t.value}"`, t.pos);
        }
        return node;
    }

    private peek(): Token {
        return this.tokens[this.idx];
    }

    private next(): Token {
        return this.tokens[this.idx++];
    }

    private expect(type: TokenType, what: string): Token {
        const t = this.next();
        if (t.type !== type) throw new FormulaSyntaxError(`Esperado ${what}`, t.pos);
        return t;
    }

    private isOp(...ops: string[]): boolean {
        const t = this.peek();
        return t.type === "op" && ops.includes(t.value);
    }

    private comparison(): AstNode {
        let left = this.additive();
        while (this.isOp("=", "<>", "<", ">", "<=", ">=")) {
            const op = this.next().value;
            left = { type: "binary", op, left, right: this.additive() };
        }
        return left;
    }

    private additive(): AstNode {
        let left = this.term();
        while (this.isOp("+", "-")) {
            const op = this.next().value;
            left = { type: "binary", op, left, right: this.term() };
        }
        return left;
    }

    private term(): AstNode {
        let left = this.unary();
        while (this.isOp("*", "/")) {
            const op = this.next().value;
            left = { type: "binary", op, left, right: this.unary() };
        }
        return left;
    }

    private unary(): AstNode {
        if (this.isOp("-", "+")) {
            const op = this.next().value as "-" | "+";
            return { type: "unary", op, operand: this.unary() };
        }
        return this.power();
    }

    private power(): AstNode {
        const base = this.primary();
        if (this.isOp("^")) {
            this.next();
            return { type: "binary", op: "^", left: base, right: this.unary() };
        }
        return base;
    }

    private primary(): AstNode {
        const t = this.next();
        switch (t.type) {
            case "number":
                return { type: "number", value: parseFloat(t.value) };
            case "ref":
            case "absref": {
                if (this.peek().type === "colon") {
                    this.next();
                    const to = this.next();
                    if (to.type !== "ref" && to.type !== "absref") {
                        throw new FormulaSyntaxError("Intervalo inválido, use [R1]:[R5]", to.pos);
                    }
                    return { type: "range", from: t.value, to: to.value };
                }
                return { type: "ref", name: t.value, absolute: t.type === "absref" };
            }
            case "ident": {
                if (t.value === "TRUE" || t.value === "VERDADEIRO") return { type: "boolean", value: true };
                if (t.value === "FALSE" || t.value === "FALSO") return { type: "boolean", value: false };
                this.expect("lparen", `"(" após ${t.value}`);
                const args: AstNode[] = [];
                if (this.peek().type !== "rparen") {
                    args.push(this.comparison());
                    while (this.peek().type === "comma") {
                        this.next();
                        args.push(this.comparison());
                    }
                }
                this.expect("rparen", '")"');
                return { type: "call", name: t.value, args };
            }
            case "lparen": {
                const inner = this.comparison();
                this.expect("rparen", '")"');
                return inner;
            }
            default:
                throw new FormulaSyntaxError(
                    t.type === "eof" ? "Fórmula incompleta" : `Token inesperado "${t.value}"`,
                    t.pos
                );
        }
    }
}

const astCache = new Map<string, AstNode | FormulaSyntaxError>();

export function parseFormula(formula: string): AstNode {
    const cached = astCache.get(formula);
    if (cached instanceof FormulaSyntaxError) throw cached;
    if (cached) return cached;
    try {
        const ast = new Parser(tokenize(formula)).parse();
        astCache.set(formula, ast);
        return ast;
    } catch (e) {
        const error = e instanceof FormulaSyntaxError ? e : new FormulaSyntaxError(String(e), 0);
        astCache.set(formula, error);
        throw error;
    }
}

/** Valida a sintaxe e devolve a mensagem de erro (ou null). */
export function validateFormula(formula: string): string | null {
    if (!formula.trim()) return null;
    try {
        const ast = parseFormula(formula);
        const unknown = collectFunctions(ast).find(
            f => !(SUPPORTED_FUNCTIONS as readonly string[]).includes(f)
        );
        return unknown ? `Função desconhecida: ${unknown}` : null;
    } catch (e) {
        return e instanceof Error ? e.message : String(e);
    }
}

function collectFunctions(node: AstNode, acc: string[] = []): string[] {
    if (node.type === "call") {
        acc.push(node.name);
        node.args.forEach(a => collectFunctions(a, acc));
    } else if (node.type === "binary") {
        collectFunctions(node.left, acc);
        collectFunctions(node.right, acc);
    } else if (node.type === "unary") {
        collectFunctions(node.operand, acc);
    }
    return acc;
}

/** Lista as referências usadas por uma fórmula (para destaque no Studio). */
export function collectReferences(formula: string): string[] {
    try {
        const ast = parseFormula(formula);
        const acc: string[] = [];
        const walk = (n: AstNode): void => {
            if (n.type === "ref") acc.push(n.name);
            else if (n.type === "range") acc.push(n.from, n.to);
            else if (n.type === "binary") {
                walk(n.left);
                walk(n.right);
            } else if (n.type === "unary") walk(n.operand);
            else if (n.type === "call") n.args.forEach(walk);
        };
        walk(ast);
        return acc;
    } catch {
        return [];
    }
}

// ---------------------------------------------------------------------------
// Avaliação
// ---------------------------------------------------------------------------

export interface EvalContext {
    resolveRef(name: string, absolute: boolean): ScalarValue;
    resolveRange(from: string, to: string): ScalarValue[];
    /** Contexto deslocado para a coluna anterior/seguinte (null se não existir). */
    shift?(offset: number): EvalContext | null;
}

function toNumber(v: ScalarValue): number | FormulaError {
    if (isError(v)) return v;
    if (v === null) return 0;
    if (typeof v === "boolean") return v ? 1 : 0;
    return v;
}

function truthy(v: ScalarValue): boolean | FormulaError {
    if (isError(v)) return v;
    if (v === null) return false;
    if (typeof v === "boolean") return v;
    return v !== 0;
}

function flatten(ctx: EvalContext, args: AstNode[]): ScalarValue[] {
    const out: ScalarValue[] = [];
    for (const a of args) {
        if (a.type === "range") out.push(...ctx.resolveRange(a.from, a.to));
        else out.push(evaluateScalar(a, ctx));
    }
    return out;
}

function numericValues(values: ScalarValue[]): number[] | FormulaError {
    const nums: number[] = [];
    for (const v of values) {
        if (isError(v)) return v;
        if (typeof v === "number" && isFinite(v)) nums.push(v);
        else if (typeof v === "boolean") nums.push(v ? 1 : 0);
    }
    return nums;
}

function finite(n: number): number | FormulaError {
    if (!isFinite(n)) return err(isNaN(n) ? "#VALUE!" : "#DIV/0!");
    return n;
}

function callFunction(name: string, args: AstNode[], ctx: EvalContext): ScalarValue {
    switch (name) {
        case "SUM": {
            const nums = numericValues(flatten(ctx, args));
            return isError(nums) ? nums : nums.reduce((s, n) => s + n, 0);
        }
        case "AVERAGE": {
            const nums = numericValues(flatten(ctx, args));
            if (isError(nums)) return nums;
            return nums.length ? nums.reduce((s, n) => s + n, 0) / nums.length : err("#DIV/0!");
        }
        case "MIN":
        case "MAX": {
            const nums = numericValues(flatten(ctx, args));
            if (isError(nums)) return nums;
            if (!nums.length) return 0;
            return name === "MIN" ? Math.min(...nums) : Math.max(...nums);
        }
        case "ABS": {
            if (args.length !== 1) return err("#VALUE!");
            const n = toNumber(evaluateScalar(args[0], ctx));
            return isError(n) ? n : Math.abs(n);
        }
        case "ROUND": {
            if (args.length < 1 || args.length > 2) return err("#VALUE!");
            const n = toNumber(evaluateScalar(args[0], ctx));
            if (isError(n)) return n;
            const d = args.length === 2 ? toNumber(evaluateScalar(args[1], ctx)) : 0;
            if (isError(d)) return d;
            const f = Math.pow(10, Math.trunc(d));
            return Math.sign(n) * Math.round(Math.abs(n) * f + Number.EPSILON) / f;
        }
        case "IF": {
            if (args.length < 2 || args.length > 3) return err("#VALUE!");
            const c = truthy(evaluateScalar(args[0], ctx));
            if (isError(c)) return c;
            if (c) return evaluateScalar(args[1], ctx);
            return args.length === 3 ? evaluateScalar(args[2], ctx) : false;
        }
        case "DIVIDE": {
            if (args.length < 2 || args.length > 3) return err("#VALUE!");
            const num = toNumber(evaluateScalar(args[0], ctx));
            if (isError(num)) return num;
            const den = toNumber(evaluateScalar(args[1], ctx));
            if (isError(den)) return den;
            if (den === 0) return args.length === 3 ? evaluateScalar(args[2], ctx) : null;
            return finite(num / den);
        }
        case "IFERROR": {
            if (args.length !== 2) return err("#VALUE!");
            const v = evaluateScalar(args[0], ctx);
            return isError(v) ? evaluateScalar(args[1], ctx) : v;
        }
        case "AND":
        case "OR": {
            if (!args.length) return err("#VALUE!");
            const vals = flatten(ctx, args);
            let acc = name === "AND";
            for (const v of vals) {
                const b = truthy(v);
                if (isError(b)) return b;
                acc = name === "AND" ? acc && b : acc || b;
            }
            return acc;
        }
        case "PREV": {
            // PREV(expr, [valor inicial]): avalia expr na coluna anterior da mesma medida.
            if (args.length < 1 || args.length > 2) return err("#VALUE!");
            const prev = ctx.shift ? ctx.shift(-1) : null;
            if (!prev) return args.length === 2 ? evaluateScalar(args[1], ctx) : null;
            return evaluateScalar(args[0], prev);
        }
        case "NOT": {
            if (args.length !== 1) return err("#VALUE!");
            const b = truthy(evaluateScalar(args[0], ctx));
            return isError(b) ? b : !b;
        }
        default:
            return err("#NAME?");
    }
}

function binary(op: string, l: ScalarValue, r: ScalarValue): ScalarValue {
    if (isError(l)) return l;
    if (isError(r)) return r;
    if (op === "&") return err("#VALUE!");
    const a = toNumber(l) as number;
    const b = toNumber(r) as number;
    switch (op) {
        case "+":
            return a + b;
        case "-":
            return a - b;
        case "*":
            return a * b;
        case "/":
            return b === 0 ? err("#DIV/0!") : finite(a / b);
        case "^":
            return finite(Math.pow(a, b));
        case "=":
            return a === b;
        case "<>":
            return a !== b;
        case "<":
            return a < b;
        case ">":
            return a > b;
        case "<=":
            return a <= b;
        case ">=":
            return a >= b;
        default:
            return err("#ERROR!");
    }
}

export function evaluateScalar(node: AstNode, ctx: EvalContext): ScalarValue {
    switch (node.type) {
        case "number":
            return node.value;
        case "boolean":
            return node.value;
        case "ref":
            return ctx.resolveRef(node.name, node.absolute);
        case "range":
            // Intervalo fora de função: soma implícita não existe no Excel → #VALUE!
            return err("#VALUE!");
        case "unary": {
            const v = toNumber(evaluateScalar(node.operand, ctx));
            if (isError(v)) return v;
            return node.op === "-" ? -v : v;
        }
        case "binary":
            return binary(node.op, evaluateScalar(node.left, ctx), evaluateScalar(node.right, ctx));
        case "call":
            return callFunction(node.name, node.args, ctx);
    }
}

/** Avalia uma fórmula e devolve número, null (vazio) ou erro. */
export function evaluateFormula(formula: string, ctx: EvalContext): number | null | FormulaError {
    let ast: AstNode;
    try {
        ast = parseFormula(formula);
    } catch {
        return err("#ERROR!");
    }
    const v = evaluateScalar(ast, ctx);
    if (isError(v)) return v;
    if (v === null) return null;
    if (typeof v === "boolean") return v ? 1 : 0;
    return isFinite(v) ? v : err("#DIV/0!");
}
