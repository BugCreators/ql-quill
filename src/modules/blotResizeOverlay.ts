import {
  BlotResize,
  type BlotResizeOptions,
  type ResizeDirection,
} from "./blotResize";

export interface BlotResizeOverlayClassNames {
  overlay?: string;
  frame?: string;
  tip?: string;
  handle?: string;
  handleVisual?: string;
}

export interface BlotResizeOverlayStyles {
  overlay?: Record<string, string>;
  frame?: Record<string, string>;
  tip?: Record<string, string>;
  handle?: Record<string, string>;
  handleVisual?: Record<string, string>;
}

export interface BlotResizeOverlayOptions<T = unknown>
  extends Pick<
    BlotResizeOptions<T>,
    "canResize" | "onResizeStart" | "onResize" | "onResizeEnd"
  > {
  /** Element that receives the overlay. */
  mount: HTMLElement;
  /** Element whose rectangle clips and bounds an absolute overlay. */
  boundary?: HTMLElement;
  /** Use viewport coordinates when the overlay is mounted on body. */
  position?: "absolute" | "fixed";
  /** Distance between the target rectangle and the frame. */
  gap?: number;
  /** Overlay and handle class names supplied by the host application. */
  classNames?: BlotResizeOverlayClassNames;
  /** Inline styles for hosts that do not provide CSS for the generated elements. */
  styles?: BlotResizeOverlayStyles;
  /** Tip text or a function that derives it from the active target. */
  tipText?: string | ((target: HTMLElement) => string);
  /** Controls whether the tip is visible for the active target. */
  showTip?: (target: HTMLElement) => boolean;
  /** Class applied to the active target while the overlay is visible. */
  targetClass?: string;
  /** Hide a fixed overlay when the viewport scrolls. */
  hideOnScroll?: boolean;
  /** Accessible labels for the four resize handles. */
  handleTitles?: Partial<Record<ResizeDirection, string>>;
}

const DIRECTIONS: ResizeDirection[] = [
  "top-left",
  "top-right",
  "bottom-right",
  "bottom-left",
];
const DEFAULT_GAP = 4;
const DEFAULT_CURSOR: Record<ResizeDirection, string> = {
  "top-left": "nwse-resize",
  "top-right": "nesw-resize",
  "bottom-right": "nwse-resize",
  "bottom-left": "nesw-resize",
};

function assignStyles(
  element: HTMLElement,
  styles: Record<string, string> | undefined,
) {
  if (styles) Object.assign(element.style, styles);
}

/** Creates and positions a reusable four-corner resize overlay. */
export class BlotResizeOverlay<T = unknown> {
  options: BlotResizeOverlayOptions<T>;
  overlay: HTMLDivElement;
  frame: HTMLDivElement;
  tip: HTMLSpanElement;
  handles: HTMLButtonElement[] = [];
  resize: BlotResize<T>;
  target: HTMLElement | null = null;
  destroyed = false;

  constructor(options: BlotResizeOverlayOptions<T>) {
    this.options = options;
    this.resize = new BlotResize<T>({
      canResize: options.canResize,
      onResizeStart: options.onResizeStart,
      onResize: options.onResize,
      onResizeEnd: options.onResizeEnd,
    });

    const classNames = options.classNames || {};
    this.overlay = document.createElement("div");
    this.overlay.className = classNames.overlay || "ql-blot-resize-overlay";
    this.overlay.hidden = true;
    assignStyles(this.overlay, {
      position: options.position === "fixed" ? "fixed" : "absolute",
      display: "block",
      boxSizing: "border-box",
      pointerEvents: "none",
      ...(options.styles?.overlay || {}),
    });

    this.frame = document.createElement("div");
    this.frame.className = classNames.frame || "ql-blot-resize-frame";
    assignStyles(this.frame, {
      position: "absolute",
      boxSizing: "border-box",
      pointerEvents: "none",
      ...(options.styles?.frame || {}),
    });

    this.tip = document.createElement("span");
    this.tip.className = classNames.tip || "ql-blot-resize-tip";
    assignStyles(this.tip, {
      position: "absolute",
      pointerEvents: "none",
      ...(options.styles?.tip || {}),
    });
    this.frame.appendChild(this.tip);

    for (const direction of DIRECTIONS) {
      const handle = document.createElement("button");
      handle.type = "button";
      handle.dataset.direction = direction;
      handle.className = classNames.handle || "ql-blot-resize-handle";
      handle.setAttribute(
        "aria-label",
        options.handleTitles?.[direction] || `拖拽${direction}角调整大小`,
      );
      handle.title = handle.getAttribute("aria-label") || "";
      assignStyles(handle, {
        position: "absolute",
        pointerEvents: "auto",
        touchAction: "none",
        cursor: DEFAULT_CURSOR[direction],
        transform: "translate(-50%, -50%)",
        ...(options.styles?.handle || {}),
      });

      const visual = document.createElement("span");
      visual.className = classNames.handleVisual || "ql-blot-resize-handle__visual";
      assignStyles(visual, {
        pointerEvents: "none",
        ...(options.styles?.handleVisual || {}),
      });
      handle.appendChild(visual);
      handle.addEventListener("pointerdown", this.onHandlePointerDown);
      this.handles.push(handle);
      this.frame.appendChild(handle);
    }

    this.overlay.appendChild(this.frame);
    options.mount.appendChild(this.overlay);
    if (options.position !== "fixed") {
      options.boundary?.addEventListener("scroll", this.update);
      window.addEventListener("resize", this.update);
    } else if (options.hideOnScroll) {
      window.addEventListener("scroll", this.hideOnScroll, true);
      window.addEventListener("resize", this.update);
    } else {
      window.addEventListener("scroll", this.update, true);
      window.addEventListener("resize", this.update);
    }
  }

  get element() {
    return this.overlay;
  }

  get isResizing() {
    return this.resize.state !== null;
  }

  isElement(element: EventTarget | null) {
    return element instanceof Node && this.overlay.contains(element);
  }

  show(target: HTMLElement) {
    if (this.destroyed || !target.isConnected) return;

    if (
      this.target &&
      this.target !== target &&
      this.options.targetClass
    ) {
      this.target.classList.remove(this.options.targetClass);
    }
    this.target = target;
    if (this.options.targetClass) target.classList.add(this.options.targetClass);
    const text = typeof this.options.tipText === "function"
      ? this.options.tipText(target)
      : this.options.tipText || "";
    this.tip.textContent = text;
    this.tip.hidden = !text || this.options.showTip?.(target) === false;
    this.overlay.hidden = false;
    this.update();
  }

  hide() {
    this.resize.finish();
    if (this.target && this.options.targetClass) {
      this.target.classList.remove(this.options.targetClass);
    }
    this.target = null;
    this.overlay.hidden = true;
  }

  update = () => {
    if (
      this.destroyed ||
      !this.target?.isConnected ||
      this.overlay.hidden
    ) {
      return;
    }

    const targetRect = this.target.getBoundingClientRect();
    const gap = this.options.gap ?? DEFAULT_GAP;
    const position = this.options.position || "absolute";
    let frameLeft: number;
    let frameTop: number;
    let frameScreenLeft: number;
    let frameScreenTop: number;
    let boundLeft: number;
    let boundTop: number;
    let boundRight: number;
    let boundBottom: number;

    if (position === "fixed") {
      Object.assign(this.overlay.style, {
        left: "0px",
        top: "0px",
        width: `${window.innerWidth}px`,
        height: `${window.innerHeight}px`,
      });
      frameLeft = targetRect.left - gap;
      frameTop = targetRect.top - gap;
      frameScreenLeft = frameLeft;
      frameScreenTop = frameTop;
      boundLeft = 0;
      boundTop = 0;
      boundRight = window.innerWidth;
      boundBottom = window.innerHeight;
    } else {
      const mountRect = this.options.mount.getBoundingClientRect();
      const boundary = this.options.boundary || this.options.mount;
      const boundaryRect = boundary.getBoundingClientRect();
      frameLeft = targetRect.left - boundaryRect.left - gap;
      frameTop = targetRect.top - boundaryRect.top - gap;
      frameScreenLeft = targetRect.left - gap;
      frameScreenTop = targetRect.top - gap;
      Object.assign(this.overlay.style, {
        left: `${boundaryRect.left - mountRect.left - this.options.mount.clientLeft}px`,
        top: `${boundaryRect.top - mountRect.top - this.options.mount.clientTop}px`,
        width: `${boundary.clientWidth}px`,
        height: `${boundary.clientHeight}px`,
      });
      boundLeft = boundaryRect.left;
      boundTop = boundaryRect.top;
      boundRight = boundaryRect.right;
      boundBottom = boundaryRect.bottom;
    }

    Object.assign(this.frame.style, {
      left: `${frameLeft}px`,
      top: `${frameTop}px`,
      width: `${targetRect.width + gap * 2}px`,
      height: `${targetRect.height + gap * 2}px`,
    });
    this.positionHandles();
    this.positionTip(
      targetRect,
      frameScreenLeft,
      frameScreenTop,
      boundLeft,
      boundTop,
      boundRight,
      boundBottom,
    );
  };

  positionHandles() {
    const positions = [
      ["0%", "0%"],
      ["100%", "0%"],
      ["100%", "100%"],
      ["0%", "100%"],
    ];
    this.handles.forEach((handle, index) => {
      handle.style.left = positions[index][0];
      handle.style.top = positions[index][1];
    });
  }

  positionTip(
    targetRect: DOMRect,
    frameScreenLeft: number,
    frameScreenTop: number,
    boundLeft: number,
    boundTop: number,
    boundRight: number,
    boundBottom: number,
  ) {
    if (this.tip.hidden) return;

    const tipRect = this.tip.getBoundingClientRect();
    const center = Math.min(
      Math.max(
        targetRect.left + targetRect.width / 2,
        boundLeft + tipRect.width / 2 + 8,
      ),
      boundRight - tipRect.width / 2 - 8,
    );
    const aboveTop = targetRect.top - (this.options.gap ?? DEFAULT_GAP) - 6;
    const placeBelow = aboveTop - tipRect.height < boundTop + 4;
    const desiredTop = placeBelow
      ? targetRect.bottom + (this.options.gap ?? DEFAULT_GAP) + 6
      : aboveTop;
    const top = Math.max(
      boundTop + 4,
      Math.min(desiredTop, boundBottom - tipRect.height - 4),
    );

    Object.assign(this.tip.style, {
      left: `${center - frameScreenLeft}px`,
      top: `${top - frameScreenTop}px`,
      transform: placeBelow ? "translateX(-50%)" : "translate(-50%, -100%)",
    });
  }

  onHandlePointerDown = (event: PointerEvent) => {
    const handle = event.currentTarget as HTMLButtonElement;
    const direction = handle.dataset.direction as ResizeDirection;
    if (this.target) this.resize.start(this.target, direction, event);
  };

  hideOnScroll = () => {
    this.hide();
  };

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.resize.detach();
    for (const handle of this.handles) {
      handle.removeEventListener("pointerdown", this.onHandlePointerDown);
    }
    if (this.options.position !== "fixed") {
      this.options.boundary?.removeEventListener("scroll", this.update);
      window.removeEventListener("resize", this.update);
    } else if (this.options.hideOnScroll) {
      window.removeEventListener("scroll", this.hideOnScroll, true);
      window.removeEventListener("resize", this.update);
    } else {
      window.removeEventListener("scroll", this.update, true);
      window.removeEventListener("resize", this.update);
    }
    this.overlay.remove();
    if (this.target && this.options.targetClass) {
      this.target.classList.remove(this.options.targetClass);
    }
    this.target = null;
  }
}

export default BlotResizeOverlay;
