// Recursive-descent evaluator for the virtual scientific calculator (no eval).
// Grammar: expr = term (+|- term)* ; term = unary (*|/|mod unary)* ; unary = -unary | power ;
// power = postfix (^|yroot|logy|E unary)? (right assoc) ; postfix = primary (!|%)* ;
// primary = number | π | e | fn(expr) | (expr). Missing ")" at the end are auto-closed.

const toRad = (x: number, deg: boolean) => (deg ? (x * Math.PI) / 180 : x);
const fromRad = (x: number, deg: boolean) => (deg ? (x * 180) / Math.PI : x);
const clean = (x: number) => (Math.abs(x) < 1e-15 ? 0 : x); // sin(180°) -> 0, not 1.2e-16

const FN: Record<string, (x: number, deg: boolean) => number> = {
  sin: (x, d) => clean(Math.sin(toRad(x, d))),
  cos: (x, d) => clean(Math.cos(toRad(x, d))),
  tan: (x, d) => clean(Math.tan(toRad(x, d))),
  asin: (x, d) => fromRad(Math.asin(x), d),
  acos: (x, d) => fromRad(Math.acos(x), d),
  atan: (x, d) => fromRad(Math.atan(x), d),
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh,
  ln: Math.log, log: Math.log10, log2: Math.log2,
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, exp: Math.exp,
  powten: (x) => 10 ** x, sqr: (x) => x * x, cube: (x) => x ** 3, recip: (x) => 1 / x,
};

function fact(n: number): number {
  if (!Number.isInteger(n) || n < 0) return NaN;
  let r = 1;
  for (let i = 2; i <= n && r < Infinity; i++) r *= i;
  return r;
}
const root = (b: number, n: number) => (b < 0 && Number.isInteger(n) && n % 2 !== 0 ? -((-b) ** (1 / n)) : b ** (1 / n));

export function evaluate(src: string, deg = true): number {
  const t = src.match(/\d+\.?\d*|\.\d+|log2|[a-zA-Z]+|π|\S/g) ?? [];
  let i = 0;
  const peek = () => t[i];
  const fail = (): never => { throw new Error("Syntax error"); };
  const close = () => { if (peek() === ")") i++; else if (i < t.length) fail(); };

  const expr = (): number => {
    let v = term();
    while (peek() === "+" || peek() === "-") v = t[i++] === "+" ? v + term() : v - term();
    return v;
  };
  const term = (): number => {
    let v = unary();
    for (;;) {
      const o = peek();
      if (o === "*") { i++; v *= unary(); }
      else if (o === "/") { i++; v /= unary(); }
      else if (o === "mod") { i++; v %= unary(); }
      else return v;
    }
  };
  const unary = (): number => {
    if (peek() === "-") { i++; return -unary(); }
    if (peek() === "+") { i++; return unary(); }
    return power();
  };
  const power = (): number => {
    const b = postfix();
    const o = peek();
    if (o !== "^" && o !== "yroot" && o !== "logy" && o !== "E") return b;
    i++;
    const x = unary();
    return o === "^" ? b ** x : o === "yroot" ? root(b, x) : o === "logy" ? Math.log(b) / Math.log(x) : b * 10 ** x;
  };
  const postfix = (): number => {
    let v = primary();
    for (;;) {
      if (peek() === "!") { i++; v = fact(v); }
      else if (peek() === "%") { i++; v /= 100; }
      else return v;
    }
  };
  const primary = (): number => {
    const k = t[i++];
    if (k === undefined) return fail();
    if (k === "(") { const v = expr(); close(); return v; }
    if (/^[\d.]/.test(k)) return Number(k);
    if (k === "π") return Math.PI;
    if (k === "e") return Math.E;
    const f = FN[k];
    if (f && peek() === "(") { i++; const v = expr(); close(); return f(v, deg); }
    return fail();
  };

  const v = expr();
  if (i < t.length) fail();
  return v;
}

/** Display form: 12 significant digits, "Error" for NaN/Infinity. */
export const fmt = (v: number) => (Number.isFinite(v) ? String(Number(v.toPrecision(12))) : "Error");

/** Splits off the trailing operand (number, constant, or fn(...)/(...) group) so unary keys can wrap it. */
export function splitTail(s: string): [string, string] {
  if (s.endsWith(")")) {
    let d = 0;
    for (let i = s.length - 1; i >= 0; i--) {
      if (s[i] === ")") d++;
      else if (s[i] === "(" && --d === 0) {
        const name = /(log2|[a-z]+)$/.exec(s.slice(0, i));
        const j = name && name[0] !== "mod" && name[0] !== "yroot" && name[0] !== "logy" ? i - name[0].length : i;
        return [s.slice(0, j), s.slice(j)];
      }
    }
    return [s, ""];
  }
  const m = /(\d+\.?\d*|\.\d+|π|(?<![a-z])e)[!%]*$/.exec(s);
  return m ? [s.slice(0, m.index), m[0]] : [s, ""];
}
