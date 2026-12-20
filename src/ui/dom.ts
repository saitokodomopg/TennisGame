type Child = Node | string | null | undefined | false;

interface Props {
  class?: string;
  text?: string;
  onclick?: (e: MouseEvent) => void;
  attrs?: Record<string, string>;
  style?: Partial<CSSStyleDeclaration>;
}

/** 要素を作る小さな道具。文字は常にテキストとして入れる（HTML として解釈しない） */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.class) el.className = props.class;
  if (props.text !== undefined) el.textContent = props.text;
  if (props.onclick) el.addEventListener('click', props.onclick as EventListener);
  if (props.attrs) for (const [k, v] of Object.entries(props.attrs)) el.setAttribute(k, v);
  if (props.style) Object.assign(el.style, props.style);
  for (const c of children) if (c) el.append(c);
  return el;
}

/** 中身が変わったときだけ書き換える（毎フレーム呼んでもよい） */
export function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

/** アニメーションのクラスを付け直して、最初から再生する */
export function replay(el: HTMLElement, cls: string): void {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}
