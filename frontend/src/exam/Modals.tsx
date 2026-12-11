import type { ReactNode } from "react";
import type { ExamSection, Responses } from "@tm/shared";
import { formatMarks } from "@tm/shared";
import { Markdown } from "../components/Markdown.tsx";
import { Shape, countStatuses } from "./Shapes.tsx";

export function Modal({ title, onClose, children, wide }: { title: string; onClose?: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="tcs-overlay">
      <div className={`tcs-modal${wide ? " tcs-modal-wide" : ""}`}>
        <div className="tcs-modal-title">
          {title}
          {onClose && <button className="tcs-modal-close" onClick={onClose}>Close ×</button>}
        </div>
        <div className="tcs-modal-body">{children}</div>
      </div>
    </div>
  );
}

export function Alert({ msg, onClose }: { msg: string; onClose: () => void }) {
  return (
    <div className="tcs-overlay">
      <div className="tcs-alert">
        <div className="tcs-modal-title">Alert</div>
        <p>{msg}</p>
        <button className="tcs-btn tcs-btn-blue" onClick={onClose}>OK</button>
      </div>
    </div>
  );
}

/** "General Instructions": instructions page 1 and the in-exam Instructions modal. */
export function GeneralInstructions({ durationMin, sectionTimed, markedCounts = true }: { durationMin: number; sectionTimed: boolean; markedCounts?: boolean }) {
  const row = (s: Parameters<typeof Shape>[0]["status"], n: number, text: ReactNode) => (
    <tr>
      <td><Shape status={s} small>{n}</Shape></td>
      <td>{text}</td>
    </tr>
  );
  return (
    <div className="tcs-gi">
      <h3>General Instructions</h3>
      <p className="tcs-center"><b>Please read the following carefully.</b></p>
      <ol>
        <li>Total duration of the examination is <b>{durationMin} minutes</b>.</li>
        <li>The clock is set at the server. The countdown timer at the top right of the screen shows the time remaining. When the timer reaches zero the examination ends by itself; you do not need to end or submit it.</li>
        <li>
          The Question Palette on the right of the screen shows the status of each question with one of these symbols:
          <table className="tcs-gi-legend"><tbody>
            {row("not_visited", 1, "You have NOT visited the question yet.")}
            {row("not_answered", 3, "You have NOT answered the question.")}
            {row("answered", 5, <>You have answered the question. <b>This will be evaluated.</b></>)}
            {row("marked", 7, "You have NOT answered the question but marked it for review.")}
            {row("answered_marked", 9, <>You have answered the question and marked it for review. <b>This will {markedCounts ? "also" : "NOT"} be evaluated.</b></>)}
          </tbody></table>
          "Marked for Review" only means you want to look at the question again.
        </li>
        <li>Click the "&gt;" handle to the left of the palette to collapse it and enlarge the question area. Click "&lt;" on the right of the question area to show it again.</li>
      </ol>
      <p><b><u>Navigating to a Question:</u></b></p>
      <ol start={5}>
        <li>To answer a question:
          <ol type="a">
            <li>Click a question number in the palette to go to it directly. <b>An answer you selected but did not save is discarded when you leave the question this way.</b></li>
            <li>Click <b>Save &amp; Next</b> to save your answer and go to the next question.</li>
            <li>Click <b>Mark for Review &amp; Next</b> to save your answer, mark it for review and go to the next question.</li>
          </ol>
        </li>
      </ol>
      <p><b><u>Answering a Question:</u></b></p>
      <ol start={6}>
        <li>Multiple choice (MCQ), one correct option: click the radio button of an option to select it. Click it again, or click <b>Clear Response</b>, to deselect it. Click another option to change your answer.</li>
        <li>Multiple select (MSQ), one or more correct options: tick the checkboxes of all options you choose; click a ticked box to untick it.</li>
        <li>Numerical answer (NAT): type your answer with the on-screen keypad and the mouse. The physical keyboard is disabled.</li>
        <li>You must click <b>Save &amp; Next</b> or <b>Mark for Review &amp; Next</b> to save your answer. To change a saved answer, open the question and answer it again.</li>
      </ol>
      <p><b><u>Navigating through sections:</u></b></p>
      <ol start={10}>
        <li>Sections are shown in the top bar. Click a section name to view its questions. The section you are viewing is highlighted.</li>
        {sectionTimed ? (
          <li>Each section has its own time limit. Only the section that is currently open can be viewed. When its time ends you move to the next section automatically and cannot return to the previous one. The timer shows the time left in the current section.</li>
        ) : (
          <li>Clicking <b>Save &amp; Next</b> on the last question of a section takes you to the first question of the next section. You can move between sections and questions at any time during the examination.</li>
        )}
        <li>The legend above the question palette shows the summary of the current section.</li>
      </ol>
    </div>
  );
}

export function QuestionPaper({ sections, onClose }: { sections: ExamSection[]; onClose: () => void }) {
  return (
    <Modal title="Question Paper" onClose={onClose} wide>
      <p className="tcs-qp-note">Note that the timer is ticking while you read this question paper. Close this page to return to answering the questions.</p>
      {sections.map((s) => (
        <div key={s.id}>
          <h3 className="tcs-qp-sec">{s.name}</h3>
          {s.questions.map((q, i) => (
            <div key={q.id} className="tcs-qp-q">
              <b>Q.{i + 1})</b>
              <Markdown className="tcs-qtext">{q.text}</Markdown>
              {q.options.map((o) => <Markdown key={o.id} className="tcs-qp-opt">{`${o.id}. ${o.text}`}</Markdown>)}
              <i className="tcs-qp-meta">
                Question Type: <b>{q.type}</b> ; Marks for correct answer: <b>{formatMarks(q.marks)}</b> ; Negative Marks: <b>{formatMarks(q.negMarks)}</b>
              </i>
            </div>
          ))}
        </div>
      ))}
    </Modal>
  );
}

export function Summary({ sections, responses, markedCounts, onYes, onNo }: {
  sections: ExamSection[]; responses: Responses; markedCounts: boolean; onYes: () => void; onNo: () => void;
}) {
  return (
    <Modal title="Exam Summary">
      <table className="tcs-summary">
        <thead>
          <tr>
            <th>Section Name</th><th>No. of Questions</th><th>Answered</th><th>Not Answered</th><th>Marked for Review</th>
            <th>Answered &amp; Marked for Review (will {markedCounts ? "also" : "NOT"} be evaluated)</th><th>Not Visited</th>
          </tr>
        </thead>
        <tbody>
          {sections.map((s) => {
            const c = countStatuses(s.questions, responses);
            return (
              <tr key={s.id}>
                <td>{s.name}</td><td>{s.questions.length}</td><td>{c.answered}</td><td>{c.not_answered}</td>
                <td>{c.marked}</td><td>{c.answered_marked}</td><td>{c.not_visited}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="tcs-center"><b>Are you sure you want to submit for final marking? No changes will be allowed after submission.</b></p>
      <div className="tcs-center">
        <button className="tcs-btn tcs-btn-blue" onClick={onYes}>Yes</button>{" "}
        <button className="tcs-btn" onClick={onNo}>No</button>
      </div>
    </Modal>
  );
}
