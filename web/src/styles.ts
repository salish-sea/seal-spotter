import { css } from "lit";

/** Shared by every component. The palette and type are salishsea.io's. */
export const base = css`
  :host { display: block; }
  *, *::before, *::after { box-sizing: border-box; min-width: 0; }
  h1, h2, h3, p, ul, figure, fieldset { margin: 0; padding: 0; border: 0; }
  h1 { font-size: clamp(1.9rem, 4.5vw, 2.75rem); font-weight: 700; line-height: 1.08; text-wrap: balance; }
  h2 { font-size: 1.5rem; font-weight: 600; line-height: 1.2; }
  h3 { font-size: 1.05rem; font-weight: 600; }
  p { max-width: 65ch; }
  a { color: var(--link); text-underline-offset: 0.15em; }
  img { display: block; max-width: 100%; }
  .page { padding: clamp(24px, 4vw, 48px) max(16px, 4vw); max-width: 1320px; margin: 0 auto; }
  .soft { color: var(--soft); }
  .small { font-size: 0.875rem; }
  .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
  .error { background: var(--error-tint); color: var(--error); padding: 12px 14px; border-radius: 8px; }

  button, .button {
    font: inherit; font-weight: 500; line-height: 1.2; min-height: 44px; padding: 10px 18px;
    border-radius: 8px; border: 1px solid var(--line-strong); background: var(--surface); color: var(--ink);
    cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 8px; text-align: center;
  }
  button:hover, .button:hover { border-color: var(--teal); }
  button:disabled { opacity: 0.55; cursor: default; }
  .primary { background: var(--action); border-color: var(--action); color: #fff; }
  .primary:hover:not(:disabled) { background: var(--action-hover); border-color: var(--action-hover); }
  :focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }

  label, legend { font-weight: 500; display: block; padding: 0; margin-bottom: 6px; }
  input[type="text"], input[type="date"], select, textarea {
    font: inherit; width: 100%; min-height: 44px; padding: 9px 12px; border-radius: 8px;
    border: 1px solid var(--field); background: var(--surface); color: var(--ink);
  }
  .choices { display: flex; flex-wrap: wrap; gap: 8px; }
  .choices label { margin: 0; position: relative; }
  .choices input { position: absolute; opacity: 0; inset: 0; width: 100%; height: 100%; margin: 0; cursor: pointer; }
  .choices span {
    display: flex; align-items: center; min-height: 44px; padding: 8px 14px; border-radius: 8px;
    border: 1px solid var(--field); font-weight: 400;
  }
  .choices input:checked + span { background: var(--deep); border-color: var(--deep); color: #fff; }
  .choices input:focus-visible + span { outline: 3px solid var(--focus); outline-offset: 2px; }
`;
