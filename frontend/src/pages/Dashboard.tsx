import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import type { AttemptSummary, TestSummary } from "@tm/shared";
import { formatMarks } from "@tm/shared";
import { api } from "../api/client.ts";
import { useAuth } from "../api/auth.tsx";
import "./pages.css";

const fmtDate = (s: string) => new Date(s).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
const fmtDur = (a: AttemptSummary) => {
  if (!a.submittedAt) return "—";
  const m = Math.round((+new Date(a.submittedAt) - +new Date(a.startedAt)) / 60000);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
};

function Spark({ pts }: { pts: number[] }) {
  const step = 200 / (pts.length - 1);
  const xy = pts.map((p, i) => `${(i * step + 5).toFixed(1)},${(45 - (Math.max(0, p) / 100) * 40).toFixed(1)}`);
  return (
    <svg className="pg-spark" viewBox="0 0 210 50" preserveAspectRatio="none" role="img" aria-label="Recent scores">
      <polyline points={xy.join(" ")} fill="none" stroke="#147eb3" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      {xy.map((p, i) => <circle key={i} cx={p.split(",")[0]} cy={p.split(",")[1]} r="2.5" fill="#147eb3"><title>{Math.round(pts[i])}%</title></circle>)}
    </svg>
  );
}

export default function Dashboard() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [notice] = useState((loc.state as { message?: string } | null)?.message);
  const [tests, setTests] = useState<TestSummary[]>();
  const [attempts, setAttempts] = useState<AttemptSummary[]>();
  const [err, setErr] = useState("");

  useEffect(() => {
    if (notice) nav(loc.pathname, { replace: true, state: null }); // show once
    Promise.all([api<TestSummary[]>("/tests"), api<AttemptSummary[]>("/attempts")])
      .then(([t, a]) => { setTests(t); setAttempts(a); })
      .catch((e) => setErr(e.message));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const inProgress = new Set(attempts?.filter((a) => a.status === "IN_PROGRESS").map((a) => a.testId));
  const scores = (attempts ?? [])
    .filter((a) => a.status === "SUBMITTED" && a.score != null && a.totalMarks > 0)
    .sort((a, b) => +new Date(a.submittedAt ?? a.startedAt) - +new Date(b.submittedAt ?? b.startedAt))
    .slice(-10).map((a) => (a.score! / a.totalMarks) * 100);

  return (
    <div className="pg-page">
      <header className="pg-top">
        <b>TestMaster</b>
        <span>Hi, {user?.name}</span>
        {user?.role === "ADMIN" && <Link to="/admin">Admin</Link>}
        <button onClick={logout}>Logout</button>
      </header>
      <main className="pg-wrap">
        {notice && <div className="pg-notice">{notice}</div>}
        {err && <div className="pg-err">{err}</div>}

        <h2>Available tests</h2>
        {tests && !tests.length && <div className="pg-card pg-muted">No tests are available right now. Check back soon!</div>}
        <div className="pg-grid">
          {tests?.map((t) => {
            const used = t.myAttempts ?? 0;
            const full = t.maxAttempts != null && used >= t.maxAttempts && !inProgress.has(t.id);
            return (
              <div className="pg-card" key={t.id}>
                <h3>{t.title}</h3>
                {t.description && <div className="pg-muted">{t.description}</div>}
                <div>{t.tags.map((x) => <span className="pg-tag" key={x}>{x}</span>)}</div>
                <div className="pg-meta">
                  <span>{t.durationMin} min</span><span>{t.questionCount} questions</span><span>{formatMarks(t.totalMarks)} marks</span>
                  <span>Attempts: {used}{t.maxAttempts != null ? ` / ${t.maxAttempts}` : ""}</span>
                </div>
                {t.availableUntil && <div className="pg-muted">Available until {fmtDate(t.availableUntil)}</div>}
                <button className="pg-btn" style={{ marginTop: "auto" }} disabled={full} onClick={() => nav(`/test/${t.id}`)}>
                  {full ? "No attempts left" : inProgress.has(t.id) ? "Resume test" : "Start test"}
                </button>
              </div>
            );
          })}
        </div>

        <h2>My attempts</h2>
        {attempts && !attempts.length && <div className="pg-card pg-muted">No attempts yet. Pick a test above and give it a go!</div>}
        {scores.length >= 2 && (
          <div className="pg-card">
            <div className="pg-muted">Your last {scores.length} scores (%)</div>
            <Spark pts={scores} />
          </div>
        )}
        {!!attempts?.length && (
          <div className="pg-scroll">
            <table className="pg-table">
              <thead><tr><th>Test</th><th>Date</th><th>Status</th><th>Score</th><th>Time</th><th /></tr></thead>
              <tbody>
                {attempts.map((a) => (
                  <tr key={a.id}>
                    <td>{a.testTitle}</td>
                    <td>{fmtDate(a.startedAt)}</td>
                    <td>{a.status === "IN_PROGRESS" ? "In progress" : "Submitted"}</td>
                    <td>{a.score != null ? `${formatMarks(a.score)} / ${formatMarks(a.totalMarks)}` : "—"}</td>
                    <td>{fmtDur(a)}</td>
                    <td>{a.status === "IN_PROGRESS"
                      ? <Link to={`/attempt/${a.id}`}>Resume</Link>
                      : <Link to={`/attempt/${a.id}/result`}>View result</Link>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}
