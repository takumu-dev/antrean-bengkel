import type { JSX } from "preact";
import { text } from "../text.ts";

interface NavigationProps<Screen> {
  readonly screens: readonly Screen[];
  readonly current: string;
  readonly addressOf: (screen: Screen) => string;
}

/** The main screens of a staff member, at the end of the page. */
export function Navigation<Screen extends keyof typeof text.navigation>({
  screens,
  current,
  addressOf,
}: NavigationProps<Screen>): JSX.Element {
  return (
    <nav>
      {screens.map((screen) => (
        <a
          key={screen}
          href={addressOf(screen)}
          aria-current={screen === current ? "page" : undefined}
        >
          {text.navigation[screen]}
        </a>
      ))}
    </nav>
  );
}
