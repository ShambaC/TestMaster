import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { AttemptResult, NatRange, TestSummary } from "@tm/shared";
import { formatMarks } from "@tm/shared";
import { api, ApiError } from "../api/client.ts";
import { Markdown } from "../components/Markdown.tsx";
import "./pages.css";

const hms = (s: number) => {
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return `${h ? h + "h " : ""}${m || h ? m + "m " : ""}${s % 60}s`;
};
const FILTERS = ["All", "Correct", "Wrong", "Unattempted", "Marked"] as const;

export default function Result() {
  const { attemptId } = useParams();
  const [data, setData] = useState<AttemptResult>();
  const [err, setErr] = useState<{ status: number; msg: string }>();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
  const [canRetake, setCanRetake] = useState(false);

  useEffect(() => {
    api<AttemptResult>(`/attempts/${attemptId}/result`).then((d) => {
      setData(d);
      api<TestSummary[]>("/tests").then((ts) => {
        const t = ts.find((x) => x.id === d.attempt.testId);
        setCanRetake(!!t && (t.maxAttempts == null || (t.myAttempts ?? 0) < t.maxAttempts));
      }).catch(() => {});
    }).catch((e: ApiError) => setErr({ status: e.status, msg: e.message }));
  }, [attemptId]);

  const back = <Link className="pg-btn pg-alt" to="/">Back to dashboard</Link>;
  if (err) return (
    <div className="pg-wrap">
      <div className="pg-card">
        {err.status === 403 ? "Results for this test are hidden by the admin."
          : err.status === 409 ? <>This attempt is still in progress. <Link to={`/attempt/${attemptId}`}>Resume it</Link></>
          : err.msg}
        <div className="pg-row">{back}</div>
      </div>
    </div>
  );
  if (!data) return <div className="pg-wrap pg-muted">Loading…</div>;

  const { result: r, attempt, showSolutions } = data;
  const attempted = r.correct + r.wrong;
  const pct = r.maxScore ? (r.score / r.maxScore) * 100 : 0;

  const topics: Record<string, { att: number; cor: number; score: number }> = {};
  const qs = data.sections.flatMap((s, si) => s.questions.map((q, qi) => ({ q, s, n: qi + 1, si })));
  for (const { q } of qs) {
    const qr = r.questions[q.id];
    if (!q.topic || !qr) continue;
    const t = (topics[q.topic] ??= { att: 0, cor: 0, score: 0 });
    if (qr.evaluated) t.att++;
    if (qr.correct) t.cor++;
    t.score += qr.score;
  }

  const kind = (id: string) => {
    const qr = r.questions[id];
    return !qr?.evaluated ? "Unattempted" : qr.correct ? "Correct" : "Wrong";
  };
  const shown = qs.filter(({ q }) =>
    filter === "All" ? true
    : filter === "Marked" ? q.response?.status === "marked" || q.response?.status === "answered_marked"
    : kind(q.id) === filter);

  return (
    <div className="pg-wrap">
      <h2 style={{ marginTop: 0 }}>{attempt.testTitle}</h2>
      <div className="pg-card">
        <div><span className="pg-big">{formatMarks(r.score)}</span> <span className="pg-muted">/ {formatMarks(r.maxScore)} &nbsp; ({pct.toFixed(1)}%)</span></div>
        <div className="pg-stats">
          <div><b>{r.correct}</b>Correct</div>
          <div><b>{r.wrong}</b>Wrong</div>
          <div><b>{r.unattempted}</b>Unattempted</div>
          <div><b>{attempted ? Math.round((r.correct / attempted) * 100) : 0}%</b>Accuracy</div>
          <div><b>{hms(data.timeTakenSec)}</b>Time taken</div>
        </div>
        <div className="pg-row">
          {back}
          {canRetake && <Link className="pg-btn" to={`/test/${attempt.testId}`}>Retake</Link>}
        </div>
      </div>

      <h2>Sections</h2>
      <div className="pg-scroll"><table className="pg-table">
        <thead><tr><th>Section</th><th>Score</th><th>Max</th><th>Correct</th><th>Wrong</th><th>Unattempted</th></tr></thead>
        <tbody>{r.sections.map((s) => (
          <tr key={s.sectionId}><td>{s.name}</td><td>{formatMarks(s.score)}</td><td>{formatMarks(s.maxScore)}</td><td>{s.correct}</td><td>{s.wrong}</td><td>{s.unattempted}</td></tr>
        ))}</tbody>
      </table></div>

      {!!Object.keys(topics).length && <>
        <h2>Topics</h2>
        <div className="pg-scroll"><table className="pg-table">
          <thead><tr><th>Topic</th><th>Attempted</th><th>Correct</th><th>Score</th></tr></thead>
          <tbody>{Object.entries(topics).map(([k, t]) => (
            <tr key={k}><td>{k}</td><td>{t.att}</td><td>{t.cor}</td><td>{formatMarks(t.score)}</td></tr>
          ))}</tbody>
        </table></div>
      </>}

      <h2>Question review</h2>
      <div className="pg-chips">
        {FILTERS.map((f) => <button key={f} className={"pg-chip" + (f === filter ? " pg-on" : "")} onClick={() => setFilter(f)}>{f}</button>)}
      </div>
      {!shown.length && <div className="pg-card pg-muted">No questions in this filter.</div>}
      {shown.map(({ q, s, n, si }) => {
        const k = kind(q.id);
        const qr = r.questions[q.id];
        const mine = q.response?.answer ?? null;
        const mineArr = Array.isArray(mine) ? mine : mine ? [mine] : [];
        const corr = Array.isArray(q.correct) ? q.correct : [];
        const nat = q.correct && !Array.isArray(q.correct) ? (q.correct as NatRange) : null;
        return (
          <div className="pg-card" key={q.id}>
            <div className="pg-qhead">
              <b>Q{si + 1}.{n}</b><span>{s.name}</span><span>{q.type}</span>
              <span>+{formatMarks(q.marks)} / −{formatMarks(q.negMarks)}</span>
              <span className={"pg-st " + (k === "Correct" ? "correct" : k === "Wrong" ? "wrong" : "none")}>{k}</span>
              <span>Score: {formatMarks(qr?.score ?? 0)}</span>
              <span>{hms(q.response?.timeSpent ?? 0)}</span>
            </div>
            <Markdown>{q.text}</Markdown>
            {q.type === "NAT" ? (
              <div className="pg-nat">
                Your answer: <b>{mine || "—"}</b>
                {showSolutions && nat && <><br />Correct: <b>{nat.min === nat.max ? nat.min : `${nat.min}–${nat.max}`}</b></>}
              </div>
            ) : q.options.map((o) => {
              const sel = mineArr.includes(o.id);
              const cls = showSolutions && corr.includes(o.id) ? " pg-ok" : showSolutions && sel ? " pg-bad" : sel ? " pg-sel" : "";
              return <div key={o.id} className={"pg-opt" + cls}><b>{o.id}.</b><Markdown>{o.text}</Markdown>{sel && <span className="pg-muted">(your choice)</span>}</div>;
            })}
            {showSolutions && q.solution && (
              <details className="pg-sol"><summary>Solution</summary><Markdown>{q.solution}</Markdown></details>
            )}
          </div>
        );
      })}
    </div>
  );
}
