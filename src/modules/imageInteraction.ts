import type Quill from "quill";
import { BlotDrag } from "./blotDrag";

type HandleDirection = "top-left" | "top-right" | "bottom-right" | "bottom-left";

interface ResizeState {
  image: HTMLImageElement;
  pointerId: number;
  direction: HandleDirection;
  startX: number;
  startY: number;
  startWidth: number;
  startHeight: number;
}

interface ImageInteractionOptions {
  allowResizing?: boolean;
  allowFormulaEdit?: boolean;
}

interface FormulaModule {
  openFormulaDialog?(image: HTMLImageElement): void;
}

const HANDLE_DIRECTIONS: HandleDirection[] = [
  "top-left",
  "top-right",
  "bottom-right",
  "bottom-left",
];
const OUTLINE_GAP = 4;
const HIDE_DELAY = 120;

/** Hover controls for resizing images and single-click editing for formula images. */
class ImageInteraction {
  quill: Quill;
  options: ImageInteractionOptions;
  overlay?: HTMLDivElement;
  frame?: HTMLDivElement;
  editTip?: HTMLSpanElement;
  image: HTMLImageElement | null = null;
  resizeState: ResizeState | null = null;
  blotDrag: BlotDrag;
  hideTimer?: number;

  constructor(quill: Quill, options: ImageInteractionOptions = {}) {
    this.quill = quill;
    this.options = options;

    if (options.allowResizing) {
      this.createResizeOverlay();
    }

    this.blotDrag = new BlotDrag(quill, {
      selector: "img",
      draggingClass: "ql-image-moving",
      onStart: () => this.hide(),
    });
    this.blotDrag.attach();
    this.quill.root.addEventListener("click", this.onImageClick, true);
  }

  createResizeOverlay() {
    const container = this.quill.container;
    if (getComputedStyle(container).position === "static") {
      container.style.position = "relative";
    }

    this.overlay = document.createElement("div");
    this.overlay.className = "ql-image-resize-overlay";
    this.overlay.hidden = true;

    this.frame = document.createElement("div");
    this.frame.className = "ql-image-resize-frame";
    this.editTip = document.createElement("span");
    this.editTip.className = "ql-image-resize-tip";
    this.editTip.textContent = "点击编辑公式";
    this.editTip.hidden = true;
    this.frame.appendChild(this.editTip);

    for (const direction of HANDLE_DIRECTIONS) {
      const handle = document.createElement("button");
      handle.type = "button";
      handle.className = "ql-image-resize-handle";
      handle.dataset.direction = direction;
      handle.title = `拖拽${direction}角调整图片大小`;
      handle.setAttribute("aria-label", handle.title);

      const visual = document.createElement("span");
      visual.className = "ql-image-resize-handle__visual";
      handle.appendChild(visual);
      handle.addEventListener("pointerdown", this.onPointerDown);
      this.frame.appendChild(handle);
    }

    this.overlay.appendChild(this.frame);
    container.appendChild(this.overlay);
    this.quill.root.addEventListener("pointerover", this.onPointerOver);
    this.quill.root.addEventListener("pointerout", this.onPointerOut);
    this.overlay.addEventListener("pointerover", this.onPointerOverOverlay);
    this.overlay.addEventListener("pointerout", this.onPointerOut);
    this.quill.root.addEventListener("scroll", this.updatePosition);
    window.addEventListener("resize", this.updatePosition);
  }

  onPointerOver = (event: PointerEvent) => {
    if (event.pointerType === "touch" || !this.quill.isEnabled()) return;

    const target = event.target;
    if (target instanceof HTMLImageElement) {
      this.show(target);
    }
  };

  onPointerOverOverlay = () => {
    this.cancelHide();
  };

  onImageClick = (event: MouseEvent) => {
    if (!this.quill.isEnabled()) return;

    const target = event.target;
    if (!(target instanceof HTMLImageElement)) return;

    if (this.blotDrag.isClickSuppressed) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }

    if (this.options.allowFormulaEdit && target.hasAttribute("data-latex")) {
      const formula = this.quill.getModule("formula") as FormulaModule | undefined;
      if (typeof formula?.openFormulaDialog === "function") {
        event.preventDefault();
        event.stopImmediatePropagation();
        this.hide();
        formula.openFormulaDialog(target);
        return;
      }
    }

    if (this.options.allowResizing) {
      this.show(target);
    }
  };

  onPointerOut = (event: PointerEvent) => {
    if (this.resizeState || !this.overlay) return;

    const nextTarget = event.relatedTarget;
    if (
      nextTarget instanceof Node &&
      (this.overlay.contains(nextTarget) || nextTarget === this.image)
    ) {
      return;
    }

    this.scheduleHide();
  };

  show(image: HTMLImageElement) {
    if (
      !this.quill.isEnabled() ||
      !this.overlay ||
      !this.frame ||
      !this.quill.root.contains(image)
    ) return;

    this.cancelHide();
    this.image = image;
    this.editTip!.hidden = !image.hasAttribute("data-latex");
    this.overlay.hidden = false;
    this.updatePosition();
  }

  hide() {
    this.cancelHide();
    this.image = null;
    if (this.overlay) this.overlay.hidden = true;
  }

  cancelHide() {
    if (typeof this.hideTimer === "number") {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = undefined;
    }
  }

  scheduleHide() {
    this.cancelHide();
    this.hideTimer = window.setTimeout(() => this.hide(), HIDE_DELAY);
  }

  updatePosition = () => {
    const image = this.image;
    if (
      !this.quill.isEnabled() ||
      !this.overlay ||
      !this.frame ||
      !image ||
      !this.quill.root.contains(image)
    ) {
      this.hide();
      return;
    }

    const root = this.quill.root;
    const rootRect = root.getBoundingClientRect();
    const containerRect = this.quill.container.getBoundingClientRect();
    const imageRect = image.getBoundingClientRect();
    const frameLeft = imageRect.left - rootRect.left - OUTLINE_GAP;
    const frameTop = imageRect.top - rootRect.top - OUTLINE_GAP;

    Object.assign(this.overlay.style, {
      left: `${rootRect.left - containerRect.left - this.quill.container.clientLeft}px`,
      top: `${rootRect.top - containerRect.top - this.quill.container.clientTop}px`,
      width: `${root.clientWidth}px`,
      height: `${root.clientHeight}px`,
    });
    Object.assign(this.frame.style, {
      left: `${frameLeft}px`,
      top: `${frameTop}px`,
      width: `${imageRect.width + OUTLINE_GAP * 2}px`,
      height: `${imageRect.height + OUTLINE_GAP * 2}px`,
    });

    this.positionEditTip(imageRect, rootRect, frameLeft, frameTop);
  };

  positionEditTip(
    imageRect: DOMRect,
    rootRect: DOMRect,
    frameLeft: number,
    frameTop: number,
  ) {
    const tip = this.editTip;
    if (!tip || tip.hidden) return;

    const tipRect = tip.getBoundingClientRect();
    const left = Math.min(
      Math.max(
        imageRect.left - rootRect.left + imageRect.width / 2,
        tipRect.width / 2 + 8,
      ),
      this.quill.root.clientWidth - tipRect.width / 2 - 8,
    );
    const aboveTop = imageRect.top - rootRect.top - OUTLINE_GAP - 6;
    const placeBelow = aboveTop - tipRect.height < 4;
    const desiredTop = placeBelow
      ? imageRect.bottom - rootRect.top + OUTLINE_GAP + 6
      : aboveTop;
    const top = Math.max(
      4,
      Math.min(desiredTop, this.quill.root.clientHeight - tipRect.height - 4),
    );

    Object.assign(tip.style, {
      left: `${left - frameLeft}px`,
      top: `${top - frameTop}px`,
      transform: placeBelow ? "translateX(-50%)" : "translate(-50%, -100%)",
    });
  }

  onPointerDown = (event: PointerEvent) => {
    const image = this.image;
    const direction = (event.currentTarget as HTMLButtonElement).dataset
      .direction as HandleDirection;
    if (
      !image ||
      !HANDLE_DIRECTIONS.includes(direction) ||
      event.button !== 0 ||
      !this.quill.isEnabled()
    ) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const rect = image.getBoundingClientRect();
    this.resizeState = {
      image,
      pointerId: event.pointerId,
      direction,
      startX: event.clientX,
      startY: event.clientY,
      startWidth: rect.width,
      startHeight: rect.height,
    };

    document.addEventListener("pointermove", this.onPointerMove);
    document.addEventListener("pointerup", this.onPointerUp);
    document.addEventListener("pointercancel", this.onPointerUp);
  };

  onPointerMove = (event: PointerEvent) => {
    const state = this.resizeState;
    if (!state || state.pointerId !== event.pointerId) return;
    if (!this.quill.isEnabled()) {
      this.finishResize();
      return;
    }

    const horizontal = state.direction.endsWith("left")
      ? state.startX - event.clientX
      : event.clientX - state.startX;
    const vertical = state.direction.startsWith("top")
      ? state.startY - event.clientY
      : event.clientY - state.startY;
    const denominator =
      state.startWidth * state.startWidth + state.startHeight * state.startHeight;
    if (!denominator) return;

    const scaleDelta =
      (horizontal * state.startWidth + vertical * state.startHeight) /
      denominator;
    const maxScale = Math.max(
      this.quill.root.clientWidth / Math.max(state.startWidth, 1),
      0.2,
    );
    const scale = Math.min(maxScale, Math.max(0.2, 1 + scaleDelta));
    const width = Math.round(state.startWidth * scale);
    const height = Math.round(state.startHeight * scale);

    state.image.setAttribute("width", `${width}`);
    state.image.setAttribute("height", `${height}`);
    this.updatePosition();
  };

  onPointerUp = (event: PointerEvent) => {
    if (!this.resizeState || this.resizeState.pointerId !== event.pointerId) {
      return;
    }

    this.finishResize();
  };

  finishResize() {
    this.resizeState = null;
    document.removeEventListener("pointermove", this.onPointerMove);
    document.removeEventListener("pointerup", this.onPointerUp);
    document.removeEventListener("pointercancel", this.onPointerUp);
    if (this.quill.isEnabled()) this.quill.update("user");
    this.updatePosition();
  }
}

export default ImageInteraction;
