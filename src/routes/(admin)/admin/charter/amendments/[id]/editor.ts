import type {
  NodeKind,
  RefStyle,
  ResolvedPart,
  Segment,
} from "$lib/domain/charter";
import type { RefTarget } from "$lib/domain/charter-editor";

/** 편집기 화면 조각들이 함께 쓰는 조작·조회 (+page.svelte가 만든다). */
export type Area = "body" | "addendum";

export interface EditorApi {
  area: Area;
  /** 이 노드의 번호 표시 ("제3조", "②", "부칙 제1조") */
  labelOf(id: string): string;
  resolve(text: readonly Segment[]): ResolvedPart[];
  /** 모양 문제 + 어긋난 참조 */
  problemsOf(id: string): string[];
  /** 개정 전과 다르면 표시 */
  changed(id: string): "added" | "changed" | null;
  isOpen(id: string): boolean;
  toggle(id: string): void;
  move(id: string, dir: -1 | 1): void;
  indent(id: string): void;
  outdent(id: string): void;
  addChild(id: string, kind: NodeKind): void;
  addSibling(id: string): void;
  remove(id: string): void;
  setTitle(id: string, title: string): void;
  setText(id: string, text: Segment[]): void;
  /** 글 칸의 커서 자리 — 참조를 그 자리에 끼운다 */
  rememberCaret(id: string, piece: number, caret: number): void;
  pickerOpenFor: string | null;
  openPicker(id: string | null): void;
  targets: RefTarget[];
  insertRef(id: string, target: RefTarget, style: RefStyle | null): void;
  styleLabel(target: RefTarget, style: RefStyle | null): string;
}
