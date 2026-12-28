import { useState } from "react";
import { ArrowRight, Check, CircleHelp } from "lucide-react";
import { EntityShape } from "../EntityMark";
import { modeKeys, modes, type Mode } from "../model";
import { Modal } from "../ui";
import { methodQuestions } from "./questions";

export const methodGuide = {
  local: {
    title: "Trace a specific connection",
    detail:
      "Local follows links from a person, system or event to the records behind it.",
  },
  global: {
    title: "Spot mission-wide patterns",
    detail:
      "Global combines findings from reports on different parts of the mission.",
  },
  drift: {
    title: "Follow a chain of questions",
    detail:
      "DRIFT uses reports to generate follow-up questions, then runs a Local search for each.",
  },
  basic: {
    title: "Find a quote or passage",
    detail:
      "Basic skips the graph and finds similar text in the archive. Use quotes for exact words.",
  },
} satisfies Record<Mode, { title: string; detail: string }>;

function Diagram({ mode }: { mode: Mode }) {
  return (
    <svg
      viewBox="0 0 64 40"
      width="64"
      height="40"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {mode === "local" && (
        <>
          <path d="M12 9 32 20 53 8M9 29 32 20 50 32" />
          <circle cx="32" cy="20" r="13" strokeDasharray="1 4" />
          <g transform="translate(32 20)">
            <EntityShape type="event" r={6} />
          </g>
          <circle cx="12" cy="9" r="3" fill="currentColor" />
          <circle cx="9" cy="29" r="3" fill="currentColor" />
          <g transform="translate(53 8)">
            <EntityShape type="system" r={4} />
          </g>
          <g transform="translate(50 32)">
            <EntityShape type="craft" r={4} />
          </g>
        </>
      )}
      {mode === "global" && (
        <>
          <path d="M23 13 41 13M21 21 25 25M43 21 39 25" />
          {["13 13", "51 13", "32 29"].map((position) => (
            <g key={position} transform={`translate(${position})`}>
              <circle r="10" />
              <path d="M-4 3 0-4 4 3Z" strokeWidth="1" />
              <circle cy="-4" r="1.5" fill="currentColor" />
              <circle cx="-4" cy="3" r="1.5" fill="currentColor" />
              <circle cx="4" cy="3" r="1.5" fill="currentColor" />
            </g>
          ))}
        </>
      )}
      {mode === "drift" && (
        <>
          <rect x="4" y="9" width="17" height="22" rx="2" />
          <path d="M9 15h7M9 20h7M9 25h4M21 20H32L45 9M32 20l13 11" />
          <circle cx="32" cy="20" r="2" fill="currentColor" />
          {[9, 31].map((y) => (
            <g key={y} transform={`translate(45 ${y})`}>
              <path d="M12-5 0 0 12 5" />
              <circle r="3" fill="currentColor" />
              <circle cx="12" cy="-5" r="1.5" fill="currentColor" />
              <circle cx="12" cy="5" r="1.5" fill="currentColor" />
            </g>
          ))}
        </>
      )}
      {mode === "basic" && (
        <>
          <rect x="13" y="3" width="38" height="34" rx="3" />
          <path d="M20 11h24M20 17h5M20 23h24M38 29h6" />
          <path d="M30 17h14M20 29h13" strokeWidth="4" />
        </>
      )}
    </svg>
  );
}

export function GuideButton({ onClick }: { onClick: () => void }) {
  return (
    <button className="guide-trigger" aria-haspopup="dialog" onClick={onClick}>
      <CircleHelp size={15} />
      Search guide
    </button>
  );
}

type GuideProps = {
  mode: Mode;
  action: "Use" | "Run";
  onChoose: (method: Mode) => void;
  onClose: () => void;
};

export function SearchGuide({ mode, action, onChoose, onClose }: GuideProps) {
  const [preview, setPreview] = useState(mode);
  const current = preview === mode;
  return (
    <Modal title="Search guide" className="search-guide" onClose={onClose}>
      <div className="scroll-dialog">
        <div
          className="guide-methods"
          role="group"
          aria-label="Preview a method"
        >
          {modeKeys.map((key) => (
            <button
              key={key}
              aria-pressed={preview === key}
              onClick={() => setPreview(key)}
            >
              <Diagram mode={key} />
              {modes[key].title}
            </button>
          ))}
        </div>
        <div
          className="guide-description"
          aria-live="polite"
          aria-atomic="true"
        >
          <h3>{methodGuide[preview].title}</h3>
          <p>{methodGuide[preview].detail}</p>
          <div className="guide-example">
            <span className="micro">Example question</span>
            {methodQuestions[preview]}
          </div>
        </div>
      </div>
      <div className="dialog-actions">
        <span>
          <Check size={14} /> {modes[mode].title} selected
        </span>
        <button
          className="button primary"
          onClick={() => (current ? onClose() : onChoose(preview))}
        >
          {current ? "Done" : action + " " + modes[preview].title + " search"}
          {!current && <ArrowRight size={15} />}
        </button>
      </div>
    </Modal>
  );
}
