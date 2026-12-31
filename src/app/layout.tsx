import type { Metadata, Viewport } from "next";
import { PrototypeProvider } from "@/components/prototype-provider";
import { SiteShell } from "@/components/site-shell";
import "./globals.css";
import { AuthProvider } from "@/components/auth/auth-provider";
import { configured, liveMode } from "@/lib/supabase/config";
import { mauveColorScript } from "@/lib/mauve-color";
import { readPublicClub } from "@/lib/supabase/repository";
import { connection } from "next/server";
import { ClubProvider } from "@/components/club-provider";
import { InstallProvider } from "@/components/install-provider";
export const metadata: Metadata = {
  title: {
    default: "Sunday Club",
    template: "%s · Sunday Club",
  },
  description:
    "Fixtures, results, stats and who’s playing this week, in one place for your rec team.",
  icons: {
    icon: "/sunday-club.svg",
  },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#342238",
  colorScheme: "light",
};
export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let bootstrap = null;
  if (liveMode) {
    if (process.env.MAUVE_STATIC_EXPORT !== "true") await connection();
    if (configured)
      try {
        bootstrap = await readPublicClub(
          process.env.MAUVE_STATIC_EXPORT === "true",
        );
      } catch {
        /* Provider presents a retry state. */
      }
  }
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: mauveColorScript }} />
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        <ClubProvider>
          <AuthProvider>
            <PrototypeProvider bootstrap={bootstrap}>
              <InstallProvider>
                <SiteShell>{children}</SiteShell>
              </InstallProvider>
            </PrototypeProvider>
          </AuthProvider>
        </ClubProvider>
      </body>
    </html>
  );
}
