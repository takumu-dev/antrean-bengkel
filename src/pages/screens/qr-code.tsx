import type { JSX } from "preact";
import { encode } from "uqr";
import { formatPlate } from "../../shared/plate.ts";
import { text } from "../text.ts";

interface QrCodeScreenProps {
  readonly plate: string;
  /** The full address, because a different phone opens it. */
  readonly customerAddress: string;
  readonly doneAddress: string;
}

export function QrCodeScreen(props: QrCodeScreenProps): JSX.Element {
  return (
    <>
      <h1 class="plate">{formatPlate(props.plate)}</h1>
      <p>{text.qr.explanation}</p>
      <QrCode content={props.customerAddress} />
      <a class="button" href={props.doneAddress}>
        {text.qr.done}
      </a>
      <a class="button second" href={props.customerAddress}>
        {text.qr.openCustomerPage}
      </a>
    </>
  );
}

function QrCode({ content }: { readonly content: string }): JSX.Element {
  // A phone needs an empty border of 4 modules to find the code.
  const { data, size } = encode(content, { ecc: "M", border: 4 });
  const darkModules = data.flatMap((row, y) =>
    row.flatMap((isDark, x) => (isDark ? [`M${x.toString()} ${y.toString()}h1v1h-1z`] : [])),
  );
  return (
    <svg
      class="qr-code"
      role="img"
      aria-label={text.qr.code}
      viewBox={`0 0 ${size.toString()} ${size.toString()}`}
      shape-rendering="crispEdges"
    >
      <path d={darkModules.join("")} />
    </svg>
  );
}
