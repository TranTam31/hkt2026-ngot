import { listTeamsForSignup } from "@/lib/auth/actions";
import { RegisterForm } from "./register-form";

export const dynamic = "force-dynamic";

export default async function RegisterPage() {
  const teams = await listTeamsForSignup();

  return (
    <main className="mx-auto flex min-h-[80vh] max-w-sm flex-col justify-center px-6">
      <h1 className="text-2xl font-bold tracking-tight">Đăng ký</h1>
      <p className="text-muted-foreground mt-1 text-sm">
        Tạo tài khoản để bắt đầu đóng góp vào trí nhớ tổ chức.
      </p>
      <RegisterForm teams={teams} />
    </main>
  );
}
