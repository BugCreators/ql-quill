import Quill from "quill";
import { Delta, type Op, type Parchment } from "quill/core";

type BlotOperation = Op & {
  insert: string | Record<string, unknown>;
};

interface DragState {
  target: HTMLElement;
  pointerId: number;
  startX: number;
  startY: number;
  sourceIndex: number;
  operation: BlotOperation;
  moved: boolean;
}

export interface BlotDragOptions {
  /** CSS selector for the inline blot element that can be moved. */
  selector: string;
  /** Class applied to the source while the pointer is dragging it. */
  draggingClass?: string;
  /** Called after the pointer crosses the drag threshold and before the preview is cloned. */
  onStart?(target: HTMLElement): void;
  /** Optional predicate for filtering matching DOM elements by their Delta operation. */
  canDrag?(target: HTMLElement, operation: Op): boolean;
}

const MOVE_THRESHOLD = 5;

/** Reorders inline Quill embeds with a pointer preview and a Delta update. */
export class BlotDrag {
  quill: Quill;
  options: BlotDragOptions;
  root?: HTMLElement;
  state: DragState | null = null;
  preview?: HTMLElement;
  suppressClickUntil = 0;

  constructor(quill: Quill, options: BlotDragOptions) {
    this.quill = quill;
    this.options = options;
  }

  get isClickSuppressed() {
    return performance.now() < this.suppressClickUntil;
  }

  attach(root: HTMLElement = this.quill.root) {
    this.detach();
    this.root = root;
    root.addEventListener("pointerdown", this.onPointerDown);
    root.addEventListener("dragstart", this.onDragStart);
    return () => this.detach();
  }

  detach() {
    this.root?.removeEventListener("pointerdown", this.onPointerDown);
    this.root?.removeEventListener("dragstart", this.onDragStart);
    this.root = undefined;
    this.finish();
  }

  onPointerDown = (event: PointerEvent) => {
    const root = this.root;
    const target = event.target instanceof Element
      ? event.target.closest<HTMLElement>(this.options.selector)
      : null;
    if (
      !root ||
      !target ||
      !root.contains(target) ||
      event.button !== 0 ||
      !this.quill.isEnabled()
    ) {
      return;
    }

    const blot = Quill.find(target, true);
    if (!blot || blot instanceof Quill) return;

    const sourceIndex = this.quill.getIndex(blot as Parchment.Blot);
    const [operation] = this.quill.getContents(sourceIndex, 1).ops;
    if (
      !operation ||
      operation.insert === undefined ||
      (this.options.canDrag && !this.options.canDrag(target, operation))
    ) {
      return;
    }

    this.state = {
      target,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      sourceIndex,
      operation: operation as BlotOperation,
      moved: false,
    };
    document.addEventListener("pointermove", this.onPointerMove);
    document.addEventListener("pointerup", this.onPointerUp);
    document.addEventListener("pointercancel", this.onPointerCancel);
  };

  onDragStart = (event: DragEvent) => {
    if (
      event.target instanceof Element &&
      event.target.closest(this.options.selector)
    ) {
      event.preventDefault();
    }
  };

  onPointerMove = (event: PointerEvent) => {
    const state = this.state;
    if (!state || state.pointerId !== event.pointerId) return;
    if (!this.quill.isEnabled()) {
      this.finish();
      return;
    }

    if (!state.moved) {
      const distance = Math.hypot(
        event.clientX - state.startX,
        event.clientY - state.startY,
      );
      if (distance < MOVE_THRESHOLD) return;

      state.moved = true;
      this.options.onStart?.(state.target);
      if (this.options.draggingClass) {
        state.target.classList.add(this.options.draggingClass);
      }
      this.createPreview(state.target, event);
    } else {
      this.updatePreview(event);
    }

    event.preventDefault();
  };

  onPointerUp = (event: PointerEvent) => {
    if (!this.state || this.state.pointerId !== event.pointerId) return;
    this.finish(event);
  };

  onPointerCancel = (event: PointerEvent) => {
    if (!this.state || this.state.pointerId !== event.pointerId) return;
    this.finish();
  };

  createPreview(target: HTMLElement, event: PointerEvent) {
    const preview = target.cloneNode(true) as HTMLElement;
    if (this.options.draggingClass) {
      preview.classList.remove(this.options.draggingClass);
    }
    preview.removeAttribute("contenteditable");
    Object.assign(preview.style, {
      position: "fixed",
      zIndex: "4000",
      pointerEvents: "none",
      opacity: "0.88",
      margin: "0",
      transform: "translate(-50%, -50%)",
      filter: "drop-shadow(0 3px 8px rgb(0 0 0 / 20%))",
    });
    document.body.appendChild(preview);
    this.preview = preview;
    this.updatePreview(event);
  }

  updatePreview(event: PointerEvent) {
    if (!this.preview) return;
    this.preview.style.left = `${event.clientX}px`;
    this.preview.style.top = `${event.clientY}px`;
  }

  finish(event?: PointerEvent) {
    const state = this.state;
    this.state = null;
    document.removeEventListener("pointermove", this.onPointerMove);
    document.removeEventListener("pointerup", this.onPointerUp);
    document.removeEventListener("pointercancel", this.onPointerCancel);
    if (state && this.options.draggingClass) {
      state.target.classList.remove(this.options.draggingClass);
    }
    this.preview?.remove();
    this.preview = undefined;

    if (!state?.moved || !event || !this.quill.isEnabled()) return;

    this.suppressClickUntil = performance.now() + 400;
    const destination = this.getDropIndex(event);
    if (destination === null) return;
    this.moveBlot(destination, state.sourceIndex, state.operation);
  }

  getDropIndex(event: PointerEvent): number | null {
    const root = this.quill.root;
    const range = document.caretRangeFromPoint?.(event.clientX, event.clientY);
    const position = document.caretPositionFromPoint?.(event.clientX, event.clientY);
    let node = range ? range.startContainer : position?.offsetNode;
    let offset = range ? range.startOffset : position?.offset;
    if (!node || offset === undefined || !root.contains(node)) return null;

    if (node.nodeType !== Node.TEXT_NODE) {
      const child = node.childNodes[offset] || node.childNodes[offset - 1];
      if (child) {
        const useEnd = offset >= node.childNodes.length;
        const walker = document.createTreeWalker(child, NodeFilter.SHOW_TEXT);
        let textNode = child.nodeType === Node.TEXT_NODE ? child : walker.nextNode();
        if (useEnd) {
          while (walker.nextNode()) textNode = walker.currentNode;
        }
        if (textNode) {
          node = textNode;
          offset = useEnd ? textNode.textContent?.length || 0 : 0;
        } else {
          const childBlot = Quill.find(child, true);
          if (childBlot && !(childBlot instanceof Quill)) {
            return this.quill.getIndex(childBlot as Parchment.Blot) + (useEnd ? 1 : 0);
          }
        }
      } else if (node === root) {
        return this.quill.getLength() - 1;
      }
    }

    const blot = Quill.find(node, true);
    if (!blot || blot instanceof Quill) return null;
    const indexedBlot = blot as Parchment.Blot & {
      index?: (node: Node, offset: number) => number;
    };
    const blotOffset =
      typeof indexedBlot.index === "function"
        ? indexedBlot.index(node, offset)
        : node.nodeType === Node.TEXT_NODE
          ? offset
          : 0;
    return blotOffset < 0
      ? null
      : this.quill.getIndex(blot as Parchment.Blot) + blotOffset;
  }

  moveBlot(destination: number, source: number, operation: BlotOperation) {
    if (destination === source || destination === source + 1) return;

    const target = Math.min(destination, this.quill.getLength() - 1);
    if (target === source || target === source + 1) return;

    const move = new Delta();
    if (target > source) {
      move
        .retain(source)
        .delete(1)
        .retain(target - source - 1)
        .insert(operation.insert, operation.attributes);
    } else {
      move
        .retain(target)
        .insert(operation.insert, operation.attributes)
        .retain(source - target)
        .delete(1);
    }

    this.quill.updateContents(move, "user");
    this.quill.setSelection(target > source ? target : target + 1, 0, "silent");
  }
}
