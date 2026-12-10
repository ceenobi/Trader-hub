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
    <div className="flex flex-col w-full max-w-200 mx-auto p-4 text-start">
      <img src="/lock.svg" alt="forgot-password" className="w-fit ml-0" />
      <h1 className="text-[34px] font-bold text-mainBlack">
        Forgot your password
      </h1>
      <p className="text-sm text-softGray font-semibold">
        You forgot your password, no wahala, enter the phone number on your
        account below and a code will be sent to you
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
            className="rounded-full w-full h-12 text-base bg-mainGreen hover:bg-mainGreen/90"
          />
        </form>
        <div className="flex items-center justify-center gap-4 mt-6 mb-2">
          <p className="text-[13px] text-muted-foreground">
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
