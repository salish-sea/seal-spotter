import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { type Session, api } from "./api.ts";
import "./seal-compare.ts";
import { base } from "./styles.ts";
import { PELAGES, type Decision, type Pelage, type Seal, type Sighting } from "./types.ts";

/** Where seal experts settle who each new photo shows. */
@customElement("review-page")
export class ReviewPage extends LitElement {
  static styles = [
    base,
    css`
      .head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: end; gap: 14px; }
      .actions { display: grid; gap: 12px; }
      .answers { display: grid; gap: 10px; grid-template-columns: 1.6fr 1fr 1fr 1fr; }
      .answers button { border-color: #56788a; background: transparent; color: #fff; }
      .answers .yes, form .yes { background: var(--kelp); border-color: var(--kelp); color: var(--deep); font-weight: 600; }
      form { background: var(--surface); color: var(--ink); border-radius: 10px; padding: 18px; display: grid; gap: 14px; }
      .two { display: grid; gap: 14px; grid-template-columns: 1fr 1fr; }
      @media (max-width: 700px) { .answers, .two { grid-template-columns: 1fr 1fr; } .answers .yes { grid-column: 1 / -1; } }
    `,
  ];

  @property({ attribute: false }) seals: Seal[] = [];
  @state() private session: Session | null = null;
  @state() private queue: Sighting[] | null = null;
  @state() private picked: Seal | null = null;
  @state() private naming = false;
  @state() private busy = false;
  @state() private error = "";

  connectedCallback() {
    super.connectedCallback();
    this.attempt(async () => {
      this.session = await api.session();
      if (this.session.email) this.queue = await api.queue();
      else if (this.session.googleClientId) await this.offerGoogle(this.session.googleClientId);
    });
  }

  private async attempt(work: () => Promise<void>) {
    this.busy = true;
    this.error = "";
    try {
      await work();
    } catch (error) {
      this.error = (error as Error).message;
    } finally {
      this.busy = false;
    }
  }

  private async offerGoogle(clientId: string) {
    await loadGoogle();
    await this.updateComplete;
    const nonce = crypto.randomUUID();
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(nonce));
    google.accounts.id.initialize({
      client_id: clientId,
      nonce: Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join(""),
      callback: ({ credential }) =>
        this.attempt(async () => {
          await api.signIn(credential, nonce);
          this.session = await api.session();
          this.queue = await api.queue();
        }),
    });
    const place = this.renderRoot.querySelector<HTMLElement>("#google");
    if (place) google.accounts.id.renderButton(place, { type: "standard", size: "large" });
  }

  private decide(decision: Decision) {
    const sighting = this.queue![0]!;
    return this.attempt(async () => {
      await api.decide(sighting, decision);
      this.queue = this.queue!.filter((s) => s.id !== sighting.id);
      this.naming = false;
      if (decision.decision === "match" || decision.decision === "new") this.dispatchEvent(new CustomEvent("catalog-changed", { bubbles: true, composed: true }));
    });
  }

  private saveNew(event: Event) {
    event.preventDefault();
    const form = new FormData(event.target as HTMLFormElement);
    this.decide({
      decision: "new",
      name: String(form.get("name")),
      pelage: (form.get("pelage") || null) as Pelage | null,
      marks: String(form.get("marks")),
    });
  }

  render() {
    const problem = this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing;
    const sighting = this.queue?.[0];
    if (!this.session?.email) {
      return html`<div class="page" style="display:grid;gap:16px;justify-items:start">
        <h1>Review sightings</h1>
        <p>Seal experts confirm who each new photo shows. Sign in with the Google account the project has on its list.</p>
        <div id="google"></div>
        ${this.session && !this.session.googleClientId ? html`<p class="soft">Sign-in has not been set up yet.</p>` : nothing}
        ${problem}
      </div>`;
    }
    if (!sighting) {
      return html`<div class="page" style="display:grid;gap:12px;justify-items:start">
        <h1>${this.queue ? "Nothing left to review" : "Review sightings"}</h1>
        <p class="soft">${this.queue ? "New photos appear here as people send them." : "Loading…"}</p>
        ${this.queue && !api.preview ? html`<button @click=${this.leave}>Sign out</button>` : nothing}
        ${problem}
      </div>`;
    }
    return html`
      <div class="page" style="padding-bottom:20px">
        <div class="head">
          <div>
            <h1>${this.queue!.length === 1 ? "1 photo to review" : `${this.queue!.length} photos to review`}</h1>
            <p class="soft">${this.said(sighting)}</p>
          </div>
          ${api.preview ? nothing : html`<button @click=${this.leave}>Sign out</button>`}
        </div>
      </div>
      <seal-compare .seals=${this.seals} .sighting=${sighting} .startWith=${sighting.proposedSealId} @pick=${(e: CustomEvent<Seal | null>) => (this.picked = e.detail)}>
        <div class="actions">
          ${this.naming ? this.newSeal() : this.choices()} ${problem}
        </div>
      </seal-compare>
    `;
  }

  private said(sighting: Sighting) {
    const who = sighting.contributor || (sighting.source === "camera-trap" ? "A camera trap" : "Someone");
    const from = sighting.source === "camera-trap" && sighting.contributor ? " (camera trap)" : "";
    const seal = this.seals.find((s) => s.id === sighting.proposedSealId);
    if (sighting.proposal === "match" && seal) return `${who}${from} thinks this is ${seal.name}.`;
    if (sighting.proposal === "new") return `${who}${from} thinks this is none of the known seals.`;
    if (sighting.proposal === "unsure") return `${who}${from} could not tell.`;
    return `${who}${from} sent this without an answer.`;
  }

  private choices() {
    return html`<div class="answers">
      <button class="yes" ?disabled=${this.busy || !this.picked} @click=${() => this.decide({ decision: "match", sealId: this.picked!.id })}>${this.picked ? `Confirm ${this.picked.name}` : "Confirm"}</button>
      <button ?disabled=${this.busy} @click=${() => (this.naming = true)}>New seal</button>
      <button ?disabled=${this.busy} @click=${() => this.decide({ decision: "unresolved" })}>Can't tell</button>
      <button ?disabled=${this.busy} @click=${() => this.decide({ decision: "reject" })}>Not usable</button>
    </div>`;
  }

  private newSeal() {
    return html`<form @submit=${this.saveNew}>
      <div class="two">
        <div><label for="name">Name, from its markings</label><input id="name" name="name" type="text" required maxlength="80" /></div>
        <div><label for="pelage">Coat</label><select id="pelage" name="pelage">
          <option value="">Not sure</option>${PELAGES.map((p) => html`<option value=${p.value}>${p.label}</option>`)}
        </select></div>
      </div>
      <div><label for="marks">Marks to know it by</label><textarea id="marks" name="marks" rows="3" maxlength="2000"></textarea></div>
      <div class="row">
        <button class="yes" ?disabled=${this.busy}>Add to the catalog</button>
        <button type="button" @click=${() => (this.naming = false)}>Back</button>
      </div>
    </form>`;
  }

  private leave() {
    this.attempt(async () => {
      await api.signOut();
      location.reload();
    });
  }
}

function loadGoogle(): Promise<void> {
  if ("google" in window) return Promise.resolve();
  return new Promise((done, fail) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.onload = () => done();
    script.onerror = () => fail(new Error("Google sign-in could not be loaded."));
    document.head.append(script);
  });
}
