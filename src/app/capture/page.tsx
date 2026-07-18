import { getCurrentUser } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { CaptureForm } from "./capture-form";

export const dynamic = "force-dynamic";

export default async function CapturePage() {
  const me = await getCurrentUser();
  if (!me) redirect("/login");

  return <CaptureForm me={{ name: me.name, teamName: me.teamName }} />;
}
