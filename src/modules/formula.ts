import Quill from "../core/quill";
import type QlQuill from "../quill";

const Module = Quill.import("core/module");

interface FormulaOptions {
  url: string;
}

class Formula extends Module {
  iframe: HTMLIFrameElement;
  declare options: FormulaOptions;
  declare quill: QlQuill;

  constructor(quill: QlQuill, options: FormulaOptions) {
    super(quill, options);
    this.options = options;
    this.iframe = this.createIframe();

    quill.getModule("toolbar")?.addHandler("formula", this.openFormulaDialog);
  }

  createIframe() {
    const iframe = document.createElement("iframe");
    iframe.style.border = "none";
    iframe.style.height = "400px";
    iframe.style.width = "100%";
    iframe.setAttribute("src", this.options.url);
    iframe.dataset.latex = "";

    return iframe;
  }

  setSrc(src: string) {
    this.iframe.setAttribute("src", src);
  }

  setLatex(latex: string) {
    this.iframe.dataset.latex = latex;
  }

  // 插入公式弹窗
  openFormulaDialog = (img?: HTMLImageElement) => {
    const isImage = img instanceof HTMLImageElement;
    const latex = isImage ? img.dataset.latex || "" : "";

    this.setLatex(latex);

    const dialog = this.quill.getModule("dialog");
    const locale = this.quill.getModule("locale");
    this.setSrc(this.options.url + "?locale=" + locale.$L);

    dialog.open({
      width: 980,
      title: locale.$locale("插入公式"),
      content: this.iframe.outerHTML,
      onOk: close => {
        if (!window.kfe) {
          close();
          return;
        }

        window.kfe.execCommand("get.image.data", async data => {
          const sLatex = window.kfe!.execCommand<string>("get.source");

          const uploader = this.quill.getModule("uploader");

          const { url, attributes } = await uploader.uploadImageWithAttributes(
            data.img,
          );

          close();
          if (isImage) {
            Object.entries(attributes ?? {}).forEach(([name, value]) => {
              if (value === null || value === undefined) {
                img.removeAttribute(name);
              } else {
                img.setAttribute(name, String(value));
              }
            });
            img.setAttribute("src", url);
            if (sLatex) img.dataset.latex = sLatex;
            return;
          }

          this.quill.insertImage(url, sLatex, { ...attributes, src: url });
        });
      },
    });
  };
}

export default Formula;
