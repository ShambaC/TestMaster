import { useLayoutEffect, useRef, useState } from "react";
import type { Answer, ExamQuestion } from "@tm/shared";
import { Markdown } from "../components/Markdown.tsx";

/** Question text + answer input. The parent keys it by question id so caret state resets per question. */
export function QuestionView({ q, draft, setDraft }: { q: ExamQuestion; draft: Answer; setDraft: (a: Answer) => void }) {
  return (
    <div className="tcs-q">
      <Markdown className="tcs-qtext">{q.text}</Markdown>
      {q.type === "MCQ" &&
        q.options.map((o) => (
          <label key={o.id} className="tcs-opt">
            {/* clicking the selected radio again deselects it, as in iON */}
            <input type="radio" name={q.id} checked={draft === o.id} onChange={() => {}} onClick={() => setDraft(draft === o.id ? null : o.id)} />
            <Markdown className="tcs-qtext">{o.text}</Markdown>
          </label>
        ))}
      {q.type === "MSQ" &&
        q.options.map((o) => {
          const sel = Array.isArray(draft) ? draft : [];
          const on = sel.includes(o.id);
          const toggle = () => setDraft(q.options.map((x) => x.id).filter((id) => (id === o.id ? !on : sel.includes(id))));
          return (
            <label key={o.id} className="tcs-opt">
              <input type="checkbox" checked={on} onChange={toggle} />
              <Markdown className="tcs-qtext">{o.text}</Markdown>
            </label>
          );
        })}
      {q.type === "NAT" && <NatInput value={typeof draft === "string" ? draft : ""} onChange={(v) => setDraft(v)} />}
    </div>
  );
}

function NatInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [caret, setCaret] = useState(value.length);
  const ref = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    ref.current?.setSelectionRange(caret, caret);
  }, [caret, value]);

  const set = (v: string, c: number) => { onChange(v); setCaret(c); };
  const key = (k: string) => {
    const c = Math.min(caret, value.length);
    if (k === "Backspace") { if (c > 0) set(value.slice(0, c - 1) + value.slice(c), c - 1); return; }
    if (k === "Clear All") return set("", 0);
    if (k === "←") return setCaret(Math.max(0, c - 1));
    if (k === "→") return setCaret(Math.min(value.length, c + 1));
    if (k === "-" && (c !== 0 || value.includes("-"))) return; // one leading minus only
    if (k === "." && value.includes(".")) return;
    if (c === 0 && value.startsWith("-")) return; // nothing before the minus
    set(value.slice(0, c) + k + value.slice(c), c + 1);
  };
  const keys = ["7", "8", "9", "4", "5", "6", "1", "2", "3", "0", ".", "-"];
  const btn = (k: string, cls = "") => (
    <button key={k} className={`tcs-key ${cls}`} onMouseDown={(e) => e.preventDefault()} onClick={() => { key(k); ref.current?.focus(); }}>{k}</button>
  );
  return (
    <div className="tcs-nat">
      <input
        ref={ref}
        className="tcs-nat-input"
        readOnly
        value={value}
        onKeyDown={(e) => { if (!e.key.startsWith("Arrow") && e.key !== "Tab") e.preventDefault(); }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? value.length)}
      />
      <div className="tcs-keypad">
        {btn("Backspace", "tcs-key-wide")}
        {keys.map((k) => btn(k))}
        {btn("←")}
        {btn("→")}
        {btn("Clear All", "tcs-key-wide")}
      </div>
    </div>
  );
}
