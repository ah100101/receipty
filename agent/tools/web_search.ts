import { webSearch } from "eve/tools/web_search";

// Parallel through AI Gateway, which needs no search key. agent/hooks/record-usage.ts charges each search
// to the printer's monthly allowance, because the cost Eve reports covers model tokens only.
export default webSearch({ provider: "parallel" });
