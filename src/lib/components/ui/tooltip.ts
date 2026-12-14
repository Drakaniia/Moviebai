// Shared across instances: after one tooltip showed, the next skips the delay.
let warm = 0;

export function tooltip(node: HTMLElement, text: string) {
  let tip: HTMLDivElement | undefined;
  let timer: ReturnType<typeof setTimeout>;

  const show = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      tip = document.createElement("div");
      tip.className = "tooltip material";
      tip.setAttribute("role", "tooltip");
      tip.textContent = text;
      document.body.append(tip);
      const r = node.getBoundingClientRect();
      const t = tip.getBoundingClientRect();
      tip.style.left = `${Math.max(8, Math.min(innerWidth - t.width - 8, r.left + r.width / 2 - t.width / 2))}px`;
      tip.style.top = `${r.top - t.height - 8 < 8 ? r.bottom + 8 : r.top - t.height - 8}px`;
      requestAnimationFrame(() => tip?.classList.add("in"));
    }, Date.now() - warm < 600 ? 0 : 500);
  };
  const hide = () => {
    clearTimeout(timer);
    if (tip) warm = Date.now();
    tip?.remove();
    tip = undefined;
  };
  const hoverable = matchMedia("(hover: hover) and (pointer: fine)").matches;
  if (hoverable) node.addEventListener("pointerenter", show);
  node.addEventListener("pointerleave", hide);
  node.addEventListener("pointerdown", hide);
  node.addEventListener("focus", show);
  node.addEventListener("blur", hide);
  return {
    update(next: string) { text = next; },
    destroy() { hide(); },
  };
}
