import { getCanonicalItems } from "@/lib/db/queries";
import { KnowledgeEnrichment } from "@/components/knowledge-enrichment";

export const dynamic = "force-dynamic";

export default async function KnowledgePage() {
  const items = await getCanonicalItems();
  return <KnowledgeEnrichment initialItems={items} />;
}
