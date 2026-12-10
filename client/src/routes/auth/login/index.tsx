import { loginSchema } from "@/lib/validations";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { FormBox } from "@/components/ui/formbox";
import ActionBtn from "@/components/ui/actionBtn";
import { useMutation } from "@tanstack/react-query";
import type { AuthResponse } from "@/types";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/utils";
import { toast } from "sonner";

export default function Login() {
  const [isVisible, setIsVisible] = useState<boolean>(false);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
    mode: "onChange",
  });

  const mutation = useMutation({
    mutationFn: (data: z.infer<typeof loginSchema>) => {
      return api.post<AuthResponse["body"]>("/auth/login", data);
    },
    onSuccess: (res) => {
      if (res.success) {
        toast.success(res?.message ?? "Logged in successfully");
        void queryClient.invalidateQueries({ queryKey: ["session"] });

        const redirectTo = searchParams.get("redirectTo");
        const safeRedirect =
          redirectTo && redirectTo.startsWith("/") && !redirectTo.startsWith("//")
            ? redirectTo
            : null;

        if (res.body.user.membershipStatus === "removed") {
          navigate("/access-removed", { replace: true });
          return;
        }

        navigate(
          safeRedirect ??
            (res.body.user.isOnboarded ? "/dashboard" : "/onboarding"),
          { replace: true },
        );
      }
    },
    onError: (err) => {
      if (import.meta.env.DEV) console.error("err", err);
      toast.error(err.message);
    },
  });

  const onSubmit = async (data: z.infer<typeof loginSchema>) => {
    mutation.mutate(data);
  };

  return (
    <div className="w-full max-w-100 mx-auto lg:ml-0 py-10">
      <h1 className="font-bold text-2xl md:text-[40px]">Welcome back</h1>
      <p className="text-sm font-semibold text-softGray">
        Log in to see today’s sales and payments.
      </p>
      <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-2">
        <FormBox
          label="Email or phone number"
          type="text"
          placeholder="you@example.com or +12345678901"
          id="identifier"
          register={register}
          errors={errors?.identifier}
          name="identifier"
        />
        <div className="relative">
          <FormBox
            label="Password"
            type="password"
            placeholder="At least 8 characters"
            id="password"
            register={register}
            errors={errors?.password}
            name="password"
            isVisible={isVisible}
            setIsVisible={setIsVisible}
          />
          <Link
            to="/forgot-password"
            className="text-mainGreen font-semibold text-[13px] absolute right-0 top-0"
          >
            Forgot password?
          </Link>
        </div>
        <ActionBtn
          text="Log in"
          type="submit"
          loading={mutation.isPending}
          className="rounded-full w-full h-12 text-base bg-mainGreen hover:bg-mainGreen/90"
        />
      </form>
      <div className="flex items-center justify-center gap-4 mt-6 mb-2">
        <p className="text-[13px] text-muted-foreground">
          New to Ojahub?{" "}
          <Link
            to="/auth/register"
            className="font-semibold text-mainGreen hover:underline"
          >
            Create account
          </Link>
        </p>
      </div>
    </div>
  );
}
