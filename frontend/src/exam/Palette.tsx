import type { ExamSection, Responses } from "@tm/shared";
import { LABEL, Legend, Shape, Silhouette, countStatuses, statusOf } from "./Shapes.tsx";

export function Palette(p: {
  name: string;
  section: ExamSection;
  responses: Responses;
  markedCounts: boolean;
  onPick: (i: number) => void;
  submitLockedFor: string | null; // "MM:SS" while lockSubmitUntilEnd, else null
  onSubmit: () => void;
}) {
  return (
    <div className="tcs-palette">
      <div className="tcs-profile">
        <Silhouette />
        <div className="tcs-cand">{p.name}</div>
      </div>
      <Legend counts={countStatuses(p.section.questions, p.responses)} markedCounts={p.markedCounts} />
      <div className="tcs-pal-sec">{p.section.name}</div>
      <div className="tcs-choose">Choose a Question</div>
      <div className="tcs-grid">
        {p.section.questions.map((q, i) => {
          const s = statusOf(p.responses, q.id);
          return (
            <button key={q.id} className="tcs-qbtn" data-tip={LABEL[s]} onClick={() => p.onPick(i)}>
              <Shape status={s}>{i + 1}</Shape>
            </button>
          );
        })}
      </div>
      <div className="tcs-submit-area">
        {/* disabled buttons don't show title tooltips reliably, so it sits on the wrapper */}
        <span title={p.submitLockedFor ? `'Submit' button will be enabled after ${p.submitLockedFor}` : undefined}>
          <button className="tcs-btn tcs-btn-blue tcs-submit" disabled={!!p.submitLockedFor} onClick={p.onSubmit}>Submit</button>
        </span>
      </div>
    </div>
  );
}
