import { Check, Clock3 } from "lucide-react";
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

export const options = ["참석", "늦게 참석"];
const icons = [Check, Clock3];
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
    <>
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
      <div className="voteHint">
        {disabled ? (
          "투표와 관계없이 현장 참여가 가능해요."
        ) : value ? (
          <button type="button" onClick={() => onChange("cancel")}>
            참석 취소
          </button>
        ) : (
          "참석할 때만 투표하세요. 미응답은 마감 후 불참으로 봐요."
        )}
      </div>
    </>
  );
}
export function VoteBar({
  counts,
  closed = false,
}: {
  counts: number[];
  closed?: boolean;
}) {
  return (
    <>
      <div className="bar" aria-hidden>
        {counts.map((n, i) => (
          <div key={i} hidden={!n} style={{ flex: n }} />
        ))}
      </div>
      <div className="legend">
        {[...options, closed ? "불참 간주" : "미응답"].map((o, i) => (
          <span key={o}>
            {o} <b>{counts[i]}</b>
          </span>
        ))}
      </div>
    </>
  );
}
