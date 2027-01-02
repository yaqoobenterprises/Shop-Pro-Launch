export const authErrors: Record<string, string> = {
  invalid_credentials: "Email or password is wrong",
  user_already_exists: "An account with this email already exists",
  weak_password: "Use at least 8 characters",
  over_request_rate_limit: "Too many tries. Wait a minute and try again",
  over_email_send_rate_limit: "Too many tries. Wait a minute and try again",
  invalid_grant: "Your session ended. Sign in again.",
  refresh_token_not_found: "Your session ended. Sign in again.",
  mfa_verification_failed: "That code didn't work. Try the newest code",
  otp_expired: "That code didn't work. Try the newest code",
  network: "No internet. Check the connection and try again",
};
export function authMessage(error: unknown, codeEntry = false): string {
  const e = error as { code?: string; message?: string; retryable?: boolean; status?: number };
  if (
    codeEntry &&
    (e?.code === "validation_failed" ||
      e?.status === 422 ||
      e?.code === "otp_expired" ||
      e?.code?.startsWith("mfa_"))
  )
    return authErrors.mfa_verification_failed!;
  if (authErrors[e?.code ?? ""]) return authErrors[e.code!]!;
  if (e?.retryable || error instanceof TypeError || /fetch|network|connection/i.test(e?.message ?? ""))
    return authErrors.network!;
  const message = e?.message ?? "";
  return message.length > 0 &&
    message.length <= 120 &&
    /^[A-Za-z][a-zA-Z0-9 ,.'!?−’()-]+$/.test(message) &&
    !/exception|stack|jwt|sql|token|fetch|error:|PGRST|constraint|function/i.test(message)
    ? message
    : "Something went wrong. Try again";
}
