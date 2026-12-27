import { PasswordResetForm } from "@/features/auth/password-reset-form";

export default function ResetPassword() {
  return <PasswordResetForm successPath="/auth/login" />;
}
