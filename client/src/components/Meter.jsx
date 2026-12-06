// The progress bar used by budgets and goals.
//
// Segmented, not a ring. Overflow past 100% continues in coral so going over budget is
// visibly a different substance, not a redder version of the same.
//
// Lifted out of DashboardV2Page when budgets and goals became their own components —
// two copies of a bar whose overflow rescaling is this fiddly would drift apart.

export default function Meter({ percent, over }) {
  const pct = Math.max(0, Number(percent) || 0);

  // Past 100% the bar rescales so the whole spend fits, and the first 100% stays teal.
  // Filling the entire bar coral (the first cut of this) threw away the information
  // that most of the budget was spent legitimately and only the tail went over.
  const scale = Math.max(100, pct);
  const within = (Math.min(pct, 100) / scale) * 100;
  const beyond = (Math.max(pct - 100, 0) / scale) * 100;

  return (
    <div
      className="nb-meter"
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuetext={over ? `${Math.round(pct)}% used — over budget` : `${Math.round(pct)}% used`}
    >
      <div className="nb-meter-fill" style={{ width: `${within}%` }} />
      {beyond > 0 ? <div className="nb-meter-over" style={{ width: `${beyond}%` }} /> : null}
    </div>
  );
}
