import type { Delta } from "quill/core";
import Emitter from "quill/core/emitter";
import Quill from "../core/quill";
import type QlQuill from "../quill";
import type { QlOptions } from "../types";

interface WordCountOptions extends Pick<QlOptions, "onChange"> {
  /** 文本字数限制 */
  limit?: number;
  /** 字数超出限制时触发 */
  onLimit?(): void;
}

class WordCount {
  quill: QlQuill;
  options!: WordCountOptions;
  countTemp?: number;
  container?: HTMLElement;
  counter?: HTMLElement;
  private listening = false;
  private pendingCompositionDelta?: Delta;
  private pendingCompositionSelection?: number;
  private trimmingOverflow = false;

  constructor(quill: QlQuill, options = {}) {
    this.quill = quill;
    this.setOptions(options);
  }

  setOptions(options: WordCountOptions) {
    this.options = options;

    if (!options.limit) return;

    this.initLimiter();
    this.registerListener();
  }

  registerListener() {
    // setOptions 可能被调用多次，监听只挂一次
    if (this.listening) return;
    this.listening = true;

    this.quill.on("text-change", (delta, _oldContents, source) => {
      const { limit, onLimit, onChange } = this.options;

      const distance = this.calculate() - (limit as number);

      if (this.trimmingOverflow && distance > 0) {
        this.update();
        return;
      }

      if (this.quill.selection.composing) {
        this.pendingCompositionDelta = delta;
        this.pendingCompositionSelection =
          source === Emitter.sources.USER ? this.getChangeSelection(delta) : undefined;
      } else {
        this.pendingCompositionDelta = undefined;
        this.pendingCompositionSelection = undefined;
      }

      if (distance > 0) {
        onLimit?.();

        if (!this.quill.selection.composing) {
          this.trimOverflow(
            distance,
            delta,
            source === Emitter.sources.USER
              ? this.getChangeSelection(delta)
              : undefined,
          );
        }
      } else {
        onChange?.(this.quill.root.innerHTML, delta);
      }

      this.update();
    });
  }

  /** 输入法结束后重新检查，等待浏览器派发最后一次 input */
  checkLimit() {
    setTimeout(() => {
      const limit = this.options.limit;
      if (limit === undefined) return;

      const distance = this.calculate() - limit;
      const delta = this.pendingCompositionDelta;
      const selection = this.pendingCompositionSelection;
      this.pendingCompositionDelta = undefined;
      this.pendingCompositionSelection = undefined;

      if (distance > 0) this.trimOverflow(distance, delta, selection);
    }, 0);
  }

  /** 优先移除本次输入中超出的部分，保留光标后原有内容 */
  trimOverflow(distance: number, delta?: Delta, selectionIndex?: number) {
    const Delta = Quill.import("delta");
    let remaining = distance;
    let position = 0;
    const insertions: Array<{ index: number; length: number }> = [];
    const deletions: Array<{ index: number; length: number }> = [];

    delta?.ops.forEach(op => {
      if (typeof op.retain === "number") {
        position += op.retain;
      } else if (op.insert !== undefined) {
        const length = typeof op.insert === "string" ? op.insert.length : 1;
        if (length > 0) insertions.push({ index: position, length });
        position += length;
      }
    });

    this.trimmingOverflow = true;
    try {
      for (const insertion of insertions.reverse()) {
        if (remaining === 0) break;

        const length = Math.min(insertion.length, remaining);
        this.quill.updateContents(
          new Delta()
            .retain(insertion.index + insertion.length - length)
            .delete(length),
        );
        deletions.push({
          index: insertion.index + insertion.length - length,
          length,
        });
        remaining -= length;
      }

      // A previously over-limit document can have more overflow than this change inserted.
      if (remaining > 0) {
        const retainIndex = this.options.limit as number;
        this.quill.updateContents(
          new Delta().retain(retainIndex).delete(remaining),
        );
        deletions.push({ index: retainIndex, length: remaining });
      }
    } finally {
      this.trimmingOverflow = false;
    }

    let index = selectionIndex;
    for (const deletion of deletions) {
      index = this.moveSelectionAfterDelete(
        index,
        deletion.index,
        deletion.length,
      );
    }

    if (index !== undefined) {
      const selectionIndex = index;
      Promise.resolve().then(() => {
        this.quill.setSelection(
          Math.min(selectionIndex, this.calculate()),
          0,
          Emitter.sources.SILENT,
        );
      });
    }
  }

  private getChangeSelection(delta: Delta) {
    let position = 0;
    let selection: number | undefined;

    delta.ops.forEach(op => {
      if (typeof op.retain === "number") {
        position += op.retain;
      } else if (typeof op.insert === "string") {
        position += op.insert.length;
        selection = position;
      } else if (op.insert !== undefined) {
        position += 1;
        selection = position;
      } else if (typeof op.delete === "number") {
        selection = position;
      }
    });

    return selection;
  }

  private moveSelectionAfterDelete(
    index: number | undefined,
    deleteIndex: number,
    length: number,
  ) {
    if (index === undefined || index <= deleteIndex) return index;
    if (index <= deleteIndex + length) return deleteIndex;

    return index - length;
  }

  initLimiter() {
    if (this.container) return;

    this.container = this.quill.addContainer("ql-word-count") as HTMLElement;

    this.initCounter();

    this.container.appendChild(this.counter!);
    this.container.appendChild(
      document.createTextNode("/" + this.options.limit),
    );
  }

  initCounter() {
    this.counter = document.createElement("span");
    this.counter.classList.add("ql-word-entered");

    this.update();
  }

  calculate() {
    return this.quill.getLength() - 1;
  }

  update() {
    const count = this.calculate();

    if (count === this.countTemp) return;
    this.countTemp = count;

    if (this.counter) this.counter.innerText = String(count);
  }
}

export default WordCount;
