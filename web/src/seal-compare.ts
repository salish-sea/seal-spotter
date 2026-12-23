import { LitElement, css, html, nothing } from "lit";
import type { PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { type Candidate, candidates, niceDate, sealTitle, strength } from "./order.ts";
import "./photo-view.ts";
import { base } from "./styles.ts";
import { PELAGES, SIDES, type Pelage, type Seal, type Sighting } from "./types.ts";

const sideName = (side: string) => SIDES.find((s) => s.value === side)?.label ?? "";

/**
 * A photo beside the known seals, one at a time. Works the same with suggestions or without:
 * suggestions only change the order. Fires "pick" with the seal in view; buttons go in the slot.
 */
@customElement("seal-compare")
export class SealCompare extends LitElement {
  static styles = [
    base,
    css`
      :host { background: var(--deep); color: #fff; }
      .inner { padding: clamp(16px, 2.5vw, 28px) max(16px, 4vw); max-width: 1500px; margin: 0 auto; display: grid; gap: 16px; }
      .stage { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px 20px; align-items: start; }
      figure { display: grid; gap: 10px; }
      photo-view { height: clamp(220px, 46vh, 520px); }
      .name { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: baseline; }
      .name h2 { overflow-wrap: anywhere; }
      .quiet { color: #b9ccd4; }
      .tag { background: var(--kelp); color: var(--deep); border-radius: 6px; padding: 2px 10px; font-weight: 600; font-size: 0.875rem; }
      .tag.weak { background: none; color: #b9ccd4; border: 1px solid #56788a; font-weight: 400; }
      .marks { white-space: pre-line; max-height: 7.8em; overflow: auto; }
      .strip { display: flex; gap: 8px; overflow-x: auto; padding: 4px; margin: -4px; scrollbar-color: #56788a transparent; }
      .strip button { flex: none; padding: 0; background: none; border: 2px solid transparent; border-radius: 8px; color: #fff; overflow: hidden; }
      .strip button[aria-pressed="true"], .strip button[aria-current="true"] { border-color: var(--kelp); }
      .strip img { object-fit: cover; }
      .angles img { width: 72px; height: 54px; }
      .seals button { display: grid; width: 116px; text-align: left; justify-content: stretch; align-items: start; }
      .seals img { width: 112px; height: 78px; }
      .seals span { display: block; padding: 5px 7px 7px; font-size: 0.875rem; font-weight: 400; line-height: 1.25; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .bar { display: flex; flex-wrap: wrap; gap: 10px 14px; align-items: center; justify-content: space-between; }
      .bar button, select { background: transparent; color: #fff; border-color: #56788a; }
      select { width: auto; } option { color: #000; }
      ::slotted(*) { flex: 1 1 420px; }
      @media (max-width: 640px) {
        .stage { gap: 10px; }
        photo-view { height: 34vh; }
        .marks { max-height: 5.2em; }
      }
      @media (max-width: 520px) { .stage { grid-template-columns: minmax(0, 1fr); } photo-view { height: 27vh; } }
    `,
  ];

  @property({ attribute: false }) seals: Seal[] = [];
  @property({ attribute: false }) sighting!: Sighting;
  /** Open on this seal, such as the one the uploader chose. */
  @property() startWith: string | null = null;
  @state() private pelage: Pelage | null = null;
  @state() private at = 0;
  @state() private photo = 0;
  private list: Candidate[] = [];

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener("keydown", this.key);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener("keydown", this.key);
  }

  private key = (event: KeyboardEvent) => {
    const typing = event.composedPath().some((el) => el instanceof HTMLElement && el.matches("input, select, textarea"));
    if (typing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "ArrowRight") this.go(this.at + 1);
    if (event.key === "ArrowLeft") this.go(this.at - 1);
  };

  protected willUpdate(changed: PropertyValues) {
    const fresh = changed.has("sighting") && changed.get("sighting") !== this.sighting;
    if (fresh) this.pelage = null;
    if (fresh || changed.has("seals") || changed.has("pelage")) {
      const { suggestions, photo } = this.sighting;
      this.list = candidates(this.seals, suggestions, photo.side, this.pelage);
      const start = fresh ? this.list.findIndex((c) => c.seal.id === this.startWith) : 0;
      this.at = Math.max(0, start);
      this.photo = 0;
    }
  }

  protected updated(changed: PropertyValues) {
    if (changed.has("at") || changed.has("sighting") || changed.has("pelage")) {
      const current = this.renderRoot.querySelector<HTMLElement>('.seals [aria-current="true"]');
      const strip = current?.parentElement;
      if (current && strip) strip.scrollLeft = current.offsetLeft - strip.offsetLeft - strip.clientWidth / 2 + 58;
      this.dispatchEvent(new CustomEvent<Seal | null>("pick", { detail: this.list[this.at]?.seal ?? null }));
    }
  }

  private go(at: number) {
    if (at < 0 || at >= this.list.length) return;
    this.at = at;
    this.photo = 0;
  }

  private badge(candidate: Candidate) {
    const words = strength(candidate.suggestion);
    return words ? html`<span class="tag ${words === "Weak" ? "weak" : ""}">${words === "Weak" ? "Weak suggestion" : words}</span>` : nothing;
  }

  private known(candidate: Candidate) {
    const { seal, photos } = candidate;
    const photo = photos[this.photo]!;
    const seen = seal.encounters.length;
    const last = seal.encounters.at(-1);
    return html`
      <figure>
        <photo-view src=${photo.url} alt="${seal.name}, ${sideName(photo.side)}"></photo-view>
        <div class="strip angles">
          ${photos.map(
            (p, i) => html`<button aria-pressed=${i === this.photo} aria-label="${sideName(p.side)}, photo ${i + 1}" @click=${() => (this.photo = i)}>
              <img src=${p.url} alt="" loading="lazy" />
            </button>`,
          )}
        </div>
        <figcaption>
          <div class="name"><h2>${seal.name}</h2><span class="quiet">${seal.code ?? seal.id}</span>${this.badge(candidate)}</div>
          <p class="small quiet">${sideName(photo.side)}${seen ? `, seen ${seen} ${seen === 1 ? "time" : "times"}, last on ${niceDate(last!.date)}` : ""}</p>
          <p class="small marks">${seal.marks}</p>
        </figcaption>
      </figure>
    `;
  }

  render() {
    const mine = this.sighting.photo;
    const current = this.list[this.at];
    return html`
      <div class="inner">
        <div class="stage">
          <figure>
            <photo-view src=${mine.url} alt="The new photo"></photo-view>
            <figcaption>
              <h2>Who is this?</h2>
              <p class="small quiet">${[sideName(mine.side), this.sighting.place, niceDate(this.sighting.date)].filter(Boolean).join(", ")}</p>
              ${this.sighting.comment ? html`<p class="small">${this.sighting.comment}</p>` : nothing}
            </figcaption>
          </figure>
          ${current ? this.known(current) : html`<p>No known seals have that coat.</p>`}
        </div>
        <div class="bar">
          <div class="row">
            <button ?disabled=${this.at === 0} @click=${() => this.go(this.at - 1)}>Previous</button>
            <button ?disabled=${this.at >= this.list.length - 1} @click=${() => this.go(this.at + 1)}>Next</button>
            <span class="quiet small" aria-live="polite">${this.list.length ? `${this.at + 1} of ${this.list.length}` : ""}</span>
          </div>
          <select aria-label="Coat" @change=${(e: Event) => (this.pelage = ((e.target as HTMLSelectElement).value || null) as Pelage | null)}>
            <option value="" ?selected=${!this.pelage}>Any coat</option>
            ${PELAGES.map((p) => html`<option value=${p.value} ?selected=${this.pelage === p.value}>${p.label}</option>`)}
          </select>
        </div>
        <div class="strip seals">
          ${this.list.map(
            (c, i) => html`<button aria-current=${i === this.at} title=${sealTitle(c.seal)} @click=${() => this.go(i)}>
              <img src=${c.photos[0]!.url} alt="" loading="lazy" /><span>${c.seal.name}</span>
            </button>`,
          )}
        </div>
        <slot></slot>
      </div>
    `;
  }
}
