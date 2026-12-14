import QlQuill from "./quill";

import Dialog from "./modules/dialog";
import Locale from "./modules/locale";
import ImageUploader from "./modules/imageUploader";
import PasteFromWord from "./modules/pasteFromWord";
import WordCount from "./modules/wordCount";
import Import from "./modules/import";
import Question from "./modules/question";
import Table from "./modules/table";
import SnowTheme from "./themes/snow";

// 全量入口：注册所有模块与主题，体积换易用性；
// 只需要基础编辑能力时可直接用 src/quill 或自行按需注册。
QlQuill.register(
  {
    "modules/better-table": Table,
    "modules/dialog": Dialog,
    "modules/uploader": ImageUploader,
    "modules/locale": Locale,
    "modules/pasteFromWord": PasteFromWord,
    "modules/wordCount": WordCount,
    "modules/question": Question,
    "modules/import": Import,

    "themes/snow": SnowTheme,
  },
  true,
);

export { default as Quill } from "quill";
export { default as QlQuill } from "./quill";
export { BlotDrag } from "./modules/blotDrag";
export type { BlotDragOptions } from "./modules/blotDrag";
export { BlotResize, calculateResizeScale } from "./modules/blotResize";
export type {
  BlotResizeOptions,
  BlotResizeState,
  ResizeDirection,
  ResizeScaleOptions,
} from "./modules/blotResize";
export { BlotResizeOverlay } from "./modules/blotResizeOverlay";
export type {
  BlotResizeOverlayClassNames,
  BlotResizeOverlayOptions,
  BlotResizeOverlayStyles,
} from "./modules/blotResizeOverlay";
export * from "./types";

export default QlQuill;
