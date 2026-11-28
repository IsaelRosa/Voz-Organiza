import { getSessionUser } from "@/lib/auth";
import { getExternalMessagingStatus } from "@/lib/messaging";
import { requiresSignupCode } from "@/lib/signup-policy";
import { AppClientShell } from "@/components/AppClientShell";
import type { AppUser } from "@/types/app";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const sessionUser = await getSessionUser();

  const initialUser: AppUser | null = sessionUser
    ? {
        id: sessionUser.id,
        name: sessionUser.name,
        email: sessionUser.email,
        timezone: sessionUser.timezone,
        themePreference:
          sessionUser.themePreference === "dark" ? "dark" : "light",
        ttsEnabled: sessionUser.ttsEnabled,
        phoneNumber: sessionUser.phoneNumber,
        whatsappOptIn: sessionUser.whatsappOptIn,
        smsOptIn: sessionUser.smsOptIn,
        defaultReminderOffsets: sessionUser.defaultReminderOffsets,
      }
    : null;

  const initialCapabilities = sessionUser
    ? {
        aiEnhanced: Boolean(process.env.OPENAI_API_KEY),
        messaging: getExternalMessagingStatus(),
      }
    : null;

  return (
    <AppClientShell
      initialUser={initialUser}
      initialCapabilities={initialCapabilities}
      signupProtected={requiresSignupCode()}
    />
  );
}
