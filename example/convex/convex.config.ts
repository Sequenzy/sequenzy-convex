import { defineApp } from "convex/server";
import sequenzy from "@sequenzy/convex/convex.config";

const app = defineApp();
app.use(sequenzy);

export default app;
