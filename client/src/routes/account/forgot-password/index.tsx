import ActionBtn from "@/components/ui/actionBtn";
import { FormBox } from "@/components/ui/formbox";
import { api } from "@/lib/api";
import { forgotPasswordSchema } from "@/lib/validations";
import type { ForgotPasswordResponse } from "@/types";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { toast } from "sonner";
import type z from "zod";

export default function ForgotPassword() {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<z.infer<typeof forgotPasswordSchema>>({
    resolver: zodResolver(forgotPasswordSchema),
    mode: "onChange",
  });

  const mutation = useMutation({
    mutationFn: (data: z.infer<typeof forgotPasswordSchema>) => {
      return api.post<ForgotPasswordResponse["body"]>(
        `/auth/forgot-password`,
        data,
      );
    },
    onSuccess: (res) => {
      if (res.success) {
        toast.success(res.message);
        reset();
      }
    },
    onError: (err) => {
      if (import.meta.env.DEV) console.error("err", err);
      toast.error(err.message);
    },
  });

  const onSubmit = (data: z.infer<typeof forgotPasswordSchema>) => {
    mutation.mutate(data);
  };

  return (
    <div className="w-full text-start">
      <img alt="" aria-hidden="true" className="h-20 w-auto" src="/lock.svg" />
      <h1 className="mt-4 text-heading font-semibold text-mainBlack">
        Forgot your password
      </h1>
      <p className="mt-1 text-body text-ink-500">
        No wahala - enter the email on your account below and we&apos;ll send
        you a reset code.
      </p>
      <div className="mt-6 text-start">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <FormBox
            label="Email"
            type="email"
            placeholder="email@example.com"
            id="email"
            register={register}
            errors={errors?.email}
            name="email"
          />
          <ActionBtn
            text="Send reset code"
            type="submit"
            loading={mutation.isPending}
            className="h-11 w-full rounded-full bg-primary text-primary-foreground text-body hover:bg-primary/90"
          />
        </form>
        <div className="mt-6 flex items-center justify-center gap-4">
          <p className="text-caption text-ink-500">
            Remember?{" "}
            <Link
              to="/auth/login"
              className="font-semibold text-mainGreen hover:underline"
            >
              Log in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
