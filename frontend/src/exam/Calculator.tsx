import { useState, type MouseEvent as RMouseEvent } from "react";
import { press, initialCalc, displayInput } from "./calc.ts";

// [label, key for press(), extra class]. Layout copied from the GATE 2026 mock.
type Key = [string, string, string?];
const ROWS: Key[] = [
  ["mod", "mod"], ["DEGRAD", ""], ["MC", "MC"], ["MR", "MR"], ["MS", "MS"], ["M+", "M+"], ["M-", "M-"],
  ["sinh", "sinh"], ["cosh", "cosh"], ["tanh", "tanh"], ["Exp", "EXP"], ["(", "("], [")", ")"],
  ["←", "BS", "tcs-red tcs-span2"], ["C", "C", "tcs-red"], ["+/-", "neg", "tcs-red"], ["sqrt", "sqrt"],
  ["sinh⁻¹", "asinh"], ["cosh⁻¹", "acosh"], ["tanh⁻¹", "atanh"], ["log₂x", "log2"], ["ln", "ln"], ["log", "log"],
  ["7", "7"], ["8", "8"], ["9", "9"], ["/", "/"], ["%", "%"],
  ["π", "pi"], ["e", "e"], ["n!", "fact"], ["logᵧx", "logy"], ["eˣ", "ex"], ["10ˣ", "10x"],
  ["4", "4"], ["5", "5"], ["6", "6"], ["*", "*"], ["1/x", "inv"],
  ["sin", "sin"], ["cos", "cos"], ["tan", "tan"], ["xʸ", "pow"], ["x³", "cube"], ["x²", "sq"],
  ["1", "1"], ["2", "2"], ["3", "3"], ["-", "-"], ["=", "=", "tcs-green tcs-tall"],
  ["sin⁻¹", "asin"], ["cos⁻¹", "acos"], ["tan⁻¹", "atan"], ["ʸ√x", "yroot"], ["∛", "cbrt"], ["|x|", "abs"],
  ["0", "0", "tcs-span2"], [".", "."], ["+", "+"],
];

export function Calculator({ onClose }: { onClose: () => void }) {
  const [s, setS] = useState(initialCalc);
  const [pos, setPos] = useState({ x: 300, y: 140 });
  const [min, setMin] = useState(false);
  const [help, setHelp] = useState(false);
  const key = (k: string) => setS((cur) => press(cur, k));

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
          <div className="tcs-calc-expr">{displayInput(s) || "\u00a0"}</div>
          <div className="tcs-calc-res">{s.out}</div>
          <div className="tcs-calc-keys">
            {ROWS.map(([label, act, cls]) =>
              label === "DEGRAD" ? (
                <span key={label} className="tcs-calc-deg">
                  <label><input type="radio" checked={s.deg} onChange={() => key("deg")} /> Deg</label>
                  <label><input type="radio" checked={!s.deg} onChange={() => key("rad")} /> Rad</label>
                </span>
              ) : (
                <button key={label} className={cls} onMouseDown={(e) => e.preventDefault()} onClick={() => key(act)}>{label}</button>
              ),
            )}
          </div>
        </div>
      )}
    </div>
  );
}
