import type { MetadataRoute } from "next";

const disallowedAiCrawlers = [
  "Amazonbot",
  "Applebot-Extended",
  "Bytespider",
  "CCBot",
  "ChatGPT-User",
  "Claude-Web",
  "ClaudeBot",
  "Diffbot",
  "FacebookBot",
  "GPTBot",
  "Google-Extended",
  "OAI-SearchBot",
  "Omgilibot",
  "PerplexityBot",
  "anthropic-ai",
  "cohere-ai",
  "meta-externalagent",
];

/**
 * Blocks AI training/scraping bots and internal APIs while allowing standard search engines to read
 * `X-Robots-Tag: noindex` (so accidentally shared links are dropped rather than listed as bare URLs)
 * and allowing chat link-preview unfurlers to read Open Graph metadata.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: disallowedAiCrawlers, disallow: "/" },
      { userAgent: "*", allow: "/", disallow: ["/api/", "/eve/"] },
    ],
  };
}
