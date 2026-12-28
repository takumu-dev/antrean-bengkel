import { render } from "preact";
import { QueuePage } from "./queue-page.tsx";

const app = document.getElementById("app");
if (app === null) throw new Error("index.html has no element with the id app");
render(<QueuePage />, app);
