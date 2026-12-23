import { LitElement, css, html } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { PropertyValues } from "lit";
import { base } from "./styles.ts";

/** One photo that can be zoomed and dragged, to look closely at a few spots. */
@customElement("photo-view")
export class PhotoView extends LitElement {
  static styles = [
    base,
    css`
      :host { position: relative; overflow: hidden; background: #001a29; border-radius: 8px; }
      img { width: 100%; height: 100%; object-fit: contain; user-select: none; -webkit-user-drag: none; }
      .zoomed { cursor: grab; touch-action: none; }
      .tools { position: absolute; right: 8px; bottom: 8px; display: flex; gap: 6px; }
      .tools button { width: 44px; padding: 0; font-size: 1.35rem; background: rgb(0 26 41 / 0.8); color: #fff; border-color: rgb(255 255 255 / 0.35); }
    `,
  ];

  @property() src = "";
  @property() alt = "";
  @state() private zoom = 1;
  @state() private x = 0;
  @state() private y = 0;

  protected willUpdate(changed: PropertyValues) {
    if (changed.has("src")) this.reset();
  }

  private reset() {
    this.zoom = 1;
    this.x = this.y = 0;
  }

  private zoomBy(factor: number) {
    const zoom = Math.min(6, Math.max(1, this.zoom * factor));
    this.pan((this.x * zoom) / this.zoom, (this.y * zoom) / this.zoom, zoom);
  }

  private pan(x: number, y: number, zoom = this.zoom) {
    const reach = (size: number) => (size * (zoom - 1)) / 2;
    const hold = (v: number, size: number) => Math.min(reach(size), Math.max(-reach(size), v));
    this.zoom = zoom;
    this.x = hold(x, this.clientWidth);
    this.y = hold(y, this.clientHeight);
  }

  private down(event: PointerEvent) {
    if (this.zoom === 1) return;
    const target = event.currentTarget as HTMLElement;
    const start = { x: event.clientX - this.x, y: event.clientY - this.y };
    target.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) => this.pan(e.clientX - start.x, e.clientY - start.y);
    target.addEventListener("pointermove", move);
    const stop = () => target.removeEventListener("pointermove", move);
    target.addEventListener("pointerup", stop, { once: true });
    target.addEventListener("pointercancel", stop, { once: true });
  }

  render() {
    return html`
      <img
        class=${this.zoom > 1 ? "zoomed" : ""}
        src=${this.src}
        alt=${this.alt}
        draggable="false"
        style="transform: translate(${this.x}px, ${this.y}px) scale(${this.zoom})"
        @pointerdown=${this.down}
        @dblclick=${() => (this.zoom > 1 ? this.reset() : this.zoomBy(2.5))}
      />
      <div class="tools">
        <button aria-label="Zoom out" ?disabled=${this.zoom === 1} @click=${() => this.zoomBy(1 / 1.5)}>−</button>
        <button aria-label="Zoom in" ?disabled=${this.zoom === 6} @click=${() => this.zoomBy(1.5)}>+</button>
      </div>
    `;
  }
}
