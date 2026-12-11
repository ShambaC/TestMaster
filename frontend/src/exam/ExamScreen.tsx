import { useEffect, useReducer, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { formatMarks, nextStatus, type Answer, type AttemptView, type ExamQuestion, type ExamSection, type Response as QResponse, type Responses } from "@tm/shared";
import { api, ApiError } from "../api/client.ts";
import { Calculator } from "./Calculator.tsx";
import { Alert, GeneralInstructions, Modal, QuestionPaper, Summary } from "./Modals.tsx";
import { Palette } from "./Palette.tsx";
import { QuestionView } from "./QuestionView.tsx";
import { InfoPop, countStatuses } from "./Shapes.tsx";
import "./exam.css";

const BLANK: QResponse = { answer: null, status: "not_visited", timeSpent: 0 };

const mmss = (ms: number) => {
  const t = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};
const isOpen = (s: ExamSection, t: number) => (!s.opensAt || Date.parse(s.opensAt) <= t) && (!s.closesAt || t < Date.parse(s.closesAt));
// A NAT draft of just "-" or "." is no answer.
const cleanAnswer = (q: ExamQuestion, a: Answer): Answer => (q.type === "NAT" && typeof a === "string" && !/\d/.test(a) ? null : a);

export default function ExamScreen() {
  const { attemptId: id } = useParams();
  const nav = useNavigate();
  const [view, setView] = useState<AttemptView | null>(null);
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  const resp = useRef<Responses>({}); // local, optimistic
  const confirmed = useRef<Responses>({}); // last acknowledged by the server (422 reverts to this)
  const dirty = useRef(new Set<string>()); // question ids waiting for a PUT (also the retry queue)
  const queue = useRef(Promise.resolve()); // serializes PUTs
  const spent = useRef<Record<string, number>>({});
  const lastTick = useRef(Date.now());
  const skew = useRef(0);
  const finishing = useRef(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [cur, setCur] = useState({ s: 0, q: 0 });
  const [draft, setDraft] = useState<Answer>(null);
  const [, setNow] = useState(0);
  const [net, setNet] = useState<"" | "saving" | "offline">("");
  const [modal, setModal] = useState<"" | "instructions" | "paper" | "summary">("");
  const [alert, setAlert] = useState("");
  const [fatal, setFatal] = useState("");
  const [calc, setCalc] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const serverNow = () => Date.now() + skew.current;
  const curQ = (v = view) => v?.sections[cur.s]?.questions[cur.q];

  const leave = (v: AttemptView) => {
    finishing.current = true;
    if (v.test.showResult) nav(`/attempt/${id}/result`, { replace: true });
    else nav("/", { replace: true, state: { message: "Your responses have been submitted." } });
  };

  const load = async (first = false) => {
    const v = await api<AttemptView>(`/attempts/${id}`);
    if (v.status === "SUBMITTED") return leave(v);
    skew.current = Date.parse(v.serverNow) - Date.now();
    resp.current = { ...v.responses };
    confirmed.current = { ...v.responses };
    dirty.current.clear();
    spent.current = Object.fromEntries(Object.entries(v.responses).map(([k, r]) => [k, r.timeSpent]));
    setView(v);
    if (first) visit(v.test.sectionTimed ? Math.max(0, v.sections.findIndex((s) => isOpen(s, serverNow()))) : 0, 0, v);
  };

  const flush = () =>
    (queue.current = queue.current.then(async () => {
      for (const qid of [...dirty.current]) {
        const sent = resp.current[qid] ?? BLANK;
        const body: QResponse = { ...sent, timeSpent: Math.round(spent.current[qid] ?? 0) };
        setNet("saving");
        try {
          await api(`/attempts/${id}/responses/${qid}`, { method: "PUT", body });
          confirmed.current[qid] = body;
          if (resp.current[qid] === sent || !resp.current[qid]) dirty.current.delete(qid);
        } catch (e) {
          if (e instanceof ApiError && e.status === 409) {
            // time over or section closed: the server decides what happens next
            dirty.current.clear();
            setNet("");
            await load().catch(() => {});
            return;
          }
          if (e instanceof ApiError && e.status < 500) {
            dirty.current.delete(qid);
            resp.current = { ...resp.current, [qid]: confirmed.current[qid] ?? BLANK };
            rerender();
            setAlert(e.message);
            continue;
          }
          setNet("offline"); // kept in `dirty`, retried on the next action and every 10s
          return;
        }
      }
      setNet("");
    }));

  const put = (qid: string, r: QResponse) => {
    resp.current = { ...resp.current, [qid]: r };
    dirty.current.add(qid);
    rerender();
    flush();
  };

  const accrue = () => {
    const t = Date.now();
    const q = curQ();
    if (q) spent.current[q.id] = (spent.current[q.id] ?? 0) + (t - lastTick.current) / 1000;
    lastTick.current = t;
  };

  /** Open a question. Any unsaved draft of the current one is discarded (verified iON behaviour). */
  const visit = (s: number, q: number, v = view!) => {
    accrue();
    const old = curQ(v);
    // time spent on the question we leave is sent with one PUT (never to a closed section)
    if (old && resp.current[old.id] && (!v.test.sectionTimed || isOpen(v.sections[cur.s], serverNow())) &&
        Math.round(spent.current[old.id] ?? 0) !== confirmed.current[old.id]?.timeSpent) dirty.current.add(old.id);
    const qq = v.sections[s].questions[q];
    const r = resp.current[qq.id] ?? BLANK;
    setCur({ s, q });
    setDraft(r.answer);
    const n = nextStatus(r.status, "visit", r.answer);
    if (n.status !== r.status) put(qq.id, { ...r, ...n });
    else if (dirty.current.size) flush();
    bodyRef.current?.scrollTo(0, 0);
  };

  const goNext = () => {
    const v = view!;
    if (cur.q + 1 < v.sections[cur.s].questions.length) visit(cur.s, cur.q + 1);
    else if (v.test.sectionTimed) visit(cur.s, 0); // next section is not open yet: wrap inside this one
    else visit((cur.s + 1) % v.sections.length, 0);
  };

  const commit = (a: "save" | "mark" | "clear") => {
    const q = curQ()!;
    const r = resp.current[q.id] ?? BLANK;
    put(q.id, { ...r, ...nextStatus(r.status, a, a === "clear" ? null : cleanAnswer(q, draft)) });
    if (a === "clear") setDraft(null);
    else goNext();
  };

  const finish = async () => {
    if (finishing.current || !view) return;
    finishing.current = true;
    setModal("");
    await flush();
    try {
      if (dirty.current.size) throw new Error("offline");
      await api(`/attempts/${id}/submit`, { method: "POST" });
      leave(view);
    } catch (e) {
      if (e instanceof ApiError && e.status < 500) {
        finishing.current = false; // e.g. 409: reload and let the attempt status decide
        await load().catch(() => {});
      } else {
        setNet("offline");
        setTimeout(() => (finishing.current = false), 10000);
      }
    }
  };

  const tick = () => {
    if (!view || finishing.current) return;
    accrue();
    setNow(Date.now());
    const t = serverNow();
    if (t >= Date.parse(view.deadline)) return void finish();
    if (view.test.sectionTimed) {
      const open = view.sections.findIndex((s) => isOpen(s, t));
      const lastClose = view.sections.at(-1)?.closesAt;
      if (open === -1 && lastClose && t >= Date.parse(lastClose)) return void finish();
      if (open > cur.s) visit(open, 0);
    }
  };

  // intervals call the latest closures
  const fns = useRef({ tick, retry: () => {} });
  fns.current = { tick, retry: () => { if (dirty.current.size && !finishing.current) flush(); } };
  useEffect(() => {
    load(true).catch((e) => setFatal(e.message));
    const a = setInterval(() => fns.current.tick(), 1000);
    const b = setInterval(() => fns.current.retry(), 10000);
    const warn = (e: BeforeUnloadEvent) => { if (!finishing.current) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => { clearInterval(a); clearInterval(b); window.removeEventListener("beforeunload", warn); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!view) return <div className="tcs-root">{fatal && <Alert msg={fatal} onClose={() => nav("/", { replace: true })} />}</div>;

  const sec = view.sections[cur.s];
  const q = curQ()!;
  const t = serverNow();
  const timeLeft = (view.test.sectionTimed && sec.closesAt ? Date.parse(sec.closesAt) : Date.parse(view.deadline)) - t;
  const allQs = view.sections.flatMap((s) => s.questions);
  const mc = view.test.markedAnsweredCounts;

  return (
    <div className="tcs-root" onContextMenu={(e) => e.preventDefault()}>
      <div className="tcs-banner"><b>{view.test.title}</b><small>Online Practice Examination</small></div>
      <div className="tcs-darkbar">
        <span className="tcs-yellow">{view.test.title}</span>
        <span>
          <button onClick={() => setModal("instructions")}><i className="tcs-ico">i</i>Instructions</button>
          <button onClick={() => setModal("paper")}><i className="tcs-ico">≡</i>Question Paper</button>
        </span>
      </div>
      <div className="tcs-main">
        <div className="tcs-left">
          <div className="tcs-group">
            <span className="tcs-gtab">{view.test.title}<InfoPop title={view.test.title} counts={countStatuses(allQs, resp.current)} /></span>
            {view.test.calculator && (
              <button className="tcs-calc-icon" title="Calculator" onClick={() => setCalc(!calc)}>
                <svg viewBox="0 0 20 24" width="20" height="24"><rect x="1" y="1" width="18" height="22" rx="2" fill="#555" /><rect x="4" y="4" width="12" height="5" fill="#cfe8cf" />{[0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => <rect key={`${r}${c}`} x={4 + c * 4.5} y={11 + r * 4} width="3" height="2.6" fill="#ddd" />))}</svg>
              </button>
            )}
          </div>
          <div className="tcs-secrow">
            <b>Sections</b>
            <span className="tcs-time">Time Left : {mmss(timeLeft)}</span>
          </div>
          <div className="tcs-tabs">
            {view.sections.map((s, i) => {
              const locked = view.test.sectionTimed && !isOpen(s, t);
              return (
                <div key={s.id} className={`tcs-tab${i === cur.s ? " tcs-active" : ""}${locked ? " tcs-locked" : ""}`} onClick={() => !locked && i !== cur.s && visit(i, 0)}>
                  {s.name}
                  <InfoPop title={s.name} counts={countStatuses(s.questions, resp.current)} />
                </div>
              );
            })}
          </div>
          <div className="tcs-qtype">
            <b>Question Type: {q.type}</b>
            <span>Marks for correct answer: <b className="tcs-green-t">{formatMarks(q.marks)}</b> | Negative Marks: <b className="tcs-red-t">{formatMarks(q.negMarks)}</b></span>
          </div>
          <div className="tcs-qno">Question No. {cur.q + 1}</div>
          <div className="tcs-body" ref={bodyRef}>
            <QuestionView key={q.id} q={q} draft={draft} setDraft={setDraft} />
          </div>
          <button className="tcs-scroll" title="Scroll" onClick={() => { const b = bodyRef.current!; b.scrollTo(0, b.scrollTop > 0 ? 0 : b.scrollHeight); }}>⇅</button>
          <div className="tcs-btnbar">
            <span>
              <button className="tcs-btn" onClick={() => commit("mark")}>Mark for Review &amp; Next</button>
              <button className="tcs-btn" onClick={() => commit("clear")}>Clear Response</button>
            </span>
            <span>
              {cur.q > 0 && <button className="tcs-btn" onClick={() => visit(cur.s, cur.q - 1)}>Previous</button>}
              <button className="tcs-btn tcs-btn-blue" onClick={() => commit("save")}>Save &amp; Next</button>
            </span>
          </div>
        </div>
        <button className={`tcs-handle${collapsed ? " tcs-handle-closed" : ""}`} onClick={() => setCollapsed(!collapsed)}>{collapsed ? "<" : ">"}</button>
        {!collapsed && (
          <Palette
            name={view.candidateName}
            section={sec}
            responses={resp.current}
            markedCounts={mc}
            onPick={(i) => visit(cur.s, i)}
            submitLockedFor={view.test.lockSubmitUntilEnd ? mmss(Date.parse(view.deadline) - t) : null}
            onSubmit={() => setModal("summary")}
          />
        )}
      </div>
      <div className="tcs-footer">
        TestMaster
        {net && <span className="tcs-net">{net === "saving" ? "Saving..." : "Connection lost, retrying"}</span>}
      </div>

      {calc && <Calculator onClose={() => setCalc(false)} />}
      {modal === "instructions" && (
        <Modal title="Instructions" onClose={() => setModal("")} wide>
          <GeneralInstructions durationMin={Math.round((Date.parse(view.deadline) - Date.parse(view.startedAt)) / 60000)} sectionTimed={view.test.sectionTimed} markedCounts={mc} />
        </Modal>
      )}
      {modal === "paper" && <QuestionPaper sections={view.sections} onClose={() => setModal("")} />}
      {modal === "summary" && <Summary sections={view.sections} responses={resp.current} markedCounts={mc} onYes={finish} onNo={() => setModal("")} />}
      {alert && <Alert msg={alert} onClose={() => setAlert("")} />}
    </div>
  );
}
