import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

const webRoot = new URL("../", import.meta.url);

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const file = new URL(specifier.slice(2) + ".ts", webRoot);
      if (existsSync(fileURLToPath(file))) return nextResolve(file.href, context);
      const index = new URL(specifier.slice(2) + "/index.ts", webRoot);
      if (existsSync(fileURLToPath(index))) return nextResolve(index.href, context);
    }
    if (/^next\/[a-z-]+$/.test(specifier)) {
      return nextResolve(`${specifier}.js`, context);
    }
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !/\.[a-z0-9]+$/i.test(specifier) &&
      context.parentURL
    ) {
      const file = new URL(specifier + ".ts", context.parentURL);
      if (existsSync(fileURLToPath(file))) return nextResolve(file.href, context);
    }
    return nextResolve(specifier, context);
  },
});
