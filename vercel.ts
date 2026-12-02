import { withEve } from "eve/vercel";

// One Vercel project, two services: the Next.js app and the Eve agent in agent/.
// withEve adds the agent as its own service and routes /eve/v1/* to it.
export default await withEve({
  services: {
    web: {
      framework: "nextjs",
      root: "apps/web",
      buildCommand: "pnpm build && pnpm db:migrate",
      // The app starts Eve sessions over this private address, which skips Deployment Protection.
      bindings: [{ type: "service", service: "eve", format: "url", env: "EVE_INTERNAL_URL" }],
    },
  },
  routes: [{ src: "^(.*)$", destination: { type: "service", service: "web" } }],
});
