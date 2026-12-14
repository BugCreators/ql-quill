export type ResizeDirection =
  | "top-left"
  | "top-right"
  | "bottom-right"
  | "bottom-left";

export interface BlotResizeState<T = unknown> {
  target: HTMLElement;
  pointerId: number;
  direction: ResizeDirection;
  startX: number;
  startY: number;
  startWidth: number;
  startHeight: number;
  data?: T;
}

export interface BlotResizeOptions<T = unknown> {
  /** Optional selector for handles when using attach(). */
  handleSelector?: string;
  /** Find the resize target from the handle when no custom resolver is provided. */
  targetSelector?: string;
  /** Resolve the resizable target from a handle when using attach(). */
  getTarget?(handle: HTMLElement, event: PointerEvent): HTMLElement | null;
  /** Filter targets before a resize session starts. */
  canResize?(
    target: HTMLElement,
    direction: ResizeDirection,
    event: PointerEvent,
  ): boolean;
  /** Return custom data for the resize session, or false to cancel it. */
  onResizeStart?(
    target: HTMLElement,
    direction: ResizeDirection,
    event: PointerEvent,
    state: BlotResizeState<T>,
  ): T | false | void;
  onResize?(state: BlotResizeState<T>, event: PointerEvent): void;
  onResizeEnd?(state: BlotResizeState<T>, event?: PointerEvent): void;
}

export interface ResizeScaleOptions {
  min?: number;
  max?: number;
}

const DEFAULT_HANDLE_SELECTOR = "[data-direction]";
const DIRECTIONS = new Set<ResizeDirection>([
  "top-left",
  "top-right",
  "bottom-right",
  "bottom-left",
]);

/** Calculate a proportional scale from a resize pointer movement. */
export function calculateResizeScale(
  state: Pick<
    BlotResizeState,
    "direction" | "startX" | "startY" | "startWidth" | "startHeight"
  >,
  event: Pick<PointerEvent, "clientX" | "clientY">,
  options: ResizeScaleOptions = {},
) {
  const denominator =
    state.startWidth * state.startWidth + state.startHeight * state.startHeight;
  if (!denominator) return null;

  const horizontal = state.direction.endsWith("left")
    ? state.startX - event.clientX
    : event.clientX - state.startX;
  const vertical = state.direction.startsWith("top")
    ? state.startY - event.clientY
    : event.clientY - state.startY;
  const scaleDelta =
    (horizontal * state.startWidth + vertical * state.startHeight) /
    denominator;
  const min = options.min ?? 0.2;
  const max = Math.max(min, options.max ?? Number.POSITIVE_INFINITY);

  return Math.min(max, Math.max(min, 1 + scaleDelta));
}

/** Pointer lifecycle for resizing any Quill embed or other DOM target. */
export class BlotResize<T = unknown> {
  options: BlotResizeOptions<T>;
  root?: HTMLElement;
  state: BlotResizeState<T> | null = null;

  constructor(options: BlotResizeOptions<T> = {}) {
    this.options = options;
  }

  attach(root: HTMLElement) {
    this.detach();
    this.root = root;
    root.addEventListener("pointerdown", this.onPointerDown);

    return () => this.detach();
  }

  detach() {
    this.root?.removeEventListener("pointerdown", this.onPointerDown);
    this.root = undefined;
    this.finish();
  }

  /** Start a resize from a handle rendered outside the attached root. */
  start(target: HTMLElement, direction: ResizeDirection, event: PointerEvent) {
    return this.begin(target, direction, event);
  }

  onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;

    const root = this.root;
    const handle =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>(
            this.options.handleSelector || DEFAULT_HANDLE_SELECTOR,
          )
        : null;
    if (!root || !handle || !root.contains(handle)) return;

    const direction = handle.dataset.direction as ResizeDirection;
    if (!DIRECTIONS.has(direction)) return;

    const target =
      this.options.getTarget?.(handle, event) ||
      (this.options.targetSelector
        ? handle.closest<HTMLElement>(this.options.targetSelector)
        : null);
    if (!target) return;

    this.begin(target, direction, event);
  };

  begin(target: HTMLElement, direction: ResizeDirection, event: PointerEvent) {
    if (!DIRECTIONS.has(direction) || event.button !== 0) {
      return false;
    }
    if (
      this.options.canResize &&
      !this.options.canResize(target, direction, event)
    ) {
      return false;
    }

    const rect = target.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;

    this.finish();
    const state: BlotResizeState<T> = {
      target,
      pointerId: event.pointerId,
      direction,
      startX: event.clientX,
      startY: event.clientY,
      startWidth: rect.width,
      startHeight: rect.height,
    };
    const data = this.options.onResizeStart?.(target, direction, event, state);
    if (data === false) return false;
    if (data !== undefined) state.data = data;
    this.state = state;

    event.preventDefault();
    event.stopPropagation();
    document.addEventListener("pointermove", this.onPointerMove);
    document.addEventListener("pointerup", this.onPointerUp);
    document.addEventListener("pointercancel", this.onPointerCancel);
    return true;
  }

  onPointerMove = (event: PointerEvent) => {
    const state = this.state;
    if (!state || state.pointerId !== event.pointerId) return;

    event.preventDefault();
    this.options.onResize?.(state, event);
  };

  onPointerUp = (event: PointerEvent) => {
    if (!this.state || this.state.pointerId !== event.pointerId) return;
    this.finish(event);
  };

  onPointerCancel = (event: PointerEvent) => {
    if (!this.state || this.state.pointerId !== event.pointerId) return;
    this.finish(event);
  };

  finish(event?: PointerEvent) {
    const state = this.state;
    if (!state) return;

    this.state = null;
    document.removeEventListener("pointermove", this.onPointerMove);
    document.removeEventListener("pointerup", this.onPointerUp);
    document.removeEventListener("pointercancel", this.onPointerCancel);
    this.options.onResizeEnd?.(state, event);
  }
}

export default BlotResize;
