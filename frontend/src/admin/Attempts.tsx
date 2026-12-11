import { useState } from "react";
import { Link } from "react-router-dom";
import type { AttemptSummary, TestSummary } from "@tm/shared";
import { formatMarks } from "@tm/shared";
import { useApi } from "./useApi.ts";

const when = (s: string | null) => (s ? new Date(s).toLocaleString() : "—");

export default function Attempts() {
  const [testId, setTestId] = useState("");
  const tests = useApi<TestSummary[]>("/admin/tests");
  const { data, err } = useApi<AttemptSummary[]>("/admin/attempts?testId=" + encodeURIComponent(testId));
  return (
    <>
      <div className="adm-row"><h1>Attempts</h1><span className="adm-spacer" />
        <label>Test <select value={testId} onChange={(e) => setTestId(e.target.value)}>
          <option value="">All tests</option>{tests.data?.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
        </select></label></div>
      {err && <p className="adm-err" role="alert">{err}</p>}
      <div className="adm-card adm-scroll">
        <table className="adm-table">
          <thead><tr><th>User</th><th>Test</th><th>Status</th><th>Started</th><th>Submitted</th><th>Score</th><th /></tr></thead>
          <tbody>
            {data?.map((a) => (
              <tr key={a.id}><td>{a.userName}</td><td>{a.testTitle}</td><td>{a.status === "SUBMITTED" ? "Submitted" : "In progress"}</td>
                <td>{when(a.startedAt)}</td><td>{when(a.submittedAt)}</td>
                <td>{a.score == null ? "—" : formatMarks(a.score)} / {formatMarks(a.totalMarks)}</td>
                <td><Link to={`/attempt/${a.id}/result`}>Result</Link></td></tr>
            ))}
            {data?.length === 0 && <tr><td colSpan={7}>No attempts.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
