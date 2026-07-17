// Load .env.local TRƯỚC mọi import khác. Import file này đầu tiên trong script.
import { config } from "dotenv";
config({ path: ".env.local" });
