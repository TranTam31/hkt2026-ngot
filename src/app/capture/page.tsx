import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { syncState } from "@/lib/db/schema";
import { CaptureForm } from "./capture-form";
import { GmailPanel } from "./gmail-panel";

export const dynamic = "force-dynamic";

export default async function CapturePage() {
  const me = await getCurrentUser();
  if (!me) redirect("/login");

  // Đã kết nối Gmail chưa? (có sync_state + access token)
  const [gmail] = await db
    .select({ id: syncState.id, token: syncState.accessToken })
    .from(syncState)
    .where(and(eq(syncState.userId, me.id), eq(syncState.sourceType, "gmail")))
    .limit(1);
  const gmailConnected = Boolean(gmail?.token);

  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <Link
        href="/ask"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Về trợ lý
      </Link>
      <div className="mb-6">
        <GmailPanel connected={gmailConnected} />
      </div>
      <CaptureForm me={{ name: me.name, teamName: me.teamName }} />
    </main>
  );
}
