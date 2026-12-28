/** Runs in the page. Section 7 of the specification has the limits. */
export function findProblems(): string[] {
  const problems: string[] = [];
  if (document.documentElement.scrollWidth > window.innerWidth) problems.push("too wide");

  for (const control of document.querySelectorAll("a, button, input, select, textarea, summary")) {
    // A person taps the label of a check box.
    const target = control.closest("label.choice") ?? control;
    const { height } = target.getBoundingClientRect();
    if (height < 48) problems.push(`${height.toString()} px high: ${target.textContent}`);
  }

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const element = node.parentElement;
    if (element === null || node.textContent?.trim() === "") continue;
    if (element.getClientRects().length === 0) continue;
    const contrast = contrastOf(getComputedStyle(element).color, backgroundOf(element));
    if (contrast < 4.5) problems.push(`contrast ${contrast.toFixed(1)}: ${node.textContent ?? ""}`);
  }
  return problems;

  function backgroundOf(start: Element): string {
    for (let element: Element | null = start; element !== null; element = element.parentElement) {
      const color = getComputedStyle(element).backgroundColor;
      if (color !== "rgba(0, 0, 0, 0)") return color;
    }
    return "rgb(255, 255, 255)";
  }

  function contrastOf(first: string, second: string): number {
    const [dark = 0, light = 0] = [luminance(first), luminance(second)].sort((a, b) => a - b);
    return (light + 0.05) / (dark + 0.05);
  }

  function luminance(color: string): number {
    const [red = 0, green = 0, blue = 0] = (color.match(/[\d.]+/g) ?? []).map((part) => {
      const value = Number(part) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  }
}
