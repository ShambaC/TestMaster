// GATE / TCS iON virtual scientific calculator, reproduced from key-by-key traces of the live
// GATE 2026 mock (see calc.test.ts). Pure: `press(state, key)` -> next state. No eval().
//
// Display model of the real one: an input line holding the committed expression (`inp`), and an
// output line holding the number being typed or the last result (`out`). Function keys are
// postfix (type 30, then sin -> "sind(30)"). Results are shown at full JS precision.

export interface CalcState {
  inp: string; // committed expression, shown on the upper line
  entry: string | null; // number being typed
  out: string; // lower line
  done: boolean; // just pressed "="
  mem: number;
  deg: boolean;
}
export const initialCalc: CalcState = { inp: "", entry: null, out: "0", done: false, mem: 0, deg: true };

// key -> [name shown in Deg mode, name shown in Rad mode]
const FN_NAMES: Record<string, [string, string]> = {
  sin: ["sind", "sin"], cos: ["cosd", "cos"], tan: ["tand", "tan"],
  asin: ["asind", "asin"], acos: ["acosd", "acos"], atan: ["atand", "atan"],
  sinh: ["sinhd", "sinh"], cosh: ["coshd", "cosh"], tanh: ["tanhd", "tanh"],
  asinh: ["sinh-1d", "sinh-1"], acosh: ["cosh-1d", "cosh-1"], atanh: ["tanh-1d", "tanh-1"],
  log: ["log", "log"], ln: ["ln", "ln"], log2: ["logXbase2", "logXbase2"], sqrt: ["sqrt", "sqrt"],
  cbrt: ["cuberoot", "cuberoot"], sq: ["sqr", "sqr"], cube: ["cube", "cube"], inv: ["reciproc", "reciproc"],
  abs: ["abs", "abs"], ex: ["powe", "powe"], "10x": ["powten", "powten"], fact: ["fact", "fact"],
};
const OPS: Record<string, string> = { "+": "+", "-": "-", "*": "*", "/": "/", mod: "mod", pow: "^", logy: "logxBasey", yroot: "yroot" };

class MathError extends Error {}
/** Non-real results are shown like the real calculator, e.g. sqrt(-4) -> "(2i)". */
class Complex extends Error {
  constructor(public re: number, public im: number) { super("complex"); }
}

// mathjs' Lanczos gamma (the real calculator uses mathjs), so non-integer n! matches digit for digit.
const G = 4.7421875;
const P = [0.99999999999999709182, 57.156235665862923517, -59.597960355475491248, 14.136097974741747174, -0.49191381609762019978,
  0.33994649984811888699e-4, 0.46523628927048575665e-4, -0.98374475304879564677e-4, 0.15808870322491248884e-3,
  -0.21026444172410488319e-3, 0.2174396181152126432e-3, -0.16431810653676389022e-3, 0.84418223983852743293e-4,
  -0.2619083840158140867e-4, 0.36899182659531622704e-5];
function gamma(n: number): number {
  if (n < 0.5) return Math.PI / (Math.sin(Math.PI * n) * gamma(1 - n));
  n -= 1;
  let x = P[0];
  for (let i = 1; i < P.length; i++) x += P[i] / (n + i);
  const t = n + G + 0.5;
  return Math.sqrt(2 * Math.PI) * t ** (n + 0.5) * Math.exp(-t) * x;
}
// mathjs multiplies by splitting the range in halves; a plain loop rounds differently (170! last digits)
const product = (i: number, n: number): number => {
  if (n < i) return 1;
  if (n === i) return n;
  const half = (n + i) >> 1;
  return product(i, half) * product(half + 1, n);
};
function fact(n: number): number {
  if (n < 0) return 0; // what the real one shows for negative input
  if (Number.isInteger(n)) return n > 170 ? Infinity : product(1, n);
  return gamma(n + 1);
}

const RAD = Math.PI / 180;
function trig(f: "sin" | "cos" | "tan", x: number, deg: boolean): number {
  if (!deg) return Math[f](x);
  // exact values at the angles where the real calculator shows them exactly (sin 180 = 0, tan 45 = 1, tan 90 = error)
  if (f === "tan" && Number.isInteger(x / 45)) {
    const k = (((x / 45) % 4) + 4) % 4;
    if (k === 2) throw new MathError();
    return [0, 1, 0, -1][k];
  }
  if (f !== "tan" && Number.isInteger(x / 90)) {
    const k = (((x / 90) % 4) + 4) % 4;
    return f === "sin" ? [0, 1, 0, -1][k] : [1, 0, -1, 0][k];
  }
  return Math[f](x * RAD);
}

function applyFn(name: string, x: number): number {
  const deg = name.endsWith("d") && name !== "d";
  const base = deg ? name.slice(0, -1) : name;
  switch (base) {
    case "sin": case "cos": case "tan": return trig(base, x, deg);
    case "asin": if (Math.abs(x) > 1) throw new Complex(Math.sign(x) * (deg ? 90 : Math.PI / 2), -Math.sign(x) * Math.acosh(Math.abs(x))); return Math.asin(x) / (deg ? RAD : 1);
    case "acos": return Math.acos(x) / (deg ? RAD : 1);
    case "atan": return Math.atan(x) / (deg ? RAD : 1);
    case "sinh": return Math.sinh(x); // hyperbolic keys ignore Deg/Rad, as on the real one
    case "cosh": return Math.cosh(x);
    case "tanh": return Math.tanh(x);
    case "sinh-1": return Math.asinh(x);
    case "cosh-1": return Math.acosh(x);
    case "tanh-1": return Math.log((1 + x) / Math.sqrt(1 - x * x)); // matches the real one to the last digit; Math.atanh is 1 ulp off
    case "log": return x < 0 ? (() => { throw new Complex(Math.log10(-x), Math.PI / Math.LN10); })() : Math.log10(x);
    case "ln": return x < 0 ? (() => { throw new Complex(Math.log(-x), Math.PI); })() : Math.log(x);
    case "logXbase2": return Math.log2(x);
    case "sqrt": if (x < 0) throw new Complex(0, Math.sqrt(-x)); return Math.sqrt(x);
    case "cuberoot": return Math.cbrt(x);
    case "sqr": return x * x;
    case "cube": return x * x * x;
    case "reciproc": return 1 / x;
    case "abs": return Math.abs(x);
    case "powe": return Math.exp(x);
    case "powten": return 10 ** x;
    case "fact": return fact(x);
  }
  throw new Error("Unknown function " + name);
}

const yroot = (b: number, n: number) => (b < 0 && Number.isInteger(n) && n % 2 !== 0 ? -((-b) ** (1 / n)) : b ** (1 / n));

/** Evaluates an input-line expression, e.g. "2+sind(30)*(3)", "7mod3", "8logxBasey2", "1e+3". */
export function evaluate(src: string): number {
  const open = (src.match(/\(/g) ?? []).length - (src.match(/\)/g) ?? []).length;
  const t = (src + ")".repeat(Math.max(0, open))).match(/(?:sinh|cosh|tanh)-1d?|logXbase2|logxBasey|[a-zA-Z]+|\d+\.?\d*(?:e[+-]\d+)?|\.\d+(?:e[+-]\d+)?|\S/g) ?? [];
  let i = 0;
  const peek = () => t[i];
  const fail = (): never => { throw new Error("Syntax error"); };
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
  const unary = (): number => (peek() === "-" ? (i++, -unary()) : power());
  const power = (): number => {
    const b = postfix();
    const o = peek();
    if (o !== "^" && o !== "yroot" && o !== "logxBasey") return b;
    i++;
    const x = unary();
    return o === "^" ? b ** x : o === "yroot" ? yroot(b, x) : Math.log(b) / Math.log(x);
  };
  const postfix = (): number => {
    const v = primary();
    while (peek() === "%") i++; // "%" changes nothing on the real calculator
    return v;
  };
  const primary = (): number => {
    const k = t[i++];
    if (k === undefined) return fail();
    if (k === "(") { const v = expr(); if (t[i++] !== ")") fail(); return v; }
    if (/^[\d.]/.test(k)) return Number(k);
    if (/^[a-zA-Z]/.test(k) && peek() === "(") { i++; const v = expr(); if (t[i++] !== ")") fail(); return applyFn(k, v); }
    return fail();
  };
  const v = expr();
  if (i < t.length) fail();
  return v;
}

const num = (v: number) => String(v);
/** Lower-line text. "=" results show negatives in brackets ("(-3)"); function results don't ("-2"). */
function show(fn: () => number, eq: boolean): [string, number] {
  try {
    const v = fn();
    if (Number.isNaN(v)) return ["NaN", NaN];
    if (!Number.isFinite(v)) return [`(${num(v)})`, v];
    return [eq && v < 0 ? `(${num(v)})` : num(v), v];
  } catch (e) {
    if (e instanceof Complex) {
      const im = Math.abs(e.im) === 1 ? "" : num(Math.abs(e.im));
      return [e.re === 0 ? `(${e.im < 0 ? "-" : ""}${im}i)` : `(${num(e.re)} ${e.im < 0 ? "-" : "+"} ${im}i)`, NaN];
    }
    if (e instanceof MathError) return ["Math Error", NaN];
    return ["Error", NaN];
  }
}

/** Text of the last operand in an expression ending with an operator, e.g. "2*(3+" -> "3". */
const lastOperand = (s: string) => /(\(-[\d.e+]+\)|[\d.]+(?:e[+-]\d+)?|[^+\-*/^(]*\))[+\-*/^]?$|(?:mod|yroot|logxBasey)$/.exec(s.replace(/(mod|yroot|logxBasey)$/, ""))?.[1] ?? "0";
const isOp = (s: string) => /(\+|-|\*|\/|mod|\^|logxBasey|yroot|e\+)$/.test(s);
const endsOperand = (s: string) => /\)$/.test(s);
/** Value currently on the lower line, as text that can be put into an expression. */
const outValue = (s: CalcState) => (Number.isFinite(Number(s.out)) ? s.out : /^\(-?[\d.e+]+\)$/.test(s.out) ? s.out : "0");

/** Splits "2+sind(30)" into ["2+", "sind(30)"]: the trailing bracket group, with its function name. */
export function splitTail(s: string): [string, string] {
  if (!s.endsWith(")")) return [s, ""];
  let d = 0;
  for (let i = s.length - 1; i >= 0; i--) {
    if (s[i] === ")") d++;
    else if (s[i] === "(" && --d === 0) {
      const name = /((?:sinh|cosh|tanh)-1d?|[a-zA-Z0-9]+)$/.exec(s.slice(0, i));
      const j = name && !/^(mod|yroot|logxBasey)$/.test(name[0]) && !/^\d/.test(name[0]) ? i - name[0].length : i;
      return [s.slice(0, j), s.slice(j)];
    }
  }
  return [s, ""];
}

export function press(s: CalcState, key: string): CalcState {
  const n = { ...s };
  // After "=", a number or "(" starts a new calculation; operators and functions continue from the result.
  const fresh = () => { if (n.done || (n.entry === null && endsOperand(n.inp))) { n.inp = ""; } n.done = false; };

  if (/^[0-9.]$/.test(key)) {
    fresh();
    const e = n.entry;
    if (key === ".") n.entry = e === null || e === "0" ? "." : e.includes(".") || e.includes("e") ? e : e + ".";
    else n.entry = e === null || e === "0" ? key : e + key;
    n.out = n.entry;
    return n;
  }
  if (key === "pi" || key === "e") {
    fresh();
    n.entry = num(key === "pi" ? Math.PI : Math.E);
    n.out = n.entry;
    return n;
  }
  if (key in OPS || key === "EXP") {
    if (n.done) { n.inp = outValue(n); n.done = false; }
    else if (n.entry !== null) n.inp += n.inp === "" && /^[\d.]+$/.test(n.entry) ? num(Number(n.entry)) : n.entry;
    else if (isOp(n.inp)) n.inp = n.inp.replace(/(\+|-|\*|\/|mod|\^|logxBasey|yroot|e\+)$/, "");
    else if (n.inp === "") n.inp = outValue(n);
    n.entry = null;
    if (key === "EXP") { n.inp += "e+"; return n; }
    const before = n.inp;
    n.inp += OPS[key];
    // with a bracket still open the real one shows the operand just entered, not a partial result
    const open = (before.match(/\(/g) ?? []).length > (before.match(/\)/g) ?? []).length;
    [n.out] = show(() => evaluate(open ? lastOperand(before) : before), false);
    return n;
  }
  if (key in FN_NAMES) {
    const name = FN_NAMES[key][n.deg ? 0 : 1];
    let head = n.inp, arg: string;
    if (n.done) { head = ""; arg = outValue(n); }
    else if (n.entry !== null) arg = /^[\d.]+$/.test(n.entry) ? num(Number(n.entry)) : n.entry;
    else if (endsOperand(n.inp)) {
      [head, arg] = splitTail(n.inp);
      if (arg.startsWith("(")) arg = num(evaluate(arg)); // a plain bracket group goes in as its value: "sqr(5)"
    } else arg = "0";
    n.inp = `${head}${name}(${arg})`;
    n.entry = null;
    n.done = false;
    [n.out] = show(() => applyFn(name, evaluate(arg)), false);
    return n;
  }
  switch (key) {
    case "=": {
      if (n.done) return n;
      let expr = n.inp;
      if (n.entry !== null) expr += n.entry;
      else if (isOp(expr)) expr += outValue(n); // "2 + =" -> 2+2
      if (!expr) expr = n.out;
      const open = (expr.match(/\(/g) ?? []).length - (expr.match(/\)/g) ?? []).length;
      n.inp = expr + ")".repeat(Math.max(0, open));
      n.entry = null;
      n.done = true;
      [n.out] = show(() => evaluate(n.inp), true);
      return n;
    }
    case "(":
      fresh();
      n.entry = null;
      n.inp += "(";
      n.out = "0";
      return n;
    case ")": {
      const open = (n.inp.match(/\(/g) ?? []).length - (n.inp.match(/\)/g) ?? []).length;
      if (open <= 0 || n.done) return n;
      n.inp += (n.entry ?? (isOp(n.inp) ? outValue(n) : "")) + ")";
      n.entry = null;
      [n.out] = show(() => evaluate(splitTail(n.inp)[1]), false);
      return n;
    }
    case "%":
      if (n.done) return n;
      n.inp += (n.entry ?? "") + "%";
      n.entry = null;
      [n.out] = show(() => evaluate(n.inp), false);
      return n;
    case "neg":
      if (n.entry !== null) n.entry = /^\(-.*\)$/.test(n.entry) ? n.entry.slice(2, -1) : `(-${n.entry})`;
      else if (!n.done && endsOperand(n.inp)) {
        const [h, t] = splitTail(n.inp);
        n.inp = `${h}(-${t})`;
        [n.out] = show(() => evaluate(`(-${t})`), false);
        return n;
      } else {
        if (n.done) { n.inp = ""; n.done = false; }
        const v = outValue(n);
        n.entry = /^\(-.*\)$/.test(v) ? v.slice(2, -1) : `(-${v})`;
      }
      n.out = n.entry;
      return n;
    case "C":
      return { ...initialCalc, mem: n.mem, deg: n.deg };
    case "BS":
      if (n.done) return { ...initialCalc, mem: n.mem, deg: n.deg };
      n.entry = (n.entry ?? "").slice(0, -1) || "0";
      n.out = n.entry;
      return n;
    case "MC": n.mem = 0; return n;
    case "MS": n.mem = Number(evaluateSafe(outValue(n))); return n;
    case "M+": n.mem += evaluateSafe(outValue(n)); return n;
    case "M-": n.mem -= evaluateSafe(outValue(n)); return n;
    case "MR":
      fresh();
      n.entry = num(n.mem);
      n.out = n.entry;
      return n;
    case "deg": return { ...n, deg: true };
    case "rad": return { ...n, deg: false };
  }
  return n;
}

const evaluateSafe = (s: string) => { try { return evaluate(s) || 0; } catch { return 0; } };

/** Upper line as displayed: a pending exponent shows as "2e+0", as on the real one. */
export const displayInput = (s: CalcState) => (s.inp.endsWith("e+") ? s.inp + "0" : s.inp);
