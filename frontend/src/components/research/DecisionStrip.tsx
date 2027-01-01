'use client';
import type { ReactNode } from 'react';
const css = `.rds-wrap{margin:12px 0 16px;min-width:0;color:var(--mc-text-0,inherit);line-height:1.45;font-size:13px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.rds-top{display:flex;align-items:baseline;gap:4px 12px;flex-wrap:wrap;margin:0 0 7px}
.rds-top strong{font-size:15px;letter-spacing:-.02em}
.rds-top span,.rds-empty{color:var(--mc-text-1,inherit)}
.rds-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,238px),1fr));gap:8px}
.rds-wrap .rds-item{display:flex;flex-direction:column;align-items:start;gap:3px;box-sizing:border-box;min-width:0;text-align:left;background:var(--mc-bg-1,transparent);color:inherit;border:1px solid #8098a352;border-radius:8px;border-left:3px solid #169986;padding:9px 12px;line-height:inherit;font:inherit}
.rds-wrap .rds-item[data-risk=true]{border-left-color:#d9892a}
.rds-wrap button.rds-item{cursor:pointer}
.rds-wrap button.rds-item:hover,.rds-wrap button.rds-item:focus-visible{outline:2px solid #17998b;outline-offset:1px}
.rds-item strong{font-size:16px;line-height:1.25}
.rds-item .rds-tag{font-size:11px;font-weight:700;letter-spacing:.045em;text-transform:uppercase}
.rds-item span:last-child{color:var(--mc-text-1,inherit)}
.rds-item .rds-numbers{font-weight:600}
@media(max-width:600px){
  .rds-grid{gap:5px}
  .rds-wrap .rds-item{display:block;padding:7px 10px}
  .rds-wrap .rds-item strong{font-size:14px}
  .rds-item .rds-tag{display:inline;margin-right:8px}
  .rds-item .rds-numbers,.rds-item span:last-child:not(:only-child){display:block;font-size:12px}
  .rds-item strong span[aria-hidden]{display:inline!important}
}
`;

export type BriefCard = {
  label: string;
  name: string;
  numbers: string;
  check: string;
  risk?: boolean;
  onClick?: () => void;
};

export function DecisionStrip({
  title,
  scope,
  cards,
  empty,
  action,
}: {
  title: string;
  scope: string;
  cards: BriefCard[];
  empty?: string;
  action?: ReactNode;
}) {
  return (
    <section aria-label={title} className="rds-wrap">
      <style>{css}</style>
      <div className="rds-top">
        <strong>{title}</strong>
        <span>{scope}</span>
        {action}
      </div>
      {!cards.length && empty && <p className="rds-empty">{empty}</p>}
      {!!cards.length && (
        <div className="rds-grid">
          {cards.map(({ label, name, numbers, check, risk, onClick }, i) => {
            const body = (
              <>
                <span className="rds-tag">{label}</span>
                <strong>
                  {name}
                  {onClick && <span aria-hidden> →</span>}
                </strong>
                <span className="rds-numbers">{numbers}</span>
                <span>{check}</span>
              </>
            );
            return onClick ? (
              <button key={i} type="button" className="rds-item" data-risk={!!risk} onClick={onClick}>
                {body}
              </button>
            ) : (
              <div key={i} className="rds-item" data-risk={!!risk}>
                {body}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
