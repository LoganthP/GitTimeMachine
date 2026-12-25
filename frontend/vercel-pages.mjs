// A static host shows index.html at "/". On Vercel that has to be the landing page, so the app's own page gets another name.
// vercel.json sends every address that is not a file to app.html.
import { renameSync } from "node:fs";
renameSync("dist/index.html", "dist/app.html");
renameSync("dist/welcome.html", "dist/index.html");
