import type Quill from "quill";
import { BlotDrag } from "./blotDrag";
import {
  calculateResizeScale,
  type BlotResizeState,
} from "./blotResize";
import BlotResizeOverlay from "./blotResizeOverlay";

interface ImageInteractionOptions {
  allowResizing?: boolean;
  allowFormulaEdit?: boolean;
}

interface FormulaModule {
  openFormulaDialog?(image: HTMLImageElement): void;
}

const HIDE_DELAY = 120;

/** Hover controls for resizing images and single-click editing for formula images. */
class ImageInteraction {
  quill: Quill;
  options: ImageInteractionOptions;
  overlay?: BlotResizeOverlay;
  image: HTMLImageElement | null = null;
  blotDrag: BlotDrag;
  hideTimer?: number;

  constructor(quill: Quill, options: ImageInteractionOptions = {}) {
    this.quill = quill;
    this.options = options;
    if (options.allowResizing) this.createResizeOverlay();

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

    this.overlay = new BlotResizeOverlay({
      mount: container,
      boundary: this.quill.root,
      gap: 4,
      classNames: {
        overlay: "ql-image-resize-overlay",
        frame: "ql-image-resize-frame",
        tip: "ql-image-resize-tip",
        handle: "ql-image-resize-handle",
        handleVisual: "ql-image-resize-handle__visual",
      },
      tipText: "点击编辑公式",
      showTip: target => target.hasAttribute("data-latex"),
      handleTitles: {
        "top-left": "拖拽左上角调整图片大小",
        "top-right": "拖拽右上角调整图片大小",
        "bottom-right": "拖拽右下角调整图片大小",
        "bottom-left": "拖拽左下角调整图片大小",
      },
      canResize: target =>
        target instanceof HTMLImageElement &&
        target === this.image &&
        this.quill.isEnabled(),
      onResize: this.onResize,
      onResizeEnd: this.onResizeEnd,
    });
    const overlayElement = this.overlay.element;
    this.quill.root.addEventListener("pointerover", this.onPointerOver);
    this.quill.root.addEventListener("pointerout", this.onPointerOut);
    overlayElement.addEventListener("pointerover", this.onPointerOverOverlay);
    overlayElement.addEventListener("pointerout", this.onPointerOut);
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
    if (this.overlay?.isResizing || !this.overlay) return;

    const nextTarget = event.relatedTarget;
    if (
      nextTarget instanceof Node &&
      (this.overlay.isElement(nextTarget) || nextTarget === this.image)
    ) {
      return;
    }

    this.scheduleHide();
  };

  show(image: HTMLImageElement) {
    if (
      !this.quill.isEnabled() ||
      !this.overlay ||
      !this.quill.root.contains(image)
    ) return;

    this.cancelHide();
    this.image = image;
    this.overlay.show(image);
  }

  hide() {
    this.cancelHide();
    this.image = null;
    this.overlay?.hide();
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
    this.overlay?.update();
  };

  onResize = (state: BlotResizeState, event: PointerEvent) => {
    const image = state.target;
    if (!(image instanceof HTMLImageElement) || !this.quill.isEnabled()) {
      this.overlay?.resize.finish(event);
      return;
    }

    const maxScale = Math.max(
      this.quill.root.clientWidth / Math.max(state.startWidth, 1),
      0.2,
    );
    const scale = calculateResizeScale(state, event, {
      min: 0.2,
      max: maxScale,
    });
    if (scale === null) return;

    image.setAttribute("width", `${Math.round(state.startWidth * scale)}`);
    image.setAttribute("height", `${Math.round(state.startHeight * scale)}`);
    this.overlay?.update();
  };

  onResizeEnd = () => {
    if (this.quill.isEnabled()) this.quill.update("user");
    this.overlay?.update();
  };
}

export default ImageInteraction;
