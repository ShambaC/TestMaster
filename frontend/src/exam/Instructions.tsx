import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import type { TestDetail } from "@tm/shared";
import { api } from "../api/client.ts";
import { useAuth } from "../api/auth.tsx";
import { Markdown } from "../components/Markdown.tsx";
import { Alert, GeneralInstructions } from "./Modals.tsx";
import { Silhouette } from "./Shapes.tsx";
import "./exam.css";


export default function Instructions() {
  const { testId } = useParams();
  const { user } = useAuth();
  const nav = useNavigate();
  const [test, setTest] = useState<TestDetail | null>(null);
  const [page, setPage] = useState(1);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    api<TestDetail>(`/tests/${testId}`).then(setTest, (e) => setErr(e.message));
  }, [testId]);

  const begin = async () => {
    setBusy(true);
    try {
      const { attemptId } = await api<{ attemptId: string }>(`/tests/${testId}/attempts`, { method: "POST" });
      nav(`/attempt/${attemptId}`, { replace: true });
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  const timed = !!test?.sectionTimed;
  return (
    <div className="tcs-root tcs-ins" onContextMenu={(e) => e.preventDefault()}>
      <div className="tcs-banner"><b>{test?.title}</b><small>Online Practice Examination</small></div>
      <div className="tcs-ins-main">
        <div className="tcs-ins-left">
          <div className="tcs-ins-head">{page === 1 ? "Instructions" : "Other Important Instructions"}</div>
          <div className="tcs-ins-body">
            {test && page === 1 && <GeneralInstructions durationMin={test.durationMin} sectionTimed={timed} markedCounts={test.markedAnsweredCounts} />}
            {test && page === 2 && (
              <>
                <Markdown className="tcs-qtext">{test.instructions}</Markdown>
                <table className="tcs-summary">
                  <thead><tr><th>Section</th><th>Questions</th>{timed && <th>Duration</th>}</tr></thead>
                  <tbody>
                    {test.sections.map((s) => (
                      <tr key={s.name}>
                        <td>{s.name}</td>
                        <td>{s.maxAttempted != null ? `${s.questionCount} (attempt any ${s.maxAttempted})` : s.questionCount}</td>
                        {timed && <td>{s.durationMin != null ? `${s.durationMin} min` : "-"}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <label className="tcs-declare">
                  <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                  <span>
                    I have read and understood the instructions. All computer hardware allotted to me are in proper working condition. I declare that I am not in
                    possession of / not wearing / not carrying any prohibited gadget like mobile phone, bluetooth devices etc. /any prohibited material with me into
                    the Examination Hall. I agree that in case of not adhering to the instructions, I shall be liable to be debarred from this Test and/or to
                    disciplinary action, which may include ban from future Tests / Examinations
                  </span>
                </label>
              </>
            )}
          </div>
          <div className="tcs-ins-foot">
            {page === 1 ? (
              <button className="tcs-btn tcs-right" disabled={!test} onClick={() => setPage(2)}>Next &gt;</button>
            ) : (
              <>
                <button className="tcs-btn" onClick={() => setPage(1)}>&lt; Previous</button>
                <button className="tcs-btn tcs-btn-blue tcs-center-btn" disabled={!agree || busy} onClick={begin}>I am ready to begin</button>
              </>
            )}
          </div>
        </div>
        <div className="tcs-ins-profile">
          <Silhouette />
          <div className="tcs-ins-name">{user?.name ?? ""}</div>
        </div>
      </div>
      <div className="tcs-footer">TestMaster</div>
      {err && <Alert msg={err} onClose={() => (test ? setErr("") : nav("/", { replace: true }))} />}
    </div>
  );
}
