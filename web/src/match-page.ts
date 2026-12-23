import ExifReader from "exifreader";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { api, fromSample } from "./api.ts";
import { START } from "./box.ts";
import "./box-picker.ts";
import { sealTitle } from "./order.ts";
import "./seal-compare.ts";
import { base } from "./styles.ts";
import { PLACES, SIDES, type Answer, type Box, type Sample, type Seal, type Side, type Sighting } from "./types.ts";

type Step = "choose" | "describe" | "compare" | "done";

/** Upload a photo, box the seal, compare it with known seals, and say who it is. */
@customElement("match-page")
export class MatchPage extends LitElement {
  static styles = [
    base,
    css`
      .hero { background: var(--deep); color: #fff; }
      .hero .page { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: clamp(24px, 4vw, 56px); align-items: center; }
      .hero p { color: #d3e0e5; margin-top: 14px; font-size: 1.1rem; }
      .wall { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
      .wall a { display: block; position: relative; border-radius: 8px; overflow: hidden; color: #fff; }
      .wall img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; }
      .wall span { position: absolute; inset: auto 0 0; padding: 18px 9px 5px; font-size: 0.875rem; background: linear-gradient(transparent, rgb(0 26 41 / 0.85)); }
      .drop { margin-top: 24px; border: 2px dashed #7fa3b1; border-radius: 12px; padding: 22px; display: grid; gap: 10px; justify-items: start; position: relative; }
      .drop.over { background: #0b4562; border-style: solid; }
      .drop .button { background: var(--kelp); border-color: var(--kelp); color: var(--deep); font-weight: 600; }
      .drop input { position: absolute; inset: 0; opacity: 0; width: 100%; height: 100%; cursor: pointer; }
      .drop input:focus-visible ~ .button { outline: 3px solid #fff; outline-offset: 2px; }
      .drop p { margin: 0; font-size: 0.95rem; }
      .samples { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px; margin-top: 16px; }
      .samples button { padding: 0; overflow: hidden; }
      .samples img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; }
      .tips { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 24px; }
      .tips p { margin-top: 4px; }
      .describe { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(280px, 1fr); gap: 28px; align-items: start; margin-top: 20px; }
      form { display: grid; gap: 20px; }
      .two { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
      .agree { display: grid; grid-template-columns: 24px 1fr; gap: 10px; font-weight: 400; margin: 0; }
      .agree input { width: 22px; height: 22px; margin: 1px 0 0; accent-color: var(--action); }
      .answers { display: grid; gap: 10px; grid-template-columns: 1.6fr 1fr 1fr; }
      .answers button { border-color: #56788a; background: transparent; color: #fff; }
      .answers .yes { background: var(--kelp); border-color: var(--kelp); color: var(--deep); font-weight: 600; }
      .compare-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; align-items: end; padding-bottom: 20px; }
      @media (max-width: 760px) {
        .hero .page, .describe { grid-template-columns: minmax(0, 1fr); }
        .answers { grid-template-columns: 1fr 1fr; } .answers .yes { grid-column: 1 / -1; }
      }
    `,
  ];

  @property({ attribute: false }) seals: Seal[] = [];
  @property({ attribute: false }) samples: Sample[] = [];
  @state() private step: Step = "choose";
  @state() private file: File | null = null;
  @state() private url = "";
  @state() private box: Box = START;
  @state() private side: Side | null = null;
  @state() private date = "";
  @state() private place = "";
  @state() private agreed = false;
  @state() private busy = false;
  @state() private error = "";
  @state() private over = false;
  @state() private sighting: Sighting | null = null;
  @state() private picked: Seal | null = null;
  @state() private answer: Answer | null = null;

  private async choose(file: File | undefined | null) {
    this.over = false;
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      this.error = "Please choose a JPEG, PNG or WebP photo.";
      return;
    }
    URL.revokeObjectURL(this.url);
    this.file = file;
    this.url = URL.createObjectURL(file);
    this.box = START;
    this.side = null;
    this.error = "";
    this.step = "describe";
    this.date = await dateTaken(file);
  }

  private async send(event: Event) {
    event.preventDefault();
    if (!this.side) {
      this.error = "Say which side of the seal the photo shows.";
      return;
    }
    const form = new FormData(event.target as HTMLFormElement);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    this.busy = true;
    this.error = "";
    try {
      this.sighting = await api.upload({
        file: this.file!,
        box: this.box,
        side: this.side,
        date: text("date"),
        place: text("place"),
        source: form.has("trap") ? "camera-trap" : "person",
        contributor: text("contributor"),
        comment: text("comment"),
      });
      this.show("compare");
    } catch (error) {
      this.error = (error as Error).message;
    } finally {
      this.busy = false;
    }
  }

  private show(step: Step) {
    this.step = step;
    window.scrollTo(0, 0);
  }

  private async say(answer: Answer) {
    this.busy = true;
    this.error = "";
    try {
      await api.propose(this.sighting!, answer);
      this.answer = answer;
      this.show("done");
    } catch (error) {
      this.error = (error as Error).message;
    } finally {
      this.busy = false;
    }
  }

  private again() {
    this.sighting = this.answer = this.file = null;
    this.error = "";
    this.agreed = false;
    this.show("choose");
  }

  render() {
    return { choose: this.chooseStep, describe: this.describeStep, compare: this.compareStep, done: this.doneStep }[this.step].call(this);
  }

  private problem() {
    return this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing;
  }

  private chooseStep() {
    const wall = this.seals.filter((s) => s.photos.some((p) => p.side === "front")).filter((_, i) => i % 4 === 1).slice(0, 9);
    return html`
      <div class="hero">
        <div class="page">
          <div>
            <h1>Which seal did you see?</h1>
            <p>Every harbour seal has its own pattern of spots. Compare your photo with ${this.seals.length} known seals from Shilshole Bay and the Ballard Locks.</p>
            <div
              class="drop ${this.over ? "over" : ""}"
              @dragover=${(e: DragEvent) => { e.preventDefault(); this.over = true; }}
              @dragleave=${() => (this.over = false)}
              @drop=${(e: DragEvent) => { e.preventDefault(); this.choose(e.dataTransfer?.files[0]); }}
            >
              <input type="file" id="photo" accept="image/jpeg,image/png,image/webp" aria-label="Choose a photo of a seal" @change=${(e: Event) => this.choose((e.target as HTMLInputElement).files?.[0])} />
              <span class="button">Choose a photo</span>
              <p>or drop one here. The original file works better than a screenshot.</p>
            </div>
            ${this.problem()}
          </div>
          <div class="wall">
            ${wall.map((s) => html`<a href="#seal-${s.id}"><img src=${s.photos.find((p) => p.side === "front")!.url} alt="" /><span>${s.name}</span></a>`)}
          </div>
        </div>
      </div>
      ${this.samples.length
        ? html`<div class="page">
            <h2>No photo handy? Try one of these</h2>
            <p class="soft">Each is a real photo held back from the catalog, so the suggestions have to find its seal.</p>
            <div class="samples">
              ${this.samples.map(
                (s, i) => html`<button aria-label="Sample photo ${i + 1}" @click=${() => { this.sighting = fromSample(s); this.show("compare"); }}><img src=${s.photo.url} alt="" /></button>`,
              )}
            </div>
          </div>`
        : nothing}
      <div class="page tips">
        <div><h3>Fill the frame with the head</h3><p class="soft">Spots around the eyes, ears and cheeks tell seals apart. Blurry or distant heads rarely match.</p></div>
        <div><h3>One side is not the other</h3><p class="soft">The left and right patterns differ. Send a photo of each side if you have both.</p></div>
        <div><h3>Keep your distance</h3><p class="soft">Stay at least 100 yards away and use your zoom. If a seal looks at you or moves off, you are too close.</p></div>
      </div>
    `;
  }

  private describeStep() {
    return html`
      <div class="page">
        <h1>Put the box around the head</h1>
        <p class="soft">Drag a new box or pull its corners. Include the neck if you can see spots there, and leave out other seals.</p>
        <div class="describe">
          <box-picker src=${this.url} .box=${this.box} @box=${(e: CustomEvent<Box>) => (this.box = e.detail)}></box-picker>
          <form @submit=${this.send}>
            <fieldset>
              <legend>What does the photo show?</legend>
              <div class="choices">
                ${SIDES.map(
                  (s) => html`<label><input type="radio" name="side" value=${s.value} .checked=${this.side === s.value} @change=${() => (this.side = s.value)} /><span>${s.label}</span></label>`,
                )}
              </div>
              <p class="small soft" style="margin-top:6px">The seal's own left or right.</p>
            </fieldset>
            <div class="two">
              <div><label for="date">Date</label><input id="date" name="date" type="date" .value=${this.date} /></div>
              <div>
                <label for="place">Place</label>
                <input id="place" name="place" type="text" list="places" maxlength="120" .value=${this.place} @input=${(e: Event) => (this.place = (e.target as HTMLInputElement).value)} />
                <datalist id="places">${PLACES.map((p) => html`<option value=${p}></option>`)}</datalist>
              </div>
            </div>
            <div><label for="contributor">Photo credit (optional, shown publicly)</label><input id="contributor" name="contributor" type="text" maxlength="80" autocomplete="name" /></div>
            <div><label for="comment">Anything reviewers should know? (optional)</label><textarea id="comment" name="comment" rows="2" maxlength="2000"></textarea></div>
            <label class="agree"><input type="checkbox" name="trap" /><span>This is from a camera trap</span></label>
            ${api.preview
              ? html`<p class="small soft">This is a preview. Your photo stays in this browser.</p>`
              : html`<label class="agree"><input type="checkbox" required .checked=${this.agreed} @change=${(e: Event) => (this.agreed = (e.target as HTMLInputElement).checked)} /><span>I took this photo or may share it. The cropped photo, its date and its place may be published under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>. The original file and its GPS location stay private.</span></label>`}
            ${this.problem()}
            <div class="row">
              <button class="primary" ?disabled=${this.busy}>${this.busy ? "Looking for matches…" : "Compare with known seals"}</button>
              <button type="button" ?disabled=${this.busy} @click=${this.again}>Start over</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  private compareStep() {
    const suggested = this.sighting!.suggestions.length > 0;
    return html`
      <div class="page" style="padding-bottom:0">
        <div class="compare-head">
          <div>
            <h1>Do the spots match?</h1>
            <p class="soft">${suggested ? "The likeliest seals come first. The suggestions are often wrong, so trust your eyes." : "Step through the known seals. Picking a coat color shortens the list."}</p>
          </div>
          <button @click=${this.again}>Start over</button>
        </div>
      </div>
      <seal-compare .seals=${this.seals} .sighting=${this.sighting!} @pick=${(e: CustomEvent<Seal | null>) => (this.picked = e.detail)}>
        <div>
          <div class="answers">
            <button class="yes" ?disabled=${this.busy || !this.picked} @click=${() => this.say({ answer: "match", sealId: this.picked!.id })}>${this.picked ? `This is ${this.picked.name}` : "This one"}</button>
            <button ?disabled=${this.busy} @click=${() => this.say({ answer: "new" })}>None of these</button>
            <button ?disabled=${this.busy} @click=${() => this.say({ answer: "unsure" })}>I can't tell</button>
          </div>
          ${this.problem()}
        </div>
      </seal-compare>
    `;
  }

  private doneStep() {
    const answer = this.answer!;
    const seal = answer.answer === "match" ? this.seals.find((s) => s.id === answer.sealId) : null;
    return html`
      <div class="page" style="display:grid;gap:18px;justify-items:start">
        <h1>${seal ? `You matched ${seal.name}` : answer.answer === "new" ? "This may be a new seal" : "Thanks for looking"}</h1>
        <p>${api.preview
          ? "In this preview nothing is sent. Open Review to see your photo the way a seal expert would."
          : "A seal expert will check it. Once they confirm who it is, your photo joins the catalog and helps find the same seal next time."}</p>
        <img src=${this.sighting!.photo.url} alt="Your photo" style="max-height:300px;border-radius:10px" />
        <div class="row">
          <button class="primary" @click=${this.again}>Match another photo</button>
          ${seal ? html`<a class="button" href="#seal-${seal.id}">See ${sealTitle(seal)}</a>` : nothing}
        </div>
      </div>
    `;
  }
}

/** The day the camera recorded, or nothing. */
async function dateTaken(file: File): Promise<string> {
  try {
    const tags = await ExifReader.load(file);
    const match = /^(\d{4}):(\d\d):(\d\d)/.exec(tags.DateTimeOriginal?.description ?? "");
    return match ? `${match[1]}-${match[2]}-${match[3]}` : "";
  } catch {
    return "";
  }
}
