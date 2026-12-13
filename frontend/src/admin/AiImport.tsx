import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { AiImportParams, AiJob, AiSettings } from "@tm/shared";
import { api } from "../api/client.ts";
import { useApi } from "./useApi.ts";

export default function AiImport() {
  const settings = useApi<AiSettings>("/admin/settings");
  const jobs = useApi<AiJob[]>("/admin/ai/jobs");
  const [p, setP] = useState<AiImportParams>({ mode: "FULL" });
  const [files, setFiles] = useState<File[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const fileEl = useRef<HTMLInputElement>(null);
  const set = (k: keyof AiImportParams, v: string) => setP((o) => ({ ...o, [k]: v }));

  const s = settings.data;
  // local servers (Ollama, LM Studio) need no key; same rule as the server
  const noKey = s && !s[s.provider].hasKey && !(s.provider === "openai" && /^https?:\/\/(localhost|127\.0\.0\.1)/.test(s.openai.baseUrl));
  const active = jobs.data?.some((j) => j.status === "PENDING" || j.status === "RUNNING");
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(jobs.reload, 4000);
    return () => clearTimeout(t);
  }, [active, jobs.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (p.mode === "WEB") {
      setBusy(true); setErr("");
      try {
        const body = Object.fromEntries(Object.entries({ mode: "WEB", prompt: p.prompt, questionCount: p.questionCount, durationMin: p.durationMin, title: p.title }).filter(([, v]) => v !== undefined && v !== ""));
        await api("/admin/ai/generate", { method: "POST", body });
        jobs.reload();
      } catch (x) { setErr((x as Error).message); }
      return setBusy(false);
    }
    if (!files.length) return setErr("Choose at least one file.");
    const fd = new FormData();
    files.forEach((f) => fd.append("files", f));
    for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== "" && (p.mode === "TOPIC" || (k !== "topics" && k !== "questionCount"))) fd.append(k, String(v));
    setBusy(true); setErr("");
    try {
      await api("/admin/ai/import", { method: "POST", body: fd });
      setFiles([]); if (fileEl.current) fileEl.current.value = "";
      jobs.reload();
    } catch (x) { setErr((x as Error).message); }
    setBusy(false);
  };

  return (
    <>
      <h1>AI Import</h1>
      {noKey && <p className="adm-warn">No API key set for {s!.provider === "anthropic" ? "Anthropic Claude" : "the OpenAI-compatible provider"}. <Link to="/admin/settings">Add one in Settings</Link>.</p>}
      <form className="adm-card adm-form" onSubmit={submit}>
        <p className="adm-hint"><b>FULL</b>: copy the whole paper as a full test. <b>TOPIC</b>: build a short test on chosen topics from the paper.
          <b> WEB</b>: no files; the AI searches the internet for questions matching your request (needs Anthropic Claude, an OpenAI search model, or OpenRouter).
          Imports land as unpublished drafts; check flagged questions before publishing.
          Figures (diagrams, graphs, circuits, structures) are cropped from the pages automatically; only ones the AI could not crop are flagged for you to upload.</p>
        <div className="adm-grid">
          <label className="adm-field"><span>Mode</span>
            <select value={p.mode} onChange={(e) => set("mode", e.target.value)}><option value="FULL">FULL - whole paper</option><option value="TOPIC">TOPIC - selected topics</option><option value="WEB">WEB - generate from the internet</option></select></label>
          <label className="adm-field"><span>Title</span><input value={p.title ?? ""} onChange={(e) => set("title", e.target.value)} /></label>
          {p.mode === "WEB" && <label className="adm-field"><span>Question count</span><input type="number" min={1} max={100} value={p.questionCount ?? ""} onChange={(e) => set("questionCount", e.target.value)} placeholder="15" /></label>}
          {p.mode === "TOPIC" && <>
            <label className="adm-field"><span>Topics</span><input value={p.topics ?? ""} onChange={(e) => set("topics", e.target.value)} placeholder="comma separated" /></label>
            <label className="adm-field"><span>Question count</span><input type="number" min={1} value={p.questionCount ?? ""} onChange={(e) => set("questionCount", e.target.value)} /></label></>}
          <label className="adm-field"><span>Duration (min)</span><input type="number" min={1} value={p.durationMin ?? ""} onChange={(e) => set("durationMin", e.target.value)} /></label>
        </div>
        {p.mode === "WEB" ? (
          <label className="adm-field"><span>What paper should the AI make?</span>
            <textarea rows={4} required minLength={3} value={p.prompt ?? ""} onChange={(e) => set("prompt", e.target.value)}
              placeholder="e.g. GATE CS previous-year questions on graph algorithms and operating systems, moderate difficulty, mix of MCQ, MSQ and NAT, GATE marking" /></label>
        ) : <>
          <label className="adm-field"><span>Notes for the AI</span>
            <textarea rows={3} value={p.notes ?? ""} onChange={(e) => set("notes", e.target.value)} placeholder="Marking scheme, where the answer key is..." /></label>
          <label className="adm-field"><span>Files (PDF, PNG, JPG, WebP)</span>
            <input ref={fileEl} type="file" multiple accept=".pdf,image/png,image/jpeg,image/webp" onChange={(e) => setFiles([...(e.target.files ?? [])])} /></label>
        </>}
        {err && <p className="adm-err" role="alert">{err}</p>}
        <div><button className="adm-btn adm-primary" disabled={busy}>{busy ? "Starting..." : p.mode === "WEB" ? "Generate paper" : "Start import"}</button></div>
      </form>
      <h2>Jobs</h2>
      {jobs.err && <p className="adm-err" role="alert">{jobs.err}</p>}
      <div className="adm-card adm-scroll">
        <table className="adm-table">
          <thead><tr><th>Created</th><th>Mode</th><th>Title / files</th><th>Status</th><th>Result</th></tr></thead>
          <tbody>
            {jobs.data?.map((j) => (
              <tr key={j.id}><td>{new Date(j.createdAt).toLocaleString()}</td><td>{j.mode}</td>
                <td>{j.params.title || (j.mode === "WEB" ? j.params.prompt : j.params.fileNames.join(", "))}</td>
                <td><span className={"adm-badge " + (j.status === "DONE" ? "adm-ok" : j.status === "FAILED" ? "adm-bad" : "")}>{j.status}</span>
                  {j.status === "RUNNING" && j.progress && <div className="adm-hint">{j.progress}</div>}</td>
                <td>{j.status === "DONE" && j.testId ? <Link to={`/admin/tests/${j.testId}`}>Review test</Link> : j.status === "FAILED" ? <span className="adm-err">{j.error}</span> : ""}</td></tr>
            ))}
            {jobs.data?.length === 0 && <tr><td colSpan={5}>No imports yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
