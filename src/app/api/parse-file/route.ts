import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { parseUploadedFile } from "@/lib/ingestion/parse-file";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const me = await getCurrentUser();
    if (!me) {
      return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
    }

    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Thiếu file." }, { status: 400 });
    }

    const parsed = await parseUploadedFile(file);
    return NextResponse.json(parsed);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi đọc file.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
