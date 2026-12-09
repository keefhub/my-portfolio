// A ref callback that keeps one element per id in a map, so a control can be found by its row's id.
export function bindNode<T extends HTMLElement>(nodes: Map<string, T>, id: string): (node: T | null) => void {
  return (node) => {
    if (node) nodes.set(id, node);
    else nodes.delete(id);
  };
}
