import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { sequenzy } from "./emails";

const http = httpRouter();

http.route({
  path: "/sequenzy-webhook",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    return await sequenzy.handleSequenzyEventWebhook(ctx, req);
  }),
});

export default http;
