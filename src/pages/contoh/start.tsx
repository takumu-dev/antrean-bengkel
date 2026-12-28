import type { JSX } from "preact";
import { text } from "../text.ts";
import { customerAddress, staffAddress, tvAddress } from "./address.ts";
import { sampleCustomerJobId } from "./sample-data.ts";

export function Start(): JSX.Element {
  const { sample } = text;
  const choices = [
    {
      name: text.roles.front_desk,
      explanation: sample.explanation.front_desk,
      address: staffAddress("front_desk", "sign-in"),
    },
    {
      name: text.roles.mechanic,
      explanation: sample.explanation.mechanic,
      address: staffAddress("mechanic", "sign-in"),
    },
    {
      name: text.roles.owner,
      explanation: sample.explanation.owner,
      address: staffAddress("owner", "sign-in"),
    },
    {
      name: sample.customer,
      explanation: sample.explanation.customer,
      address: customerAddress(sampleCustomerJobId),
    },
    { name: sample.tv, explanation: sample.explanation.tv, address: tvAddress },
  ];
  return (
    <>
      <h1>{sample.title}</h1>
      <p>{sample.chooseRole}</p>
      {choices.map(({ name, explanation, address }) => (
        <a key={address} class="card" href={address}>
          <strong>{name}</strong>
          <span>{explanation}</span>
        </a>
      ))}
    </>
  );
}
