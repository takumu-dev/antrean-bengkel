import { render } from "preact";
import { SampleApp } from "./sample-app.tsx";

const app = document.getElementById("app");
if (app === null) throw new Error("index.html has no element with the id app");
render(<SampleApp />, app);
