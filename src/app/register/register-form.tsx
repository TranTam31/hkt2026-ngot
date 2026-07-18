"use client";

import { useActionState } from "react";
import Link from "next/link";
import { registerAction, type AuthState } from "@/lib/auth/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Team = { id: string; name: string };

export function RegisterForm({ teams }: { teams: Team[] }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(
    registerAction,
    null,
  );

  return (
    <form action={action} className="mt-6 space-y-4">
      <div>
        <label className="text-sm font-medium">Tên hiển thị</label>
        <Input name="name" placeholder="Nguyễn Văn A" className="mt-1" />
      </div>
      <div>
        <label className="text-sm font-medium">Tên đăng nhập</label>
        <Input name="username" autoComplete="username" className="mt-1" />
      </div>
      <div>
        <label className="text-sm font-medium">Mật khẩu</label>
        <Input
          name="password"
          type="password"
          autoComplete="new-password"
          className="mt-1"
        />
      </div>
      <div>
        <label className="text-sm font-medium">Team</label>
        <select
          name="teamId"
          className="border-input bg-background mt-1 w-full rounded-md border px-3 py-2 text-sm"
        >
          <option value="">(chưa chọn)</option>
          {teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>

      {state?.error && (
        <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </div>
      )}

      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Đang tạo tài khoản..." : "Đăng ký"}
      </Button>

      <p className="text-muted-foreground text-center text-sm">
        Đã có tài khoản?{" "}
        <Link href="/login" className="underline">
          Đăng nhập
        </Link>
      </p>
    </form>
  );
}
