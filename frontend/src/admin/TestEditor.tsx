import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import type { AdminQuestion, AdminSection, AdminTest, QuestionType, TestSettings } from "@tm/shared";
import { formatMarks } from "@tm/shared";
import { api } from "../api/client.ts";
import { Markdown } from "../components/Markdown.tsx";
import { PRESETS, applyPreset, editOptions, fromLocalInput, isFlagged, isUnkeyed, newOption, parseMarks, setType, toLocalInput, totals } from "./editorUtils.ts";

let uid = 0;
const nid = () => "new-" + ++uid; // temp client id; stripped before saving
const numOrNull = (v: string) => (v === "" ? null : Number(v));
const move = <T,>(a: T[], i: number, d: number) => { const k = i + d; if (k >= 0 && k < a.length) [a[i], a[k]] = [a[k], a[i]]; };
const blankQ = (): AdminQuestion => ({
  id: nid(), order: 0, type: "MCQ", text: "", options: ["A", "B", "C", "D"].map((id) => ({ id, text: "" })), correct: [],
  marks: 1, negMarks: 0, partialMarking: false, solution: "", topic: "", needsFigure: false, answerSource: "MANUAL", sourcePage: null,
});
const strip = <T extends { id: string }>(x: T) => (x.id.startsWith("new-") ? { ...x, id: undefined } : x);

/** Markdown textarea with live preview and image upload at the cursor. */
function MdField({ label, value, onChange, rows = 4 }: { label: string; value: string; onChange: (v: string) => void; rows?: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const upload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    const fd = new FormData(); fd.append("file", f);
    try {
      const r = await api<{ url: string }>("/assets", { method: "POST", body: fd });
      const el = ref.current!, a = el.selectionStart ?? value.length, b = el.selectionEnd ?? a;
      onChange(value.slice(0, a) + `![](${r.url})` + value.slice(b));
    } catch (x) { alert((x as Error).message); }
  };
  return (
    <div className="adm-md">
      <div className="adm-field">
        <span>{label} <label className="adm-btn adm-sm adm-file">Image<input type="file" accept="image/*" hidden onChange={upload} /></label></span>
        <textarea ref={ref} aria-label={label} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
      </div>
      <div className="adm-preview" aria-label={label + " preview"}>{value.trim() ? <Markdown>{value}</Markdown> : <em>preview</em>}</div>
    </div>
  );
}

/** Marks input accepting "1/3" or decimals; stores a non-negative number. */
function Num({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  const [s, setS] = useState(formatMarks(value));
  useEffect(() => { if (parseMarks(s) !== value) setS(formatMarks(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <label className="adm-field"><span>{label}</span>
      <input value={s} inputMode="decimal" onChange={(e) => { setS(e.target.value); const n = parseMarks(e.target.value); if (n != null) onChange(Math.abs(n)); }} onBlur={() => setS(formatMarks(value))} /></label>
  );
}

function Nat({ q, onChange }: { q: AdminQuestion; onChange: (p: Partial<AdminQuestion>) => void }) {
  const c = Array.isArray(q.correct) ? null : q.correct;
  const [lo, setLo] = useState(c ? String(c.min) : "");
  const [hi, setHi] = useState(c ? String(c.max) : "");
  const push = (a: string, b: string) => {
    setLo(a); setHi(b);
    const min = parseMarks(a), max = parseMarks(b);
    onChange({ correct: min != null && max != null ? { min, max } : [] });
  };
  return (
    <div className="adm-row">
      <label className="adm-field"><span>Min</span><input value={lo} onChange={(e) => push(e.target.value, hi)} /></label>
      <label className="adm-field"><span>Max</span><input value={hi} onChange={(e) => push(lo, e.target.value)} /></label>
      <button type="button" className="adm-btn adm-sm" onClick={() => push(lo, lo)}>Single value</button>
    </div>
  );
}

function QEditor({ q, n, onChange }: { q: AdminQuestion; n: number; onChange: (p: Partial<AdminQuestion>) => void }) {
  const eo = (fn: Parameters<typeof editOptions>[1]) => onChange(editOptions(q, fn));
  const corr = Array.isArray(q.correct) ? q.correct : [];
  const toggle = (id: string) => onChange({ correct: q.type === "MCQ" ? [id] : corr.includes(id) ? corr.filter((x) => x !== id) : [...corr, id].sort() });
  return (
    <div className="adm-card adm-qed">
      <h3>Question {n}</h3>
      {q.needsFigure && <label className="adm-flag"><input type="checkbox" checked={false} onChange={() => onChange({ needsFigure: false })} />
        Figure missing &mdash; page {q.sourcePage ?? "?"} of source. Tick once you have added the figure.</label>}
      {q.answerSource === "AI_SOLVED" && <label className="adm-flag"><input type="checkbox" checked={false} onChange={() => onChange({ answerSource: "MANUAL" })} />
        Answer solved by AI &mdash; verify. Tick once verified.</label>}
      {isUnkeyed(q) && <p className="adm-err">No correct answer set.</p>}
      <div className="adm-grid">
        <label className="adm-field"><span>Type</span>
          <select value={q.type} onChange={(e) => onChange(setType(q, e.target.value as QuestionType))}><option>MCQ</option><option>MSQ</option><option>NAT</option></select></label>
        <label className="adm-field"><span>Topic</span><input value={q.topic} onChange={(e) => onChange({ topic: e.target.value })} /></label>
        <Num label="Marks" value={q.marks} onChange={(marks) => onChange({ marks })} />
        <Num label="Negative marks" value={q.negMarks} onChange={(negMarks) => onChange({ negMarks })} />
        {q.type === "MSQ" && <label className="adm-check"><input type="checkbox" checked={q.partialMarking} onChange={(e) => onChange({ partialMarking: e.target.checked })} /><span>Partial marking</span></label>}
      </div>
      <MdField label="Question text" value={q.text} onChange={(text) => onChange({ text })} rows={6} />
      {q.type === "NAT" ? <Nat key={q.id + q.type} q={q} onChange={onChange} /> : (
        <fieldset className="adm-opts"><legend>Options ({q.type === "MCQ" ? "pick the correct one" : "tick all correct"})</legend>
          {q.options.map((o, i) => (
            <div className="adm-opt" key={o.id}>
              <input type={q.type === "MCQ" ? "radio" : "checkbox"} name={"correct-" + q.id} aria-label={`Option ${o.id} is correct`} checked={corr.includes(o.id)} onChange={() => toggle(o.id)} />
              <b>{o.id}</b>
              <MdField label={`Option ${o.id}`} rows={2} value={o.text} onChange={(text) => onChange({ options: q.options.map((x, j) => (j === i ? { ...x, text } : x)) })} />
              <span className="adm-acts">
                <button type="button" className="adm-btn adm-sm" aria-label="Move option up" onClick={() => eo((a) => { const b = [...a]; move(b, i, -1); return b; })}>&uarr;</button>
                <button type="button" className="adm-btn adm-sm" aria-label="Move option down" onClick={() => eo((a) => { const b = [...a]; move(b, i, 1); return b; })}>&darr;</button>
                <button type="button" className="adm-btn adm-sm adm-danger" aria-label="Remove option" onClick={() => eo((a) => a.filter((_, j) => j !== i))}>&times;</button>
              </span>
            </div>
          ))}
          <button type="button" className="adm-btn adm-sm" onClick={() => eo((a) => [...a, newOption()])}>+ Add option</button>
        </fieldset>
      )}
      <MdField label="Solution" value={q.solution} onChange={(solution) => onChange({ solution })} rows={4} />
    </div>
  );
}

function Bulk({ onApply }: { onApply: (marks: number | null, neg: number | null) => void }) {
  const [m, setM] = useState(""), [g, setG] = useState("");
  return (
    <span className="adm-bulk">Set all:
      <input aria-label="Marks for all questions in section" placeholder="marks" size={5} value={m} onChange={(e) => setM(e.target.value)} />
      <input aria-label="Negative marks for all questions in section" placeholder="neg (1/3)" size={7} value={g} onChange={(e) => setG(e.target.value)} />
      <button type="button" className="adm-btn adm-sm" disabled={parseMarks(m) == null && parseMarks(g) == null}
        onClick={() => { onApply(parseMarks(m), parseMarks(g)); setM(""); setG(""); }}>Apply</button>
    </span>
  );
}

type BoolKey = "sectionTimed" | "shuffleQuestions" | "shuffleOptions" | "calculator" | "lockSubmitUntilEnd" | "markedAnsweredCounts" | "showResult" | "showSolutions" | "published";

export default function TestEditor() {
  const { testId } = useParams();
  const [t, setT] = useState<AdminTest | null>(null);
  const [saved, setSaved] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [flagOnly, setFlagOnly] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const saveRef = useRef(() => {});

  useEffect(() => {
    api<AdminTest>(`/admin/tests/${testId}`).then((d) => { setT(d); setSaved(JSON.stringify(d)); }).catch((e: Error) => setErr(e.message));
  }, [testId]);

  const dirty = useMemo(() => !!t && JSON.stringify(t) !== saved, [t, saved]);
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", h);
    return () => removeEventListener("beforeunload", h);
  }, [dirty]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); saveRef.current(); } };
    addEventListener("keydown", h);
    return () => removeEventListener("keydown", h);
  }, []);

  if (!t) return err ? <p className="adm-err" role="alert">{err}</p> : <p>Loading...</p>;

  const upd = (fn: (d: AdminTest) => void) => setT((p) => { const d = structuredClone(p!); fn(d); return d; });
  const set = <K extends keyof TestSettings>(k: K, v: TestSettings[K]) => upd((d) => { (d as TestSettings)[k] = v; });
  const patchQ = (id: string, p: Partial<AdminQuestion>) => upd((d) => { for (const s of d.sections) { const q = s.questions.find((x) => x.id === id); if (q) Object.assign(q, p); } });
  const tot = totals(t);
  const duration = t.sectionTimed ? tot.sectionSum : t.durationMin;
  let selPos: [number, number] | null = null;
  let selQ: AdminQuestion | undefined, selNo = 0, no = 0;
  t.sections.forEach((s, si) => s.questions.forEach((q, qi) => { no++; if (q.id === sel) { selQ = q; selNo = no; selPos = [si, qi]; } }));

  const save = async () => {
    if (busy) return;
    setBusy(true); setErr("");
    const body = { ...t, durationMin: duration, sections: t.sections.map((s, i) => ({ ...strip(s), order: i, questions: s.questions.map((q, j) => ({ ...strip(q), order: j })) })) };
    try {
      const r = await api<AdminTest>(`/admin/tests/${t.id}`, { method: "PUT", body });
      setT(r); setSaved(JSON.stringify(r));
      const p = selPos as [number, number] | null;
      setSel(p ? r.sections[p[0]]?.questions[p[1]]?.id ?? null : null);
    } catch (x) { setErr((x as Error).message); }
    setBusy(false);
  };
  saveRef.current = save;

  const chk = (k: BoolKey, label: string, hint: string) => (
    <label className="adm-check"><input type="checkbox" checked={t[k]} onChange={(e) => set(k, e.target.checked)} /><span>{label}<small>{hint}</small></span></label>
  );
  const addQ = (si: number) => { const q = blankQ(); upd((d) => { d.sections[si].questions.push(q); }); setSel(q.id); };

  return (
    <>
      <div className="adm-row adm-sticky">
        <h1>{t.title || "Untitled"}</h1>
        <span className={"adm-badge " + (dirty ? "adm-bad" : "adm-ok")}>{dirty ? "Unsaved changes" : "Saved"}</span>
        <span className="adm-spacer" />
        <span className="adm-totals">{tot.questions} questions &middot; {formatMarks(tot.marks)} marks &middot; {duration} min</span>
        <button className="adm-btn adm-primary" disabled={busy || !dirty} onClick={save}>{busy ? "Saving..." : "Save (Ctrl+S)"}</button>
      </div>
      {err && <p className="adm-err" role="alert">{err}</p>}

      <section className="adm-card adm-form">
        <h2>Settings</h2>
        <div className="adm-grid">
          <label className="adm-field"><span>Title</span><input value={t.title} onChange={(e) => set("title", e.target.value)} /><small>Shown to students.</small></label>
          <label className="adm-field"><span>Tags</span><input defaultValue={t.tags.join(", ")} onBlur={(e) => set("tags", e.target.value.split(",").map((x) => x.trim()).filter(Boolean))} /><small>Comma separated, e.g. JEE, Physics.</small></label>
          <label className="adm-field"><span>Duration (min)</span><input type="number" min={1} disabled={t.sectionTimed} value={duration} onChange={(e) => set("durationMin", Number(e.target.value))} /><small>{t.sectionTimed ? "Sum of section durations." : "Total time for the whole test."}</small></label>
          <label className="adm-field"><span>Max attempts</span><input type="number" min={1} placeholder="unlimited" value={t.maxAttempts ?? ""} onChange={(e) => set("maxAttempts", numOrNull(e.target.value))} /><small>Blank = unlimited attempts per student.</small></label>
          <label className="adm-field"><span>Available from</span><input type="datetime-local" value={toLocalInput(t.availableFrom)} onChange={(e) => set("availableFrom", fromLocalInput(e.target.value))} /><small>Students cannot start before this.</small></label>
          <label className="adm-field"><span>Available until</span><input type="datetime-local" value={toLocalInput(t.availableUntil)} onChange={(e) => set("availableUntil", fromLocalInput(e.target.value))} /><small>Students cannot start after this.</small></label>
        </div>
        <label className="adm-field"><span>Description</span><input value={t.description} onChange={(e) => set("description", e.target.value)} /><small>One line on the test list.</small></label>
        <MdField label="Instructions (markdown)" value={t.instructions} onChange={(v) => set("instructions", v)} rows={5} />
        <div className="adm-checks">
          {chk("sectionTimed", "Section-wise timing", "Each section has its own timer and closes when it ends.")}
          {chk("shuffleQuestions", "Shuffle questions", "Random question order per attempt, within sections.")}
          {chk("shuffleOptions", "Shuffle options", "Random option order per attempt.")}
          {chk("calculator", "Calculator", "Show the on-screen calculator.")}
          {chk("lockSubmitUntilEnd", "Lock submit until end", "Real GATE behaviour: Submit only when time is over.")}
          {chk("markedAnsweredCounts", "Answered & marked counts", "Answered + marked-for-review questions are evaluated.")}
          {chk("showResult", "Show result", "Students can see their score after submitting.")}
          {chk("showSolutions", "Show solutions", "Result page shows correct answers and solutions.")}
          {chk("published", "Published", "Visible to students. The server rejects publishing tests with unkeyed questions.")}
        </div>
        <label className="adm-field adm-inline"><span>Marking preset</span>
          <select value="" onChange={(e) => { const k = e.target.value; if (k && confirm(`Apply "${PRESETS[k].label}" to all ${tot.questions} questions?`)) setT(applyPreset(t, k)); }}>
            <option value="">Apply a preset...</option>{Object.entries(PRESETS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
          </select><small>Overwrites marks / negative marks / partial marking of existing questions by type.</small></label>
      </section>

      <div className="adm-row">
        <h2>Sections &amp; questions</h2><span className="adm-spacer" />
        <label className="adm-check"><input type="checkbox" checked={flagOnly} onChange={(e) => setFlagOnly(e.target.checked)} /><span>Show only flagged</span></label>
        <button className="adm-btn" onClick={() => upd((d) => { d.sections.push({ id: nid(), name: `Section ${d.sections.length + 1}`, order: 0, durationMin: null, maxAttempted: null, questions: [] } as AdminSection); })}>+ Add section</button>
      </div>
      <div className="adm-split">
        <div>
          {(() => {
            let n = 0;
            return t.sections.map((s, si) => (
              <section className="adm-card" key={s.id}>
                <div className="adm-row adm-sechead">
                  <input aria-label="Section name" className="adm-secname" value={s.name} onChange={(e) => upd((d) => { d.sections[si].name = e.target.value; })} />
                  <label>Attempt any <input type="number" min={1} size={3} placeholder="all" value={s.maxAttempted ?? ""} onChange={(e) => upd((d) => { d.sections[si].maxAttempted = numOrNull(e.target.value); })} /></label>
                  {t.sectionTimed && <label>Minutes <input type="number" min={1} value={s.durationMin ?? ""} onChange={(e) => upd((d) => { d.sections[si].durationMin = numOrNull(e.target.value); })} /></label>}
                  <span className="adm-spacer" />
                  <Bulk onApply={(m, g) => upd((d) => d.sections[si].questions.forEach((q) => { if (m != null) q.marks = Math.abs(m); if (g != null) q.negMarks = Math.abs(g); }))} />
                  <button className="adm-btn adm-sm" aria-label="Move section up" onClick={() => upd((d) => move(d.sections, si, -1))}>&uarr;</button>
                  <button className="adm-btn adm-sm" aria-label="Move section down" onClick={() => upd((d) => move(d.sections, si, 1))}>&darr;</button>
                  <button className="adm-btn adm-sm adm-danger" onClick={() => confirm(`Delete section "${s.name}" and its ${s.questions.length} questions?`) && upd((d) => { d.sections.splice(si, 1); })}>Delete</button>
                </div>
                <ol className="adm-qlist" start={n + 1}>
                  {s.questions.map((q, qi) => {
                    const num = ++n;
                    if (flagOnly && !isFlagged(q)) return null;
                    return (
                      <li key={q.id} value={num} className={(q.id === sel ? "adm-sel " : "") + (isUnkeyed(q) ? "adm-unkeyed" : "")}>
                        <button className="adm-qmain" onClick={() => setSel(q.id)}>
                          <b>{num}</b> <span className="adm-badge">{q.type}</span> <span className="adm-topic">{q.topic}</span>
                          <span className="adm-qtext">{q.text.split("\n").find((l) => l.trim())?.slice(0, 90) ?? "(empty)"}</span>
                          <span className="adm-marks">+{formatMarks(q.marks)} / &minus;{formatMarks(q.negMarks)}</span>
                          {q.needsFigure && <span className="adm-badge adm-bad">Figure missing</span>}
                          {q.answerSource === "AI_SOLVED" && <span className="adm-badge adm-bad">AI answer</span>}
                          {isUnkeyed(q) && <span className="adm-badge adm-bad">No key</span>}
                        </button>
                        <span className="adm-acts">
                          <button className="adm-btn adm-sm" aria-label="Move question up" onClick={() => upd((d) => move(d.sections[si].questions, qi, -1))}>&uarr;</button>
                          <button className="adm-btn adm-sm" aria-label="Move question down" onClick={() => upd((d) => move(d.sections[si].questions, qi, 1))}>&darr;</button>
                          <button className="adm-btn adm-sm" aria-label="Duplicate question" onClick={() => upd((d) => { d.sections[si].questions.splice(qi + 1, 0, { ...structuredClone(q), id: nid() }); })}>Dup</button>
                          <select aria-label="Move to section" value="" onChange={(e) => { const to = Number(e.target.value); upd((d) => { const [m] = d.sections[si].questions.splice(qi, 1); d.sections[to].questions.push(m); }); }}>
                            <option value="">Move to...</option>{t.sections.map((x, k) => k !== si && <option key={x.id} value={k}>{x.name}</option>)}
                          </select>
                          <button className="adm-btn adm-sm adm-danger" aria-label="Delete question" onClick={() => confirm(`Delete question ${num}?`) && upd((d) => { d.sections[si].questions.splice(qi, 1); })}>&times;</button>
                        </span>
                      </li>
                    );
                  })}
                </ol>
                <button className="adm-btn adm-sm" onClick={() => addQ(si)}>+ Add question</button>
              </section>
            ));
          })()}
          {t.sections.length === 0 && <p>No sections yet.</p>}
        </div>
        <aside className="adm-side">
          {selQ ? <QEditor key={selQ.id} q={selQ} n={selNo} onChange={(p) => patchQ(selQ!.id, p)} /> : <p className="adm-hint">Select a question to edit it.</p>}
        </aside>
      </div>
    </>
  );
}
