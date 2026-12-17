// later-export.ts grown past MAX_ON_PAGE, so /backpacks splits into numbered pages at any real bag count.
import { MAX_ON_PAGE } from "../build/later-cards.ts";

process.env.LATER_TOTAL = String(MAX_ON_PAGE + 2);
await import("./later-export.ts");
