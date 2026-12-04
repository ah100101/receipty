import { createCn } from "cn/config";

/**
 * Tailwind class merger aware of Paper Route's custom typography utilities (`text-title`,
 * `text-section`, `text-body`, `text-meta`) so `cn` treats them as font sizes rather than colors.
 */
export const cn = createCn({
  extend: {
    classGroups: {
      "font-size": [{ text: ["title", "section", "body", "meta"] }],
    },
  },
});
