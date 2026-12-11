import { useState, type MouseEvent as RMouseEvent } from "react";
import { evaluate, fmt, splitTail } from "./calc.ts";

// [label, action]. a: append, o: binary operator, f: unary function wrapping the trailing operand, p: postfix, else special.
type Key = [string, string, string?];
const ROWS: Key[] = [
  ["mod", "o: mod "], ["DEGRAD", ""], ["MC", "MC"], ["MR", "MR"], ["MS", "MS"], ["M+", "M+"], ["M-", "M-"],
  ["sinh", "f:sinh"], ["cosh", "f:cosh"], ["tanh", "f:tanh"], ["Exp", "o:E"], ["(", "a:("], [")", "a:)"],
  ["←", "back", "tcs-red tcs-span2"], ["C", "C", "tcs-red"], ["+/-", "neg", "tcs-red"], ["sqrt", "f:sqrt"],
  ["sinh⁻¹", "f:asinh"], ["cosh⁻¹", "f:acosh"], ["tanh⁻¹", "f:atanh"], ["log₂x", "f:log2"], ["ln", "f:ln"], ["log", "f:log"],
  ["7", "a:7"], ["8", "a:8"], ["9", "a:9"], ["/", "o:/"], ["%", "p:%"],
  ["π", "a:π"], ["e", "a:e"], ["n!", "p:!"], ["logᵧx", "o: logy "], ["eˣ", "f:exp"], ["10ˣ", "f:powten"],
  ["4", "a:4"], ["5", "a:5"], ["6", "a:6"], ["*", "o:*"], ["1/x", "f:recip"],
  ["sin", "f:sin"], ["cos", "f:cos"], ["tan", "f:tan"], ["xʸ", "o:^"], ["x³", "f:cube"], ["x²", "f:sqr"],
  ["1", "a:1"], ["2", "a:2"], ["3", "a:3"], ["-", "o:-"], ["=", "=", "tcs-green tcs-tall"],
  ["sin⁻¹", "f:asin"], ["cos⁻¹", "f:acos"], ["tan⁻¹", "f:atan"], ["ʸ√x", "o: yroot "], ["∛", "f:cbrt"], ["|x|", "f:abs"],
  ["0", "a:0", "tcs-span2"], [".", "a:."], ["+", "o:+"],
];

export function Calculator({ onClose }: { onClose: () => void }) {
  const [s, setS] = useState({ expr: "", res: "0", done: false, mem: 0 });
  const [deg, setDeg] = useState(true);
  const [pos, setPos] = useState({ x: 300, y: 140 });
  const [min, setMin] = useState(false);
  const [help, setHelp] = useState(false);

  const press = (act: string) => {
    let { expr, res, done, mem } = s;
    const [kind, arg] = [act.slice(0, 2), act.slice(2)];
    const last = res === "Error" ? "" : res;
    if (done) expr = kind === "a:" || act === "MR" ? "" : last; // after "=", digits start fresh, operators continue from the result
    done = false;
    if (kind === "a:") expr += arg;
    else if (kind === "o:") expr += arg;
    else if (kind === "p:") expr += arg;
    else if (kind === "f:") {
      const [h, t] = splitTail(expr);
      expr = t ? `${h}${arg}(${t})` : `${expr}${arg}(`;
    } else if (act === "neg") {
      const [h, t] = splitTail(expr);
      const m = /^\(-(.*)\)$/.exec(t);
      expr = t ? h + (m ? m[1] : `(-${t})`) : expr + "-";
    } else if (act === "back") expr = s.done ? "" : expr.replace(/(log2\(|[a-z]+\(| [a-z]+ |.)$/, "");
    else if (act === "C") { expr = ""; res = "0"; }
    else if (act === "MC") mem = 0;
    else if (act === "MR") expr += fmt(mem);
    else if (act === "MS") mem = Number(last) || 0;
    else if (act === "M+") mem += Number(last) || 0;
    else if (act === "M-") mem -= Number(last) || 0;
    if (act === "=" && expr) {
      try { res = fmt(evaluate(expr, deg)); } catch { res = "Error"; }
      done = true;
    } else if (expr) {
      try { const v = evaluate(expr, deg); if (Number.isFinite(v)) res = fmt(v); } catch { /* incomplete expression: keep last result */ }
    }
    setS({ expr, res, done, mem });
  };

  const drag = (e: RMouseEvent) => {
    const dx = e.clientX - pos.x, dy = e.clientY - pos.y;
    const move = (m: MouseEvent) => setPos({ x: Math.max(0, m.clientX - dx), y: Math.max(0, m.clientY - dy) });
    const up = () => { window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up); };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  return (
    // keyboard input is ignored, as in the GATE calculator
    <div className="tcs-calc" style={{ left: pos.x, top: pos.y }} onKeyDown={(e) => e.preventDefault()}>
      <div className="tcs-calc-title" onMouseDown={drag}>
        Scientific Calculator
        <span className="tcs-calc-ctl" onMouseDown={(e) => e.stopPropagation()}>
          <button onClick={() => setHelp(!help)}>Help</button>
          <button onClick={() => setMin(!min)}>_</button>
          <button onClick={onClose}>X</button>
        </span>
      </div>
      {help && <div className="tcs-calc-help">Use the mouse only. For functions such as sin or x², enter the number first, then press the function key. For xʸ, ʸ√x, logᵧx and mod, enter x, press the key, then enter y.</div>}
      {!min && (
        <div className="tcs-calc-body">
          <div className="tcs-calc-expr">{s.expr || "\u00a0"}</div>
          <div className="tcs-calc-res">{s.res}</div>
          <div className="tcs-calc-keys">
            {ROWS.map(([label, act, cls]) =>
              label === "DEGRAD" ? (
                <span key={label} className="tcs-calc-deg">
                  <label><input type="radio" checked={deg} onChange={() => setDeg(true)} /> Deg</label>
                  <label><input type="radio" checked={!deg} onChange={() => setDeg(false)} /> Rad</label>
                </span>
              ) : (
                <button key={label} className={cls} onMouseDown={(e) => e.preventDefault()} onClick={() => press(act)}>{label}</button>
              ),
            )}
          </div>
        </div>
      )}
    </div>
  );
}
