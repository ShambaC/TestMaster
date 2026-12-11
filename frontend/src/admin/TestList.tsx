import { Link, useNavigate } from "react-router-dom";
import type { AdminTest, TestSummary } from "@tm/shared";
import { formatMarks } from "@tm/shared";
import { api } from "../api/client.ts";
import { useApi } from "./useApi.ts";

export default function TestList() {
  const { data, err, setErr, reload } = useApi<(TestSummary & { updatedAt?: string })[]>("/admin/tests");
  const nav = useNavigate();
  const run = (p: Promise<unknown>) => p.then(reload).catch((e: Error) => setErr(e.message));
  const create = () =>
    api<AdminTest>("/admin/tests", { method: "POST", body: { title: "Untitled test" } })
      .then((t) => nav(`/admin/tests/${t.id}`)).catch((e: Error) => setErr(e.message));

  return (
    <>
      <div className="adm-row"><h1>Tests</h1><span className="adm-spacer" /><button className="adm-btn adm-primary" onClick={create}>New test</button></div>
      {err && <p className="adm-err" role="alert">{err}</p>}
      <div className="adm-card adm-scroll">
        <table className="adm-table">
          <thead><tr><th>Title</th><th>Status</th><th>Questions</th><th>Marks</th><th>Duration</th><th>Tags</th><th>Updated</th><th>Actions</th></tr></thead>
          <tbody>
            {data?.map((t) => (
              <tr key={t.id}>
                <td><Link to={`/admin/tests/${t.id}`}>{t.title}</Link></td>
                <td><span className={"adm-badge " + (t.published ? "adm-ok" : "")}>{t.published ? "Published" : "Draft"}</span></td>
                <td>{t.questionCount}</td><td>{formatMarks(t.totalMarks)}</td><td>{t.durationMin} min</td>
                <td>{t.tags.join(", ")}</td>
                <td>{t.updatedAt ? new Date(t.updatedAt).toLocaleString() : ""}</td>
                <td className="adm-acts">
                  <Link className="adm-btn adm-sm" to={`/admin/tests/${t.id}`}>Edit</Link>
                  <button className="adm-btn adm-sm" onClick={() => run(api(`/admin/tests/${t.id}/duplicate`, { method: "POST", body: {} }))}>Duplicate</button>
                  <a className="adm-btn adm-sm" href={`/test/${t.id}`} target="_blank" rel="noreferrer">Preview</a>
                  <button className="adm-btn adm-sm adm-danger" onClick={() => confirm(`Delete "${t.title}" and all its attempts?`) && run(api(`/admin/tests/${t.id}`, { method: "DELETE" }))}>Delete</button>
                </td>
              </tr>
            ))}
            {data?.length === 0 && <tr><td colSpan={8}>No tests yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
