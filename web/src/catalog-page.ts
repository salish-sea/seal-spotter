import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { niceDate } from "./order.ts";
import { base } from "./styles.ts";
import { PELAGES, SIDES, type Pelage, type Seal } from "./types.ts";

/** Every known seal, or one of them. */
@customElement("catalog-page")
export class CatalogPage extends LitElement {
  static styles = [
    base,
    css`
      .controls { display: flex; flex-wrap: wrap; gap: 12px; margin: 20px 0 24px; }
      .controls input { flex: 1 1 220px; max-width: 340px; }
      .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(200px, 44vw), 1fr)); gap: 22px 16px; }
      .grid a { color: inherit; text-decoration: none; display: block; }
      .grid img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 10px; margin-bottom: 8px; background: var(--deep); }
      .grid a:hover h3 { color: var(--link); text-decoration: underline; }
      .seal { display: grid; grid-template-columns: minmax(0, 2fr) minmax(240px, 1fr); gap: 32px; margin-top: 20px; align-items: start; }
      .photos { columns: 3 200px; column-gap: 10px; margin-top: 10px; }
      .photos img { width: 100%; border-radius: 8px; margin-bottom: 10px; break-inside: avoid; }
      .sides { display: grid; gap: 22px; }
      ul { list-style: none; } li { padding: 10px 0; border-top: 1px solid var(--line); }
      .marks { white-space: pre-line; margin-top: 10px; }
      @media (max-width: 760px) { .seal { grid-template-columns: minmax(0, 1fr); } }
    `,
  ];

  @property({ attribute: false }) seals: Seal[] = [];
  @property() sealId: string | null = null;
  @state() private pelage: Pelage | "" = "";
  @state() private search = "";

  render() {
    const seal = this.sealId && this.seals.find((s) => s.id === this.sealId);
    return html`<div class="page">${seal ? this.one(seal) : this.all()}</div>`;
  }

  private all() {
    const wanted = this.search.trim().toLowerCase();
    const shown = this.seals.filter(
      (s) => (!this.pelage || s.pelage === this.pelage) && `${s.name} ${s.code ?? ""} ${s.marks}`.toLowerCase().includes(wanted),
    );
    return html`
      <h1>Known seals</h1>
      <p class="soft">Harbour seals (<i>Phoca vitulina</i>) photographed, named and described by Brooke Lin and Scott Veirs at Shilshole Bay and the Ballard Locks.</p>
      <div class="controls">
        <input id="search" type="text" placeholder="Search names and marks" aria-label="Search names and marks" .value=${this.search} @input=${(e: Event) => (this.search = (e.target as HTMLInputElement).value)} />
        <div class="choices">
          ${[{ value: "" as const, label: "All" }, ...PELAGES].map(
            (p) => html`<label><input type="radio" name="coat" .checked=${this.pelage === p.value} @change=${() => (this.pelage = p.value)} /><span>${p.label}</span></label>`,
          )}
        </div>
      </div>
      ${shown.length ? nothing : html`<p>No seals match that.</p>`}
      <div class="grid">
        ${shown.map(
          (s) => html`<a href="#seal-${s.id}">
            ${s.photos[0] ? html`<img src=${(s.photos.find((p) => p.side === "front") ?? s.photos[0]).url} alt="" loading="lazy" />` : nothing}
            <h3>${s.name}</h3>
            <p class="small soft">${s.code ?? s.id}, seen ${s.encounters.length} ${s.encounters.length === 1 ? "time" : "times"}</p>
          </a>`,
        )}
      </div>
    `;
  }

  private one(seal: Seal) {
    const credits = [...new Set(seal.photos.map((p) => p.credit).filter(Boolean))].join("; ");
    return html`
      <a href="#catalog">All seals</a>
      <h1 style="margin-top:12px">${seal.name}</h1>
      <p class="soft">${[seal.id, seal.registerId, seal.code, PELAGES.find((p) => p.value === seal.pelage)?.label].filter(Boolean).join(", ")}</p>
      <p class="marks">${seal.marks}</p>
      <div class="seal">
        <div class="sides">
          ${SIDES.map(({ value, label }) => {
            const photos = seal.photos.filter((p) => p.side === value);
            return photos.length
              ? html`<section><h3>${label}</h3><div class="photos">${photos.map((p) => html`<img src=${p.url} width=${p.width} height=${p.height} style="height:auto" alt="${seal.name}, ${label.toLowerCase()}" loading="lazy" />`)}</div></section>`
              : nothing;
          })}
          ${credits ? html`<p class="small soft">Photos: ${credits}</p>` : nothing}
        </div>
        <section>
          <h2>Seen ${seal.encounters.length} ${seal.encounters.length === 1 ? "time" : "times"}</h2>
          <ul>
            ${seal.encounters.toReversed().map(
              (e) => html`<li>${niceDate(e.date)}<br /><span class="soft small">${[e.place || "Place not recorded", e.note].filter(Boolean).join(", ")}</span></li>`,
            )}
          </ul>
        </section>
      </div>
    `;
  }
}
