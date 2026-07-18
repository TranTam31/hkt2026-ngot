import "dotenv/config";
import { applyRawContextLifecycle } from "../src/lib/ingestion/lifecycle";
import { reindexPendingRawContext } from "../src/lib/ingestion/reindex";

const reindex = await reindexPendingRawContext();
const lifecycle = await applyRawContextLifecycle();
console.log(JSON.stringify({ reindex, lifecycle }, null, 2));
