import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import { START, between, bigEnough, drag, type Handle } from "./box.ts";
import { base } from "./styles.ts";
import type { Box } from "./types.ts";

/** A photo with a box to put around the seal. Fires "box" as the box changes. */
@customElement("box-picker")
export class BoxPicker extends LitElement {
  static styles = [
    base,
    css`
      :host { display: grid; place-items: center; background: #001a29; border-radius: 10px; overflow: hidden; }
      .frame { position: relative; touch-action: none; cursor: crosshair; overflow: hidden; }
      img { max-height: 62vh; user-select: none; }
      .box { position: absolute; border: 2px solid #fff; box-shadow: 0 0 0 9999px rgb(0 26 41 / 0.6); cursor: move; }
      .handle { position: absolute; width: 44px; height: 44px; display: grid; place-items: center; }
      .handle::after { content: ""; width: 14px; height: 14px; border-radius: 50%; background: #fff; border: 2px solid var(--teal); }
      .nw { left: -22px; top: -22px; cursor: nwse-resize; } .se { right: -22px; bottom: -22px; cursor: nwse-resize; }
      .ne { right: -22px; top: -22px; cursor: nesw-resize; } .sw { left: -22px; bottom: -22px; cursor: nesw-resize; }
    `,
  ];

  @property() src = "";
  @property({ attribute: false }) box: Box = START;

  private down(event: PointerEvent) {
    event.preventDefault();
    const frame = event.currentTarget as HTMLElement;
    const edges = frame.getBoundingClientRect();
    const at = (e: PointerEvent) => [(e.clientX - edges.left) / edges.width, (e.clientY - edges.top) / edges.height] as const;
    const handle = (event.target as HTMLElement).dataset.handle as Handle | undefined;
    const [x0, y0] = at(event);
    const before = this.box;
    frame.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) => {
      const [x, y] = at(e);
      const next = handle ? drag(before, handle, x - x0, y - y0) : between(x0, y0, x, y);
      if (bigEnough(next)) this.change(next);
    };
    frame.addEventListener("pointermove", move);
    const stop = () => frame.removeEventListener("pointermove", move);
    frame.addEventListener("pointerup", stop, { once: true });
    frame.addEventListener("pointercancel", stop, { once: true });
  }

  private key(event: KeyboardEvent) {
    const step = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[event.key];
    if (!step) return;
    event.preventDefault();
    this.change(drag(this.box, event.shiftKey ? "se" : "move", step[0]!, step[1]!));
  }

  private change(box: Box) {
    this.box = box;
    this.dispatchEvent(new CustomEvent<Box>("box", { detail: box }));
  }

  render() {
    const percent = (v: number) => `${v * 100}%`;
    const { left, top, right, bottom } = this.box;
    return html`
      <div class="frame" @pointerdown=${this.down}>
        <img src=${this.src} alt="Your photo" draggable="false" />
        <div
          class="box"
          data-handle="move"
          tabindex="0"
          role="group"
          aria-label="Box around the seal. Arrow keys move it, and Shift with arrow keys resizes it."
          style="left:${percent(left)};top:${percent(top)};width:${percent(right - left)};height:${percent(bottom - top)}"
          @keydown=${this.key}
        >
          ${["nw", "ne", "sw", "se"].map((h) => html`<div class="handle ${h}" data-handle=${h}></div>`)}
        </div>
      </div>
    `;
  }
}
