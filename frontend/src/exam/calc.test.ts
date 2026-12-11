// Run from frontend/: ../backend/node_modules/.bin/tsx --test src/exam/calc.test.ts
// Plain throwing asserts: the frontend has no @types/node, and this file is typechecked with src/.
import { evaluate, fmt, splitTail } from "./calc.ts";

function eq(expr: string, want: string, deg = true) {
  const got = fmt(evaluate(expr, deg));
  if (got !== want) throw new Error(`${expr}: got ${got}, want ${want}`);
}

eq("2+3*4", "14");
eq("(2+3)*4", "20");
eq("10-4-3", "3");
eq("2^3^2", "512");
eq("-2^2", "-4");
eq("sin(30)", "0.5");
eq("cos(180)", "-1");
eq("sin(180)", "0");
eq("asin(1)", "90");
eq("sin(π/2)", "1", false);
eq("5!", "120");
eq("3!+1", "7");
eq("2^10", "1024");
eq("8 yroot 3", "2");
eq("-8 yroot 3", "-2");
eq("8 logy 2", "3");
eq("7 mod 3", "1");
eq("2E3", "2000");
eq("log2(8)+ln(e)", "4");
eq("sqrt(16", "4"); // unclosed paren auto-closed
eq("50%", "0.5");
eq("recip(4)", "0.25");
eq("1/0", "Error");

let threw = false;
try { evaluate("2+*3"); } catch { threw = true; }
if (!threw) throw new Error("2+*3 should be a syntax error");

const st = (s: string, h: string, t: string) => {
  const [a, b] = splitTail(s);
  if (a !== h || b !== t) throw new Error(`splitTail(${s}) = [${a}|${b}]`);
};
st("2+30", "2+", "30");
st("2*sin(3+4)", "2*", "sin(3+4)");
st("2 mod (3)", "2 mod ", "(3)");
st("1+e", "1+", "e");
st("2+", "2+", "");

console.log("calc tests passed");
