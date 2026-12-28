import { render } from "preact";
import { StaffApp } from "./staff-app.tsx";

const app = document.getElementById("app");
if (app === null) throw new Error("index.html has no element with the id app");
render(<StaffApp />, app);
