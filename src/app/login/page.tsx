"use client";

import { useActionState } from "react";
import Link from "next/link";
import { loginAction, type AuthState } from "@/lib/auth/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function LoginPage() {
  const [state, action, pending] = useActionState<AuthState, FormData>(
    loginAction,
    null,
  );

  return (
    <main className="mx-auto flex min-h-[80vh] max-w-sm flex-col justify-center px-6">
      <h1 className="text-2xl font-bold tracking-tight">Đăng nhập</h1>
      <p className="text-muted-foreground mt-1 text-sm">
        Work Pulse — trí nhớ tổ chức.
      </p>

      <form action={action} className="mt-6 space-y-4">
        <div>
          <label className="text-sm font-medium">Tên đăng nhập</label>
          <Input name="username" autoComplete="username" className="mt-1" />
        </div>
        <div>
          <label className="text-sm font-medium">Mật khẩu</label>
          <Input
            name="password"
            type="password"
            autoComplete="current-password"
            className="mt-1"
          />
        </div>

        {state?.error && (
          <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {state.error}
          </div>
        )}

        <Button type="submit" disabled={pending} className="w-full">
          {pending ? "Đang đăng nhập..." : "Đăng nhập"}
        </Button>
      </form>

      <p className="text-muted-foreground mt-4 text-center text-sm">
        Chưa có tài khoản?{" "}
        <Link href="/register" className="underline">
          Đăng ký
        </Link>
      </p>
    </main>
  );
}
