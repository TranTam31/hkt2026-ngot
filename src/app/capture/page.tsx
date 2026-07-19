import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { getGmailStatus } from "@/lib/connectors/sync";
import { CaptureForm } from "./capture-form";
import { GmailPanel } from "./gmail-panel";

export const dynamic = "force-dynamic";

export default async function CapturePage({
  searchParams,
}: {
  searchParams: Promise<{ gmail?: string }>;
}) {
  const me = await getCurrentUser();
  if (!me) redirect("/login");

  const { gmail: gmailFlash } = await searchParams;

  // Trạng thái kết nối Gmail (email + lần đồng bộ gần nhất).
  const gmail = await getGmailStatus(me.id);

  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <Link
        href="/ask"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Về trợ lý
      </Link>
      <CaptureForm me={{ name: me.name, teamName: me.teamName }}>
        <div className="mb-6">
          <GmailPanel status={gmail} flash={gmailFlash ?? null} />
        </div>
      </CaptureForm>
    </main>
  );
}
