import { Check, X, Minus } from "lucide-react";
export const brand = (
  <strong className="brand">
    <svg width="36" height="36" viewBox="0 0 40 40">
      <path
        fill="currentColor"
        d="M1 33L13 6H23L11 33ZM16 33L23 17H33L26 33Z"
      />
      <circle fill="currentColor" cx="31" cy="9" r="5.2" />
    </svg>
    Rally
  </strong>
);

export const options = ["참석", "불참", "미정"];
const icons = [Check, X, Minus];
export function VoteChoices({
  value,
  disabled = false,
  onChange,
}: {
  value?: string;
  disabled?: boolean;
  onChange: (answer: string) => void;
}) {
  return (
    <div className="choices" role="group" aria-label="참석 투표">
      {options.map((answer, i) => {
        const Icon = icons[i];
        return (
          <button
            type="button"
            key={answer}
            aria-pressed={value === answer}
            disabled={disabled}
            className={"choice c" + i}
            onClick={() => onChange(answer)}
          >
            <Icon aria-hidden />
            {answer}
          </button>
        );
      })}
    </div>
  );
}
export function VoteBar({ counts }: { counts: number[] }) {
  return (
    <>
      <div className="bar" aria-hidden>
        {counts.map((n, i) => (
          <div key={i} hidden={!n} style={{ flex: n }} />
        ))}
      </div>
      <div className="legend">
        {[...options, "미응답"].map((o, i) => (
          <span key={o}>
            {o} <b>{counts[i]}</b>
          </span>
        ))}
      </div>
    </>
  );
}
