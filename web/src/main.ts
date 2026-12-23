import "@fontsource/work-sans/latin-400.css";
import "@fontsource/work-sans/latin-500.css";
import "@fontsource/work-sans/latin-600.css";
import "@fontsource/work-sans/latin-700.css";
import "./site.css";
import { LitElement, css, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import { api } from "./api.ts";
import "./catalog-page.ts";
import "./match-page.ts";
import "./review-page.ts";
import { base } from "./styles.ts";
import type { Sample, Seal } from "./types.ts";

const PAGES = [
  { hash: "match", label: "Match" },
  { hash: "catalog", label: "Known seals" },
  { hash: "review", label: "Review" },
];

@customElement("seal-spotter")
export class SealSpotter extends LitElement {
  static styles = [
    base,
    css`
      :host { min-height: 100dvh; display: flex; flex-direction: column; }
      header { background: #000; color: #fff; padding: 0 max(16px, 4vw); display: flex; flex-wrap: wrap; align-items: center; gap: 0 26px; }
      header a { color: #fff; text-decoration: none; min-height: 52px; display: flex; align-items: center; }
      .brand { font-weight: 700; font-size: 1.15rem; margin-right: auto; }
      nav { display: flex; gap: 22px; }
      nav a { border-bottom: 3px solid transparent; border-top: 3px solid transparent; }
      nav a[aria-current="page"] { border-bottom-color: var(--kelp); }
      .preview { background: var(--kelp); color: var(--deep); padding: 9px max(16px, 4vw); font-size: 0.9375rem; }
      main { flex: 1; }
      footer { border-top: 1px solid var(--line); }
      footer .page { padding-block: 22px; display: flex; flex-wrap: wrap; gap: 6px 24px; justify-content: space-between; }
    `,
  ];

  @state() private seals: Seal[] | null = null;
  @state() private samples: Sample[] = [];
  @state() private error = "";
  @state() private hash = location.hash.slice(1);

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener("hashchange", () => {
      this.hash = location.hash.slice(1);
      window.scrollTo(0, 0);
    });
    this.addEventListener("catalog-changed", () => this.load());
    this.load();
  }

  private async load() {
    this.error = "";
    try {
      const { seals, samples } = await api.catalog();
      this.seals = [...seals];
      this.samples = samples;
    } catch (error) {
      this.error = (error as Error).message;
    }
  }

  private page() {
    if (this.error && !this.seals) return html`<div class="page"><p class="error" role="alert">${this.error}</p><p><button @click=${this.load}>Try again</button></p></div>`;
    if (!this.seals) return html`<div class="page soft">Loading the seals…</div>`;
    if (this.hash === "catalog" || this.hash.startsWith("seal-")) {
      return html`<catalog-page .seals=${this.seals} .sealId=${this.hash.startsWith("seal-") ? this.hash.slice(5) : null}></catalog-page>`;
    }
    if (this.hash === "review") return html`<review-page .seals=${this.seals}></review-page>`;
    return html`<match-page .seals=${this.seals} .samples=${this.samples}></match-page>`;
  }

  render() {
    const current = this.hash.startsWith("seal-") ? "catalog" : PAGES.some((p) => p.hash === this.hash) ? this.hash : "match";
    return html`
      <header>
        <a class="brand" href="#match">Seal Spotter</a>
        <nav>${PAGES.map((p) => html`<a href="#${p.hash}" aria-current=${p.hash === current ? "page" : "false"}>${p.label}</a>`)}</nav>
      </header>
      ${api.preview ? html`<div class="preview">Preview: nothing you do here is sent or saved.</div>` : nothing}
      <main>${this.page()}</main>
      <footer>
        <div class="page small soft">
          <span>A community science project of the Salish Sea</span>
          <a href="https://github.com/salish-sea/seal-spotter" target="_blank" rel="noopener">Code on GitHub</a>
        </div>
      </footer>
    `;
  }
}
