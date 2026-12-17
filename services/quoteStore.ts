import path from "node:path";
import type { Quote } from "../types/quote";
import type { QuoteStore } from "../types/store";
import { readJsonFile, STORAGE_DIR, writeJsonFile } from "./jsonStore";

export function createQuoteStore(file = path.join(STORAGE_DIR, "quotes.json")): QuoteStore {
  const list = () => readJsonFile<Quote[]>(file, []);

  return {
    list,
    get: (quoteId) => list().find((q) => q.quote_id === quoteId),
    save(quote) {
      const quotes = list();
      const index = quotes.findIndex((q) => q.quote_id === quote.quote_id);
      if (index === -1) quotes.push(quote);
      else quotes[index] = quote;
      writeJsonFile(file, quotes);
    },
  };
}
