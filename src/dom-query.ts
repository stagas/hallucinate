// Looks up an element the markup guarantees. A missing one means the markup and the code disagree.
export function queryElement<K extends keyof HTMLElementTagNameMap>(root: ParentNode, selector: K): HTMLElementTagNameMap[K]
export function queryElement<E extends Element = Element>(root: ParentNode, selector: string): E
export function queryElement(root: ParentNode, selector: string) {
  const element = root.querySelector(selector)
  if (!element) throw new Error(`Missing element ${selector}`)
  return element
}
